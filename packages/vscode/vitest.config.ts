import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    // VSCode tests are mock-based — no VS Code runtime needed
  },
});