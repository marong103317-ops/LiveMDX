import { defineConfig } from 'vitest/config';

/**
 * E2E-specific Vitest configuration.
 *
 * Separate from the root vitest.config.ts because E2E tests live under
 * `e2e/` (outside `src/`) and require longer timeouts for browser
 * automation via Playwright.
 *
 * Usage:
 *   npx vitest run --config vitest.e2e.config.ts
 */
export default defineConfig({
  test: {
    /** Only pick up test files under the e2e directory. */
    include: ['e2e/**/*.test.ts'],

    /**
     * 30-second timeout — E2E tests launch a real browser and may involve
     * network-bound operations (page.goto, script evaluation).
     */
    testTimeout: 30_000,

    /** Enable global test APIs (describe, it, expect, etc.) without imports. */
    globals: true,

    /**
     * Use inline compilation (no Worker thread) for E2E tests that invoke
     * the compiler. This avoids needing a pre-built dist/worker.cjs and
     * keeps E2E tests self-contained.
     */
    env: {
      LIVEMDX_INLINE_COMPILE: '1',
    },

    /**
     * Run E2E test files in a single fork process (serial execution).
     * Multiple test files start daemons that bind to 127.0.0.1 — running
     * them concurrently causes EADDRINUSE port conflicts.
     */
    pool: 'forks',
    maxWorkers: 1,
    minWorkers: 1,
  },
});
