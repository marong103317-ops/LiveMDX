import { describe, it, expect } from 'vitest';
import { virtualEntryPlugin, ENTRY_NAMESPACE, ENTRY_PATH } from './virtual-entry.js';

describe('virtual-entry plugin — esbuild plugin (CP-01)', () => {
  describe('constants', () => {
    it('ENTRY_NAMESPACE is "livemdx-entry"', () => {
      expect(ENTRY_NAMESPACE).toBe('livemdx-entry');
    });

    it('ENTRY_PATH is a valid virtual path', () => {
      expect(ENTRY_PATH).toBeDefined();
      expect(typeof ENTRY_PATH).toBe('string');
      expect(ENTRY_PATH.startsWith('\0')).toBe(true);
    });
  });

  describe('virtualEntryPlugin', () => {
    const compiledJs = 'import {jsx} from "react/jsx-runtime"\nexport default function MDXContent() { return jsx("h1", {children:"Hello"}); }';

    it('returns an esbuild-compatible plugin object', () => {
      const plugin = virtualEntryPlugin(compiledJs);
      expect(plugin).toHaveProperty('name');
      expect(plugin).toHaveProperty('setup');
      expect(typeof plugin.setup).toBe('function');
    });

    it('plugin name is "livemdx-virtual-entry"', () => {
      const plugin = virtualEntryPlugin(compiledJs);
      expect(plugin.name).toBe('livemdx-virtual-entry');
    });

    it('setup registers an onResolve and onLoad for the entry namespace', () => {
      const plugin = virtualEntryPlugin(compiledJs);
      const resolvedFilters: RegExp[] = [];
      const loadedNamespaces: string[] = [];

      const mockBuild = {
        onResolve: (opts: { filter: RegExp; namespace?: string }, _cb: Function) => {
          resolvedFilters.push(opts.filter);
        },
        onLoad: (opts: { filter: RegExp; namespace: string }, _cb: Function) => {
          loadedNamespaces.push(opts.namespace);
        },
      };

      plugin.setup(mockBuild as any);

      expect(resolvedFilters.length).toBeGreaterThan(0);
      expect(loadedNamespaces).toContain(ENTRY_NAMESPACE);
    });

    it('onResolve returns the entry path with namespace', () => {
      const plugin = virtualEntryPlugin(compiledJs);
      let resolveCallback: Function = () => {};

      const mockBuild = {
        onResolve: (_opts: any, cb: Function) => {
          resolveCallback = cb;
        },
        onLoad: () => {},
      };

      plugin.setup(mockBuild as any);

      const result = resolveCallback({ path: ENTRY_PATH, importer: '', resolveDir: '' });
      expect(result).toHaveProperty('path');
      expect(result).toHaveProperty('namespace', ENTRY_NAMESPACE);
    });

    it('onLoad returns compiled JS with jsx loader', () => {
      const plugin = virtualEntryPlugin(compiledJs);
      let loadCallback: Function = () => {};

      const mockBuild = {
        onResolve: () => {},
        onLoad: (_opts: any, cb: Function) => {
          loadCallback = cb;
        },
      };

      plugin.setup(mockBuild as any);

      const result = loadCallback({ path: ENTRY_PATH, namespace: ENTRY_NAMESPACE });
      expect(result).toHaveProperty('contents');
      expect(typeof result.contents).toBe('string');
      expect(result.contents).toContain('MDXContent');
      expect(result.contents).toContain('export');
      expect(result).toHaveProperty('loader', 'jsx');
    });
  });
});