import { defineConfig } from 'vitest/config';

// End-to-end suites: real browser + real server code, fake database/model. Run with `npm run test:e2e`.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/e2e/**/*.e2e.mjs'],
    testTimeout: 60_000,
    hookTimeout: 60_000,
    fileParallelism: false,
  },
});
