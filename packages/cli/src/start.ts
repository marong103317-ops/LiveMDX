// ref: docs/design/decisions.md DC-1, DC-3
// CLI daemon lifecycle management functions.
//
// Responsibilities:
//   - checkNodeVersion: verify Node.js >= 18 before spawning
//   - startDaemonBackground: spawn detached child process with LIVEMDX_DAEMON=1
//     and poll /__health until ready
//   - stopDaemonBackground: read lock file, kill PID, clean up state files
//   - getDaemonStatus: read state files and report daemon status

import { spawn } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs/promises';
import os from 'node:os';

// ──────────────────────────────────────────────
// State file paths
// ──────────────────────────────────────────────

/** Names of all state files managed by the daemon. */
const STATE_FILES = ['lock', 'port', 'token', 'daemon_version'] as const;

/**
 * Resolve the state directory.
 * Uses __LIVEMDX_TEST_DIR env var if set (for tests), otherwise ~/.livemdx.
 */
function getStateDir(): string {
  return process.env.__LIVEMDX_TEST_DIR || path.join(os.homedir(), '.livemdx');
}

// ──────────────────────────────────────────────
// File read helpers
// ──────────────────────────────────────────────

/**
 * Read the daemon PID from the lock file.
 * @returns The PID as a number, or null if the file doesn't exist or is unreadable.
 */
async function readLock(): Promise<number | null> {
  try {
    const content = await fs.readFile(path.join(getStateDir(), 'lock'), 'utf-8');
    const pid = parseInt(content.trim(), 10);
    return isNaN(pid) ? null : pid;
  } catch {
    return null;
  }
}

/**
 * Read the daemon port from the port file.
 * @returns The port number, or null.
 */
async function readPort(): Promise<number | null> {
  try {
    const content = await fs.readFile(path.join(getStateDir(), 'port'), 'utf-8');
    const port = parseInt(content.trim(), 10);
    return isNaN(port) ? null : port;
  } catch {
    return null;
  }
}

/**
 * Read the auth token from the token file.
 * @returns The token string, or null.
 */
async function readToken(): Promise<string | null> {
  try {
    return (await fs.readFile(path.join(getStateDir(), 'token'), 'utf-8')).trim();
  } catch {
    return null;
  }
}

/**
 * Read the daemon version from the daemon_version file.
 * @returns The version string, or null.
 */
async function readVersion(): Promise<string | null> {
  try {
    return (await fs.readFile(path.join(getStateDir(), 'daemon_version'), 'utf-8')).trim();
  } catch {
    return null;
  }
}

// ──────────────────────────────────────────────
// Process liveness check
// ──────────────────────────────────────────────

/**
 * Check if a process with the given PID is alive.
 * Uses process.kill(pid, 0) which sends no signal but performs error-checking.
 *
 * @param pid - The process ID to check.
 * @returns true if the process exists, false otherwise.
 */
function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

// ──────────────────────────────────────────────
// State file cleanup
// ──────────────────────────────────────────────

/**
 * Remove all state files (lock, port, token, daemon_version) from the state directory.
 * Failures are silently ignored since the files may not exist.
 */
async function cleanupStateFiles(): Promise<void> {
  const dir = getStateDir();
  await Promise.all(
    STATE_FILES.map((name) => fs.unlink(path.join(dir, name)).catch(() => {})),
  );
}

// ──────────────────────────────────────────────
// HTTP health check helper
// ──────────────────────────────────────────────

/**
 * Perform an HTTP GET request to the given URL and return the status code.
 * Uses global fetch (Node 18+).
 *
 * @param url - The URL to fetch.
 * @returns The HTTP status code.
 */
async function fetchStatus(url: string): Promise<number> {
  const res = await fetch(url);
  return res.status;
}

// ──────────────────────────────────────────────
// Public API
// ──────────────────────────────────────────────

/**
 * Structured daemon status returned by getDaemonStatus.
 */
export interface DaemonStatus {
  running: boolean;
  port: number | null;
  pid: number | null;
  version: string | null;
  token: string | null;
}

/**
 * Check that the current Node.js version is >= 18.
 *
 * @returns null if compatible, or an error message string if incompatible.
 */
export function checkNodeVersion(): string | null {
  const major = parseInt(process.versions.node.split('.')[0], 10);
  if (major < 18) {
    return `LiveMDX requires Node.js >= 18 (current: ${process.versions.node})`;
  }
  return null;
}

/**
 * Start the LiveMDX daemon in background.
 *
 * 1. Checks Node version
 * 2. Reads the lock file to detect an already-running daemon
 * 3. Cleans up zombie lock files (stale PID)
 * 4. Spawns a detached child process with LIVEMDX_DAEMON=1
 * 5. Polls for the port file to appear, then polls /__health until 200
 *
 * @param port - Optional explicit port to bind to (passed via LIVEMDX_DAEMON_PORT).
 * @returns A Promise that resolves with the port number the daemon is listening on.
 * @throws If Node < 18, daemon is already running, or daemon fails to start within timeout.
 */
export async function startDaemonBackground(port?: number): Promise<number> {
  // ── 0. Version check ──
  const versionErr = checkNodeVersion();
  if (versionErr) {
    throw new Error(versionErr);
  }

  // ── 1. Check for existing daemon ──
  const existingPid = await readLock();
  if (existingPid !== null) {
    if (isProcessAlive(existingPid)) {
      const existingPort = await readPort();
      if (existingPort !== null) {
        throw new Error(
          `Daemon already running on port ${existingPort} (PID: ${existingPid}). ` +
          `Use 'livemdx stop' first or 'livemdx status' to check.`,
        );
      }
      throw new Error(
        `Daemon already running (PID: ${existingPid}). ` +
        `Use 'livemdx stop' first or 'livemdx status' to check.`,
      );
    }
    // Stale lock — clean up before starting fresh
    await fs.unlink(path.join(getStateDir(), 'lock')).catch(() => {});
  }

  // ── 2. Spawn detached child process ──
  const env: Record<string, string> = { ...process.env as Record<string, string>, LIVEMDX_DAEMON: '1' };
  if (port !== undefined && port > 0) {
    env.LIVEMDX_DAEMON_PORT = String(port);
  }
  const child = spawn(process.execPath, [process.argv[1]], {
    detached: true,
    stdio: 'ignore',
    env,
  });
  child.unref();

  // ── 3. Poll for port file to appear ──
  const stateDir = getStateDir();
  const portPath = path.join(stateDir, 'port');
  const maxWaitMs = 15_000;
  const pollIntervalMs = 200;

  let foundPort: number | null = null;
  const portStart = Date.now();

  while (Date.now() - portStart < maxWaitMs) {
    try {
      const content = await fs.readFile(portPath, 'utf-8');
      const parsed = parseInt(content.trim(), 10);
      if (!isNaN(parsed) && parsed > 0) {
        foundPort = parsed;
        break;
      }
    } catch {
      // Port file not yet written — daemon is still starting
    }
    await new Promise((r) => setTimeout(r, pollIntervalMs));
  }

  if (foundPort === null) {
    throw new Error(
      'Daemon did not write port file within 15 seconds. ' +
      'Check if the daemon process started successfully.',
    );
  }

  // ── 4. Poll /__health until 200 ──
  const healthUrl = `http://127.0.0.1:${foundPort}/__health`;
  const healthStart = Date.now();

  while (Date.now() - healthStart < maxWaitMs) {
    try {
      const status = await fetchStatus(healthUrl);
      if (status === 200) return foundPort;
    } catch {
      // ECONNREFUSED or similar — daemon HTTP server not ready yet
    }
    await new Promise((r) => setTimeout(r, pollIntervalMs));
  }

  throw new Error(
    'Daemon health check did not return 200 within 15 seconds. ' +
    'The daemon may have crashed during startup.',
  );
}

/**
 * Stop the running LiveMDX daemon.
 *
 * 1. Reads the PID from the lock file
 * 2. Sends SIGTERM to the daemon process
 * 3. Waits for process exit (with SIGKILL fallback after 5 seconds)
 * 4. Cleans up all state files
 *
 * @throws If no lock file exists, or the locked PID is not alive (stale).
 */
export async function stopDaemonBackground(): Promise<void> {
  const pid = await readLock();
  if (pid === null) {
    throw new Error('No daemon lock file found. Is the daemon running?');
  }

  if (!isProcessAlive(pid)) {
    // Stale lock — clean up and inform user
    await cleanupStateFiles();
    throw new Error(
      `Daemon PID ${pid} is not alive. Stale state files have been cleaned up.`,
    );
  }

  // ── Kill the daemon process ──
  try {
    process.kill(pid, 'SIGTERM');
  } catch {
    // Process might have died between our check and the kill — clean up
    await cleanupStateFiles();
    return;
  }

  // ── Wait for graceful shutdown (up to 5 seconds) ──
  const start = Date.now();
  while (Date.now() - start < 5_000) {
    if (!isProcessAlive(pid)) break;
    await new Promise((r) => setTimeout(r, 100));
  }

  // ── Force kill if still alive after timeout ──
  if (isProcessAlive(pid)) {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // Already dead
    }
    // Brief wait for OS to reap the process
    await new Promise((r) => setTimeout(r, 200));
  }

  // ── Clean up state files ──
  await cleanupStateFiles();
}

/**
 * Get the current status of the LiveMDX daemon.
 *
 * Reads the lock, port, token, and daemon_version state files.
 * Checks whether the PID in the lock file corresponds to a live process.
 *
 * @returns A DaemonStatus object with running flag and metadata.
 */
export async function getDaemonStatus(): Promise<DaemonStatus> {
  const pid = await readLock();
  if (pid === null) {
    return { running: false, port: null, pid: null, version: null, token: null };
  }

  const alive = isProcessAlive(pid);
  if (!alive) {
    return { running: false, port: null, pid: null, version: null, token: null };
  }

  const [port, token, version] = await Promise.all([
    readPort(),
    readToken(),
    readVersion(),
  ]);

  return { running: true, port, pid, version, token };
}