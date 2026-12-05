#!/usr/bin/env node
import { resolve } from 'node:path'
import { ControlApi, type Listen } from './api.js'
import { option, parseArgs, type Parsed } from './args.js'
import { ClusterHost } from './host.js'
import { logger } from './log.js'
import { nodeLink, runNode, spawnedNode } from './node.js'
import { OrchestratorState } from './state.js'

/**
 * `minderal` (cli.md): `minderal orchestrator` hosts orchestrators; `minderal node` runs one node of one cluster.
 */

const USAGE = `minderal orchestrator [--data <dir>] [--host <host>] [--port <port>] [--public-url <url>]
minderal orchestrator token --reset [--data <dir>]
minderal orchestrator invite [--data <dir>]
minderal node '<orchestrator url>?cluster=<id>&token=<token>' [--data <dir>]`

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

/**
 * CLI-7.1: one node of one cluster, until it is stopped, from one URL: the orchestrator's, with the cluster and the token
 * as its parameters, and `--data`, where it keeps its state (CLI-1.3). A node its orchestrator spawns is given its name,
 * its capabilities and whether it holds a copy in `MINDERAL_NODE` (CLI-7.2); any other has everything its runtime
 * implements.
 */
async function node(parsed: Parsed, out: (line: string) => void): Promise<number> {
  const [, given, ...rest] = parsed.words
  if (given === undefined || rest.length > 0 || [...parsed.options.keys()].some((name) => name !== 'data') || parsed.options.get('data') === true) throw new Error(USAGE)
  let link: ReturnType<typeof nodeLink>
  try {
    link = nodeLink(given)
  } catch (error) {
    throw new Error(`${error instanceof Error ? error.message : String(error)}\n${USAGE}`)
  }
  const spawned = spawnedNode(process.env['MINDERAL_NODE'])
  const dir = dataDir(parsed)
  const log = logger(dir, 'node')
  const cluster = link.cluster
  const running = await runNode(
    {
      orchestrator: link.orchestrator,
      cluster,
      token: link.token,
      capabilities: spawned?.capabilities,
      copy: spawned?.copy ?? true,
      data: dir,
      name: spawned?.name,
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
