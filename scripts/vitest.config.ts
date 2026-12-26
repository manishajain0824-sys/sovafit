import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // signup-undo.test.ts runs the website's own server code: the same two aliases as apps/web/vitest.config.ts.
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('../apps/web/src', import.meta.url)),
      'server-only': fileURLToPath(new URL('../apps/web/node_modules/server-only/empty.js', import.meta.url)),
    },
  },
  test: {
    include: ['*.test.ts'],
    exclude: ['*.unit.test.ts', 'node_modules/**'],
    globalSetup: ['./vitest.global-setup.ts'],
    testTimeout: 30_000,
  },
});
