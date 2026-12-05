import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const core = (file: string) => fileURLToPath(new URL(`../../core/src/${file}`, import.meta.url))

export default defineConfig({
  resolve: {
    alias: [
      { find: /^@minderal\/core\/server$/, replacement: core('server.ts') },
      { find: /^@minderal\/core\/testing$/, replacement: core('testing.ts') },
      { find: /^@minderal\/core$/, replacement: core('index.ts') },
      { find: /^@minderal\/kit$/, replacement: fileURLToPath(new URL('../kit/src/index.ts', import.meta.url)) },
    ],
  },
  test: {
    environment: 'node',
    testTimeout: 120_000,
    hookTimeout: 60_000,
    include: ['tests/**/*.test.ts'],
    fileParallelism: false,
  },
})
