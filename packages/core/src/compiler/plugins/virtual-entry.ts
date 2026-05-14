import type { Plugin } from 'esbuild';

export const ENTRY_NAMESPACE = 'livemdx-entry';
export const ENTRY_PATH = '\0livemdx:entry';

export function virtualEntryPlugin(compiledJs: string): Plugin {
  return {
    name: 'livemdx-virtual-entry',
    setup(build) {
      build.onResolve(
        { filter: /^\0livemdx:entry$/ },
        () => ({ path: ENTRY_PATH, namespace: ENTRY_NAMESPACE }),
      );

      build.onLoad(
        { filter: /.*/, namespace: ENTRY_NAMESPACE },
        () => ({ contents: compiledJs, loader: 'jsx' }),
      );
    },
  };
}