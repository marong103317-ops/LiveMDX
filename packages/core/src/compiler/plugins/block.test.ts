// ref: docs/design/test-cases.md CP-04, CP-05
import { describe, it, expect } from 'vitest';
import { isBlocked, BLOCKLIST } from './block.js';

describe('block plugin — blacklist interception (CP-04, CP-05)', () => {
  describe('BLOCKLIST patterns', () => {
    it('contains patterns for .node native modules', () => {
      const hasNodePattern = BLOCKLIST.some(
        (p) => p.test('addon.node') || p.test('./native.node'),
      );
      expect(hasNodePattern).toBe(true);
    });

    it('contains patterns for electron', () => {
      const hasElectronPattern = BLOCKLIST.some(
        (p) => p.test('electron') || p.test('electron/main'),
      );
      expect(hasElectronPattern).toBe(true);
    });

    it('does NOT contain patterns for path traversal (checked via resolve-based detection)', () => {
      const hasTraversalPattern = BLOCKLIST.some(
        (p) => p.test('../../etc/passwd') || p.test('..\\..\\windows\\system32'),
      );
      expect(hasTraversalPattern).toBe(false);
    });

    it('does NOT match ../ appearing in the middle of a path', () => {
      const matchedInMiddle = BLOCKLIST.some(
        (p) => p.test('@scope/../utils') || p.test('node_modules/pkg/../src'),
      );
      expect(matchedInMiddle).toBe(false);
    });
  });

  describe('isBlocked', () => {
    it('rejects .node native module imports with correct error (CP-04)', () => {
      expect(isBlocked('addon.node')).toBe('尝试加载原生模块被拦截');
      expect(isBlocked('./native.node')).toBe('尝试加载原生模块被拦截');
    });

    it('rejects electron imports', () => {
      expect(isBlocked('electron')).not.toBeNull();
      expect(isBlocked('electron/main')).not.toBeNull();
      expect(isBlocked('@electron/remote')).not.toBeNull();
    });

    it('rejects node-gyp imports', () => {
      expect(isBlocked('node-gyp')).not.toBeNull();
      expect(isBlocked('node-gyp/rebuild')).not.toBeNull();
    });

    it('allows path traversal patterns (checked via resolve-based detection in plugin, not isBlocked)', () => {
      expect(isBlocked('../../etc/passwd')).toBeNull();
      expect(isBlocked('../../../secret')).toBeNull();
      expect(isBlocked('./../secret')).toBeNull();
      expect(isBlocked('foo/../../bar')).toBeNull();
    });

    it('allows ../ appearing in the middle of a path (not path traversal)', () => {
      expect(isBlocked('@scope/../utils')).toBeNull();
      expect(isBlocked('node_modules/pkg/../src')).toBeNull();
    });

    it('allows normal source imports', () => {
      expect(isBlocked('./component.tsx')).toBeNull();
      expect(isBlocked('lodash')).toBeNull();
      expect(isBlocked('react')).toBeNull();
      expect(isBlocked('@/components/Foo')).toBeNull();
    });

    it('allows node_modules imports', () => {
      expect(isBlocked('antd')).toBeNull();
      expect(isBlocked('@ant-design/icons')).toBeNull();
    });
  });
});