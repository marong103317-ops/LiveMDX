import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { startDaemon, stopDaemon } from '../src/daemon.js';
import { resetCache } from '../src/compiler/dispatcher.js';
import { CURRENT_TOKEN } from '../src/gateway/security.js';
import { sseConnect, readSSEEvent, httpPost, extractSessionId } from './helpers.js';
import path from 'path';
import os from 'os';
import fs from 'fs/promises';
import { fileURLToPath } from 'url';
import type { FastifyInstance } from 'fastify';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const STATE_DIR = path.join(os.tmpdir(), `livemdx-e2e-http-sse-${Date.now()}`);
const COMPONENTS_DIR = path.resolve(__dirname, '../../components');

describe('SubTask 8.1 — HTTP/SSE full flow', () => {
  let daemon: FastifyInstance;
  let port: number;
  let token: string;
  let baseUrl: string;

  beforeAll(async () => {
    process.env.__LIVEMDX_TEST_DIR = STATE_DIR;
    daemon = await startDaemon();
    const addr = daemon.server.address() as { port: number };
    port = addr.port;
    token = CURRENT_TOKEN;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await stopDaemon(daemon);
    delete process.env.__LIVEMDX_TEST_DIR;
    await fs.rm(STATE_DIR, { recursive: true, force: true });
  });

  beforeEach(() => {
    resetCache();
  });

  it('completes full HTTP/SSE flow: connect, initialize, tools/call', async () => {
    const res = await sseConnect(`${baseUrl}/mcp`, {
      Authorization: `Bearer ${token}`,
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('text/event-stream');

    const endpointEvt = await readSSEEvent(res);
    expect(endpointEvt.event).toBe('endpoint');
    const sessionId = extractSessionId(endpointEvt.data);
    expect(sessionId).toBeTruthy();

    const msgUrl = `${baseUrl}/mcp/messages?sessionId=${sessionId}`;
    const authHeader = { Authorization: `Bearer ${token}` };

    const initStatus = await httpPost(msgUrl, {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2024-11-05',
        capabilities: {},
        clientInfo: { name: 'e2e-test-client', version: '1.0.0' },
      },
    }, authHeader);
    expect(initStatus.status).toBe(202);

    const initEvt = await readSSEEvent(res);
    const initMsg = JSON.parse(initEvt.data);
    expect(initMsg.result.serverInfo.name).toBe('LiveMDX');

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
          channel: 'http-sse-flow-test',
          cwd: COMPONENTS_DIR,
          mdx: '# HTTP/SSE Full Flow Test',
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
    expect(parsed.status).toBe('success');
    expect(parsed.compilationId).toBeTruthy();
    expect(parsed.viewUrl).toBeTruthy();
    expect(parsed.viewUrl).toContain('http://127.0.0.1');
    expect(parsed.viewUrl).toContain('/v/http-sse-flow-test');

    res.destroy();
  });

  it('returns error response for invalid tool params via HTTP/SSE', async () => {
    const res = await sseConnect(`${baseUrl}/mcp`, {
      Authorization: `Bearer ${token}`,
    });
    const endpointEvt = await readSSEEvent(res);
    const sessionId = extractSessionId(endpointEvt.data);

    const msgUrl = `${baseUrl}/mcp/messages?sessionId=${sessionId}`;
    const authHeader = { Authorization: `Bearer ${token}` };

    await httpPost(msgUrl, {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2024-11-05',
        capabilities: {},
        clientInfo: { name: 'e2e-test-client', version: '1.0.0' },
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
          channel: '',
          cwd: '',
          mdx: '',
        },
      },
    }, authHeader);

    const toolEvt = await readSSEEvent(res, 10000);
    const toolMsg = JSON.parse(toolEvt.data);
    const parsed = JSON.parse(toolMsg.result.content[0].text);
    expect(parsed.status).toBe('error');
    expect(toolMsg.result.isError).toBe(true);

    res.destroy();
  });
});
