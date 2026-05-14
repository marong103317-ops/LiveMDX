// ref: docs/design/test-cases.md OPS-01, OPS-02
// TDD: Phase 4 Task 1 — daemon lifecycle unit tests for CLI
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import os from 'os';
import path from 'path';
import fs from 'fs/promises';

// ──────────────────────────────────────────────
// State directory for tests
// ──────────────────────────────────────────────

const STATE_DIR = path.join(os.tmpdir(), `livemdx-cli-start-test-${Date.now()}`);

// ──────────────────────────────────────────────
// Helper: fresh module import with test env
// ──────────────────────────────────────────────

/**
 * Re-import the start module fresh with the test STATE_DIR set,
 * optionally providing mocked `spawn`.
 *
 * When `mocks.spawn` is provided, `node:child_process` is mocked so that
 * start.ts uses the fake spawn. When not provided, start.ts imports the
 * real `node:child_process` — tests that do this must NOT call
 * startDaemonBackground() or must set up the real environment.
 */
async function freshStartModule(mocks?: { spawn?: any }) {
  process.env.__LIVEMDX_TEST_DIR = STATE_DIR;

  if (mocks?.spawn) {
    vi.doMock('node:child_process', () => ({
      spawn: mocks.spawn,
      default: {},
    }));
  }

  const mod = await import('./start.js');
  return mod;
}

async function cleanState() {
  await fs.rm(STATE_DIR, { recursive: true, force: true });
  delete process.env.__LIVEMDX_TEST_DIR;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetModules();
}

// ──────────────────────────────────────────────
// Test fixtures
// ──────────────────────────────────────────────

/** A fake spawn that returns a mock child process with pid. */
function fakeChild(pid = 99999) {
  const onHandlers: Record<string, (...args: any[]) => void> = {};
  const child = {
    on: vi.fn((event: string, handler: (...args: any[]) => void) => {
      onHandlers[event] = handler;
      return child;
    }),
    stdout: { on: vi.fn(() => child.stdout) },
    stderr: { on: vi.fn(() => child.stderr) },
    unref: vi.fn(),
    pid,
  };
  return { child, onHandlers };
}

// ──────────────────────────────────────────────
// Helper: override Node version for test
// ──────────────────────────────────────────────

/**
 * Temporarily change process.versions.node for version check tests.
 * Returns a function to restore the original value.
 *
 * checkNodeVersion() reads process.versions.node (e.g. "20.11.0"),
 * NOT process.version (which is "v20.11.0"). We must override the
 * correct property.
 */
function overrideNodeVersion(version: string): () => void {
  const original = process.versions.node;
  // process.versions is read-only in some Node versions, but writable
  // via Object.defineProperty on the versions object itself.
  Object.defineProperty(process.versions, 'node', {
    value: version,
    configurable: true,
    writable: true,
  });
  return () => {
    Object.defineProperty(process.versions, 'node', {
      value: original,
      configurable: true,
      writable: true,
    });
  };
}

// ──────────────────────────────────────────────
// OPS-01: checkNodeVersion
// ──────────────────────────────────────────────

describe('OPS-01: checkNodeVersion', () => {
  beforeEach(async () => { await cleanState(); });
  afterEach(async () => { await cleanState(); });

  it('returns null when Node >= 18 (current version)', async () => {
    const start = await freshStartModule();
    const result = start.checkNodeVersion();
    expect(result).toBeNull();
  });

  it('returns error message when Node < 18 (v16.20.2)', async () => {
    const restore = overrideNodeVersion('16.20.2');

    const start = await freshStartModule();
    const result = start.checkNodeVersion();

    expect(result).not.toBeNull();
    expect(result).toContain('Node.js >= 18');
    expect(result).toContain('16.20.2');

    restore();
  });

  it('handles edge case: exactly v18.0.0', async () => {
    const restore = overrideNodeVersion('18.0.0');

    const start = await freshStartModule();
    const result = start.checkNodeVersion();

    expect(result).toBeNull();

    restore();
  });

  it('returns null when Node >= 18 (v20.11.0)', async () => {
    const restore = overrideNodeVersion('20.11.0');

    const start = await freshStartModule();
    const result = start.checkNodeVersion();

    expect(result).toBeNull();

    restore();
  });
});

// ──────────────────────────────────────────────
// OPS-01: startDaemonBackground
// ──────────────────────────────────────────────

describe('OPS-01: startDaemonBackground', () => {
  beforeEach(async () => {
    await cleanState();
    await fs.mkdir(STATE_DIR, { recursive: true });
  });
  afterEach(async () => { await cleanState(); });

  it('throws when Node version is < 18', async () => {
    const restore = overrideNodeVersion('16.20.2');

    // Provide a spawn mock so even if the version check somehow doesn't
    // short-circuit, we don't spawn a real process.
    const { child } = fakeChild();
    const spawn = vi.fn().mockReturnValue(child);

    const start = await freshStartModule({ spawn });
    await expect(start.startDaemonBackground()).rejects.toThrow(/Node\.js|>= 18/);

    restore();
  });

  it('throws when daemon is already running (alive pid in lock)', async () => {
    // Write a lock file with the current PID (which IS alive)
    await fs.writeFile(path.join(STATE_DIR, 'lock'), `${process.pid}\n`);
    await fs.writeFile(path.join(STATE_DIR, 'port'), '4737\n');

    // Also provide spawn mock defensively
    const { child } = fakeChild();
    const spawn = vi.fn().mockReturnValue(child);

    const start = await freshStartModule({ spawn });
    await expect(start.startDaemonBackground()).rejects.toThrow(/already running/);
  });

  it('cleans up zombie lock before starting (dead PID)', async () => {
    // Write a lock file with a definitely dead PID
    await fs.writeFile(path.join(STATE_DIR, 'lock'), '999999999\n');

    // Setup: mock spawn and simulate port file writing after spawn
    const spawn = vi.fn().mockReturnValue(fakeChild().child);
    // Simulate daemon writing port file shortly after spawn
    // (use non-async so mockImplementation doesn't return a Promise)
    spawn.mockImplementation(() => {
      setTimeout(async () => {
        await fs.writeFile(path.join(STATE_DIR, 'port'), '4737\n');
        await fs.writeFile(path.join(STATE_DIR, 'token'), 'test-token-abcdef-test-token-abcdef-test');
      }, 10);
      return fakeChild().child;
    });

    // Mock global fetch for health check
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ uptime: 100 }),
    } satisfies Partial<Response>);
    vi.stubGlobal('fetch', fetchMock);

    const start = await freshStartModule({ spawn });

    const port = await start.startDaemonBackground();
    expect(port).toBe(4737);
    expect(spawn).toHaveBeenCalled();
  });

  it('spawns detached child with LIVEMDX_DAEMON=1 env', async () => {
    const spawn = vi.fn().mockReturnValue(fakeChild().child);

    // After spawn, simulate port file being written synchronously
    spawn.mockImplementation(() => {
      setTimeout(async () => {
        await fs.writeFile(path.join(STATE_DIR, 'port'), '9999\n');
        await fs.writeFile(path.join(STATE_DIR, 'token'), 'some-token-xxxxxxxx-some-token-xxxxxxxx');
      }, 10);
      return fakeChild().child;
    });

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ uptime: 50 }),
    } satisfies Partial<Response>);
    vi.stubGlobal('fetch', fetchMock);

    const start = await freshStartModule({ spawn });

    const port = await start.startDaemonBackground();
    expect(port).toBe(9999);

    // Verify spawn was called with the right env var
    expect(spawn).toHaveBeenCalledWith(
      process.execPath,
      [process.argv[1]],
      expect.objectContaining({
        detached: true,
        stdio: 'ignore',
        env: expect.objectContaining({ LIVEMDX_DAEMON: '1' }),
      }),
    );
  });

  it('throws after timeout when port file never appears', { timeout: 25_000 }, async () => {
    const { child } = fakeChild();
    const spawn = vi.fn().mockReturnValue(child);

    // Never write port file — so polling will timeout after ~15s
    const start = await freshStartModule({ spawn });

    // The function polls for port file for 15s, then throws.
    // We check that it throws with the expected timeout message.
    await expect(start.startDaemonBackground()).rejects.toThrow(/did not write port file|health check did not return/);
  });

  it('throws after health check never returns 200', { timeout: 25_000 }, async () => {
    // Write port file immediately — daemon "wrote" it
    await fs.writeFile(path.join(STATE_DIR, 'port'), '4737\n');

    const { child } = fakeChild();
    const spawn = vi.fn().mockReturnValue(child);

    // Fetch always fails (ECONNREFUSED)
    const fetchMock = vi.fn().mockRejectedValue(new Error('ECONNREFUSED'));
    vi.stubGlobal('fetch', fetchMock);

    const start = await freshStartModule({ spawn });

    await expect(start.startDaemonBackground()).rejects.toThrow(/health/);
  });
});

// ──────────────────────────────────────────────
// OPS-02: stopDaemonBackground
// ──────────────────────────────────────────────

describe('OPS-02: stopDaemonBackground', () => {
  beforeEach(async () => {
    await cleanState();
    await fs.mkdir(STATE_DIR, { recursive: true });
  });
  afterEach(async () => { await cleanState(); });

  it('throws when no lock file exists', async () => {
    const start = await freshStartModule();
    await expect(start.stopDaemonBackground()).rejects.toThrow(/no daemon lock file/i);
  });

  it('cleans up stale lock file when PID is not alive', async () => {
    // Write a lock with a definitely dead PID
    await fs.writeFile(path.join(STATE_DIR, 'lock'), '999999999\n');
    await fs.writeFile(path.join(STATE_DIR, 'port'), '4737\n');
    await fs.writeFile(path.join(STATE_DIR, 'token'), 'some-token\n');

    const start = await freshStartModule();

    // Should detect stale PID and clean up
    await expect(start.stopDaemonBackground()).rejects.toThrow(/not alive/i);

    // Verify state files are cleaned up
    const lockExists = await fs.access(path.join(STATE_DIR, 'lock')).then(() => true).catch(() => false);
    const portExists = await fs.access(path.join(STATE_DIR, 'port')).then(() => true).catch(() => false);
    expect(lockExists).toBe(false);
    expect(portExists).toBe(false);
  });

  it('sends SIGTERM to daemon PID', async () => {
    // Test that stopDaemonBackground sends SIGTERM to the PID in the lock file.
    // We write a lock with the current PID (alive) and stub process.kill
    // to verify it's called with SIGTERM. After SIGTERM, we simulate the
    // process dying so the wait loop exits quickly.
    await fs.writeFile(path.join(STATE_DIR, 'lock'), `${process.pid}\n`);
    await fs.writeFile(path.join(STATE_DIR, 'port'), '7777\n');
    await fs.writeFile(path.join(STATE_DIR, 'token'), 'tok123\n');

    const killCalls: Array<[number, string | number | undefined]> = [];
    let sigtermSent = false;
    const killStub = vi.spyOn(process, 'kill').mockImplementation((pid: number, signal?: string | number) => {
      killCalls.push([pid, signal ? String(signal) : undefined]);
      if (signal === 'SIGTERM') {
        sigtermSent = true;
        return true;
      }
      if (signal === 'SIGKILL') {
        return true;
      }
      // signal 0 (liveness check): after SIGTERM, simulate process dead
      if (sigtermSent) {
        throw new Error('ESRCH');
      }
      return true;
    });

    const start = await freshStartModule();
    await expect(start.stopDaemonBackground()).resolves.toBeUndefined();

    // Verify SIGTERM was sent to the correct PID
    const sigtermCall = killCalls.find(([, sig]) => sig === 'SIGTERM');
    expect(sigtermCall).toBeDefined();
    expect(sigtermCall![0]).toBe(process.pid);

    killStub.mockRestore();
  });

  it('handles process not responding to SIGTERM (force kills)', { timeout: 10_000 }, async () => {
    // Test that if the process doesn't die after SIGTERM, SIGKILL is sent.
    // We write a lock with the current PID and stub process.kill to simulate
    // the process staying alive through SIGTERM.
    await fs.writeFile(path.join(STATE_DIR, 'lock'), `${process.pid}\n`);

    // Stub process.kill: signal 0 returns true (process alive),
    // SIGTERM succeeds but process stays "alive" (we fake it via counter)
    let killCount = 0;
    const killStub = vi.spyOn(process, 'kill').mockImplementation((_pid: number, signal?: string | number) => {
      killCount++;
      if (signal === 'SIGTERM') {
        // Process stays "alive" — the next isProcessAlive check will pass
        // because we always return true for signal 0.
        return true;
      }
      if (signal === 'SIGKILL') {
        return true;
      }
      // signal 0: return true (process appears alive)
      return true;
    });

    const start = await freshStartModule();
    await expect(start.stopDaemonBackground()).resolves.toBeUndefined();

    // Verify both SIGTERM and SIGKILL were attempted
    expect(killCount).toBeGreaterThanOrEqual(2);

    killStub.mockRestore();
  });
});

// ──────────────────────────────────────────────
// OPS-01: getDaemonStatus
// ──────────────────────────────────────────────

describe('OPS-01: getDaemonStatus', () => {
  beforeEach(async () => {
    await cleanState();
    await fs.mkdir(STATE_DIR, { recursive: true });
  });
  afterEach(async () => { await cleanState(); });

  it('returns { running: false } when no lock file exists', async () => {
    const start = await freshStartModule();
    const status = await start.getDaemonStatus();
    expect(status).toEqual({
      running: false,
      port: null,
      pid: null,
      version: null,
      token: null,
    });
  });

  it('returns { running: false } when lock PID is dead', async () => {
    await fs.writeFile(path.join(STATE_DIR, 'lock'), '999999999\n');
    await fs.writeFile(path.join(STATE_DIR, 'port'), '4737\n');

    const start = await freshStartModule();
    const status = await start.getDaemonStatus();
    expect(status).toEqual({
      running: false,
      port: null,
      pid: null,
      version: null,
      token: null,
    });
  });

  it('returns { running: true, port, pid, version, token } when daemon is alive', async () => {
    await fs.writeFile(path.join(STATE_DIR, 'lock'), `${process.pid}\n`);
    await fs.writeFile(path.join(STATE_DIR, 'port'), '8888\n');
    await fs.writeFile(path.join(STATE_DIR, 'token'), 'test-token-64-chars-abcdef-test-token-64-chars-abcdef\n');
    await fs.writeFile(path.join(STATE_DIR, 'daemon_version'), '0.0.0\n');

    const start = await freshStartModule();
    const status = await start.getDaemonStatus();

    expect(status.running).toBe(true);
    expect(status.port).toBe(8888);
    expect(status.pid).toBe(process.pid);
    expect(status.version).toBe('0.0.0');
    expect(status.token).toBe('test-token-64-chars-abcdef-test-token-64-chars-abcdef');
  });

  it('handles partial state files gracefully (lock alive, version missing)', async () => {
    await fs.writeFile(path.join(STATE_DIR, 'lock'), `${process.pid}\n`);
    await fs.writeFile(path.join(STATE_DIR, 'port'), '4444\n');

    const start = await freshStartModule();
    const status = await start.getDaemonStatus();

    expect(status.running).toBe(true);
    expect(status.port).toBe(4444);
    expect(status.pid).toBe(process.pid);
    expect(status.version).toBeNull();
    expect(status.token).toBeNull();
  });
});