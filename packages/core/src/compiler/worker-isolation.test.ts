// ref: docs/design/test-cases.md — Worker thread isolation verification
//
// This test suite verifies the real worker_threads compilation path.
// Unlike the normal dispatcher.test.ts (which runs with LIVEMDX_INLINE_COMPILE=1
// via vitest.config.ts), THESE TESTS REQUIRE THE REAL WORKER PATH.
//
// Prerequisites:
//   - dist/worker.js must exist (built via `pnpm --filter core build`).
//   - LIVEMDX_INLINE_COMPILE must NOT be '1' (we unset it in beforeAll).

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { fileURLToPath } from 'url';
import { compile, resetCache } from './dispatcher.js';

// ──────────────────────────────────────────────
// Worker bundle existence check
// ──────────────────────────────────────────────

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKER_PATH = path.join(__dirname, '../../dist/worker.cjs');
const WORKER_EXISTS = fs.existsSync(WORKER_PATH);

// ──────────────────────────────────────────────
// Test suite
// ──────────────────────────────────────────────

describe('Worker thread isolation — real worker_threads path', () => {
  // Skip the entire suite if the Worker bundle hasn't been built yet.
  // This allows CI to pass without a pre-build step for these tests.
  if (!WORKER_EXISTS) {
    it.skip('SKIP: dist/worker.js not found — run `pnpm --filter core build` first', () => {});
    return;
  }

  let tmpDir: string;
  let savedInlineCompile: string | undefined;

  beforeAll(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'livemdx-worker-iso-'));
    // Minimal package.json for node_modules resolution
    fs.writeFileSync(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({ name: 'test-worker-iso', private: true }),
    );
    fs.mkdirSync(path.join(tmpDir, 'node_modules'), { recursive: true });

    // ═══════════════════════════════════════════════════════════════
    // CRITICAL: vitest.config.ts globally sets LIVEMDX_INLINE_COMPILE=1.
    // For these tests we MUST force the real Worker thread path.
    // We save the original value and set it to '' so that
    // compileWithTimeout() in dispatcher.ts takes the spawnWorkerThread()
    // branch (which checks: process.env.LIVEMDX_INLINE_COMPILE !== '1').
    // ═══════════════════════════════════════════════════════════════
    savedInlineCompile = process.env.LIVEMDX_INLINE_COMPILE;
    delete process.env.LIVEMDX_INLINE_COMPILE;
    // Explicitly set to empty to be defensive
    process.env.LIVEMDX_INLINE_COMPILE = '';

    resetCache();
  });

  afterAll(() => {
    // Restore the original LIVEMDX_INLINE_COMPILE value
    if (savedInlineCompile === undefined) {
      delete process.env.LIVEMDX_INLINE_COMPILE;
    } else {
      process.env.LIVEMDX_INLINE_COMPILE = savedInlineCompile;
    }

    // Clean up temp directory
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // ──────────────────────────────────────────────
  // Test: compiles valid MDX via real Worker thread
  // ──────────────────────────────────────────────

  it('compiles valid MDX via real Worker thread', async () => {
    const result = await compile({
      cwd: tmpDir,
      mdx: '# Real Worker Test',
      channel: 'worker-iso-1',
    });

    // Must produce a valid compilationId
    expect(result.compilationId).toMatch(/^[0-9a-f]{64}$/);

    // Must NOT have an error — the Worker should successfully bundle
    expect(result.error).toBeUndefined();

    // viewUrl should be present and well-formed
    expect(result.viewUrl).toBeDefined();
    expect(result.viewUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/v\/worker-iso-1\?token=/);
  });

  // ──────────────────────────────────────────────
  // Test: Worker path is active
  // ──────────────────────────────────────────────

  it('worker isolation — Worker path is active', () => {
    // Verify that LIVEMDX_INLINE_COMPILE is NOT set to 1.
    // If it were '1', compileWithTimeout() would take the inline path
    // rather than spawning a real worker_threads Worker.
    //
    // We use .skip if the env var is still '1' — this means something
    // in the test runner overrode our beforeAll reset.
    const current = process.env.LIVEMDX_INLINE_COMPILE;
    if (current === '1') {
      // This should not happen given our beforeAll, but guard against it.
      // Using a conditional expectation is clearer than .skip for reporting.
      expect(current).not.toBe('1');
      return;
    }

    expect(current).not.toBe('1');
  });

  // ──────────────────────────────────────────────
  // Test: handles error via Worker — blacklisted module
  // ──────────────────────────────────────────────

  it('handles error via Worker — blacklisted module', async () => {
    const result = await compile({
      cwd: tmpDir,
      mdx: 'import addon from "./native.node";\n\n# Hello',
      channel: 'worker-iso-2',
    });

    // Must not throw — errors are returned in the result fields
    expect(result.error).toBeDefined();
    expect(result.errorCode).toBe('BLACKLISTED_MODULE');

    // compilationId should still be a valid 64-char hex string,
    // even on error paths
    expect(result.compilationId).toMatch(/^[0-9a-f]{64}$/);
  });

  // ──────────────────────────────────────────────
  // Test: compiles JSX MDX via real Worker thread
  // ──────────────────────────────────────────────
  // Extra coverage: verify the Worker handles JSX correctly,
  // not just plain markdown headings.

  it('compiles JSX MDX via real Worker thread', async () => {
    const result = await compile({
      cwd: tmpDir,
      mdx: '# Real Worker JSX\n\n<div>Hello from Worker</div>',
      channel: 'worker-iso-3',
    });

    expect(result.compilationId).toMatch(/^[0-9a-f]{64}$/);
    expect(result.error).toBeUndefined();
    expect(result.viewUrl).toBeDefined();
  });
});