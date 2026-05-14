import type { FastifyInstance } from 'fastify';
import { SSEServerTransport } from '@modelcontextprotocol/sdk/server/sse.js';
import { createMcpServer } from '../mcp/server.js';
import { CURRENT_TOKEN } from './security.js';

const DEFAULT_KEEPALIVE_MS = 15_000;

const transports = new Map<string, SSEServerTransport>();
const keepaliveTimers = new Map<string, ReturnType<typeof setInterval>>();

export interface McpHttpRoutesOptions {
  keepaliveMs?: number;
}

export function verifyBearerToken(authHeader: string | undefined): boolean {
  if (!authHeader) return false;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return false;
  return match[1] === CURRENT_TOKEN;
}

export function registerMcpHttpRoutes(
  app: FastifyInstance,
  options?: McpHttpRoutesOptions,
): void {
  const keepaliveMs = options?.keepaliveMs ?? DEFAULT_KEEPALIVE_MS;

  app.get('/mcp', async (req, reply) => {
    if (!verifyBearerToken(req.headers.authorization)) {
      return reply.code(401).send({ error: 'unauthorized' });
    }

    reply.hijack();
    const res = reply.raw;

    const transport = new SSEServerTransport('/mcp/messages', res);
    const server = createMcpServer();

    transports.set(transport.sessionId, transport);

    await server.connect(transport);

    const timer = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(timer);
      }
    }, keepaliveMs);
    keepaliveTimers.set(transport.sessionId, timer);

    const prevOnClose = transport.onclose;
    let closed = false;
    transport.onclose = () => {
      if (closed) return;
      closed = true;
      transports.delete(transport.sessionId);
      const t = keepaliveTimers.get(transport.sessionId);
      if (t) {
        clearInterval(t);
        keepaliveTimers.delete(transport.sessionId);
      }
      prevOnClose?.();
    };
  });

  app.post('/mcp/messages', async (req, reply) => {
    if (!verifyBearerToken(req.headers.authorization)) {
      return reply.code(401).send({ error: 'unauthorized' });
    }

    const sessionId = (req.query as Record<string, string>).sessionId;
    const transport = transports.get(sessionId);

    if (!transport) {
      return reply.code(404).send({ error: 'session not found' });
    }

    reply.hijack();
    try {
      await transport.handlePostMessage(req.raw, reply.raw, JSON.stringify(req.body));
    } catch {
      // handlePostMessage already wrote the response; swallow the re-thrown error
    }
  });
}

export function closeAllSseConnections(): void {
  const entries = [...transports.entries()];
  transports.clear();
  keepaliveTimers.forEach((timer) => clearInterval(timer));
  keepaliveTimers.clear();
  for (const [, transport] of entries) {
    transport.close();
  }
}
