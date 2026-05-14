import { describe, it, expect, vi } from 'vitest';
import { handleAdd } from './add.js';

describe('add command', () => {
  it('installs a single package with correct npm install args', async () => {
    const execSync = vi.fn();
    const resolveComponentsDir = vi.fn().mockReturnValue('/fake/components');

    await handleAdd(['antd'], undefined, { execSync, resolveComponentsDir });

    expect(execSync).toHaveBeenCalledWith('npm install antd', {
      cwd: '/fake/components',
    });
  });

  it('installs multiple packages with all package names', async () => {
    const execSync = vi.fn();
    const resolveComponentsDir = vi.fn().mockReturnValue('/fake/components');

    await handleAdd(['antd', 'dayjs'], undefined, { execSync, resolveComponentsDir });

    expect(execSync).toHaveBeenCalledWith('npm install antd dayjs', {
      cwd: '/fake/components',
    });
  });

  it('prints error and exits with code 1 when npm install fails', async () => {
    const execSync = vi.fn(() => {
      throw new Error('npm install failed');
    });
    const resolveComponentsDir = vi.fn().mockReturnValue('/fake/components');
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const exitSpy = vi
      .spyOn(process, 'exit')
      .mockImplementation((() => {
        throw new Error('process.exit called');
      }) as any);

    await expect(
      handleAdd(['bad-pkg'], undefined, { execSync, resolveComponentsDir }),
    ).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.stringContaining('Failed to install'),
    );
    expect(exitSpy).toHaveBeenCalledWith(1);

    consoleErrorSpy.mockRestore();
    exitSpy.mockRestore();
  });

  it('resolves components directory via injected resolver', async () => {
    const execSync = vi.fn();
    const resolveComponentsDir = vi.fn().mockReturnValue('/custom/dir');

    await handleAdd(['antd'], undefined, { execSync, resolveComponentsDir });

    expect(resolveComponentsDir).toHaveBeenCalled();
    expect(execSync).toHaveBeenCalledWith('npm install antd', {
      cwd: '/custom/dir',
    });
  });

  it('prefers options.componentsDir over resolver when provided', async () => {
    const execSync = vi.fn();
    const resolveComponentsDir = vi.fn().mockReturnValue('/resolver/dir');

    await handleAdd(['antd'], { componentsDir: '/options/dir' }, { execSync, resolveComponentsDir });

    expect(resolveComponentsDir).not.toHaveBeenCalled();
    expect(execSync).toHaveBeenCalledWith('npm install antd', {
      cwd: '/options/dir',
    });
  });

  it('prints success message after installation', async () => {
    const execSync = vi.fn();
    const resolveComponentsDir = vi.fn().mockReturnValue('/fake/components');
    const consoleLogSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    await handleAdd(['antd'], undefined, { execSync, resolveComponentsDir });

    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('antd'));

    consoleLogSpy.mockRestore();
  });
});
