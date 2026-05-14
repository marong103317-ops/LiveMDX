// ref: docs/design/decisions.md DC-1
// Daemon: assembles HTTP server, WebSocket gateway, channel manager,
// and compilation dispatcher into a single running process.
//
// Responsibilities:
//   - Create and configure Fastify for HTTP routes
//   - Handle WebSocket upgrades manually via the raw HTTP server
//   - Register /__health and GET /v/:channel routes
//   - Manage per-channel HTML cache and runtime error queues
//   - Write state files (token, port, lock, daemon_version) on start
//   - Graceful shutdown on SIGTERM/SIGINT
//   - Expose pushRender / pushErrorToChannel for compiler integration

import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import net from 'net';
import http from 'http';
import type { IncomingMessage } from 'http';
import { WebSocketServer, type WebSocket } from 'ws';
import { createChannelManager } from './channel/manager.js';
import { verifyWsToken } from './gateway/ws.js';
import { CURRENT_TOKEN } from './gateway/security.js';
import { registerMcpHttpRoutes } from './gateway/http-transport.js';
import { setPort } from './compiler/dispatcher.js';
import { writeStateFile, writeLock } from './utils/lock.js';

// ──────────────────────────────────────────────
// Constants
// ──────────────────────────────────────────────

/** Default port the daemon tries to bind to. */
export const DEFAULT_PORT = 4737;

/** Maximum number of ports to try beyond DEFAULT_PORT when searching. */
export const PORT_RANGE_MAX = 10;

/** Semver version of the daemon, used for client compatibility checks. */
export const DAEMON_VERSION = '0.0.0';

// ──────────────────────────────────────────────
// Module-level state (singleton per daemon lifecycle)
// ──────────────────────────────────────────────

/**
 * Channel manager instance — created once per startDaemon() call.
 * Manages WS connections, watchers, and idle GC for all channels.
 */
let channelManager: ReturnType<typeof createChannelManager> | null = null;

/**
 * Per-channel HTML cache. Populated by pushRender(), served by GET /v/:channel.
 */
const channelHTML = new Map<string, string>();

/**
 * Per-channel most recent compilationId, used to replay renders to new WS clients.
 */
const channelCompilationId = new Map<string, string>();

/**
 * Per-channel runtime error queues. Populated when a browser WS client
 * sends { kind: "runtime_error" }, drained by CLI/MCP polling.
 */
const channelRuntimeErrors = new Map<string, unknown[]>();

/**
 * Per-channel orphan cleanup timers. When a runtime error is pushed for
 * a channel and no timer exists, a 5-minute timeout is set. Once fired,
 * the channel's error queue is cleared to prevent unbounded memory growth
 * for channels that never get polled/drained.
 */
const channelRuntimeErrorTimers = new Map<string, ReturnType<typeof setTimeout>>();

/** Tracking of registered signal handlers for cleanup. */
let sigtermHandler: (() => void) | null = null;
let sigintHandler: (() => void) | null = null;

// ──────────────────────────────────────────────
// Public API
// ──────────────────────────────────────────────

/**
 * Start the LiveMDX daemon.
 *
 * Creates a Fastify HTTP server, registers routes, handles WebSocket
 * upgrades manually via the raw HTTP server's `upgrade` event,
 * initializes the channel manager, writes state files, and
 * begins listening on 127.0.0.1.
 *
 * Port selection strategy:
 *   - If `port` parameter is provided, use that exact port (fail if occupied).
 *   - Otherwise, try DEFAULT_PORT (4737) and increment up to
 *     DEFAULT_PORT + PORT_RANGE_MAX (4747). Fails if all 11 ports are busy.
 *
 * @param port - Optional explicit port number to bind to.
 * @returns The FastifyInstance for the running server.
 */
export async function startDaemon(port?: number): Promise<FastifyInstance> {
  // Reset module-level state for fresh start
  channelHTML.clear();
  channelCompilationId.clear();
  channelRuntimeErrors.clear();
  channelRuntimeErrorTimers.forEach((timer) => clearTimeout(timer));
  channelRuntimeErrorTimers.clear();
  channelManager = createChannelManager();

  // ── WebSocket upgrade handling: wired via serverFactory so the listener ──
  // is registered on the HTTP server before Fastify begins listening.
  const wss = new WebSocketServer({ noServer: true });

  /**
   * Handle an HTTP upgrade request, performing token auth, channel routing,
   * and WebSocket lifecycle management (connect, message dispatch, disconnect).
   */
  function handleUpgrade(request: IncomingMessage, socket: net.Socket, head: Buffer): void {
    const url = request.url || '';
    const pathMatch = url.match(/^\/v\/([^/?]+)/);
    if (!pathMatch) {
      socket.destroy();
      return;
    }
    const channelId = pathMatch[1];

    // Parse token from query string
    const searchIndex = url.indexOf('?');
    const searchParams = new URLSearchParams(searchIndex >= 0 ? url.slice(searchIndex) : '');
    const token = searchParams.get('token');

    // Reject unauthorized connections
    if (!token || !verifyWsToken(token)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }

    // Guard: channelManager is always set during daemon lifecycle, but
    // this check prevents a theoretical crash if the function is called
    // in an unexpected context.
    if (!channelManager) {
      socket.destroy();
      return;
    }

    wss.handleUpgrade(request, socket, head, (ws: WebSocket) => {
      const channel = channelManager!.getOrCreate(channelId);

      // ── onPush: broadcast to all WS connections in this channel ──
      channel.onPush = (data: unknown) => {
        const msg = JSON.stringify(data);
        for (const w of channel.wsConnections) {
          try {
            w.send(msg);
          } catch {
            // Ignore send errors — connection may be closing
          }
        }
      };

      // Register this WS connection with the channel
      channelManager!.addConnection(channelId, ws);

      // Confirm connection to the client
      ws.send(JSON.stringify({ kind: 'connected' }));

      // ── Handle browser-to-daemon messages ──
      ws.on('message', (raw: Buffer | string) => {
        try {
          const msg = JSON.parse(raw.toString());
          if (msg.kind === 'init') {
            // Runtime reports its current compilationId — replay if stale
            const cachedId = channelCompilationId.get(channelId);
            const cachedHtml = channelHTML.get(channelId);
            if (cachedHtml && cachedId && cachedId !== msg.compilationId) {
              ws.send(JSON.stringify({ kind: 'render', html: cachedHtml, compilationId: cachedId }));
            }
          } else if (msg.kind === 'runtime_error') {
            if (!channelRuntimeErrors.has(channelId)) {
              channelRuntimeErrors.set(channelId, []);
            }
            channelRuntimeErrors.get(channelId)!.push(msg);

            // Schedule orphan cleanup: if no timer exists for this channel,
            // set a 5-minute timeout that clears the error queue to prevent
            // unbounded memory growth for channels that are never polled.
            if (!channelRuntimeErrorTimers.has(channelId)) {
              const timer = setTimeout(() => {
                channelRuntimeErrors.delete(channelId);
                channelRuntimeErrorTimers.delete(channelId);
              }, 300_000); // 5 minutes
              channelRuntimeErrorTimers.set(channelId, timer);
            }
          } else if (msg.kind === 'ping') {
            ws.send(JSON.stringify({ kind: 'pong' }));
          }
          // Unknown message kinds are silently ignored
        } catch {
          // Ignore malformed JSON messages
        }
      });

      // ── Handle disconnection ──
      ws.on('close', () => {
        channelManager?.removeConnection(channelId, ws);
      });
    });
  }

  // ── Fastify setup (HTTP only) ──
  const app = Fastify({
    logger: false,
    serverFactory: (handler) => {
      const server = http.createServer((req, res) => {
        handler(req, res);
      });
      server.on('upgrade', handleUpgrade);
      return server;
    },
  });

  // ── GET /__health ──
  app.get('/__health', async (_req, reply) => {
    return reply.code(200).send({ uptime: process.uptime() });
  });

  // ── GET /v/:channel — serves the latest compiled HTML ──
  app.get('/v/:channel', async (req, reply) => {
    const token = (req.query as Record<string, string> | undefined)?.token;
    if (!token || !verifyWsToken(token)) {
      return reply.code(403).send({ error: 'forbidden' });
    }
    const channel = (req.params as Record<string, string>).channel;
    const html = channelHTML.get(channel);
    if (!html) {
      return reply.code(404).send({ error: 'not found' });
    }
    return reply.type('text/html').send(html);
  });

  // ── MCP HTTP/SSE routes (GET /mcp, POST /mcp/messages) ──
  registerMcpHttpRoutes(app);

  // ── Find an available port ──
  let actualPort: number | null;

  if (port !== undefined && port > 0) {
    const available = await checkPortAvailable(port);
    if (!available) {
      throw new Error(
        `Port ${port} is already in use. Please free up the port or choose a different one.`,
      );
    }
    actualPort = port;
  } else {
    actualPort = null;
    for (let offset = 0; offset <= PORT_RANGE_MAX; offset++) {
      const candidate = DEFAULT_PORT + offset;
      if (await checkPortAvailable(candidate)) {
        actualPort = candidate;
        break;
      }
    }
    if (actualPort === null) {
      throw new Error(
        `All ports in range ${DEFAULT_PORT}-${DEFAULT_PORT + PORT_RANGE_MAX} are in use. ` +
          `Please free up a port or specify a different port with --port.`,
      );
    }
  }

  // ── Listen on the chosen port, bound to localhost ──
  await app.listen({ port: actualPort, host: '127.0.0.1' });

  // Notify the dispatcher of the port so viewUrls are correct
  setPort(actualPort);

  // ── Write state files for CLI and health-check tooling ──
  await writeStateFile('token', CURRENT_TOKEN);
  await writeStateFile('port', String(actualPort));
  await writeStateFile('daemon_version', DAEMON_VERSION);
  await writeLock(process.pid);

  // ── Graceful shutdown on signals ──
  if (sigtermHandler) process.removeListener('SIGTERM', sigtermHandler);
  if (sigintHandler) process.removeListener('SIGINT', sigintHandler);

  sigtermHandler = async () => {
    await stopDaemon(app);
    process.exit(0);
  };
  sigintHandler = async () => {
    await stopDaemon(app);
    process.exit(0);
  };

  process.on('SIGTERM', sigtermHandler);
  process.on('SIGINT', sigintHandler);

  return app;
}

/**
 * Stop a running daemon by closing its Fastify server.
 * Idempotent — safe to call on already-stopped or undefined instances.
 *
 * @param daemon - The FastifyInstance returned by startDaemon()
 */
export async function stopDaemon(daemon?: FastifyInstance): Promise<void> {
  if (daemon) {
    try {
      await daemon.close();
    } catch {
      // Already closed or error during close — ignore
    }
  }
}

/**
 * Push compiled HTML to a channel.
 *
 * Stores the HTML in the per-channel cache (served by GET /v/:channel)
 * and broadcasts a { kind: "render", html, compilationId } message
 * to all WebSocket connections in the channel.
 *
 * @param channelId - The channel identifier
 * @param html - The compiled HTML string
 * @param compilationId - The SHA256-based compilation identifier
 */
export function pushRender(channelId: string, html: string, compilationId: string): void {
  channelHTML.set(channelId, html);
  channelCompilationId.set(channelId, compilationId);
  if (channelManager) {
    channelManager.pushToChannel(channelId, { kind: 'render', html, compilationId });
  }
}

/**
 * Push an arbitrary message (e.g., compile_error) to a channel's WS connections.
 * Does not affect the stored HTML cache.
 *
 * @param channelId - The channel identifier
 * @param data - The message object to broadcast (must include `kind` field)
 */
export function pushErrorToChannel(channelId: string, data: Record<string, unknown>): void {
  if (channelManager) {
    channelManager.pushToChannel(channelId, data);
  }
}

/**
 * Retrieve and drain pending runtime errors for a channel.
 *
 * Reads all accumulated runtime errors for the given channel, then clears
 * the queue and cancels any pending orphan cleanup timer. Subsequent calls
 * for the same channel will return an empty array until new errors arrive.
 *
 * Used by CLI/MCP to poll for browser-side errors.
 *
 * @param channelId - The channel identifier
 * @returns Array of runtime error objects received from the browser
 */
export function drainPendingRuntimeErrors(channelId: string): unknown[] {
  const errors = channelRuntimeErrors.get(channelId);
  if (!errors || errors.length === 0) return [];

  channelRuntimeErrors.delete(channelId);

  // Cancel the orphan cleanup timer if it exists — the errors have been
  // properly drained and no longer need automatic garbage collection.
  const timer = channelRuntimeErrorTimers.get(channelId);
  if (timer) {
    clearTimeout(timer);
    channelRuntimeErrorTimers.delete(channelId);
  }

  return errors;
}

/**
 * Check whether a TCP port on 127.0.0.1 is available for binding.
 *
 * @param port - The port number to check (use 0 to always return true)
 * @returns true if the port can be bound, false otherwise
 */
export function checkPortAvailable(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.once('listening', () => {
      server.close();
      resolve(true);
    });
    server.listen(port, '127.0.0.1');
  });
}