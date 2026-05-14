// ref: docs/design/architecture.md §4.3, docs/design/test-cases.md VS-01, VS-02
// Node version check, spawn `npx livemdx start`, poll /__health, stop daemon

import { spawn, type ChildProcess } from 'node:child_process';
import { readFile, unlink } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

/**
 * Resolves the LiveMDX state directory.
 * Uses `__LIVEMDX_TEST_DIR` for test isolation; production uses `~/.livemdx`.
 */
function stateDir(): string {
  if (process.env.__LIVEMDX_TEST_DIR) {
    return process.env.__LIVEMDX_TEST_DIR;
  }
  return path.join(os.homedir(), '.livemdx');
}

/**
 * Options for `ensureDaemonRunning`.
 */
export interface EnsureDaemonOptions {
  /** Maximum time in ms to wait for daemon to become healthy (default 30000). */
  healthTimeoutMs?: number;
  /** Interval in ms between health check polls (default 500). */
  pollIntervalMs?: number;
}

/**
 * Result returned when the daemon is confirmed running.
 */
export interface DaemonInfo {
  port: number;
  token: string;
}

/**
 * Checks whether the current Node.js version meets the minimum requirement (>= 18).
 *
 * Parses the major version from `process.version` (e.g. "v20.11.0" -> 20).
 *
 * @returns `null` if Node >= 18, or an error message string if Node < 18.
 */
export function checkNodeVersion(): string | null {
  const match = process.version.match(/^v(\d+)\./);
  if (!match) {
    return 'LiveMDX requires Node.js 18 or later. Please upgrade your Node.js installation.';
  }
  const major = parseInt(match[1], 10);
  if (major < 18) {
    return `LiveMDX requires Node.js 18 or later (current: ${process.version}). Please upgrade your Node.js installation.`;
  }
  return null;
}

// ──────────────────────────────────────────────
// Internal: state file helpers
// ──────────────────────────────────────────────

/**
 * Reads the port from the state file.
 * Returns the port number, or null if the file does not exist or is unparseable.
 */
async function readPort(): Promise<number | null> {
  try {
    const raw = await readFile(path.join(stateDir(), 'port'), 'utf-8');
    const port = parseInt(raw.trim(), 10);
    if (isNaN(port) || port < 1 || port > 65535) return null;
    return port;
  } catch {
    return null;
  }
}

/**
 * Reads the token from the state file.
 * Returns the token string, or null if the file does not exist.
 */
async function readToken(): Promise<string | null> {
  try {
    const raw = await readFile(path.join(stateDir(), 'token'), 'utf-8');
    return raw.trim();
  } catch {
    return null;
  }
}

// ──────────────────────────────────────────────
// Internal: health check
// ──────────────────────────────────────────────

/**
 * Performs a single health check against the daemon.
 *
 * @param port - The port the daemon is expected to be listening on.
 * @param timeoutMs - Abort the request after this many milliseconds.
 * @returns `true` if the daemon responds with HTTP 200, `false` otherwise.
 */
async function checkHealth(port: number, timeoutMs: number): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`http://127.0.0.1:${port}/__health`, {
      signal: controller.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Polls the /__health endpoint until the daemon responds with 200.
 *
 * @param port - The port to poll.
 * @param pollIntervalMs - Time between polls in ms.
 * @param deadline - Absolute timestamp in ms after which to give up.
 * @throws If the deadline is reached before the daemon becomes healthy.
 */
async function pollHealth(port: number, pollIntervalMs: number, deadline: number): Promise<void> {
  while (Date.now() < deadline) {
    const healthy = await checkHealth(port, Math.min(5000, deadline - Date.now()));
    if (healthy) return;
    await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
  }
  throw new Error('Daemon health check timed out — the daemon did not become healthy within the allotted time.');
}

// ──────────────────────────────────────────────
// Internal: daemon lifecycle
// ──────────────────────────────────────────────

/** Track the spawned daemon process so we can kill it later. */
let daemonProcess: ChildProcess | null = null;

/**
 * Spawns the daemon via `npx livemdx start` as a detached background process.
 *
 * Max 3 retries on spawn failure.
 *
 * @throws If spawn fails after all retries.
 */
function spawnDaemon(): ChildProcess {
  const child = spawn('npx', ['livemdx', 'start'], {
    detached: true,
    stdio: 'ignore',
    // Inherit env so LIVEMDX_DAEMON=1, PATH, etc. propagate
  });
  child.unref(); // Allow the parent to exit independently
  return child;
}

/**
 * Attempts to spawn the daemon with retries.
 *
 * @param maxRetries - Maximum number of spawn attempts (default 3).
 * @returns The spawned child process.
 * @throws If all spawn attempts fail.
 */
function spawnDaemonWithRetries(maxRetries = 3): ChildProcess {
  let lastError: Error | undefined;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const child = spawnDaemon();
      daemonProcess = child;
      return child;
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      // Brief pause before retry
      if (attempt < maxRetries) {
        // Synchronous pause is acceptable here since spawn is fast
        const start = Date.now();
        while (Date.now() - start < 200) { /* spin */ }
      }
    }
  }
  throw new Error(`Failed to start LiveMDX daemon after ${maxRetries} attempts: ${lastError?.message}`);
}

// ──────────────────────────────────────────────
// Public API
// ──────────────────────────────────────────────

/**
 * Ensures the LiveMDX daemon is running and healthy.
 *
 * Reads the port and token from `~/.livemdx/` state files, then performs
 * a health check against `GET /__health`. If the daemon is not healthy or
 * state files are missing, it spawns `npx livemdx start` as a detached
 * background process and polls until healthy.
 *
 * After spawning, it waits up to `healthTimeoutMs` for the daemon to write
 * state files and become responsive. The default 30s timeout accounts for
 * npm install time on first run.
 *
 * @param opts - Optional timeout and polling configuration.
 * @returns Resolves with `{ port, token }` when daemon is confirmed healthy.
 * @throws If the daemon fails to become healthy within the timeout window.
 */
export async function ensureDaemonRunning(opts: EnsureDaemonOptions = {}): Promise<DaemonInfo> {
  const healthTimeoutMs = opts.healthTimeoutMs ?? 30_000;
  const pollIntervalMs = opts.pollIntervalMs ?? 500;

  // Step 1: Check if daemon is already running via state files + health check
  const port = await readPort();
  const token = await readToken();

  if (port !== null) {
    const healthy = await checkHealth(port, 2000);
    if (healthy && token !== null) {
      return { port, token };
    }
  }

  // Step 2: Daemon not healthy — spawn and wait
  spawnDaemonWithRetries(3);

  // Step 3: Wait for port file to appear (daemon writes it on startup)
  const deadline = Date.now() + healthTimeoutMs;
  let resolvedPort = port;
  while (resolvedPort === null && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, pollIntervalMs));
    resolvedPort = await readPort();
  }

  if (resolvedPort === null) {
    throw new Error('Daemon did not write port file within the allotted time.');
  }

  // Step 4: Poll health until daemon is responsive
  await pollHealth(resolvedPort, pollIntervalMs, deadline);

  // Step 5: Try reading token again (daemon may have written it by now)
  const resolvedToken = (await readToken()) ?? '';

  return { port: resolvedPort, token: resolvedToken };
}

/**
 * Stops a running LiveMDX daemon process.
 *
 * Reads the PID from `~/.livemdx/lock`, sends SIGTERM, and cleans up
 * the lock file. Handles stale lock files gracefully (ESRCH).
 *
 * Does not throw if no daemon is running or the lock file is missing.
 */
export async function stopDaemon(): Promise<void> {
  // Kill the tracked child process if we spawned it
  if (daemonProcess && daemonProcess.pid) {
    try {
      process.kill(daemonProcess.pid, 'SIGTERM');
    } catch {
      // Process may already be gone
    }
    daemonProcess = null;
  }

  // Also try to kill via the lock file (for daemons started by other sessions)
  try {
    const lockPath = path.join(stateDir(), 'lock');
    const raw = await readFile(lockPath, 'utf-8');
    const pid = parseInt(raw.trim(), 10);
    if (!isNaN(pid) && pid > 1) {
      try {
        process.kill(pid, 'SIGTERM');
      } catch {
        // ESRCH: process already dead — that's fine
      }
    }
  } catch {
    // No lock file — nothing to stop
  }

  // Clean up state files
  const dir = stateDir();
  for (const file of ['lock']) {
    try {
      await unlink(path.join(dir, file));
    } catch {
      // File may not exist
    }
  }
}