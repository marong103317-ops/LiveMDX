import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import http from 'http';
import { registerMcpHttpRoutes, verifyBearerToken, closeAllSseConnections } from './http-transport.js';
import { CURRENT_TOKEN } from './security.js';

const TEST_KEEPALIVE_MS = 100;

function httpGet(
  url: string,
  headers: Record<string, string> = {},
): Promise<{ status: number; body: string; headers: Record<string, string | string[] | undefined> }> {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { headers }, (res) => {
      let body = '';
      res.on('data', (chunk: Buffer) => { body += chunk.toString(); });
      res.on('end', () => {
        resolve({ status: res.statusCode!, body, headers: res.headers });
      });
    });
    req.on('error', reject);
  });
}

function httpPost(
  url: string,
  body: unknown,
  headers: Record<string, string> = {},
): Promise<{ status: number; body: string; headers: Record<string, string | string[] | undefined> }> {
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
        resolve({ status: res.statusCode!, body: responseBody, headers: res.headers });
      });
    });
    req.on('error', reject);
    req.write(postData);
    req.end();
  });
}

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

function extractSessionId(endpointData: string): string {
  const url = new URL(endpointData, 'http://localhost');
  return url.searchParams.get('sessionId')!;
}

describe('verifyBearerToken', () => {
  it('returns true for valid Bearer token', () => {
    expect(verifyBearerToken(`Bearer ${CURRENT_TOKEN}`)).toBe(true);
  });

  it('returns false for invalid Bearer token', () => {
    expect(verifyBearerToken('Bearer wrong-token')).toBe(false);
  });

  it('returns false for missing Authorization header', () => {
    expect(verifyBearerToken(undefined)).toBe(false);
  });

  it('returns false for empty string', () => {
    expect(verifyBearerToken('')).toBe(false);
  });

  it('returns false for non-Bearer scheme', () => {
    expect(verifyBearerToken(`Basic ${CURRENT_TOKEN}`)).toBe(false);
  });

  it('returns false for Bearer with no token', () => {
    expect(verifyBearerToken('Bearer ')).toBe(false);
  });

  it('is case-insensitive for Bearer scheme', () => {
    expect(verifyBearerToken(`bearer ${CURRENT_TOKEN}`)).toBe(true);
    expect(verifyBearerToken(`BEARER ${CURRENT_TOKEN}`)).toBe(true);
  });
});

describe('HTTP/SSE transport — routes', () => {
  let app: FastifyInstance;
  let port: number;
  let baseUrl: string;

  beforeAll(async () => {
    app = Fastify({ logger: false });
    registerMcpHttpRoutes(app, { keepaliveMs: TEST_KEEPALIVE_MS });
    await app.listen({ port: 0, host: '127.0.0.1' });
    const addr = app.server.address() as any;
    port = addr.port;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    closeAllSseConnections();
    await app.close();
  });

  describe('GET /mcp — SSE endpoint', () => {
    it('returns 401 for missing Bearer token', async () => {
      const { status, body } = await httpGet(`${baseUrl}/mcp`);
      expect(status).toBe(401);
      expect(JSON.parse(body)).toEqual({ error: 'unauthorized' });
    });

    it('returns 401 for invalid Bearer token', async () => {
      const { status, body } = await httpGet(`${baseUrl}/mcp`, {
        Authorization: 'Bearer wrong-token',
      });
      expect(status).toBe(401);
      expect(JSON.parse(body)).toEqual({ error: 'unauthorized' });
    });

    it('establishes SSE connection with valid Bearer token', async () => {
      const res = await sseConnect(`${baseUrl}/mcp`, {
        Authorization: `Bearer ${CURRENT_TOKEN}`,
      });
      expect(res.statusCode).toBe(200);
      res.destroy();
    });

    it('returns text/event-stream content type', async () => {
      const res = await sseConnect(`${baseUrl}/mcp`, {
        Authorization: `Bearer ${CURRENT_TOKEN}`,
      });
      expect(res.headers['content-type']).toBe('text/event-stream');
      res.destroy();
    });

    it('sends endpoint event with sessionId', async () => {
      const res = await sseConnect(`${baseUrl}/mcp`, {
        Authorization: `Bearer ${CURRENT_TOKEN}`,
      });
      const evt = await readSSEEvent(res);
      expect(evt.event).toBe('endpoint');
      expect(evt.data).toContain('/mcp/messages?sessionId=');
      const sessionId = extractSessionId(evt.data);
      expect(sessionId).toBeTruthy();
      res.destroy();
    });
  });

  describe('POST /mcp/messages — message endpoint', () => {
    it('returns 401 for missing Bearer token', async () => {
      const { status, body } = await httpPost(`${baseUrl}/mcp/messages`, {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {},
      });
      expect(status).toBe(401);
      expect(JSON.parse(body)).toEqual({ error: 'unauthorized' });
    });

    it('returns 401 for invalid Bearer token', async () => {
      const { status, body } = await httpPost(`${baseUrl}/mcp/messages`, {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {},
      }, {
        Authorization: 'Bearer wrong-token',
      });
      expect(status).toBe(401);
      expect(JSON.parse(body)).toEqual({ error: 'unauthorized' });
    });

    it('returns 404 for unknown sessionId', async () => {
      const { status, body } = await httpPost(
        `${baseUrl}/mcp/messages?sessionId=nonexistent`,
        { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} },
        { Authorization: `Bearer ${CURRENT_TOKEN}` },
      );
      expect(status).toBe(404);
      expect(JSON.parse(body)).toEqual({ error: 'session not found' });
    });

    it('processes MCP initialize request with valid token', async () => {
      const res = await sseConnect(`${baseUrl}/mcp`, {
        Authorization: `Bearer ${CURRENT_TOKEN}`,
      });
      const endpointEvt = await readSSEEvent(res);
      const sessionId = extractSessionId(endpointEvt.data);

      const { status } = await httpPost(
        `${baseUrl}/mcp/messages?sessionId=${sessionId}`,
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
        { Authorization: `Bearer ${CURRENT_TOKEN}` },
      );
      expect(status).toBe(202);

      const msgEvt = await readSSEEvent(res);
      expect(msgEvt.event).toBe('message');
      const msg = JSON.parse(msgEvt.data);
      expect(msg.id).toBe(1);
      expect(msg.result).toBeDefined();
      expect(msg.result.serverInfo.name).toBe('LiveMDX');

      res.destroy();
    });
  });

  describe('SSE keepalive', () => {
    it('sends keepalive comment after idle period', async () => {
      const res = await sseConnect(`${baseUrl}/mcp`, {
        Authorization: `Bearer ${CURRENT_TOKEN}`,
      });

      await readSSEEvent(res);

      const raw = await new Promise<string>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('keepalive timeout')), 2000);
        let data = '';
        const onData = (chunk: Buffer) => {
          data += chunk.toString();
          if (data.includes(': keepalive')) {
            clearTimeout(timer);
            res.off('data', onData);
            resolve(data);
          }
        };
        res.on('data', onData);
      });

      expect(raw).toContain(': keepalive');
      res.destroy();
    });
  });

  describe('Compilation logic consistency with stdio mode', () => {
    it('uses same live_mdx tool handler — tool call returns protocol §3.2 format', async () => {
      const res = await sseConnect(`${baseUrl}/mcp`, {
        Authorization: `Bearer ${CURRENT_TOKEN}`,
      });
      const endpointEvt = await readSSEEvent(res);
      const sessionId = extractSessionId(endpointEvt.data);
      const msgUrl = `${baseUrl}/mcp/messages?sessionId=${sessionId}`;
      const authHeader = { Authorization: `Bearer ${CURRENT_TOKEN}` };

      await httpPost(msgUrl, {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2024-11-05',
          capabilities: {},
          clientInfo: { name: 'test-client', version: '1.0.0' },
        },
      }, authHeader);

      await readSSEEvent(res);

      await httpPost(msgUrl, {
        jsonrpc: '2.0',
        method: 'notifications/initialized',
      }, authHeader);

      await new Promise((r) => setTimeout(r, 50));

      await httpPost(msgUrl, {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: {
          name: 'live_mdx',
          arguments: {
            channel: 'http-transport-test',
            cwd: '/test/project',
            mdx: '# Hello',
          },
        },
      }, authHeader);

      const toolEvt = await readSSEEvent(res, 10000);
      expect(toolEvt.event).toBe('message');
      const toolMsg = JSON.parse(toolEvt.data);
      expect(toolMsg.id).toBe(2);
      expect(toolMsg.result).toBeDefined();
      expect(toolMsg.result.content).toBeDefined();
      expect(toolMsg.result.content[0].type).toBe('text');

      const parsed = JSON.parse(toolMsg.result.content[0].text);
      expect(parsed).toHaveProperty('status');
      expect(parsed).toHaveProperty('compilationId');
      expect(['success', 'error']).toContain(parsed.status);

      res.destroy();
    });
  });
});
