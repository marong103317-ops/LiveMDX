import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';

const TMP_DIR = path.join(os.tmpdir(), `livemdx-cli-init-test-${Date.now()}`);

async function freshInitModule() {
  const mod = await import('./init.js');
  return mod;
}

async function cleanTmp() {
  await fs.rm(TMP_DIR, { recursive: true, force: true });
  vi.unstubAllGlobals();
  vi.resetModules();
}

describe('init command', () => {
  beforeEach(async () => {
    await cleanTmp();
    await fs.mkdir(TMP_DIR, { recursive: true });
  });
  afterEach(async () => {
    await cleanTmp();
  });

  it('generates .mcp.json for default (claude) target', async () => {
    const { handleInit } = await freshInitModule();
    await handleInit({ cwd: TMP_DIR });

    const content = await fs.readFile(path.join(TMP_DIR, '.mcp.json'), 'utf-8');
    const parsed = JSON.parse(content);
    expect(parsed).toHaveProperty('mcpServers.livemdx');
  });

  it('generates .mcp.json for --target claude', async () => {
    const { handleInit } = await freshInitModule();
    await handleInit({ target: 'claude', cwd: TMP_DIR });

    const content = await fs.readFile(path.join(TMP_DIR, '.mcp.json'), 'utf-8');
    const parsed = JSON.parse(content);
    expect(parsed).toHaveProperty('mcpServers.livemdx');
  });

  it('generates .cursor/mcp.json for --target cursor', async () => {
    const { handleInit } = await freshInitModule();
    await handleInit({ target: 'cursor', cwd: TMP_DIR });

    const content = await fs.readFile(path.join(TMP_DIR, '.cursor', 'mcp.json'), 'utf-8');
    const parsed = JSON.parse(content);
    expect(parsed).toHaveProperty('mcpServers.livemdx');
  });

  it('creates .cursor/ directory if it does not exist', async () => {
    const cursorDir = path.join(TMP_DIR, '.cursor');
    await expect(fs.access(cursorDir)).rejects.toThrow();

    const { handleInit } = await freshInitModule();
    await handleInit({ target: 'cursor', cwd: TMP_DIR });

    await expect(fs.access(cursorDir)).resolves.toBeUndefined();
  });

  it('exits with code 1 when file already exists (claude)', async () => {
    await fs.writeFile(path.join(TMP_DIR, '.mcp.json'), '{}');

    const exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => {
      throw new Error('process.exit called');
    }) as any);
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const { handleInit } = await freshInitModule();
    await expect(handleInit({ cwd: TMP_DIR })).rejects.toThrow('process.exit called');

    expect(exitSpy).toHaveBeenCalledWith(1);
    expect(consoleErrorSpy).toHaveBeenCalled();

    exitSpy.mockRestore();
    consoleErrorSpy.mockRestore();
  });

  it('exits with code 1 when file already exists (cursor)', async () => {
    await fs.mkdir(path.join(TMP_DIR, '.cursor'), { recursive: true });
    await fs.writeFile(path.join(TMP_DIR, '.cursor', 'mcp.json'), '{}');

    const exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => {
      throw new Error('process.exit called');
    }) as any);
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const { handleInit } = await freshInitModule();
    await expect(handleInit({ target: 'cursor', cwd: TMP_DIR })).rejects.toThrow('process.exit called');

    expect(exitSpy).toHaveBeenCalledWith(1);

    exitSpy.mockRestore();
    consoleErrorSpy.mockRestore();
  });

  it('generated config contains correct mcpServers.livemdx structure', async () => {
    const { handleInit } = await freshInitModule();
    await handleInit({ cwd: TMP_DIR });

    const content = await fs.readFile(path.join(TMP_DIR, '.mcp.json'), 'utf-8');
    const parsed = JSON.parse(content);

    expect(parsed).toEqual({
      mcpServers: {
        livemdx: {
          command: 'npx',
          args: ['@livemdx/mcp'],
        },
      },
    });
  });

  it('generated config has command "npx" and args ["@livemdx/mcp"]', async () => {
    const { handleInit } = await freshInitModule();
    await handleInit({ target: 'cursor', cwd: TMP_DIR });

    const content = await fs.readFile(path.join(TMP_DIR, '.cursor', 'mcp.json'), 'utf-8');
    const parsed = JSON.parse(content);

    expect(parsed.mcpServers.livemdx.command).toBe('npx');
    expect(parsed.mcpServers.livemdx.args).toEqual(['@livemdx/mcp']);
  });
});
