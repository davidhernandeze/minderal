import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { TestProject } from 'vitest/node'
import { attachDataset, createDataset } from '../../../core/src/index.js'

/**
 * Real orchestrators of the CLI (cli.md §2) for the renderer's tests, started once in Node.js:
 *
 *   inject('orchestratorInvitation')  →  `<base>/<orchestrator id>?add=<token>`: a browser starts a cluster with it
 *                                        (core-ui.md UI-7.1); one attach uses it up
 *   inject('joinInvitation')          →  a user invitation of another orchestrator's cluster, which a Node.js dataset
 *                                        attached to, its admin ana (app.md APP-7.2)
 *   inject('joinDeviceLink')          →  a device link of that cluster, made by ana (APP-7.3)
 *   inject('joinCluster')             →  that cluster's id
 *   inject('adminDeviceLink')         →  another device link by ana: a browser joins as a node of hers, an admin's (UI-7.3)
 *   inject('adminDeviceLinkTwo')      →  one more, for another test
 */
const cli = fileURLToPath(new URL('../../../cli/', import.meta.url))

export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const data = await mkdtemp(join(tmpdir(), 'minderal-web-orchestrator-'))
  const child: ChildProcess = spawn(join(cli, 'node_modules/.bin/tsx'), [join(cli, 'src/main.ts'), 'orchestrator', '--data', data, '--port', '0'], { cwd: cli })
  let out = ''
  child.stdout?.on('data', (chunk: Buffer) => (out += chunk.toString()))
  child.stderr?.on('data', (chunk: Buffer) => (out += chunk.toString()))
  const started = Date.now()
  while (!/add a dataset\s+\S+/.test(out)) {
    if (child.exitCode !== null) throw new Error(`the orchestrator exited: ${out}`)
    if (Date.now() - started > 30_000) throw new Error(`the orchestrator did not start: ${out}`)
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  project.provide('orchestratorInvitation', /add a dataset\s+(\S+)/.exec(out)![1]!)
  const second = await start()
  const home = await mkdtemp(join(tmpdir(), 'minderal-web-joined-'))
  const own = await createDataset({ home })
  const ana = await attachDataset(own, second.invitation, { home, admin: { username: 'ana', password: 'ana-password-1' } })
  const cluster = ana.datasetId
  await ana.close()
  const endpoint = `${second.url}/clusters/${cluster}`
  const session = ((await post(`${second.url}/login`, undefined, { username: 'ana', password: 'ana-password-1' }))['sessions'] as { token: string }[])[0]!.token
  project.provide('joinInvitation', (await post(`${endpoint}/users/invite`, session, { roles: [] }))['url'] as string)
  project.provide('joinDeviceLink', (await post(`${endpoint}/link`, session))['url'] as string)
  project.provide('joinCluster', cluster)
  project.provide('adminDeviceLink', (await post(`${endpoint}/link`, session))['url'] as string)
  project.provide('adminDeviceLinkTwo', (await post(`${endpoint}/link`, session))['url'] as string)
  // a user who is no admin, and a device link of theirs
  const invite = new URL((await post(`${endpoint}/users/invite`, session, { roles: [] }))['url'] as string).searchParams.get('invite')!
  await post(`${endpoint}/users`, invite, { username: 'bea', password: 'bea-password-1' })
  const member = ((await post(`${second.url}/login`, undefined, { username: 'bea', password: 'bea-password-1' }))['sessions'] as { token: string }[])[0]!.token
  project.provide('memberDeviceLink', (await post(`${endpoint}/link`, member))['url'] as string)
  return async () => {
    for (const one of [child, second.child]) {
      const exited = new Promise((resolve) => one.once('exit', resolve))
      one.kill('SIGTERM')
      await exited
    }
    await rm(data, { recursive: true, force: true })
    await rm(second.data, { recursive: true, force: true })
    await rm(home, { recursive: true, force: true })
  }

  /** Another orchestrator: its URL and the dataset invitation it prints. */
  async function start(): Promise<{ child: ChildProcess; data: string; url: string; invitation: string }> {
    const dir = await mkdtemp(join(tmpdir(), 'minderal-web-orchestrator-'))
    const process = spawn(join(cli, 'node_modules/.bin/tsx'), [join(cli, 'src/main.ts'), 'orchestrator', '--data', dir, '--port', '0'], { cwd: cli })
    let printed = ''
    process.stdout?.on('data', (chunk: Buffer) => (printed += chunk.toString()))
    const begun = Date.now()
    while (!/add a dataset\s+\S+/.test(printed)) {
      if (process.exitCode !== null) throw new Error(`the orchestrator exited: ${printed}`)
      if (Date.now() - begun > 30_000) throw new Error(`the orchestrator did not start: ${printed}`)
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    return { child: process, data: dir, url: /url\s+(\S+)/.exec(printed)![1]!, invitation: /add a dataset\s+(\S+)/.exec(printed)![1]! }
  }
}

async function post(url: string, token: string | undefined, body?: unknown): Promise<Record<string, unknown>> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { ...(token === undefined ? {} : { authorization: `Bearer ${token}` }), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const json = (await response.json()) as Record<string, unknown>
  if (!response.ok) throw new Error(`${url}: ${JSON.stringify(json)}`)
  return json
}
