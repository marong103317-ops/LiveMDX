import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { startDaemon, stopDaemon } from '../src/daemon.js';
import { compile, resetCache } from '../src/compiler/dispatcher.js';
import { CURRENT_TOKEN } from '../src/gateway/security.js';
import path from 'path';
import os from 'os';
import fs from 'fs/promises';
import { fileURLToPath } from 'url';
import type { FastifyInstance } from 'fastify';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const STATE_DIR = path.join(os.tmpdir(), `livemdx-e2e-components-${Date.now()}`);
const COMPONENTS_DIR = path.resolve(__dirname, '../../components');

describe('SubTask 3.4 — compile with @livemdx/components as cwd', () => {
  let daemon: FastifyInstance;

  beforeAll(async () => {
    process.env.__LIVEMDX_TEST_DIR = STATE_DIR;
    daemon = await startDaemon();
  });

  afterAll(async () => {
    await stopDaemon(daemon);
    delete process.env.__LIVEMDX_TEST_DIR;
    await fs.rm(STATE_DIR, { recursive: true, force: true });
  });

  beforeEach(() => {
    resetCache();
  });

  it('compiles MDX that imports lodash from @livemdx/components node_modules', async () => {
    const mdx = `import _ from 'lodash'

# Lodash Test

{_.identity(42)}
`;

    const result = await compile({
      channel: 'components-cwd-test',
      cwd: COMPONENTS_DIR,
      mdx,
    });

    expect(result.error).toBeUndefined();
    expect(result.compilationId).toBeTruthy();
    expect(result.viewUrl).toContain('http://127.0.0.1');
    expect(result.viewUrl).toContain('/v/components-cwd-test');
  });

  it('compiles simple MDX without imports using @livemdx/components cwd', async () => {
    const result = await compile({
      channel: 'components-cwd-simple',
      cwd: COMPONENTS_DIR,
      mdx: '# Hello from components cwd',
    });

    expect(result.error).toBeUndefined();
    expect(result.compilationId).toBeTruthy();
    expect(result.viewUrl).toBeTruthy();
  });
});
