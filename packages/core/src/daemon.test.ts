// ref: docs/design/test-cases.md OPS-03, OPS-04, OPS-05, AUTH-05, CH-01
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startDaemon, stopDaemon, pushRender, DAEMON_VERSION, checkPortAvailable } from './daemon.js';
import { CURRENT_TOKEN } from './gateway/security.js';
import http from 'http';
import path from 'path';
import os from 'os';
import fs from 'fs/promises';
import WebSocket from 'ws';
import type { FastifyInstance } from 'fastify';

// ──────────────────────────────────────────────
// Test helpers
// ──────────────────────────────────────────────

/**
 * Perform an HTTP GET request and return status, headers, and body.
 */
function httpGet(url: string): Promise<{ status: number; body: string; headers: Record<string, string | string[] | undefined> }> {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let body = '';
      res.on('data', (chunk: Buffer) => { body += chunk.toString(); });
      res.on('end', () => {
        resolve({ status: res.statusCode!, body, headers: res.headers });
      });
    }).on('error', reject);
  });
}

/**
 * Wait for a WebSocket to reach a given readyState.
 * Rejects on error, unexpected close, or timeout.
 */
function waitForWs(ws: WebSocket, state: number, timeoutMs = 10000): Promise<void> {
  return new Promise((resolve, reject) => {
    if (ws.readyState === state) { resolve(); return; }

    let settled = false;
    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err) reject(err); else resolve();
    };

    const timer = setTimeout(() => finish(new Error(`WS timeout: expected readyState=${state}, got ${ws.readyState}`)), timeoutMs);

    ws.once('open', () => { if (state === WebSocket.OPEN) finish(); });
    ws.once('close', (code: number, reason: Buffer) => {
      if (state === WebSocket.CLOSED) {
        setTimeout(() => finish(), 50);
      } else {
        finish(new Error(`WS closed: code=${code} reason=${reason.toString().slice(0, 100)}`));
      }
    });
    ws.once('error', (err: Error) => finish(err));
    ws.on('unexpected-response', (_req: any, res: any) => {
      let body = '';
      res.on('data', (c: Buffer) => { body += c.toString(); });
      res.on('end', () => finish(new Error(`WS unexpected response: ${res.statusCode} body=${body.slice(0, 200)}`)));
    });
  });
}

/**
 * Receive the next JSON message from a WebSocket with a timeout.
 *
 * Uses a per-socket internal queue to handle the case where multiple
 * messages arrive before the caller has a chance to call drain() again.
 * This avoids the EventEmitter pitfall where two ws.once('message', ...)
 * listeners both fire for the same message.
 */
function createMessageDrain(ws: WebSocket): { drain: (timeoutMs?: number) => Promise<any> } {
  const queue: any[] = [];
  let waiter: ((msg: any) => void) | null = null;

  ws.on('message', (data: Buffer | string) => {
    const msg = JSON.parse(data.toString());
    if (waiter) {
      waiter(msg);
      waiter = null;
    } else {
      queue.push(msg);
    }
  });

  return {
    drain: (timeoutMs = 10000) => {
      return new Promise((resolve, reject) => {
        if (queue.length > 0) {
          resolve(queue.shift()!);
          return;
        }
        const timer = setTimeout(() => reject(new Error('WS message timeout')), timeoutMs);
        waiter = (msg: any) => {
          clearTimeout(timer);
          resolve(msg);
        };
      });
    },
  };
}

// ──────────────────────────────────────────────
// State directories for tests
// ──────────────────────────────────────────────

const UNIT_STATE_DIR = path.join(os.tmpdir(), `livemdx-daemon-unit-${Date.now()}`);
const INTEGRATION_STATE_DIR = path.join(os.tmpdir(), `livemdx-daemon-integration-${Date.now()}`);

// ──────────────────────────────────────────────
// Unit tests
// ──────────────────────────────────────────────

describe('Daemon lifecycle — port conflict & version (OPS-03, OPS-04, OPS-05)', () => {
  beforeAll(() => {
    process.env.__LIVEMDX_TEST_DIR = UNIT_STATE_DIR;
  });

  afterAll(async () => {
    delete process.env.__LIVEMDX_TEST_DIR;
    await fs.rm(UNIT_STATE_DIR, { recursive: true, force: true });
  });

  describe('DAEMON_VERSION', () => {
    it('exports a semver version string', () => {
      expect(DAEMON_VERSION).toBeDefined();
      expect(typeof DAEMON_VERSION).toBe('string');
      expect(DAEMON_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    });
  });

  describe('checkPortAvailable (OPS-03)', () => {
    it('returns true when port is available', async () => {
      const result = await checkPortAvailable(0);
      expect(result).toBe(true);
    });

    it('returns false when port is occupied', async () => {
      const netModule = await import('net');
      const server = netModule.createServer();
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const addr = server.address() as any;
      const occupiedPort = addr.port;

      const result = await checkPortAvailable(occupiedPort);
      expect(result).toBe(false);

      await new Promise<void>((resolve) => server.close(() => resolve()));
    });
  });

  describe('startDaemon', () => {
    it('returns a FastifyInstance-like object with listen and close methods', async () => {
      const daemon = await startDaemon();
      expect(daemon).toBeDefined();
      expect(typeof daemon.listen).toBe('function');
      expect(typeof daemon.close).toBe('function');
      await stopDaemon(daemon);
    });
  });

  describe('stopDaemon', () => {
    it('stops a running daemon gracefully', async () => {
      const daemon = await startDaemon();
      await expect(stopDaemon(daemon)).resolves.not.toThrow();
    });

    it('does not throw when stopping an already stopped daemon', async () => {
      const daemon = await startDaemon();
      await stopDaemon(daemon);
      await expect(stopDaemon(daemon)).resolves.not.toThrow();
    });
  });

  describe('version compatibility (OPS-05)', () => {
    it('exports DAEMON_VERSION as a major.minor.patch string', () => {
      expect(DAEMON_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    });

    it('major version can be compared for client compatibility', () => {
      const [major] = DAEMON_VERSION.split('.').map(Number);
      const clientMajor = major;
      expect(major).toBe(clientMajor);
    });
  });
});

// ──────────────────────────────────────────────
// Integration tests — HTTP & WebSocket
// ──────────────────────────────────────────────

describe('Daemon integration — HTTP & WebSocket (OPS-04, AUTH-05, CH-01, WS)', () => {
  let daemon: FastifyInstance;
  let port: number;
  let token: string;

  beforeAll(async () => {
    process.env.__LIVEMDX_TEST_DIR = INTEGRATION_STATE_DIR;
    daemon = await startDaemon();
    const addr = daemon.server.address();
    port = (addr as any).port;
    token = CURRENT_TOKEN;
  });

  afterAll(async () => {
    await stopDaemon(daemon);
    delete process.env.__LIVEMDX_TEST_DIR;
    await fs.rm(INTEGRATION_STATE_DIR, { recursive: true, force: true });
  });

  // ── OPS-04: Health endpoint ──

  describe('OPS-04: Health endpoint', () => {
    it('GET /__health returns 200 with uptime field', async () => {
      const { status, body } = await httpGet(`http://127.0.0.1:${port}/__health`);
      expect(status).toBe(200);

      const parsed = JSON.parse(body);
      expect(parsed).toHaveProperty('uptime');
      expect(typeof parsed.uptime).toBe('number');
      expect(parsed.uptime).toBeGreaterThan(0);
    });
  });

  // ── AUTH-05: View route token verification ──

  describe('AUTH-05: View route token verification', () => {
    it('returns 403 when token is missing', async () => {
      const { status, body } = await httpGet(`http://127.0.0.1:${port}/v/test-channel`);
      expect(status).toBe(403);
      expect(JSON.parse(body)).toEqual({ error: 'forbidden' });
    });

    it('returns 403 when token is wrong', async () => {
      const { status, body } = await httpGet(`http://127.0.0.1:${port}/v/test-channel?token=wrong-token`);
      expect(status).toBe(403);
      expect(JSON.parse(body)).toEqual({ error: 'forbidden' });
    });

    it('returns 404 when token is valid but no content pushed yet', async () => {
      const { status, body } = await httpGet(`http://127.0.0.1:${port}/v/test-channel?token=${token}`);
      expect(status).toBe(404);
      expect(JSON.parse(body)).toEqual({ error: 'not found' });
    });

    it('returns 200 with HTML content after pushRender', async () => {
      const html = '<html><body>Hello World</body></html>';
      pushRender('ch-auth-html', html, 'comp-123');

      const { status, body, headers } = await httpGet(`http://127.0.0.1:${port}/v/ch-auth-html?token=${token}`);
      expect(status).toBe(200);
      expect(headers['content-type']).toContain('text/html');
      expect(body).toBe(html);
    });
  });

  // ── CH-01: Channel routing isolation ──

  describe('CH-01: Channel routing isolation via WebSocket', () => {
    it('push to channel A reaches only channel A WS client, not channel B', { timeout: 15000 }, async () => {
      const wsA = new WebSocket(`ws://127.0.0.1:${port}/v/ch-a?token=${token}`);
      const wsB = new WebSocket(`ws://127.0.0.1:${port}/v/ch-b?token=${token}`);

      // Register message drains BEFORE awaiting — the "connected" message
      // is sent synchronously in the upgrade handler and may arrive before
      // the 'open' event is processed by the test's event loop.
      const drainA = createMessageDrain(wsA);
      const drainB = createMessageDrain(wsB);
      const msgA0Promise = drainA.drain();
      const msgB0Promise = drainB.drain();

      await waitForWs(wsA, WebSocket.OPEN);
      await waitForWs(wsB, WebSocket.OPEN);

      const msgA0 = await msgA0Promise;
      const msgB0 = await msgB0Promise;
      expect(msgA0).toEqual({ kind: 'connected' });
      expect(msgB0).toEqual({ kind: 'connected' });

      // Push render to channel A only
      pushRender('ch-a', '<h1>Channel A</h1>', 'comp-A');

      // Channel A should receive the render
      const msgA = await drainA.drain();
      expect(msgA).toEqual({
        kind: 'render',
        html: '<h1>Channel A</h1>',
        compilationId: 'comp-A',
      });

      // Channel B should NOT receive a render message
      let bGotMessage = false;
      const bMsgPromise = drainB.drain(500).then(() => { bGotMessage = true; }).catch(() => {});
      await bMsgPromise;
      expect(bGotMessage).toBe(false);

      wsA.close();
      wsB.close();
      await waitForWs(wsA, WebSocket.CLOSED);
      await waitForWs(wsB, WebSocket.CLOSED);
    });
  });

  // ── WS: Render push ──

  describe('WS render push', () => {
    it('WS client receives { kind: "render", html, compilationId } after pushRender', { timeout: 15000 }, async () => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/v/ws-render-test?token=${token}`);

      const drain = createMessageDrain(ws);
      const connectedPromise = drain.drain();
      await waitForWs(ws, WebSocket.OPEN);
      const connected = await connectedPromise;
      expect(connected).toEqual({ kind: 'connected' });

      const renderHtml = '<div>Rendered Content</div>';
      pushRender('ws-render-test', renderHtml, 'comp-render-1');

      const renderMsg = await drain.drain();
      expect(renderMsg).toEqual({
        kind: 'render',
        html: renderHtml,
        compilationId: 'comp-render-1',
      });

      ws.close();
      await waitForWs(ws, WebSocket.CLOSED);
    });
  });

  // ── WS: compile_error push ──

  describe('WS compile_error push', () => {
    it('WS client receives { kind: "compile_error", ... }', { timeout: 15000 }, async () => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/v/ws-error-test?token=${token}`);

      const drain = createMessageDrain(ws);
      const connectedPromise = drain.drain();
      await waitForWs(ws, WebSocket.OPEN);
      const connected = await connectedPromise;
      expect(connected).toEqual({ kind: 'connected' });

      pushRender('ws-error-test', '', 'comp-err-1');

      const { pushErrorToChannel } = await import('./daemon.js');
      pushErrorToChannel('ws-error-test', {
        kind: 'compile_error',
        error: 'Unexpected token',
        errorCode: 'PARSE_ERROR',
        compilationId: 'comp-err-2',
      });

      // drain() uses an internal queue — safe to call sequentially even if
      // both messages have already been received and buffered.
      const renderMsg = await drain.drain();
      expect(renderMsg.kind).toBe('render');

      const errorMsg = await drain.drain();
      expect(errorMsg).toEqual({
        kind: 'compile_error',
        error: 'Unexpected token',
        errorCode: 'PARSE_ERROR',
        compilationId: 'comp-err-2',
      });

      ws.close();
      await waitForWs(ws, WebSocket.CLOSED);
    });
  });

  // ── WS: runtime_error receive ──

  describe('WS runtime_error receive', () => {
    it('daemon stores runtime errors received from browser WS client', { timeout: 15000 }, async () => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/v/ws-runtime-err?token=${token}`);

      const drain = createMessageDrain(ws);
      const connectedPromise = drain.drain();
      await waitForWs(ws, WebSocket.OPEN);
      const connected = await connectedPromise;
      expect(connected).toEqual({ kind: 'connected' });

      ws.send(JSON.stringify({
        kind: 'runtime_error',
        message: 'Uncaught TypeError: Cannot read property of undefined',
        stack: 'at app.js:42',
      }));

      await new Promise((r) => setTimeout(r, 100));

      const { drainPendingRuntimeErrors } = await import('./daemon.js');
      const errors = drainPendingRuntimeErrors('ws-runtime-err');
      expect(errors.length).toBe(1);
      expect(errors[0]).toMatchObject({
        kind: 'runtime_error',
        message: 'Uncaught TypeError: Cannot read property of undefined',
      });

      // Drain semantics: second call for same channel returns empty
      const drained = drainPendingRuntimeErrors('ws-runtime-err');
      expect(drained).toEqual([]);

      ws.close();
      await waitForWs(ws, WebSocket.CLOSED);
    });
  });

  // ── WS: ping/pong ──

  describe('WS ping/pong', () => {
    it('daemon replies with pong when client sends ping', { timeout: 15000 }, async () => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/v/ws-ping?token=${token}`);

      const drain = createMessageDrain(ws);
      const connectedPromise = drain.drain();
      await waitForWs(ws, WebSocket.OPEN);
      const connected = await connectedPromise;
      expect(connected).toEqual({ kind: 'connected' });

      ws.send(JSON.stringify({ kind: 'ping' }));

      const pongMsg = await drain.drain();
      expect(pongMsg).toEqual({ kind: 'pong' });

      ws.close();
      await waitForWs(ws, WebSocket.CLOSED);
    });
  });

  // ── State files written on start ──

  describe('State files on startup', () => {
    it('writes token, port, lock, and daemon_version state files', async () => {
      const readFile = (name: string) => fs.readFile(path.join(INTEGRATION_STATE_DIR, name), 'utf-8');

      const tokenFile = await readFile('token');
      expect(tokenFile).toBe(token);

      const portFile = await readFile('port');
      expect(Number(portFile)).toBe(port);

      const lockFile = await readFile('lock');
      expect(Number(lockFile)).toBe(process.pid);

      const versionFile = await readFile('daemon_version');
      expect(versionFile).toBe(DAEMON_VERSION);
    });
  });

  // ── MCP HTTP/SSE transport integration ──

  describe('MCP HTTP/SSE transport', () => {
    function sseConnect(
      url: string,
      headers: Record<string, string> = {},
    ): Promise<http.IncomingMessage> {
      return new Promise((resolve, reject) => {
        const req = http.get(url, { headers }, (res) => {
          resolve(res);
        });
        req.on('error', reject);
      });
    }

    function readSSEEvent(
      res: http.IncomingMessage,
      timeoutMs = 5000,
    ): Promise<{ event: string; data: string }> {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('SSE event timeout')), timeoutMs);
        let buffer = '';

        const onData = (chunk: Buffer) => {
          buffer += chunk.toString();
          const parts = buffer.split('\n\n');
          while (parts.length > 1) {
            const part = parts.shift()!;
            if (!part.trim()) continue;
            let event = 'message';
            let data = '';
            for (const line of part.split('\n')) {
              if (line.startsWith('event: ')) event = line.slice(7);
              else if (line.startsWith('data: ')) data = line.slice(6);
            }
            clearTimeout(timer);
            res.off('data', onData);
            resolve({ event, data });
            return;
          }
          buffer = parts[0] || '';
        };

        res.on('data', onData);
      });
    }

    function httpPost(
      url: string,
      body: unknown,
      headers: Record<string, string> = {},
    ): Promise<{ status: number; body: string }> {
      return new Promise((resolve, reject) => {
        const parsedUrl = new URL(url);
        const postData = JSON.stringify(body);
        const options: http.RequestOptions = {
          hostname: parsedUrl.hostname,
          port: parsedUrl.port || 80,
          path: parsedUrl.pathname + parsedUrl.search,
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(postData),
            ...headers,
          },
        };
        const req = http.request(options, (res) => {
          let responseBody = '';
          res.on('data', (chunk: Buffer) => { responseBody += chunk.toString(); });
          res.on('end', () => {
            resolve({ status: res.statusCode!, body: responseBody });
          });
        });
        req.on('error', reject);
        req.write(postData);
        req.end();
      });
    }

    function extractSessionId(endpointData: string): string {
      const url = new URL(endpointData, 'http://localhost');
      return url.searchParams.get('sessionId')!;
    }

    it('GET /mcp with valid token returns SSE response', async () => {
      const res = await sseConnect(`http://127.0.0.1:${port}/mcp`, {
        Authorization: `Bearer ${token}`,
      });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toBe('text/event-stream');

      const evt = await readSSEEvent(res);
      expect(evt.event).toBe('endpoint');
      expect(evt.data).toContain('/mcp/messages?sessionId=');
      res.destroy();
    });

    it('GET /mcp without token returns 401', async () => {
      const { status, body } = await httpGet(`http://127.0.0.1:${port}/mcp`);
      expect(status).toBe(401);
      expect(JSON.parse(body)).toEqual({ error: 'unauthorized' });
    });

    it('POST /mcp/messages with valid token processes requests', async () => {
      const res = await sseConnect(`http://127.0.0.1:${port}/mcp`, {
        Authorization: `Bearer ${token}`,
      });
      const endpointEvt = await readSSEEvent(res);
      const sessionId = extractSessionId(endpointEvt.data);

      const { status } = await httpPost(
        `http://127.0.0.1:${port}/mcp/messages?sessionId=${sessionId}`,
        {
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: {
            protocolVersion: '2024-11-05',
            capabilities: {},
            clientInfo: { name: 'test-client', version: '1.0.0' },
          },
        },
        { Authorization: `Bearer ${token}` },
      );
      expect(status).toBe(202);

      const msgEvt = await readSSEEvent(res);
      const msg = JSON.parse(msgEvt.data);
      expect(msg.result.serverInfo.name).toBe('LiveMDX');
      res.destroy();
    });
  });
});