import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    alias: [
      { find: /^@minderal\/core$/, replacement: fileURLToPath(new URL('../../core/src/index.ts', import.meta.url)) },
      { find: /^@minderal\/core\/server$/, replacement: fileURLToPath(new URL('../../core/src/server.ts', import.meta.url)) },
      { find: /^@minderal\/core\/testing$/, replacement: fileURLToPath(new URL('../../core/src/testing.ts', import.meta.url)) },
    ],
  },
  test: { environment: 'node', testTimeout: 30_000, include: ['tests/**/*.test.ts'] },
})
