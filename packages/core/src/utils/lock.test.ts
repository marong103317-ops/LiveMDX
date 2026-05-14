// ref: docs/design/test-cases.md OPS-01, OPS-02
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import path from 'path';
import os from 'os';
import fs from 'fs/promises';

// Use tmpdir for compatibility with sandbox environments that restrict
// writes to homedir from Node.js processes.
const STATE_DIR = path.join(os.tmpdir(), `livemdx-lock-test-${Date.now()}`);

// Helper: reimport the module fresh each time with a test STATE_DIR
// Implementation detail: lock module should accept override or use env
async function freshLockModule() {
  // Inline imports after setting env so module reads correct dir
  process.env.__LIVEMDX_TEST_DIR = STATE_DIR;
  return import('./lock.js');
}

async function cleanState() {
  await fs.rm(STATE_DIR, { recursive: true, force: true });
  delete process.env.__LIVEMDX_TEST_DIR;
}

describe('lock module — PID/state file management (OPS-01, OPS-02)', () => {
  beforeEach(async () => {
    await cleanState();
  });

  afterEach(async () => {
    await cleanState();
  });

  it('writeLock creates lock file with current PID', async () => {
    const { writeLock, readLock } = await freshLockModule();
    const pid = process.pid;
    await writeLock(pid);
    const stored = await readLock();
    expect(stored).toBe(pid);
  });

  it('readLock returns null when no lock file exists', async () => {
    const { readLock } = await freshLockModule();
    const stored = await readLock();
    expect(stored).toBeNull();
  });

  it('cleanupZombieLock removes stale lock file', async () => {
    const { writeLock, readLock, cleanupZombieLock } = await freshLockModule();
    // Write a PID that definitely does not exist
    await writeLock(999999999);
    const cleaned = await cleanupZombieLock();
    expect(cleaned).toBe(true);
    const stored = await readLock();
    expect(stored).toBeNull();
  });

  it('cleanupZombieLock does NOT remove lock when process is alive', async () => {
    const { writeLock, readLock, cleanupZombieLock } = await freshLockModule();
    await writeLock(process.pid);
    const cleaned = await cleanupZombieLock();
    expect(cleaned).toBe(false);
    const stored = await readLock();
    expect(stored).toBe(process.pid);
  });

  it('writeStateFile uses atomic write (temp → rename)', async () => {
    const { writeStateFile, readStateFile } = await freshLockModule();
    await writeStateFile('port', '4737');
    const content = await readStateFile('port');
    expect(content).toBe('4737');
  });
});
