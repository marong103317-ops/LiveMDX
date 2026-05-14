import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

function createMockStdioServerTransport(instance: object) {
  return vi.fn(function (this: object) {
    Object.assign(this, instance);
  });
}

describe('MCP entry point', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.resetModules();
    vi.restoreAllMocks();
  });

  describe('startMcpServer', () => {
    it('assembles daemon + transport + MCP server', async () => {
      const ensureDaemonRunning = vi.fn().mockResolvedValue(undefined);
      const serverClose = vi.fn().mockResolvedValue(undefined);
      const serverConnect = vi.fn().mockResolvedValue(undefined);
      const createMcpTransport = vi.fn().mockReturnValue({
        connect: serverConnect,
        close: serverClose,
      });
      const transportInstance = {};
      const StdioServerTransport = createMockStdioServerTransport(transportInstance);

      vi.doMock('./daemon.js', () => ({
        ensureDaemonRunning,
        isDaemonRunning: vi.fn().mockResolvedValue(true),
        setDaemonDeps: vi.fn(),
        resetDaemonDeps: vi.fn(),
      }));
      vi.doMock('./transport.js', () => ({
        createMcpTransport,
        StdioServerTransport,
        SERVER_NAME: 'LiveMDX',
        SERVER_VERSION: '0.0.0',
        resolveDefaultCwd: vi.fn().mockReturnValue('/cwd'),
        createLiveMdxHandler: vi.fn(),
      }));

      const { startMcpServer } = await import('./index.js');

      await startMcpServer();

      expect(ensureDaemonRunning).toHaveBeenCalled();
      expect(createMcpTransport).toHaveBeenCalled();
      expect(StdioServerTransport).toHaveBeenCalled();
      expect(serverConnect).toHaveBeenCalledWith(expect.anything());
    });

    it('throws when ensureDaemonRunning fails', async () => {
      const ensureDaemonRunning = vi.fn().mockRejectedValue(
        new Error('Daemon did not become healthy within 30000ms (timed out)'),
      );

      vi.doMock('./daemon.js', () => ({
        ensureDaemonRunning,
        isDaemonRunning: vi.fn().mockResolvedValue(false),
        setDaemonDeps: vi.fn(),
        resetDaemonDeps: vi.fn(),
      }));
      vi.doMock('./transport.js', () => ({
        createMcpTransport: vi.fn().mockReturnValue({
          connect: vi.fn().mockResolvedValue(undefined),
          close: vi.fn().mockResolvedValue(undefined),
        }),
        StdioServerTransport: createMockStdioServerTransport({}),
        SERVER_NAME: 'LiveMDX',
        SERVER_VERSION: '0.0.0',
        resolveDefaultCwd: vi.fn(),
        createLiveMdxHandler: vi.fn(),
      }));

      const { startMcpServer } = await import('./index.js');

      await expect(startMcpServer()).rejects.toThrow(/timed out/i);
    });
  });

  describe('graceful shutdown', () => {
    it('registers SIGTERM and SIGINT handlers that close the server', async () => {
      const serverClose = vi.fn().mockResolvedValue(undefined);
      const ensureDaemonRunning = vi.fn().mockResolvedValue(undefined);
      const createMcpTransport = vi.fn().mockReturnValue({
        connect: vi.fn().mockResolvedValue(undefined),
        close: serverClose,
      });
      const StdioServerTransport = createMockStdioServerTransport({});

      const exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => {}) as never);

      const registeredHandlers: Array<[string, (...args: any[]) => void]> = [];
      const processOnSpy = vi.spyOn(process, 'on').mockImplementation(((eventName: string | symbol, handler: (...args: any[]) => void) => {
        if (typeof eventName === 'string' && (eventName === 'SIGTERM' || eventName === 'SIGINT')) {
          registeredHandlers.push([eventName, handler]);
        }
        return process;
      }) as typeof process.on);

      vi.doMock('./daemon.js', () => ({
        ensureDaemonRunning,
        isDaemonRunning: vi.fn().mockResolvedValue(true),
        setDaemonDeps: vi.fn(),
        resetDaemonDeps: vi.fn(),
      }));
      vi.doMock('./transport.js', () => ({
        createMcpTransport,
        StdioServerTransport,
        SERVER_NAME: 'LiveMDX',
        SERVER_VERSION: '0.0.0',
        resolveDefaultCwd: vi.fn(),
        createLiveMdxHandler: vi.fn(),
      }));

      const { startMcpServer } = await import('./index.js');
      await startMcpServer();

      expect(registeredHandlers.length).toBeGreaterThanOrEqual(2);
      const sigtermEntry = registeredHandlers.find(([e]) => e === 'SIGTERM');
      const sigintEntry = registeredHandlers.find(([e]) => e === 'SIGINT');
      expect(sigtermEntry).toBeDefined();
      expect(sigintEntry).toBeDefined();

      if (sigtermEntry) {
        await sigtermEntry[1]();
        expect(serverClose).toHaveBeenCalled();
        expect(exitSpy).toHaveBeenCalledWith(0);
      }

      processOnSpy.mockRestore();
      exitSpy.mockRestore();
    });
  });
});
