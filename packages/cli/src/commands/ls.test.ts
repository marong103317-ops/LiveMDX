import { describe, it, expect, vi } from 'vitest';
import { handleLs } from './ls.js';

describe('ls command', () => {
  it('lists installed components with versions', async () => {
    const resolveComponentsDir = vi.fn().mockReturnValue('/fake/components');
    const readPackageJson = vi.fn().mockResolvedValue({
      dependencies: {
        antd: '^5.22.0',
        echarts: '^5.5.0',
      },
    });
    const consoleLogSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    await handleLs(undefined, { resolveComponentsDir, readPackageJson });

    expect(consoleLogSpy).toHaveBeenCalledWith('antd@^5.22.0');
    expect(consoleLogSpy).toHaveBeenCalledWith('echarts@^5.5.0');

    consoleLogSpy.mockRestore();
  });

  it('shows "No components installed" when dependencies is empty', async () => {
    const resolveComponentsDir = vi.fn().mockReturnValue('/fake/components');
    const readPackageJson = vi.fn().mockResolvedValue({
      dependencies: {},
    });
    const consoleLogSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    await handleLs(undefined, { resolveComponentsDir, readPackageJson });

    expect(consoleLogSpy).toHaveBeenCalledWith('No components installed');

    consoleLogSpy.mockRestore();
  });

  it('shows "No components installed" when dependencies is undefined', async () => {
    const resolveComponentsDir = vi.fn().mockReturnValue('/fake/components');
    const readPackageJson = vi.fn().mockResolvedValue({});
    const consoleLogSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    await handleLs(undefined, { resolveComponentsDir, readPackageJson });

    expect(consoleLogSpy).toHaveBeenCalledWith('No components installed');

    consoleLogSpy.mockRestore();
  });

  it('resolves components directory via injected resolver', async () => {
    const resolveComponentsDir = vi.fn().mockReturnValue('/custom/dir');
    const readPackageJson = vi.fn().mockResolvedValue({ dependencies: {} });
    const consoleLogSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    await handleLs(undefined, { resolveComponentsDir, readPackageJson });

    expect(resolveComponentsDir).toHaveBeenCalled();

    consoleLogSpy.mockRestore();
  });

  it('prefers options.componentsDir over resolver when provided', async () => {
    const resolveComponentsDir = vi.fn().mockReturnValue('/resolver/dir');
    const readPackageJson = vi.fn().mockResolvedValue({ dependencies: {} });
    const consoleLogSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    await handleLs({ componentsDir: '/options/dir' }, { resolveComponentsDir, readPackageJson });

    expect(resolveComponentsDir).not.toHaveBeenCalled();

    consoleLogSpy.mockRestore();
  });
});
