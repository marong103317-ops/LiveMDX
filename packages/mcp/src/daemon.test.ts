import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import os from 'os';
import path from 'path';
import fs from 'fs/promises';

const STATE_DIR = path.join(os.tmpdir(), `livemdx-mcp-daemon-test-${Date.now()}`);

async function cleanState() {
  await fs.rm(STATE_DIR, { recursive: true, force: true });
  delete process.env.__LIVEMDX_TEST_DIR;
  vi.resetModules();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
}

describe('MCP daemon lifecycle', () => {
  beforeEach(async () => {
    await cleanState();
    await fs.mkdir(STATE_DIR, { recursive: true });
  });

  afterEach(async () => {
    await cleanState();
  });

  describe('isDaemonRunning', () => {
    it('returns true when daemon is running (health check returns 200)', async () => {
      await fs.writeFile(path.join(STATE_DIR, 'port'), '4737\n');

      const fetchMock = vi.fn().mockResolvedValue({ status: 200 });
      vi.stubGlobal('fetch', fetchMock);

      process.env.__LIVEMDX_TEST_DIR = STATE_DIR;
      const { isDaemonRunning, setDaemonDeps } = await import('./daemon.js');
      setDaemonDeps({ fetch: fetchMock });

      const result = await isDaemonRunning();
      expect(result).toBe(true);
      expect(fetchMock).toHaveBeenCalledWith('http://127.0.0.1:4737/__health');
    });

    it('returns false when daemon is not running (health check fails)', async () => {
      await fs.writeFile(path.join(STATE_DIR, 'port'), '4737\n');

      const fetchMock = vi.fn().mockRejectedValue(new Error('ECONNREFUSED'));
      vi.stubGlobal('fetch', fetchMock);

      process.env.__LIVEMDX_TEST_DIR = STATE_DIR;
      const { isDaemonRunning, setDaemonDeps } = await import('./daemon.js');
      setDaemonDeps({ fetch: fetchMock });

      const result = await isDaemonRunning();
      expect(result).toBe(false);
    });

    it('returns false when port file does not exist', async () => {
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);

      process.env.__LIVEMDX_TEST_DIR = STATE_DIR;
      const { isDaemonRunning, setDaemonDeps } = await import('./daemon.js');
      setDaemonDeps({ fetch: fetchMock });

      const result = await isDaemonRunning();
      expect(result).toBe(false);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('returns false when health check returns non-200 status', async () => {
      await fs.writeFile(path.join(STATE_DIR, 'port'), '4737\n');

      const fetchMock = vi.fn().mockResolvedValue({ status: 503 });
      vi.stubGlobal('fetch', fetchMock);

      process.env.__LIVEMDX_TEST_DIR = STATE_DIR;
      const { isDaemonRunning, setDaemonDeps } = await import('./daemon.js');
      setDaemonDeps({ fetch: fetchMock });

      const result = await isDaemonRunning();
      expect(result).toBe(false);
    });
  });

  describe('ensureDaemonRunning', () => {
    it('skips starting daemon if already running', async () => {
      await fs.writeFile(path.join(STATE_DIR, 'port'), '4737\n');

      const fetchMock = vi.fn().mockResolvedValue({ status: 200 });
      vi.stubGlobal('fetch', fetchMock);
      const spawnMock = vi.fn().mockReturnValue({ unref: vi.fn() });

      process.env.__LIVEMDX_TEST_DIR = STATE_DIR;
      const { ensureDaemonRunning, setDaemonDeps } = await import('./daemon.js');
      setDaemonDeps({ fetch: fetchMock, spawn: spawnMock });

      await ensureDaemonRunning();
      expect(spawnMock).not.toHaveBeenCalled();
    });

    it('starts daemon and waits for health check', async () => {
      await fs.writeFile(path.join(STATE_DIR, 'port'), '4737\n');

      let callCount = 0;
      const fetchMock = vi.fn().mockImplementation(() => {
        callCount++;
        if (callCount === 1) return Promise.reject(new Error('ECONNREFUSED'));
        return Promise.resolve({ status: 200 });
      });
      vi.stubGlobal('fetch', fetchMock);

      const spawnMock = vi.fn().mockReturnValue({ unref: vi.fn() });

      process.env.__LIVEMDX_TEST_DIR = STATE_DIR;
      const { ensureDaemonRunning, setDaemonDeps } = await import('./daemon.js');
      setDaemonDeps({ fetch: fetchMock, spawn: spawnMock });

      await ensureDaemonRunning(5000);
      expect(spawnMock).toHaveBeenCalled();
    });

    it('throws on timeout when daemon never becomes healthy', async () => {
      await fs.writeFile(path.join(STATE_DIR, 'port'), '4737\n');

      const fetchMock = vi.fn().mockRejectedValue(new Error('ECONNREFUSED'));
      vi.stubGlobal('fetch', fetchMock);

      const spawnMock = vi.fn().mockReturnValue({ unref: vi.fn() });

      process.env.__LIVEMDX_TEST_DIR = STATE_DIR;
      const { ensureDaemonRunning, setDaemonDeps } = await import('./daemon.js');
      setDaemonDeps({ fetch: fetchMock, spawn: spawnMock });

      await expect(ensureDaemonRunning(500)).rejects.toThrow(/timed out/i);
    });

    it('spawns daemon with correct command when not running', async () => {
      let callCount = 0;
      const fetchMock = vi.fn().mockImplementation(() => {
        callCount++;
        if (callCount === 1) return Promise.reject(new Error('ECONNREFUSED'));
        return Promise.resolve({ status: 200 });
      });
      vi.stubGlobal('fetch', fetchMock);

      const spawnMock = vi.fn().mockReturnValue({ unref: vi.fn() });

      process.env.__LIVEMDX_TEST_DIR = STATE_DIR;

      const { ensureDaemonRunning, setDaemonDeps } = await import('./daemon.js');

      setDaemonDeps({
        fetch: fetchMock,
        spawn: spawnMock,
        readStateFile: async (name: string) => {
          if (name === 'port') return '4737';
          return null;
        },
      });

      await ensureDaemonRunning();
      expect(spawnMock).toHaveBeenCalledWith(
        'npx',
        ['livemdx', 'start'],
        expect.objectContaining({
          detached: true,
          stdio: 'ignore',
        }),
      );
    });
  });
});
