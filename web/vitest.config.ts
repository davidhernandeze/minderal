import { fileURLToPath, URL } from 'node:url'
import { playwright } from '@vitest/browser-playwright'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vitest/config'

/**
 * The renderer's tests, in Chromium: what the core works out, drawn. Some write on another node of the core's cluster
 * harness and watch the page change.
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
    globalSetup: ['../core/tests/setup/clusterHarness.ts', './tests/setup/orchestrator.ts'],
    provide: { runtime: 'browser' },
    browser: {
      enabled: true,
      headless: true,
      provider: playwright(),
      instances: [{ browser: 'chromium' }],
    },
  },
})
