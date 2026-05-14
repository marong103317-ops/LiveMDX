// ref: docs/design/test-cases.md AUTH-01, AUTH-02
import { describe, it, expect } from 'vitest';
import { validateParams, LIVE_MDX_TOOL_NAME } from './tools.js';

describe('MCP tools — live_mdx schema & validation (AUTH-01, AUTH-02)', () => {
  describe('tool definition', () => {
    it('exports a tool name constant', () => {
      expect(LIVE_MDX_TOOL_NAME).toBeDefined();
      expect(typeof LIVE_MDX_TOOL_NAME).toBe('string');
    });

    it('tool name is "live_mdx"', () => {
      expect(LIVE_MDX_TOOL_NAME).toBe('live_mdx');
    });
  });

  describe('validateParams — parameter completeness (AUTH-02)', () => {
    it('returns null for fully valid params', () => {
      const result = validateParams({
        channel: 'ctx-123',
        cwd: '/home/project',
        mdx: '# Hello World',
      });
      expect(result).toBeNull();
    });

    it('rejects missing channel', () => {
      const result = validateParams({
        cwd: '/home/project',
        mdx: '# Hello',
      } as any);
      expect(result).not.toBeNull();
      expect(result!.some((e) => e.field === 'channel')).toBe(true);
    });

    it('rejects missing cwd', () => {
      const result = validateParams({
        channel: 'ctx-123',
        mdx: '# Hello',
      } as any);
      expect(result).not.toBeNull();
      expect(result!.some((e) => e.field === 'cwd')).toBe(true);
    });

    it('rejects missing mdx', () => {
      const result = validateParams({
        channel: 'ctx-123',
        cwd: '/home/project',
      } as any);
      expect(result).not.toBeNull();
      expect(result!.some((e) => e.field === 'mdx')).toBe(true);
    });

    it('rejects empty channel string', () => {
      const result = validateParams({
        channel: '',
        cwd: '/home/project',
        mdx: '# Hello',
      });
      expect(result).not.toBeNull();
    });

    it('rejects empty cwd string', () => {
      const result = validateParams({
        channel: 'ctx-123',
        cwd: '',
        mdx: '# Hello',
      });
      expect(result).not.toBeNull();
    });

    it('rejects empty mdx string', () => {
      const result = validateParams({
        channel: 'ctx-123',
        cwd: '/home/project',
        mdx: '',
      });
      expect(result).not.toBeNull();
    });

    it('rejects non-string channel', () => {
      const result = validateParams({
        channel: 123,
        cwd: '/home/project',
        mdx: '# Hello',
      } as any);
      expect(result).not.toBeNull();
    });

    it('rejects non-string cwd', () => {
      const result = validateParams({
        channel: 'ctx-123',
        cwd: null,
        mdx: '# Hello',
      } as any);
      expect(result).not.toBeNull();
    });

    it('rejects non-string mdx', () => {
      const result = validateParams({
        channel: 'ctx-123',
        cwd: '/home/project',
        mdx: undefined,
      } as any);
      expect(result).not.toBeNull();
    });
  });
});
