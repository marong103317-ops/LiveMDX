// ref: docs/design/decisions.md #issue-3
// Chokidar wrapper with debounce and ignore-pattern integration.
//
// createWatcher wraps chokidar.watch() and layers on a debounce mechanism
// so rapid successive file changes (e.g. editor auto-save) only trigger
// a single onChange callback after the debounce window expires.
//
// Integration with Channel Manager:
//   The onChange callback produced here is consumed by the Channel Manager's
//   makeFileChangeHandler, which reads the changed file as MDX and calls
//   compile({ cwd, mdx, channel }) via the dispatcher.

import chokidar from 'chokidar';

// ──────────────────────────────────────────────
// Constants
// ──────────────────────────────────────────────

/** Default debounce duration (ms) for batching rapid file changes. */
export const DEBOUNCE_MS = 300;

/**
 * Patterns used by isIgnored() to exclude directories from file watching.
 * These are passed to chokidar's `ignored` option and also exported
 * for external use (e.g. CLI validation, UI feedback).
 */
export const WATCH_IGNORE_PATTERNS: RegExp[] = [
  /node_modules/,
  /\.git\//,
];

// ──────────────────────────────────────────────
// Utility
// ──────────────────────────────────────────────

/**
 * Determine whether a file path should be excluded from watching.
 * Normalizes backslashes to forward slashes before testing.
 *
 * @param filePath - Absolute or relative file path to check
 * @returns true if the path matches any WATCH_IGNORE_PATTERNS entry
 */
export function isIgnored(filePath: string): boolean {
  const normalized = filePath.replace(/\\/g, '/');
  return WATCH_IGNORE_PATTERNS.some((p) => p.test(normalized));
}

// ──────────────────────────────────────────────
// Types
// ──────────────────────────────────────────────

/** Options passed to createWatcher. */
export interface WatcherOptions {
  /** Root directory to watch (chokidar's cwd). */
  cwd: string;
  /** Called after the debounce window with the last changed path. */
  onChange: (event: { path: string }) => void;
  /** Debounce duration in ms. Defaults to DEBOUNCE_MS (300). */
  debounceMs?: number;
}

/**
 * Public interface returned by createWatcher.
 *
 * Design note: we use `add` / `unwatch` (matching chokidar's own naming)
 * rather than `watch` / `unwatch` to avoid confusion with the top-level
 * `chokidar.watch()` factory function and with the older stub API.
 */
export interface Watcher {
  /** Stop watching all paths and release resources. */
  close(): Promise<void>;
  /** Add a directory (or file) to the watch set. */
  add(dir: string): void;
  /** Remove a directory (or file) from the watch set. */
  unwatch(dir: string): void;
}

// ──────────────────────────────────────────────
// Implementation
// ──────────────────────────────────────────────

/**
 * Create a file watcher backed by chokidar.
 *
 * Watches the given cwd for file changes (add, change, unlink). Events
 * are batched via a debounce timer: if multiple changes occur within
 * `debounceMs` milliseconds, only the last one triggers onChange.
 *
 * Files matching WATCH_IGNORE_PATTERNS (node_modules, .git/) are excluded
 * by chokidar itself, so they never reach the debounce layer.
 *
 * @param opts - WatcherOptions with cwd, onChange callback, and optional debounceMs
 * @returns A Watcher with close(), add(), and unwatch() methods
 *
 * @example
 * ```ts
 * const watcher = createWatcher({
 *   cwd: '/project/src',
 *   onChange: ({ path }) => console.log('changed:', path),
 *   debounceMs: 500,
 * });
 * // later:
 * await watcher.close();
 * ```
 */
export function createWatcher(opts: WatcherOptions): Watcher {
  const debounceMs = opts.debounceMs ?? DEBOUNCE_MS;
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let lastPath = '';

  /**
   * Internal chokidar FSWatcher instance.
   * ignoreInitial: true ensures existing files at startup don't fire events.
   * ignored is a function delegating to isIgnored for consistency.
   */
  const fsw = chokidar.watch(opts.cwd, {
    ignored: (testPath: string) => isIgnored(testPath),
    ignoreInitial: true,
  });

  /**
   * Debounced event handler.
   * Resets the timer on every event and fires onChange only after
   * the debounce window has elapsed with no further events.
   */
  fsw.on('all', (_event: string, path: string) => {
    lastPath = path;
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      opts.onChange({ path: lastPath });
    }, debounceMs);
  });

  return {
    /**
     * Stop watching all paths, clear the debounce timer,
     * and release chokidar's internal resources.
     */
    async close(): Promise<void> {
      if (debounceTimer) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      await fsw.close();
    },

    /**
     * Add a directory or file to the watch set.
     * Delegates directly to chokidar's FSWatcher.add().
     */
    add(dir: string): void {
      fsw.add(dir);
    },

    /**
     * Remove a directory or file from the watch set.
     * Delegates directly to chokidar's FSWatcher.unwatch().
     */
    unwatch(dir: string): void {
      fsw.unwatch(dir);
    },
  };
}