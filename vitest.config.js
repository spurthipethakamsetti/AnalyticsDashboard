import { defineConfig } from 'vitest/config';

// One runner for server (node) and client (jsdom, via a per-file docblock) tests.
export default defineConfig({
  esbuild: { jsx: 'automatic' },
  test: { environment: 'node', passWithNoTests: true },
});
