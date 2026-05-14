import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { startDaemon, stopDaemon } from '../src/daemon.js';
import { compile, resetCache } from '../src/compiler/dispatcher.js';
import { discoverConfig } from '../src/config/discover.js';
import { CURRENT_TOKEN } from '../src/gateway/security.js';
import path from 'path';
import os from 'os';
import fs from 'fs/promises';
import { fileURLToPath } from 'url';
import type { FastifyInstance } from 'fastify';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const STATE_DIR = path.join(os.tmpdir(), `livemdx-e2e-discover-${Date.now()}`);
const TMP_DIR = path.join(os.tmpdir(), `livemdx-discover-e2e-${Date.now()}`);
const COMPONENTS_DIR = path.resolve(__dirname, '../../components');

describe('SubTask 4.3 — discoverConfig integration with MCP', () => {
  let daemon: FastifyInstance;

  beforeAll(async () => {
    process.env.__LIVEMDX_TEST_DIR = STATE_DIR;
    daemon = await startDaemon();

    await fs.mkdir(TMP_DIR, { recursive: true });
  });

  afterAll(async () => {
    await stopDaemon(daemon);
    delete process.env.__LIVEMDX_TEST_DIR;
    await fs.rm(STATE_DIR, { recursive: true, force: true });
    await fs.rm(TMP_DIR, { recursive: true, force: true });
  });

  beforeEach(() => {
    resetCache();
  });

  it('discoverConfig reads workspace path from package.json livemdx field', async () => {
    await fs.writeFile(
      path.join(TMP_DIR, 'package.json'),
      JSON.stringify({ livemdx: { workspace: COMPONENTS_DIR } }),
    );

    const config = discoverConfig(TMP_DIR);

    expect(config).not.toBeNull();
    expect(config!.workspace).toBe(COMPONENTS_DIR);
    expect(config!.workspaceValid).toBe(true);
  });

  it('workspace path from discoverConfig can be used as cwd for compilation', async () => {
    await fs.writeFile(
      path.join(TMP_DIR, 'package.json'),
      JSON.stringify({ livemdx: { workspace: COMPONENTS_DIR } }),
    );

    const config = discoverConfig(TMP_DIR);
    expect(config).not.toBeNull();

    const cwd = config!.workspace!;
    const result = await compile({
      channel: 'discover-config-test',
      cwd,
      mdx: '# Discovered Workspace',
    });

    expect(result.error).toBeUndefined();
    expect(result.compilationId).toBeTruthy();
    expect(result.viewUrl).toBeTruthy();
  });

  it('discoverConfig with lodash import via discovered workspace', async () => {
    await fs.writeFile(
      path.join(TMP_DIR, 'package.json'),
      JSON.stringify({ livemdx: { workspace: COMPONENTS_DIR } }),
    );

    const config = discoverConfig(TMP_DIR);
    const cwd = config!.workspace!;

    const result = await compile({
      channel: 'discover-lodash-test',
      cwd,
      mdx: `import _ from 'lodash'

# Discover Config

{_.identity(99)}
`,
    });

    expect(result.error).toBeUndefined();
    expect(result.compilationId).toBeTruthy();
    expect(result.viewUrl).toBeTruthy();
  });

  it('discoverConfig returns null when livemdx field is absent', async () => {
    await fs.writeFile(
      path.join(TMP_DIR, 'package.json'),
      JSON.stringify({ name: 'no-livemdx-project' }),
    );

    const config = discoverConfig(TMP_DIR);
    expect(config).toBeNull();
  });
});
