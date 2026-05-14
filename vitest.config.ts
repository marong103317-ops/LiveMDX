import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/*/src/**/*.test.ts'],
    exclude: ['packages/vscode/**'],
    env: {
      LIVEMDX_INLINE_COMPILE: '1',
    },
  },
});
