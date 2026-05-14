import { describe, it, expect } from 'vitest';
import { SERVER_NAME, SERVER_VERSION } from './constants.js';

describe('MCP constants', () => {
  it('SERVER_NAME 是 "LiveMDX"', () => {
    expect(SERVER_NAME).toBe('LiveMDX');
  });

  it('SERVER_VERSION 是有效的 semver 字符串', () => {
    expect(SERVER_VERSION).toBeDefined();
    expect(typeof SERVER_VERSION).toBe('string');
    expect(SERVER_VERSION).toMatch(/^\d+\.\d+\.\d+/);
  });

  it('SERVER_NAME 和 SERVER_VERSION 从 constants.ts 单一来源导出', async () => {
    const constantsModule = await import('./constants.js');
    expect(constantsModule.SERVER_NAME).toBe('LiveMDX');
    expect(constantsModule.SERVER_VERSION).toMatch(/^\d+\.\d+\.\d+/);
    expect(Object.keys(constantsModule).sort()).toEqual(
      ['SERVER_NAME', 'SERVER_VERSION'].sort(),
    );
  });
});
