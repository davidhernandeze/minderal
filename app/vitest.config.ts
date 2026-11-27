import { fileURLToPath, URL } from 'node:url'
import { playwright } from '@vitest/browser-playwright'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vitest/config'

/**
 * The renderer's tests, in Chromium (docs/implementation.md: both runtimes for the core, the browser for
 * what is drawn). They use the core's cluster harness, so a test can write on another node and watch the
 * page change.
 */
export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: [
      { find: /^@minderal\/core\/testing$/, replacement: fileURLToPath(new URL('../core/src/testing.ts', import.meta.url)) },
      { find: /^@minderal\/core$/, replacement: fileURLToPath(new URL('../core/src/index.ts', import.meta.url)) },
    ],
  },
  server: { fs: { allow: ['..'] } },
  test: {
    include: ['tests/**/*.test.ts'],
    globalSetup: ['../core/tests/setup/clusterHarness.ts'],
    provide: { runtime: 'browser' },
    browser: {
      enabled: true,
      headless: true,
      provider: playwright(),
      instances: [{ browser: 'chromium' }],
    },
  },
})
