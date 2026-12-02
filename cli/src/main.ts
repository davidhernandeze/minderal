#!/usr/bin/env node
import { resolve } from 'node:path'
import { ControlApi, type Listen } from './api.js'
import { option, parseArgs, type Parsed } from './args.js'
import { ClusterHost } from './host.js'
import { logger } from './log.js'
import { runNode } from './node.js'
import { OrchestratorState } from './state.js'

/**
 * `minderal` (cli.md): `minderal orchestrator` hosts orchestrators; `minderal node` runs one node of one cluster.
 */

const USAGE = `minderal orchestrator [--data <dir>] [--host <host>] [--port <port>] [--public-url <url>]
minderal orchestrator token --reset [--data <dir>]
minderal orchestrator invite [--data <dir>]
minderal node --orchestrator <url> --cluster <id> --token=<token> [--capabilities <ids>] [--no-copy] [--name <name>] [--data <dir>]`

/** CLI-1.3: `./minderal-data` unless `--data` names another directory. */
function dataDir(parsed: Parsed): string {
  return resolve(option(parsed, 'data') ?? 'minderal-data')
}

async function orchestrator(parsed: Parsed, out: (line: string) => void): Promise<number> {
  const [, sub] = parsed.words
  const dir = dataDir(parsed)
  if (sub === 'token' || sub === 'invite') {
    const state = await openState(dir)
    try {
      if (sub === 'token') {
        if (parsed.options.get('reset') !== true) throw new Error('minderal orchestrator token --reset makes a new operator token')
        out(`operator token   (shown once) ${await state.resetOperatorToken()}`)
      } else out(`add a dataset    ${state.base ?? '<base>'}/${state.id}?add=${await state.invite('add', null)}`)
      return 0
    } finally {
      await state.close()
    }
  }
  if (sub !== undefined) throw new Error(USAGE)
  const log = logger(dir, 'orchestrator')
  const state = await openState(dir)
  const host = new ClusterHost(state, dir, log)
  const api = new ControlApi(state, host)
  api.onError = (error) => log(`error: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`)
  const port = option(parsed, 'port')
  const listen: Listen = {
    ...(option(parsed, 'host') === undefined ? {} : { host: option(parsed, 'host') as string }),
    ...(port === undefined ? {} : { port: Number(port) }),
    ...(option(parsed, 'public-url') === undefined ? {} : { publicUrl: option(parsed, 'public-url') as string }),
  }
  let url: string
  try {
    url = await api.start(listen)
  } catch (error) {
    await state.close()
    throw error
  }
  log(`orchestrator ${state.id} serving at ${url}`)
  await host.restore()
  out(`orchestrator id  ${state.id}`)
  out(`url              ${url}`)
  // CLI-2.2: the operator token and the first dataset invitation, printed once, never logged
  if (state.founding !== undefined) {
    out(`operator token   (shown once) ${state.founding.operatorToken}`)
    out(`add a dataset    ${url}?add=${state.founding.addToken}`)
  }
  const stop = async (): Promise<void> => {
    log('stopping')
    await api.stop()
    await host.stop()
    await state.close()
    process.exit(0)
  }
  process.once('SIGTERM', () => void stop())
  process.once('SIGINT', () => void stop())
  return -1
}

/** CLI-7.1: one node of one cluster, until it is stopped. */
async function node(parsed: Parsed, out: (line: string) => void): Promise<number> {
  const orchestratorUrl = option(parsed, 'orchestrator')
  const cluster = option(parsed, 'cluster')
  if (orchestratorUrl === undefined || cluster === undefined) throw new Error(USAGE)
  const dir = dataDir(parsed)
  const log = logger(dir, 'node')
  const capabilities = option(parsed, 'capabilities')?.split(',').map((id) => id.trim()).filter((id) => id !== '')
  const running = await runNode(
    {
      orchestrator: orchestratorUrl,
      cluster,
      token: option(parsed, 'token'),
      capabilities,
      copy: parsed.options.get('no-copy') !== true,
      data: dir,
      name: option(parsed, 'name'),
    },
    log,
  )
  out(`node ${running.core.nodeId} of cluster ${cluster}`)
  const stop = async (): Promise<void> => {
    log('stopping')
    await running.stop().catch(() => undefined)
    process.exit(0)
  }
  process.once('SIGTERM', () => void stop())
  process.once('SIGINT', () => void stop())
  // a node the orchestrator spawned stops with it, even when it was killed (CLI-7.2)
  const parent = Number(process.env['MINDERAL_ORCHESTRATOR_PID'])
  if (Number.isInteger(parent) && parent > 0) {
    setInterval(() => {
      if (process.ppid !== parent) void stop()
    }, 1000).unref()
  }
  return -1
}

async function openState(dir: string): Promise<OrchestratorState> {
  try {
    return await OrchestratorState.open(dir)
  } catch (error) {
    if (String(error).includes('LOCK')) throw new Error(`${dir} is in use: stop the orchestrator that runs there first`)
    throw error
  }
}

export async function main(argv: readonly string[], out: (line: string) => void = console.log): Promise<number> {
  const parsed = parseArgs(argv)
  const [mode] = parsed.words
  if (mode === 'orchestrator') return orchestrator(parsed, out)
  if (mode === 'node') return node(parsed, out)
  out(USAGE)
  return mode === undefined || parsed.options.get('help') === true ? 0 : 2
}

// run as the `minderal` command
if (process.argv[1] !== undefined && /main\.(ts|js)$/.test(process.argv[1])) {
  main(process.argv.slice(2)).then(
    (code) => {
      if (code >= 0) process.exit(code)
    },
    (error: unknown) => {
      console.error(error instanceof Error ? error.message : String(error))
      process.exit(1)
    },
  )
}
