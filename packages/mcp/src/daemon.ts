import { spawn } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs/promises';
import os from 'node:os';

export interface FetchResponse {
  status: number;
}

export interface SpawnChild {
  unref: () => void;
}

export interface DaemonDeps {
  readStateFile: (name: string) => Promise<string | null>;
  fetch: (url: string) => Promise<FetchResponse>;
  spawn: (command: string, args: string[], options?: Record<string, unknown>) => SpawnChild;
}

function getStateDir(): string {
  return process.env.__LIVEMDX_TEST_DIR || path.join(os.homedir(), '.livemdx');
}

async function defaultReadStateFile(name: string): Promise<string | null> {
  try {
    return await fs.readFile(path.join(getStateDir(), name), 'utf-8');
  } catch {
    return null;
  }
}

const DEFAULT_TIMEOUT_MS = 30_000;
const POLL_INTERVAL_MS = 200;

const defaultDeps: DaemonDeps = {
  readStateFile: defaultReadStateFile,
  fetch: (url: string) => globalThis.fetch(url).then((res) => ({ status: res.status })),
  spawn: (command, args, options) => spawn(command, args, options as Parameters<typeof spawn>[2]),
};

let _deps: DaemonDeps = defaultDeps;

export function setDaemonDeps(deps: Partial<DaemonDeps>): void {
  _deps = { ...defaultDeps, ...deps };
}

export function resetDaemonDeps(): void {
  _deps = defaultDeps;
}

export async function isDaemonRunning(): Promise<boolean> {
  const portStr = await _deps.readStateFile('port');
  if (!portStr) return false;

  const port = parseInt(portStr.trim(), 10);
  if (isNaN(port) || port <= 0) return false;

  try {
    const res = await _deps.fetch(`http://127.0.0.1:${port}/__health`);
    return res.status === 200;
  } catch {
    return false;
  }
}

export async function ensureDaemonRunning(timeoutMs: number = DEFAULT_TIMEOUT_MS): Promise<void> {
  if (await isDaemonRunning()) return;

  _deps.spawn('npx', ['livemdx', 'start'], {
    detached: true,
    stdio: 'ignore',
  }).unref();

  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await isDaemonRunning()) return;
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
  }

  throw new Error(`Daemon did not become healthy within ${timeoutMs}ms (timed out)`);
}
