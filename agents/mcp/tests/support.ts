import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Client, InMemoryTransport } from '@modelcontextprotocol/client'
import { configFrom, type Config } from '../src/config.js'
import { Context } from '../src/context.js'
import { buildServer } from '../src/server.js'
import { Store } from '../src/state.js'

const cli = fileURLToPath(new URL('../../../cli/', import.meta.url))
const running: ChildProcess[] = []
const homes: string[] = []
const contexts: Context[] = []

export async function temporary(prefix = 'minderal-mcp-test-'): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  homes.push(dir)
  return dir
}

/** Starts `minderal orchestrator` from cli/, and gives its URL and the dataset invitation it prints on its first start (CLI-2.2). */
export async function orchestrator(): Promise<{ url: string; add: string }> {
  const dir = await temporary('minderal-mcp-orch-')
  const child = spawn(join(cli, 'node_modules/.bin/tsx'), [join(cli, 'src/main.ts'), 'orchestrator', '--data', dir, '--port', '0'], { cwd: cli })
  running.push(child)
  let out = ''
  child.stdout.on('data', (chunk: Buffer) => (out += chunk.toString()))
  child.stderr.on('data', (chunk: Buffer) => (out += chunk.toString()))
  const started = Date.now()
  while (!(out.includes('url ') && out.includes('add a dataset'))) {
    if (child.exitCode !== null) throw new Error(`the orchestrator exited: ${out}`)
    if (Date.now() - started > 30_000) throw new Error(`the orchestrator did not start: ${out}`)
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  await new Promise((resolve) => setTimeout(resolve, 150))
  const lines = new Map(out.trim().split('\n').map((line) => [line.slice(0, 16).trim(), line.slice(17).trim()] as [string, string]))
  return { url: lines.get('url')!, add: lines.get('add a dataset')! }
}

export interface Connected {
  readonly client: Client
  readonly ctx: Context
  /** Calls a tool and gives its JSON, failing on an error result unless allowed. */
  call(name: string, args?: Record<string, unknown>, options?: { error?: boolean }): Promise<Record<string, any>>
  close(): Promise<void>
}

/** A server over an in-memory transport, as a client sees it. */
export async function connect(env: Record<string, string>, argv: readonly string[] = []): Promise<Connected> {
  const config: Config = configFrom(argv, { MINDERAL_MCP_READY_TIMEOUT_MS: '60000', ...env })
  const store = await Store.open(config.home)
  const ctx = new Context(config, store)
  contexts.push(ctx)
  const server = buildServer(ctx)
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair()
  await server.connect(serverSide)
  const client = new Client({ name: 'minderal-mcp-test', version: '0' })
  await client.connect(clientSide)
  return {
    client,
    ctx,
    async call(name, args = {}, options = {}) {
      const result = await client.callTool({ name, arguments: args })
      const text = (result.content as { type: string; text: string }[])[0]?.text ?? '{}'
      const value = JSON.parse(text) as Record<string, any>
      if ((result.isError === true) !== (options.error === true)) throw new Error(`${name} ${result.isError === true ? 'failed' : 'did not fail'}: ${text}`)
      return value
    },
    async close() {
      await client.close().catch(() => undefined)
      await ctx.connections.closeAll()
    },
  }
}

export async function cleanUp(): Promise<void> {
  for (const ctx of contexts.splice(0)) await ctx.connections.closeAll()
  await Promise.all(
    running.splice(0).map(async (child) => {
      if (child.exitCode !== null || child.signalCode !== null) return
      const exit = new Promise((resolve) => child.once('exit', resolve))
      child.kill('SIGTERM')
      const timer = setTimeout(() => child.kill('SIGKILL'), 15_000)
      await exit
      clearTimeout(timer)
    }),
  )
  for (const dir of homes.splice(0)) await rm(dir, { recursive: true, force: true }).catch(() => undefined)
}
