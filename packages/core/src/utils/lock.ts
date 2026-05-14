// ref: docs/design/decisions.md DC-3
// TODO: DC-3 — PID/port lock file management

import path from 'path';
import fs from 'fs/promises';
import os from 'os';

/**
 * Resolve the state directory lazily.
 * Uses __LIVEMDX_TEST_DIR env var if set (for tests), otherwise ~/.livemdx.
 *
 * This is a function rather than a module-level constant so that tests
 * can set the env var after module load and have it take effect.
 */
function getStateDir(): string {
  return process.env.__LIVEMDX_TEST_DIR || path.join(os.homedir(), '.livemdx');
}

export async function writeLock(pid: number): Promise<void> {
  const dir = getStateDir();
  const tmpFile = path.join(dir, `lock.tmp.${Date.now()}`);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(tmpFile, String(pid));
  await fs.rename(tmpFile, path.join(dir, 'lock'));
}

export async function readLock(): Promise<number | null> {
  try {
    const content = await fs.readFile(path.join(getStateDir(), 'lock'), 'utf-8');
    return parseInt(content.trim(), 10);
  } catch {
    return null;
  }
}

export async function cleanupZombieLock(): Promise<boolean> {
  const pid = await readLock();
  if (pid === null) return false;

  try {
    process.kill(pid, 0);
    // Process exists
    return false;
  } catch {
    // Process does not exist — stale lock
    await fs.unlink(path.join(getStateDir(), 'lock')).catch(() => {});
    return true;
  }
}

export async function writeStateFile(name: string, content: string): Promise<void> {
  const dir = getStateDir();
  const filePath = path.join(dir, name);
  const tmpFile = path.join(dir, `${name}.tmp.${Date.now()}`);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(tmpFile, content);
  await fs.rename(tmpFile, filePath);
}

export async function readStateFile(name: string): Promise<string | null> {
  try {
    return await fs.readFile(path.join(getStateDir(), name), 'utf-8');
  } catch {
    return null;
  }
}
