import { fileURLToPath } from 'node:url'
import { playwright } from '@vitest/browser-playwright'
import { defineConfig } from 'vitest/config'

const againstDist = process.env.MINDERAL_TARGET === 'dist'
const entry = fileURLToPath(new URL(againstDist ? 'dist/index.js' : 'src/index.ts', import.meta.url))
const testingEntry = fileURLToPath(new URL(againstDist ? 'dist/testing.js' : 'src/testing.ts', import.meta.url))
const serverEntry = fileURLToPath(new URL(againstDist ? 'dist/server.js' : 'src/server.ts', import.meta.url))
const include = againstDist ? ['tests/e2e/**/*.test.ts'] : ['tests/**/*.test.ts']
const exclude = process.env.MINDERAL_TEST_COUCHDB_URL === undefined ? ['tests/**/*.couchdb.test.ts'] : []
/** Tests that read the source tree or use Node.js APIs by design, such as the static scan (DS-13.10 T1). */
const nodejsOnly = ['tests/**/*.nodejs.test.ts']

export default defineConfig({
  resolve: {
    alias: [
      { find: /^@minderal\/core\/testing$/, replacement: testingEntry },
      { find: /^@minderal\/core\/server$/, replacement: serverEntry },
      { find: /^@minderal\/core$/, replacement: entry },
    ],
  },
  test: {
    globalSetup: ['tests/setup/httpServer.ts', 'tests/setup/couchdb.ts', 'tests/setup/clusterHarness.ts'],
    projects: [
      {
        extends: true,
        test: {
          name: 'nodejs',
          environment: 'node',
          include,
          exclude,
          provide: { runtime: 'nodejs' },
        },
      },
      {
        extends: true,
        test: {
          name: 'browser',
          include,
          exclude: [...exclude, ...nodejsOnly],
          provide: { runtime: 'browser' },
          browser: {
            enabled: true,
            headless: true,
            provider: playwright(),
            instances: [{ browser: 'chromium' }],
          },
        },
      },
    ],
  },
})
