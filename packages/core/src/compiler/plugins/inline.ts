import fs from 'fs';
import path from 'path';
import type { Plugin } from 'esbuild';

export const MAX_INLINE_SIZE = 10 * 1024;

const CSS_FILTER = /\.css$/;
const IMAGE_FILTER = /\.(png|jpg|jpeg|gif|svg|webp|woff2)$/;

const INLINABLE_EXTENSIONS = new Set(['.css', '.png', '.jpg', '.jpeg', '.gif', '.svg', '.woff2']);

export function canInline(filePath: string): boolean {
  const ext = filePath.substring(filePath.lastIndexOf('.')).toLowerCase();
  return INLINABLE_EXTENSIONS.has(ext);
}

export function checkSize(size: number, _fileName: string): string | null {
  if (size > MAX_INLINE_SIZE) {
    return '资源过大，请将资源置于本地并缩小体积，管道不支持外部 URL 逃逸';
  }
  return null;
}

export function inlinePlugin(cssCollector: string[]): Plugin {
  return {
    name: 'livemdx-inline',
    setup(build) {
      build.onResolve({ filter: CSS_FILTER }, (args) => {
        const resolvedPath = path.resolve(args.resolveDir, args.path);
        return { path: resolvedPath, namespace: 'livemdx-inline-css' };
      });

      build.onLoad({ filter: /.*/, namespace: 'livemdx-inline-css' }, (args) => {
        const cssContent = fs.readFileSync(args.path, 'utf-8');
        cssCollector.push(cssContent);
        return { contents: '', loader: 'js' };
      });

      build.onResolve({ filter: IMAGE_FILTER }, (args) => {
        const resolvedPath = path.resolve(args.resolveDir, args.path);
        return { path: resolvedPath, namespace: 'livemdx-inline-image' };
      });

      build.onLoad({ filter: /.*/, namespace: 'livemdx-inline-image' }, (args) => {
        const buf = fs.readFileSync(args.path);
        if (buf.length > MAX_INLINE_SIZE) {
          return {
            errors: [{
              text: '资源过大，请将资源置于本地并缩小体积，管道不支持外部 URL 逃逸',
              pluginName: 'livemdx-inline',
            }],
          };
        }
        const ext = path.extname(args.path).toLowerCase();
        const mimeTypes: Record<string, string> = {
          '.png': 'image/png',
          '.jpg': 'image/jpeg',
          '.jpeg': 'image/jpeg',
          '.gif': 'image/gif',
          '.svg': 'image/svg+xml',
          '.webp': 'image/webp',
          '.woff2': 'font/woff2',
        };
        const mime = mimeTypes[ext] || 'application/octet-stream';
        const dataUri = `data:${mime};base64,${buf.toString('base64')}`;
        return { contents: `export default ${JSON.stringify(dataUri)}`, loader: 'js' };
      });
    },
  };
}