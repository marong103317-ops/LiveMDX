// ref: docs/design/test-cases.md OPS-01, OPS-02
// TDD: Phase 4 Task 1 — CLI command handler unit tests

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import os from 'os';
import path from 'path';
import fs from 'fs/promises';

// ──────────────────────────────────────────────
// State directory for tests
// ──────────────────────────────────────────────

const STATE_DIR = path.join(os.tmpdir(), `livemdx-cli-index-test-${Date.now()}`);

// ──────────────────────────────────────────────
// Test helpers
// ──────────────────────────────────────────────

async function cleanState() {
  await fs.rm(STATE_DIR, { recursive: true, force: true });
  delete process.env.__LIVEMDX_TEST_DIR;
  vi.unstubAllGlobals();
  vi.resetModules();
}

/**
 * Import the CLI's command handler functions fresh.
 * We import start.ts functions pre-mocked so index.ts uses our mocks.
 */
async function freshIndexModule(mocks?: {
  checkNodeVersion?: () => string | null;
  startDaemonBackground?: () => Promise<number>;
  stopDaemonBackground?: () => Promise<void>;
  getDaemonStatus?: () => Promise<{
    running: boolean;
    port: number | null;
    pid: number | null;
    version: string | null;
    token: string | null;
  }>;
}) {
  process.env.__LIVEMDX_TEST_DIR = STATE_DIR;

  // Mock the start module functions
  vi.doMock('./start.js', () => ({
    checkNodeVersion: mocks?.checkNodeVersion ?? vi.fn().mockReturnValue(null),
    startDaemonBackground:
      mocks?.startDaemonBackground ?? vi.fn().mockResolvedValue(4737),
    stopDaemonBackground:
      mocks?.stopDaemonBackground ?? vi.fn().mockResolvedValue(undefined),
    getDaemonStatus:
      mocks?.getDaemonStatus ??
      vi.fn().mockResolvedValue({
        running: true,
        port: 4737,
        pid: 12345,
        version: '0.0.0',
        token: 'abc-token',
      }),
  }));

  const mod = await import('./index.js');
  return mod;
}

// ──────────────────────────────────────────────
// OPS-01: CLI `start` command
// ──────────────────────────────────────────────

describe('OPS-01: CLI `start` command', () => {
  beforeEach(async () => { await cleanState(); });
  afterEach(async () => { await cleanState(); });

  it('calls checkNodeVersion and startDaemonBackground on success', async () => {
    const startDaemonBackground = vi.fn().mockResolvedValue(4737);
    const checkNodeVersion = vi.fn().mockReturnValue(null);

    const { handleStart } = await freshIndexModule({
      checkNodeVersion,
      startDaemonBackground,
    });

    await handleStart();

    expect(checkNodeVersion).toHaveBeenCalled();
    expect(startDaemonBackground).toHaveBeenCalled();
  });

  it('prints error and exits when Node version is insufficient', async () => {
    const checkNodeVersion = vi.fn().mockReturnValue('Node.js >= 18 required');
    const startDaemonBackground = vi.fn();

    // Mock process.exit and console.error
    const exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => {
      throw new Error('process.exit called');
    }) as any);
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const { handleStart } = await freshIndexModule({
      checkNodeVersion,
      startDaemonBackground,
    });

    await expect(handleStart()).rejects.toThrow('process.exit called');

    expect(checkNodeVersion).toHaveBeenCalled();
    expect(consoleErrorSpy).toHaveBeenCalledWith('Node.js >= 18 required');
    expect(startDaemonBackground).not.toHaveBeenCalled();

    exitSpy.mockRestore();
    consoleErrorSpy.mockRestore();
  });

  it('prints error message when daemon fails to start', async () => {
    const startDaemonBackground = vi.fn().mockRejectedValue(
      new Error('Daemon health check did not return 200'),
    );

    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => {
      throw new Error('process.exit called');
    }) as any);

    const { handleStart } = await freshIndexModule({ startDaemonBackground });

    await expect(handleStart()).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.stringContaining('Failed to start daemon'),
    );
    expect(exitSpy).toHaveBeenCalledWith(1);

    exitSpy.mockRestore();
    consoleErrorSpy.mockRestore();
  });

  it('prints success message with port on successful start', async () => {
    const startDaemonBackground = vi.fn().mockResolvedValue(9999);
    const consoleLogSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    const { handleStart } = await freshIndexModule({ startDaemonBackground });

    await handleStart();

    expect(consoleLogSpy).toHaveBeenCalledWith(
      expect.stringContaining('9999'),
    );

    consoleLogSpy.mockRestore();
  });
});

// ──────────────────────────────────────────────
// OPS-01: CLI `stop` command
// ──────────────────────────────────────────────

describe('OPS-01: CLI `stop` command', () => {
  beforeEach(async () => { await cleanState(); });
  afterEach(async () => { await cleanState(); });

  it('calls stopDaemonBackground and prints success', async () => {
    const stopDaemonBackground = vi.fn().mockResolvedValue(undefined);
    const consoleLogSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    const { handleStop } = await freshIndexModule({ stopDaemonBackground });

    await handleStop();

    expect(stopDaemonBackground).toHaveBeenCalled();
    expect(consoleLogSpy).toHaveBeenCalledWith(
      expect.stringContaining('stopped'),
    );

    consoleLogSpy.mockRestore();
  });

  it('prints error and exits when stop fails', async () => {
    const stopDaemonBackground = vi.fn().mockRejectedValue(
      new Error('No daemon lock file found'),
    );

    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => {
      throw new Error('process.exit called');
    }) as any);

    const { handleStop } = await freshIndexModule({ stopDaemonBackground });

    await expect(handleStop()).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.stringContaining('Failed to stop daemon'),
    );
    expect(exitSpy).toHaveBeenCalledWith(1);

    exitSpy.mockRestore();
    consoleErrorSpy.mockRestore();
  });
});

// ──────────────────────────────────────────────
// Foreground MCP mode (Task 7)
// ──────────────────────────────────────────────

describe('Foreground MCP mode: runForeground', () => {
  it('calls startDaemon and createMcpServer', async () => {
    const mockDaemon = { close: vi.fn() };
    const mockServer = { connect: vi.fn().mockResolvedValue(undefined), close: vi.fn().mockResolvedValue(undefined) };
    const mockTransport = {};

    const startDaemon = vi.fn().mockResolvedValue(mockDaemon);
    const stopDaemon = vi.fn().mockResolvedValue(undefined);
    const createMcpServer = vi.fn().mockReturnValue(mockServer);
    const MockStdioServerTransport = vi.fn(function (this: unknown) { return mockTransport; });

    const { runForeground } = await import('./index.js');

    const exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => {}) as any);

    await runForeground({
      startDaemon,
      stopDaemon,
      createMcpServer,
      StdioServerTransport: MockStdioServerTransport as any,
    });

    expect(startDaemon).toHaveBeenCalledOnce();
    expect(createMcpServer).toHaveBeenCalledOnce();

    exitSpy.mockRestore();
  });

  it('connects MCP server via StdioServerTransport', async () => {
    const mockDaemon = { close: vi.fn() };
    const mockServer = { connect: vi.fn().mockResolvedValue(undefined), close: vi.fn().mockResolvedValue(undefined) };
    const mockTransport = {};

    const startDaemon = vi.fn().mockResolvedValue(mockDaemon);
    const stopDaemon = vi.fn().mockResolvedValue(undefined);
    const createMcpServer = vi.fn().mockReturnValue(mockServer);
    const MockStdioServerTransport = vi.fn(function (this: unknown) { return mockTransport; });

    const { runForeground } = await import('./index.js');

    const exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => {}) as any);

    await runForeground({
      startDaemon,
      stopDaemon,
      createMcpServer,
      StdioServerTransport: MockStdioServerTransport as any,
    });

    expect(MockStdioServerTransport).toHaveBeenCalledOnce();
    expect(mockServer.connect).toHaveBeenCalledWith(mockTransport);

    exitSpy.mockRestore();
  });

  it('SIGTERM triggers graceful shutdown', async () => {
    const mockDaemon = { close: vi.fn() };
    const mockServer = { connect: vi.fn().mockResolvedValue(undefined), close: vi.fn().mockResolvedValue(undefined) };
    const mockTransport = {};

    const startDaemon = vi.fn().mockResolvedValue(mockDaemon);
    const stopDaemon = vi.fn().mockResolvedValue(undefined);
    const createMcpServer = vi.fn().mockReturnValue(mockServer);
    const MockStdioServerTransport = vi.fn(function (this: unknown) { return mockTransport; });

    const { runForeground } = await import('./index.js');

    const exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => {}) as any);
    const processOnSpy = vi.spyOn(process, 'on');

    await runForeground({
      startDaemon,
      stopDaemon,
      createMcpServer,
      StdioServerTransport: MockStdioServerTransport as any,
    });

    const sigtermHandler = processOnSpy.mock.calls.find(
      (call) => call[0] === 'SIGTERM',
    )?.[1] as (() => Promise<void>) | undefined;

    expect(sigtermHandler).toBeDefined();

    await sigtermHandler!();

    expect(mockServer.close).toHaveBeenCalledOnce();
    expect(stopDaemon).toHaveBeenCalledWith(mockDaemon);
    expect(exitSpy).toHaveBeenCalledWith(0);

    exitSpy.mockRestore();
    processOnSpy.mockRestore();
  });

  it('SIGINT triggers graceful shutdown', async () => {
    const mockDaemon = { close: vi.fn() };
    const mockServer = { connect: vi.fn().mockResolvedValue(undefined), close: vi.fn().mockResolvedValue(undefined) };
    const mockTransport = {};

    const startDaemon = vi.fn().mockResolvedValue(mockDaemon);
    const stopDaemon = vi.fn().mockResolvedValue(undefined);
    const createMcpServer = vi.fn().mockReturnValue(mockServer);
    const MockStdioServerTransport = vi.fn(function (this: unknown) { return mockTransport; });

    const { runForeground } = await import('./index.js');

    const exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => {}) as any);
    const processOnSpy = vi.spyOn(process, 'on');

    await runForeground({
      startDaemon,
      stopDaemon,
      createMcpServer,
      StdioServerTransport: MockStdioServerTransport as any,
    });

    const sigintHandler = processOnSpy.mock.calls.find(
      (call) => call[0] === 'SIGINT',
    )?.[1] as (() => Promise<void>) | undefined;

    expect(sigintHandler).toBeDefined();

    await sigintHandler!();

    expect(mockServer.close).toHaveBeenCalledOnce();
    expect(stopDaemon).toHaveBeenCalledWith(mockDaemon);
    expect(exitSpy).toHaveBeenCalledWith(0);

    exitSpy.mockRestore();
    processOnSpy.mockRestore();
  });
});

// ──────────────────────────────────────────────
// OPS-01: CLI `status` command
// ──────────────────────────────────────────────

describe('OPS-01: CLI `status` command', () => {
  beforeEach(async () => { await cleanState(); });
  afterEach(async () => { await cleanState(); });

  it('prints running status with port and pid', async () => {
    const getDaemonStatus = vi.fn().mockResolvedValue({
      running: true,
      port: 9999,
      pid: 12345,
      version: '0.0.0',
      token: 'abc-token',
    });
    const consoleLogSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    const { handleStatus } = await freshIndexModule({ getDaemonStatus });

    await handleStatus();

    expect(getDaemonStatus).toHaveBeenCalled();
    expect(consoleLogSpy).toHaveBeenCalledWith(
      expect.stringContaining('running'),
    );
    expect(consoleLogSpy).toHaveBeenCalledWith(
      expect.stringContaining('9999'),
    );
    expect(consoleLogSpy).toHaveBeenCalledWith(
      expect.stringContaining('12345'),
    );

    consoleLogSpy.mockRestore();
  });

  it('prints not running when daemon is stopped', async () => {
    const getDaemonStatus = vi.fn().mockResolvedValue({
      running: false,
      port: null,
      pid: null,
      version: null,
      token: null,
    });
    const consoleLogSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    const { handleStatus } = await freshIndexModule({ getDaemonStatus });

    await handleStatus();

    expect(getDaemonStatus).toHaveBeenCalled();
    expect(consoleLogSpy).toHaveBeenCalledWith(
      expect.stringContaining('not running'),
    );

    consoleLogSpy.mockRestore();
  });
});