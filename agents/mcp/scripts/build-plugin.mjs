#!/usr/bin/env node
/**
 * Builds agents/plugin/server/minderal-mcp.mjs: the MCP server with the kit and the core in one file, so the Claude Code
 * plugin runs on its own once copied out of this repository. The PouchDB packages stay outside the bundle (leveldown
 * is native): agents/plugin/package.json lists them, and Claude Code installs them in the plugin.
 *
 *   node scripts/build-plugin.mjs           writes the bundle
 *   node scripts/build-plugin.mjs --check   fails when the committed bundle is not what the sources build
 */
import { createHash } from 'node:crypto'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

/** The repository, and agents/ in it (mcp/, kit/ and plugin/). */
const root = fileURLToPath(new URL('../../../', import.meta.url))
const agents = join(root, 'agents')
const outfile = join(agents, 'plugin/server/minderal-mcp.mjs')

/** What the core needs at run time and the bundle leaves to plugin/package.json. */
export const EXTERNAL = ['pouchdb-adapter-http', 'pouchdb-adapter-indexeddb', 'pouchdb-adapter-leveldb', 'pouchdb-core', 'pouchdb-replication']

const SOURCES = {
  '@minderal/core': 'core/src/index.ts',
  '@minderal/core/testing': 'core/src/testing.ts',
  '@minderal/core/server': 'core/src/server.ts',
  '@minderal/kit': 'agents/kit/src/index.ts',
}

/** The packages of this repository, from their sources: no dist needs building first. */
const sources = {
  name: 'minderal-sources',
  setup(context) {
    context.onResolve({ filter: /^@minderal\// }, (args) => {
      const file = SOURCES[args.path]
      if (file === undefined) return { errors: [{ text: `No source for ${args.path}` }] }
      return { path: join(root, file) }
    })
  },
}

const result = await build({
  absWorkingDir: root,
  entryPoints: [join(agents, 'mcp/src/main.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  write: false,
  outfile,
  external: EXTERNAL,
  plugins: [sources],
  minifyWhitespace: true,
  minifySyntax: true,
  keepNames: true,
  legalComments: 'none',
  charset: 'utf8',
  // CommonJS packages bundled into an ES module still call require
  banner: { js: "import { createRequire as __minderalRequire } from 'node:module';const require = __minderalRequire(import.meta.url);" },
  logLevel: 'warning',
})

const built = result.outputFiles[0].contents
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex').slice(0, 16)

if (process.argv.includes('--check')) {
  const committed = await readFile(outfile).catch(() => Buffer.alloc(0))
  if (hash(committed) !== hash(built)) {
    process.stderr.write(`agents/plugin/server/minderal-mcp.mjs is stale (${hash(committed)}, sources build ${hash(built)}): run npm run build:plugin in agents/mcp/\n`)
    process.exit(1)
  }
  process.stdout.write(`plugin bundle up to date (${hash(built)})\n`)
} else {
  await mkdir(dirname(outfile), { recursive: true })
  await writeFile(outfile, built, { mode: 0o755 })
  process.stdout.write(`wrote agents/plugin/server/minderal-mcp.mjs (${(built.length / 1024).toFixed(0)} KiB, ${hash(built)})\n`)
}
