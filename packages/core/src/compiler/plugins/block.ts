import type { Plugin } from 'esbuild';
import path from 'path';

export const BLOCKLIST: RegExp[] = [
  /\.node$/,
  /^electron(\/|$)/,
  /^@electron\//,
  /^node-gyp(\/|$)/,
];

export function isBlocked(modulePath: string): string | null {
  if (/\.node$/.test(modulePath)) {
    return '尝试加载原生模块被拦截';
  }
  if (/^electron(\/|$)/.test(modulePath) || /^@electron\//.test(modulePath)) {
    return '尝试加载 Electron 模块被拦截';
  }
  if (/^node-gyp(\/|$)/.test(modulePath)) {
    return '尝试加载 node-gyp 模块被拦截';
  }
  return null;
}

export function blockPlugin(): Plugin {
  return {
    name: 'livemdx-block',
    setup(build) {
      const cwd = build.initialOptions.absWorkingDir ?? process.cwd();

      build.onResolve({ filter: /.*/ }, (args) => {
        const code = isBlocked(args.path);
        if (code) {
          const messages: Record<string, string> = {
            BLACKLISTED_MODULE: '尝试加载原生模块被拦截',
            PATH_TRAVERSAL: '路径逃逸',
          };
          return {
            errors: [{ text: messages[code] || code, pluginName: 'livemdx-block' }],
          };
        }

        const isRelative = args.path.startsWith('.');
        if (isRelative && !args.resolveDir.includes('node_modules')) {
          const resolved = path.resolve(args.resolveDir, args.path);
          if (!resolved.startsWith(cwd + path.sep) && resolved !== cwd) {
            return {
              errors: [{ text: '路径逃逸', pluginName: 'livemdx-block' }],
            };
          }
        }

        return undefined;
      });
    },
  };
}