import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import path from 'path';
import os from 'os';
import fs from 'fs/promises';
import { discoverConfig } from './discover.js';

const TMP = path.join(os.tmpdir(), `livemdx-discover-test-${Date.now()}`);

async function writePkg(dir: string, data: unknown): Promise<void> {
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'package.json'), JSON.stringify(data));
}

async function writeRawPkg(dir: string, content: string): Promise<void> {
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'package.json'), content);
}

describe('discoverConfig', () => {
  beforeEach(async () => {
    await fs.mkdir(TMP, { recursive: true });
  });

  afterEach(async () => {
    await fs.rm(TMP, { recursive: true, force: true });
  });

  it('reads workspace config from livemdx field', async () => {
    const wsPath = path.join(TMP, 'components');
    await fs.mkdir(wsPath, { recursive: true });
    await writePkg(TMP, { livemdx: { workspace: wsPath } });
    const result = discoverConfig(TMP);
    expect(result).toEqual({ workspace: wsPath, workspaceValid: true });
  });

  it('reads defaultComponents from livemdx field', async () => {
    await writePkg(TMP, { livemdx: { defaultComponents: ['antd', 'echarts'] } });
    const result = discoverConfig(TMP);
    expect(result).toEqual({ defaultComponents: ['antd', 'echarts'] });
  });

  it('returns null when no livemdx field exists', async () => {
    await writePkg(TMP, { name: 'my-project' });
    const result = discoverConfig(TMP);
    expect(result).toBeNull();
  });

  it('returns empty object for empty livemdx', async () => {
    await writePkg(TMP, { livemdx: {} });
    const result = discoverConfig(TMP);
    expect(result).toEqual({});
  });

  it('marks workspace as invalid when path does not exist', async () => {
    const nonexistent = path.join(TMP, 'no-such-dir');
    await writePkg(TMP, { livemdx: { workspace: nonexistent } });
    const result = discoverConfig(TMP);
    expect(result).toEqual({ workspace: nonexistent, workspaceValid: false });
  });

  it('returns null when package.json does not exist', async () => {
    const emptyDir = path.join(TMP, 'no-pkg');
    await fs.mkdir(emptyDir, { recursive: true });
    const result = discoverConfig(emptyDir);
    expect(result).toBeNull();
  });

  it('returns null when package.json contains invalid JSON', async () => {
    await writeRawPkg(TMP, '{invalid json!!!');
    const result = discoverConfig(TMP);
    expect(result).toBeNull();
  });

  it('reads both workspace and defaultComponents together', async () => {
    const wsPath = path.join(TMP, 'components');
    await fs.mkdir(wsPath, { recursive: true });
    await writePkg(TMP, {
      livemdx: { workspace: wsPath, defaultComponents: ['antd', 'echarts'] },
    });
    const result = discoverConfig(TMP);
    expect(result).toEqual({
      workspace: wsPath,
      workspaceValid: true,
      defaultComponents: ['antd', 'echarts'],
    });
  });

  it('returns null when livemdx field is not an object', async () => {
    await writePkg(TMP, { livemdx: 'not-an-object' });
    const result = discoverConfig(TMP);
    expect(result).toBeNull();
  });

  it('ignores defaultComponents when it is not an array', async () => {
    await writePkg(TMP, { livemdx: { defaultComponents: 'not-an-array' } });
    const result = discoverConfig(TMP);
    expect(result).toEqual({});
  });
});
