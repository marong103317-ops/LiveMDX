import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

describe('openBrowser', () => {
  let spawnMock: ReturnType<typeof vi.fn>;
  let platformMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.resetModules();
    spawnMock = vi.fn().mockReturnValue({ unref: vi.fn() });
    platformMock = vi.fn().mockReturnValue('darwin');

    vi.doMock('child_process', () => ({ spawn: spawnMock }));
    vi.doMock('os', () => ({ platform: platformMock }));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('在 darwin 上调用 spawn("open", [url])', async () => {
    platformMock.mockReturnValue('darwin');
    const { openBrowser } = await import('./browser.js');

    openBrowser('http://example.com');

    expect(spawnMock).toHaveBeenCalledWith('open', ['http://example.com'], {
      detached: true,
      stdio: 'ignore',
    });
  });

  it('在 win32 上调用 spawn("cmd", ["/c", "start", url])', async () => {
    platformMock.mockReturnValue('win32');
    const { openBrowser } = await import('./browser.js');

    openBrowser('http://example.com');

    expect(spawnMock).toHaveBeenCalledWith('cmd', ['/c', 'start', 'http://example.com'], {
      detached: true,
      stdio: 'ignore',
    });
  });

  it('在 linux 上调用 spawn("xdg-open", [url])', async () => {
    platformMock.mockReturnValue('linux');
    const { openBrowser } = await import('./browser.js');

    openBrowser('http://example.com');

    expect(spawnMock).toHaveBeenCalledWith('xdg-open', ['http://example.com'], {
      detached: true,
      stdio: 'ignore',
    });
  });

  it('spawn 的进程使用 { detached: true, stdio: "ignore" } 并调用 .unref()', async () => {
    const unrefMock = vi.fn();
    spawnMock.mockReturnValue({ unref: unrefMock });
    const { openBrowser } = await import('./browser.js');

    openBrowser('http://example.com');

    expect(unrefMock).toHaveBeenCalled();
  });

  it('spawn 抛出异常时静默忽略，不抛出错误', async () => {
    spawnMock.mockImplementation(() => {
      throw new Error('spawn failed');
    });
    const { openBrowser } = await import('./browser.js');

    expect(() => openBrowser('http://example.com')).not.toThrow();
  });

  it('未知平台也调用 xdg-open（fallback 行为）', async () => {
    platformMock.mockReturnValue('freebsd');
    const { openBrowser } = await import('./browser.js');

    openBrowser('http://example.com');

    expect(spawnMock).toHaveBeenCalledWith('xdg-open', ['http://example.com'], {
      detached: true,
      stdio: 'ignore',
    });
  });
});
