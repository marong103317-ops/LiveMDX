// ref: docs/design/test-cases.md CP-06, CP-07, CP-08
import { describe, it, expect } from 'vitest';
import { MAX_INLINE_SIZE, canInline, checkSize } from './inline.js';

describe('inline plugin — resource handling (CP-06, CP-07, CP-08)', () => {
  it('MAX_INLINE_SIZE is 10KB (10240 bytes)', () => {
    expect(MAX_INLINE_SIZE).toBe(10 * 1024);
  });

  describe('canInline', () => {
    it('returns true for .css files', () => {
      expect(canInline('./style.css')).toBe(true);
      expect(canInline('/absolute/path/theme.css')).toBe(true);
    });

    it('returns true for small image files', () => {
      expect(canInline('logo.png')).toBe(true);
      expect(canInline('photo.jpg')).toBe(true);
      expect(canInline('icon.gif')).toBe(true);
      expect(canInline('graphic.svg')).toBe(true);
      expect(canInline('font.woff2')).toBe(true);
    });

    it('returns false for non-inlinable files', () => {
      expect(canInline('main.ts')).toBe(false);
      expect(canInline('data.json')).toBe(false);
    });
  });

  describe('size validation (>10KB hard reject)', () => {
    it('returns error message for files larger than 10KB (CP-08)', () => {
      const result = checkSize(15 * 1024, 'hero.jpg');
      expect(result).toBe(
        '资源过大，请将资源置于本地并缩小体积，管道不支持外部 URL 逃逸',
      );
    });

    it('returns null for files smaller than 10KB', () => {
      const result = checkSize(5 * 1024, 'logo.png');
      expect(result).toBeNull();
    });

    it('returns null for files exactly at 10KB boundary', () => {
      const result = checkSize(10 * 1024, 'logo.png');
      expect(result).toBeNull();
    });
  });
});
