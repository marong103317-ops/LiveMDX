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

const STATE_DIR = path.join(os.tmpdir(), `livemdx-e2e-zero-config-${Date.now()}`);
const COMPONENTS_DIR = path.resolve(__dirname, '../../components');

describe('SubTask 8.2 — Zero-config preview flow', () => {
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

  it('compiles MDX with process.cwd() as default cwd via HTTP/SSE', async () => {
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
        clientInfo: { name: 'zero-config-client', version: '1.0.0' },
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
          channel: 'zero-config-test',
          cwd: process.cwd(),
          mdx: '# Zero Config Preview',
        },
      },
    }, authHeader);

    const toolEvt = await readSSEEvent(res, 10000);
    const toolMsg = JSON.parse(toolEvt.data);
    const parsed = JSON.parse(toolMsg.result.content[0].text);
    expect(parsed.status).toBe('success');
    expect(parsed.compilationId).toBeTruthy();
    expect(parsed.viewUrl).toBeTruthy();

    res.destroy();
  });

  it('compiles MDX with @livemdx/components as cwd via HTTP/SSE', async () => {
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
        clientInfo: { name: 'zero-config-client', version: '1.0.0' },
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
          channel: 'zero-config-components',
          cwd: COMPONENTS_DIR,
          mdx: `import _ from 'lodash'

# Components CWD

{_.identity(7)}
`,
        },
      },
    }, authHeader);

    const toolEvt = await readSSEEvent(res, 10000);
    const toolMsg = JSON.parse(toolEvt.data);
    const parsed = JSON.parse(toolMsg.result.content[0].text);
    expect(parsed.status).toBe('success');
    expect(parsed.compilationId).toBeTruthy();
    expect(parsed.viewUrl).toContain('/v/zero-config-components');

    res.destroy();
  });
});
