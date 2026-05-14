// ref: docs/design/test-cases.md CP-01..CP-11
// Dispatcher: orchestrates MDX compilation with LRU caching and timeout enforcement.
//
// Architecture:
//   Production: spawns Worker threads via worker_threads with resourceLimits
//   (maxOldGenerationSizeMb: 512) and hard termination via worker.terminate()
//   after COMPILE_TIMEOUT_MS.  Test: direct in-process call via LIVEMDX_INLINE_COMPILE=1.
//
//   Timeout is enforced via Promise.race with setTimeout for the inline path,
//   and via worker.terminate() for the Worker path.

import { Worker } from 'worker_threads';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { generateId } from '../utils/hash.js';
import { LRUCache } from '../channel/cache.js';
import { CURRENT_TOKEN } from '../gateway/security.js';
import { compileInWorker } from './worker.js';
import type { CompileRequest, CompileResult } from './worker.js';

// ──────────────────────────────────────────────
// Constants — exported for Worker configuration
// ──────────────────────────────────────────────

/** Maximum time (ms) a single compilation may take before timing out. */
export const COMPILE_TIMEOUT_MS = 8000;

/** Memory limit (MB) for Worker thread old-generation heap. */
export const MEMORY_LIMIT_MB = 512;

/** Maximum number of cached compilation results (LRU eviction). */
export const MAX_CACHE_SIZE = 100;

// ──────────────────────────────────────────────
// Types
// ──────────────────────────────────────────────

/** Input to the dispatcher's compile function. */
export interface CompileInput {
  cwd: string;
  mdx: string;
  channel: string;
}

/** Output from a successful or failed compilation. */
export interface CompileOutput {
  viewUrl: string;
  compilationId: string;
  warnings: string[];
  error?: string;
  errorCode?: string;
  pendingRuntimeErrors?: unknown[];
  /** Compiled HTML — only present on success. */
  html?: string;
}

// ──────────────────────────────────────────────
// Internal state
// ──────────────────────────────────────────────

/**
 * LRU cache of compilation results, keyed by compilationId (SHA256 of cwd+mdx).
 * Exported for test introspection and LRU eviction verification.
 */
export const compilationCache = new LRUCache<string, CompileOutput>(MAX_CACHE_SIZE);

/**
 * In-flight compilation promises keyed by compilationId.
 * Prevents duplicate concurrent compilations for the same input.
 */
const inflight = new Map<string, Promise<CompileResult>>();

/** Port used in viewUrl generation — configurable via setPort(). */
let currentPort = 3000;

// ──────────────────────────────────────────────
// Public API
// ──────────────────────────────────────────────

/**
 * Set the port used when generating viewUrl values.
 * Call this before compile() to produce predictable URLs.
 */
export function setPort(port: number): void {
  currentPort = port;
}

/**
 * Clear all entries from the compilation cache and in-flight tracking.
 * Primarily useful for test setup/teardown.
 */
export function resetCache(): void {
  compilationCache.clear();
  inflight.clear();
}

/**
 * Compile MDX input into a view URL.
 *
 * Steps:
 *   1. Generate compilationId via SHA256(cwd + mdx)
 *   2. Check LRU cache — return cached result on hit
 *   3. On miss: call compileInWorker with a timeout
 *   4. Cache the result (both successes and errors)
 *   5. Return CompileOutput with viewUrl
 *
 * This function never throws — errors are returned in the error/errorCode fields.
 *
 * @param input - The compilation input (cwd, mdx, channel)
 * @returns CompileOutput with viewUrl, compilationId, and optional error info
 */
export async function compile(input: CompileInput): Promise<CompileOutput> {
  const compilationId = generateId(input.cwd, input.mdx);

  // Check cache first
  const cached = compilationCache.get(compilationId);
  if (cached) {
    return cached;
  }

  // Deduplicate in-flight compilations — if the same input is already
  // being compiled, reuse the existing promise instead of starting a new one.
  let compilePromise = inflight.get(compilationId);
  if (!compilePromise) {
    compilePromise = compileWithTimeout({
      cwd: input.cwd,
      mdx: input.mdx,
      channel: input.channel,
    });
    inflight.set(compilationId, compilePromise);
  }

  let compileResult: CompileResult;
  try {
    compileResult = await compilePromise;
  } finally {
    inflight.delete(compilationId);
  }

  const output: CompileOutput = {
    viewUrl: buildViewUrl(input.channel),
    compilationId,
    warnings: [],
    error: compileResult.error,
    errorCode: compileResult.errorCode,
    html: compileResult.html,
  };

  // Cache the result — errors are cached too to avoid re-compiling
  // known-bad inputs (e.g. blacklisted modules)
  compilationCache.set(compilationId, output);

  return output;
}

// ──────────────────────────────────────────────
// Internal helpers
// ──────────────────────────────────────────────

/**
 * Build a view URL for the given channel using the configured port
 * and the current security token.
 */
function buildViewUrl(channel: string): string {
  return `http://127.0.0.1:${currentPort}/v/${channel}?token=${CURRENT_TOKEN}`;
}

/** Compute the path to dist/worker.cjs relative to the compiled dispatcher. */
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
// 先检查是否在开发环境（源文件在 src/ 目录下），还是在生产环境（编译后在 dist/ 目录下）
const isSourceFile = __dirname.includes('src');
const WORKER_PATH = process.env.LIVEMDX_WORKER_PATH || (
  isSourceFile 
    ? join(__dirname, '../../dist/worker.cjs') // 开发环境：从 src/compiler/ 到 dist/
    : join(__dirname, '../worker.cjs')        // 生产环境：从 dist/compiler/ 到 dist/
);

/**
 * Spawn a real worker_threads Worker with resourceLimits and hard
 * terminate-on-timeout enforcement.
 */
function spawnWorkerThread(request: CompileRequest): Promise<CompileResult> {
  const worker = new Worker(WORKER_PATH, {
    resourceLimits: { maxOldGenerationSizeMb: MEMORY_LIMIT_MB },
  });

  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  let settled = false;

  const promise = new Promise<CompileResult>((resolve) => {
    worker.on('message', (result: CompileResult) => {
      if (settled) return;
      settled = true;
      if (timeoutId) clearTimeout(timeoutId);
      void worker.terminate();
      resolve(result);
    });

    worker.on('error', (err: Error) => {
      if (settled) return;
      settled = true;
      if (timeoutId) clearTimeout(timeoutId);
      void worker.terminate();
      resolve({
        compilationId: generateId(request.cwd, request.mdx),
        error: err.message,
        errorCode: 'SYNTAX_ERROR',
      });
    });

    worker.on('exit', (code) => {
      if (settled) return;
      if (code !== 0) {
        settled = true;
        if (timeoutId) clearTimeout(timeoutId);
        resolve({
          compilationId: generateId(request.cwd, request.mdx),
          error: `Worker exited with code ${code}`,
          errorCode: 'COMPILE_TIMEOUT',
        });
      }
    });

    timeoutId = setTimeout(() => {
      if (settled) return;
      settled = true;
      worker.terminate();
      resolve({
        compilationId: generateId(request.cwd, request.mdx),
        error: '编译超时',
        errorCode: 'COMPILE_TIMEOUT',
      });
    }, COMPILE_TIMEOUT_MS);

    worker.postMessage(request);
  });

  return promise;
}

/**
 * Run compileInWorker with a timeout.
 *
 * Two paths:
 *   - Worker path (default): spawns a real worker_threads Worker with
 *     resourceLimits and hard termination via worker.terminate().
 *   - Inline path (LIVEMDX_INLINE_COMPILE=1): calls compileInWorker
 *     directly in the same process for test compatibility.
 */
async function compileWithTimeout(request: CompileRequest): Promise<CompileResult> {
  if (process.env.LIVEMDX_INLINE_COMPILE !== '1') {
    return spawnWorkerThread(request);
  }

  const controller = new AbortController();

  const result = await Promise.race([
    compileInWorker(request, controller.signal),
    new Promise<CompileResult>((resolve) =>
      setTimeout(() => {
        controller.abort();
        resolve({
          compilationId: generateId(request.cwd, request.mdx),
          error: '编译超时',
          errorCode: 'COMPILE_TIMEOUT',
        });
      }, COMPILE_TIMEOUT_MS),
    ),
  ]);
  return result;
}
