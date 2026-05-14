import { parentPort, workerData } from 'worker_threads';
import { compileSync } from '@mdx-js/mdx';
import * as esbuild from 'esbuild';
import fs from 'fs';
import path from 'path';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import rehypeHighlight from 'rehype-highlight';
import { generateId } from '../utils/hash.js';
import { inlinePlugin } from './plugins/inline.js';
import { blockPlugin } from './plugins/block.js';
import { htmlPlugin } from './plugins/html.js';
import { HIGHLIGHT_CSS, KATEX_CSS, BASE_CSS } from './_styles.js';
import { fileURLToPath } from 'url';

export const COMPILE_TIMEOUT_MS = 8000;
export const MEMORY_LIMIT_MB = 512;

export interface CompileRequest {
  cwd: string;
  mdx: string;
  channel: string;
}

export interface CompileResult {
  compilationId: string;
  html?: string;
  error?: string;
  errorCode?: string;
}

function getLivemdxNodeModulesPath(): string | null {
  try {
    const __filename = fileURLToPath(import.meta.url);
    const __dirname = path.dirname(__filename);
    let currentDir = __dirname;
    
    for (let i = 0; i < 10; i++) {
      const nodeModulesPath = path.join(currentDir, 'node_modules');
      if (fs.existsSync(nodeModulesPath)) {
        const reactPath = path.join(nodeModulesPath, 'react');
        if (fs.existsSync(reactPath)) {
          return nodeModulesPath;
        }
      }
      
      const parentDir = path.dirname(currentDir);
      if (parentDir === currentDir) break;
      currentDir = parentDir;
    }
    
    return null;
  } catch {
    return null;
  }
}

function readTsconfigAliases(cwd: string): Record<string, string> {
  try {
    const tsconfigPath = path.join(cwd, 'tsconfig.json');
    const raw = fs.readFileSync(tsconfigPath, 'utf-8');
    const tsconfig = JSON.parse(raw);
    const paths: Record<string, string[]> = tsconfig.compilerOptions?.paths ?? {};
    const aliases: Record<string, string> = {};
    for (const [alias, targets] of Object.entries(paths)) {
      const cleanAlias = alias.replace(/\/\*$/, '');
      const target = (targets as string[])[0].replace(/\/\*$/, '');
      aliases[cleanAlias] = path.join(cwd, target);
    }
    return aliases;
  } catch {
    return {};
  }
}

export async function compileInWorker(
  request: CompileRequest,
  signal?: AbortSignal,
): Promise<CompileResult> {
  const compilationId = generateId(request.cwd, request.mdx);

  if (signal?.aborted) {
    return {
      compilationId,
      error: '编译超时',
      errorCode: 'COMPILE_TIMEOUT',
    };
  }

  try {
    const compiledJs = String(compileSync(request.mdx, {
      remarkPlugins: [remarkGfm, remarkMath],
      rehypePlugins: [rehypeKatex, rehypeHighlight],
    }));

    // Inject ReactDOM rendering so the page renders its MDX content on initial load.
    // The export default is stripped since esbuild wraps as IIFE and we add our own mount.
    const renderBoot = `
import * as __livemdx_ReactDOM from 'react-dom/client';
var __livemdx_root = document.getElementById('__livemdx_root');
if (__livemdx_root) {
  __livemdx_ReactDOM.createRoot(__livemdx_root).render(MDXContent({}));
}
`;
    const modifiedJs = compiledJs
      .replace(/^export\s+default\s+function\s+(MDXContent)/m, 'function $1')
      .replace(/^export\s+default\s+(MDXContent)\s*;/m, '')
      .replace(/^export\s*\{\s*MDXContent\s+as\s+default\s*\}\s*;/m, '')
      + '\n' + renderBoot;

    if (signal?.aborted) {
      return {
        compilationId,
        error: '编译超时',
        errorCode: 'COMPILE_TIMEOUT',
      };
    }

    const cssCollector: string[] = [];
    cssCollector.push(HIGHLIGHT_CSS, KATEX_CSS, BASE_CSS);
    const aliases = readTsconfigAliases(request.cwd);
    const livemdxNodeModules = getLivemdxNodeModulesPath();

    const nodePaths: string[] = [];
    if (request.cwd) {
      nodePaths.push(path.join(request.cwd, 'node_modules'));
    }
    nodePaths.push(path.resolve(process.cwd(), 'node_modules'));
    if (livemdxNodeModules) {
      nodePaths.push(livemdxNodeModules);
    }

    const result = await esbuild.build({
      stdin: {
        contents: modifiedJs,
        resolveDir: request.cwd || path.resolve(process.cwd()),
        loader: 'jsx',
      },
      bundle: true,
      platform: 'browser',
      format: 'iife',
      target: 'es2020',
      jsx: 'automatic',
      define: { 'process.env.NODE_ENV': '"production"' },
      absWorkingDir: request.cwd || path.resolve(process.cwd()),
      write: false,
      plugins: [
        inlinePlugin(cssCollector),
        blockPlugin(),
        htmlPlugin(cssCollector, compilationId),
      ],
      alias: aliases,
      nodePaths,
    });

    const html = result.outputFiles?.[0]?.text ?? '';

    return { compilationId, html };
  } catch (err: any) {
    if (err.errors && Array.isArray(err.errors)) {
      for (const e of err.errors) {
        if (e.detail?.errorCode) {
          return {
            compilationId,
            error: e.text,
            errorCode: e.detail.errorCode,
          };
        }
        if (e.pluginName === 'livemdx-block') {
          if (e.text === '路径逃逸') {
            return { compilationId, error: e.text, errorCode: 'PATH_TRAVERSAL' };
          }
          return { compilationId, error: e.text, errorCode: 'BLACKLISTED_MODULE' };
        }
        if (e.pluginName === 'livemdx-inline') {
          if (e.text.includes('资源过大')) {
            return { compilationId, error: e.text, errorCode: 'RESOURCE_EXCEEDS_LIMIT' };
          }
        }
      }
    }
    return {
      compilationId,
      error: err.message || String(err),
      errorCode: 'SYNTAX_ERROR',
    };
  }
}

/**
 * Entry point for worker_threads: listens for messages from the parent thread
 * and processes compile requests via compileInWorker.
 *
 * Returns immediately (no-op) when called outside of a Worker thread context
 * (i.e. when parentPort is null).
 */
export async function runWorker(): Promise<void> {
  if (!parentPort) return;

  parentPort.on('message', async (request: CompileRequest) => {
    const result = await compileInWorker(request);
    parentPort!.postMessage(result);
  });

  if (workerData) {
    const result = await compileInWorker(workerData as CompileRequest);
    parentPort.postMessage(result);
  }
}

// Auto-invoke when loaded as a Worker thread (worker_threads context).
// In the main thread (e.g. when imported for direct use in tests),
// parentPort is null so runWorker() returns immediately as a no-op.
if (parentPort) {
  runWorker();
}