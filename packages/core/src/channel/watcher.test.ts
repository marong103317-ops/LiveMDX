// ref: docs/design/test-cases.md CH-06
// Integration tests for createWatcher using real filesystem events via chokidar.
//
// These tests create temporary directories and use real file I/O to verify
// chokidar's event emission, debounce behavior, and ignore patterns.
// Each test is responsible for its own setup and cleanup.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {
  createWatcher,
  isIgnored,
  DEBOUNCE_MS,
  WATCH_IGNORE_PATTERNS,
} from './watcher.js';
import type { Watcher } from './watcher.js';

// ──────────────────────────────────────────────
// Test helpers
// ──────────────────────────────────────────────

/** Waits for chokidar to complete its initial scan after watch() is called. */
const WATCHER_READY_MS = 300;

/** Extra buffer beyond debounce to account for OS file event latency. */
const EVENT_BUFFER_MS = 200;

/**
 * Create a temporary directory for testing.
 * Returns the path and a cleanup function.
 */
function makeTempDir(): { dir: string; cleanup: () => void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'livemdx-watcher-'));
  return {
    dir,
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

/**
 * Write a file inside the given directory and wait briefly for
 * the OS filesystem event to propagate to chokidar.
 */
function writeFileSync(dirPath: string, fileName: string, content = 'hello'): string {
  const fullPath = path.join(dirPath, fileName);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, content);
  return fullPath;
}

/**
 * Helper: wait for a watcher to be ready, perform an action, then wait
 * for the debounce + buffer period, returning the mock's call state.
 */
async function withWatcher(
  opts: { cwd: string; debounceMs?: number },
  action: () => void,
): Promise<{ callback: ReturnType<typeof vi.fn>; watcher: Watcher }> {
  const callback = vi.fn();
  const watcher = createWatcher({
    cwd: opts.cwd,
    onChange: callback,
    debounceMs: opts.debounceMs ?? DEBOUNCE_MS,
  });

  // Wait for chokidar to finish initial scan
  await new Promise((r) => setTimeout(r, WATCHER_READY_MS));

  action();

  // Wait for debounce + event buffer
  await new Promise((r) =>
    setTimeout(r, (opts.debounceMs ?? DEBOUNCE_MS) + EVENT_BUFFER_MS),
  );

  return { callback, watcher };
}

// ──────────────────────────────────────────────
// Tests
// ──────────────────────────────────────────────

describe('File watcher — ignore rules & debounce (CH-06)', () => {
  // ── Static utility tests (no filesystem) ──

  describe('WATCH_IGNORE_PATTERNS', () => {
    it('contains node_modules pattern', () => {
      const hasNodeModules = WATCH_IGNORE_PATTERNS.some(
        (p) => p.test('node_modules/some-pkg/file.js'),
      );
      expect(hasNodeModules).toBe(true);
    });

    it('contains .git pattern', () => {
      const hasGit = WATCH_IGNORE_PATTERNS.some(
        (p) => p.test('.git/HEAD'),
      );
      expect(hasGit).toBe(true);
    });
  });

  describe('isIgnored', () => {
    it('returns true for files inside node_modules', () => {
      expect(isIgnored('/project/node_modules/lodash/index.js')).toBe(true);
      expect(isIgnored('/project/node_modules/some-pkg/dist/main.js')).toBe(true);
    });

    it('returns true for files inside .git', () => {
      expect(isIgnored('/project/.git/config')).toBe(true);
      expect(isIgnored('/project/.git/objects/abc123')).toBe(true);
    });

    it('returns false for normal source files', () => {
      expect(isIgnored('/project/src/index.ts')).toBe(false);
      expect(isIgnored('/project/src/components/Button.tsx')).toBe(false);
      expect(isIgnored('/project/src/styles.css')).toBe(false);
    });

    it('returns false for files in a dist directory (not node_modules)', () => {
      expect(isIgnored('/project/dist/bundle.js')).toBe(false);
    });
  });

  describe('DEBOUNCE_MS', () => {
    it('is a positive number', () => {
      expect(DEBOUNCE_MS).toBeGreaterThan(0);
    });
  });

  // ── Real filesystem integration tests ──

  describe('createWatcher — real chokidar integration', () => {
    let tempDir: string;
    let cleanupDir: () => void;

    beforeEach(() => {
      const td = makeTempDir();
      tempDir = td.dir;
      cleanupDir = td.cleanup;
    });

    afterEach(async () => {
      cleanupDir();
    });

    it('returns a Watcher with close, add, and unwatch methods', () => {
      const watcher = createWatcher({
        cwd: tempDir,
        onChange: vi.fn(),
      });
      expect(watcher).toHaveProperty('close');
      expect(watcher).toHaveProperty('add');
      expect(watcher).toHaveProperty('unwatch');
      expect(typeof watcher.close).toBe('function');
      expect(typeof watcher.add).toBe('function');
      expect(typeof watcher.unwatch).toBe('function');
      // Clean up — close is async but we fire-and-forget in test teardown
      watcher.close();
    });

    it('CH-06: ignores files inside node_modules (real FS)', async () => {
      const { callback, watcher } = await withWatcher(
        { cwd: tempDir },
        () => {
          // Create a file inside node_modules — should be ignored
          writeFileSync(tempDir, 'node_modules/some-pkg/index.js', 'export const x = 1;');
        },
      );

      expect(callback).not.toHaveBeenCalled();
      await watcher.close();
    });

    it('triggers onChange when a regular file is created', async () => {
      const { callback, watcher } = await withWatcher(
        { cwd: tempDir },
        () => {
          writeFileSync(tempDir, 'src/index.mdx', '# Hello');
        },
      );

      expect(callback).toHaveBeenCalledTimes(1);
      const callArg = callback.mock.calls[0][0];
      expect(callArg).toHaveProperty('path');
      expect(typeof callArg.path).toBe('string');
      await watcher.close();
    });

    it('triggers onChange when a regular file is modified', async () => {
      // Pre-create a file before the watcher starts (ignoreInitial: true
      // means it won't fire for existing files).
      writeFileSync(tempDir, 'src/index.mdx', '# Initial');

      const { callback, watcher } = await withWatcher(
        { cwd: tempDir },
        () => {
          // Modify the existing file
          fs.writeFileSync(path.join(tempDir, 'src/index.mdx'), '# Updated');
        },
      );

      expect(callback).toHaveBeenCalledTimes(1);
      await watcher.close();
    });

    it('debounces rapid successive changes into a single callback', async () => {
      const SHORT_DEBOUNCE = 300;
      const callback = vi.fn();
      const watcher = createWatcher({
        cwd: tempDir,
        onChange: callback,
        debounceMs: SHORT_DEBOUNCE,
      });

      await new Promise((r) => setTimeout(r, WATCHER_READY_MS));

      // Write an initial file first so subsequent writes are 'change' events
      writeFileSync(tempDir, 'src/file.mdx', '# 1');
      // Wait for chokidar to pick up the first add
      await new Promise((r) => setTimeout(r, SHORT_DEBOUNCE + EVENT_BUFFER_MS));
      callback.mockClear();

      // Rapidly modify the file 3 times within the debounce window
      const filePath = path.join(tempDir, 'src/file.mdx');
      fs.writeFileSync(filePath, '# 2');
      await new Promise((r) => setTimeout(r, 80));
      fs.writeFileSync(filePath, '# 3');
      await new Promise((r) => setTimeout(r, 80));
      fs.writeFileSync(filePath, '# 4');

      // Wait for debounce window + buffer
      await new Promise((r) => setTimeout(r, SHORT_DEBOUNCE + EVENT_BUFFER_MS));

      expect(callback).toHaveBeenCalledTimes(1);
      await watcher.close();
    });

    it('unwatch prevents events from a previously added directory', async () => {
      const EXTRA_DIR = path.join(tempDir, 'extra');
      fs.mkdirSync(EXTRA_DIR, { recursive: true });

      const callback = vi.fn();
      const watcher = createWatcher({
        cwd: tempDir,
        onChange: callback,
        debounceMs: DEBOUNCE_MS,
      });

      await new Promise((r) => setTimeout(r, WATCHER_READY_MS));

      // Add extra dir, then immediately unwatch it
      watcher.add(EXTRA_DIR);
      watcher.unwatch(EXTRA_DIR);

      // Write a file in the unwatched directory
      writeFileSync(EXTRA_DIR, 'ignored.mdx', '# should not fire');

      await new Promise((r) => setTimeout(r, DEBOUNCE_MS + EVENT_BUFFER_MS));

      expect(callback).not.toHaveBeenCalled();
      await watcher.close();
    });

    it('close stops all watching and cleans up', async () => {
      const callback = vi.fn();
      const watcher = createWatcher({
        cwd: tempDir,
        onChange: callback,
      });

      await new Promise((r) => setTimeout(r, WATCHER_READY_MS));

      // Close the watcher before making changes
      await watcher.close();

      // Write a file after close — should never fire
      writeFileSync(tempDir, 'src/after-close.mdx', '# after close');

      await new Promise((r) => setTimeout(r, DEBOUNCE_MS + EVENT_BUFFER_MS));

      expect(callback).not.toHaveBeenCalled();
    });

    it('handles multi-directory watch correctly', async () => {
      const DIR_A = path.join(tempDir, 'proj-a');
      const DIR_B = path.join(tempDir, 'proj-b');
      fs.mkdirSync(DIR_A, { recursive: true });
      fs.mkdirSync(DIR_B, { recursive: true });

      const callback = vi.fn();
      const watcher = createWatcher({
        cwd: tempDir,
        onChange: callback,
        debounceMs: DEBOUNCE_MS,
      });

      await new Promise((r) => setTimeout(r, WATCHER_READY_MS));

      // Add both directories
      watcher.add(DIR_A);
      watcher.add(DIR_B);

      // Write a file in each
      writeFileSync(DIR_A, 'a.mdx', '# A');
      writeFileSync(DIR_B, 'b.mdx', '# B');

      await new Promise((r) => setTimeout(r, DEBOUNCE_MS + EVENT_BUFFER_MS));

      // Both writes happen within the same debounce window, so only one callback
      // (the last event path wins — this is expected debounce behavior)
      expect(callback).toHaveBeenCalledTimes(1);

      await watcher.close();
    });

    it('honors custom debounceMs', async () => {
      const CUSTOM_DEBOUNCE = 100;
      const callback = vi.fn();
      const watcher = createWatcher({
        cwd: tempDir,
        onChange: callback,
        debounceMs: CUSTOM_DEBOUNCE,
      });

      await new Promise((r) => setTimeout(r, WATCHER_READY_MS));

      writeFileSync(tempDir, 'src/quick.mdx', '# quick');

      // Should fire before the default debounce would
      await new Promise((r) => setTimeout(r, CUSTOM_DEBOUNCE + EVENT_BUFFER_MS));

      expect(callback).toHaveBeenCalledTimes(1);
      await watcher.close();
    });
  });
});