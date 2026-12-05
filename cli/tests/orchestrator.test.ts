import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { baseOf } from '../src/api.js'
import { DEFAULT_RULES } from '../src/rules.js'
import { OrchestratorState } from '../src/state.js'
import { BACKOFF, Supervisor } from '../src/supervisor.js'
import { hashToken, ORCHESTRATOR_ID, newToken, orchestratorId } from '../src/tokens.js'

import { cleanUp, data, orchestrator, root, run, stopped, tsx, main, running } from './support.js'

/** The `minderal` command and its orchestrator (cli.md §1, §2, §3, §4, §7, §8), run as a person runs them. */

afterEach(cleanUp)

describe('cli.md §1 the program', () => {
  it('CLI-1.1: an npm package with the minderal command, for Node.js 22, on Node.js and its packages alone', async () => {
    const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')) as { name: string; bin: Record<string, string>; engines: { node: string }; dependencies: Record<string, string> }
    expect(pkg.name).toBe('minderal')
    expect(Object.keys(pkg.bin)).toEqual(['minderal'])
    expect(pkg.engines.node).toBe('>=22')
    expect(Object.keys(pkg.dependencies).filter((name) => /couch|docker|pm2|podman/i.test(name))).toEqual([])
    expect((await run(['--help'])).out).toContain('minderal orchestrator')
  })

  it('CLI-1.3: a process logs to a file under --data, and never a token', async () => {
    const dir = await data()
    const { child, lines } = await orchestrator(dir)
    expect(await stopped(child)).toBe(0)
    expect(await readdir(join(dir, 'logs'))).toEqual(['orchestrator.log'])
    const log = await readFile(join(dir, 'logs', 'orchestrator.log'), 'utf8')
    expect(log).toContain(lines.get('orchestrator id') as string)
    expect(log).not.toContain((lines.get('operator token') as string).replace('(shown once) ', ''))
  })
})

describe('cli.md §2 the orchestrator', () => {
  it('CLI-2.1, CLI-4.1: the id is 128 random bits in 26 base32 characters; a token is 32 random bytes, kept as its SHA-256', () => {
    const ids = new Set(Array.from({ length: 100 }, () => orchestratorId()))
    expect(ids.size).toBe(100)
    for (const id of ids) expect(id).toMatch(ORCHESTRATOR_ID)
    const token = newToken()
    expect(Buffer.from(token, 'base64url')).toHaveLength(32)
    expect(hashToken(token)).toMatch(/^[0-9a-f]{64}$/)
  })

  it('CLI-2.2, CLI-8.1: a first start prints the operator token and a dataset invitation once; a restart keeps the id and prints neither', async () => {
    const dir = await data()
    const first = await orchestrator(dir)
    const id = first.lines.get('orchestrator id') as string
    expect(id).toMatch(ORCHESTRATOR_ID)
    expect(first.url).toMatch(new RegExp(`^http://127\\.0\\.0\\.1:\\d+/${id}$`))
    const operator = (first.lines.get('operator token') as string).replace('(shown once) ', '')
    const add = new URL(first.lines.get('add a dataset') as string)
    expect(add.href.startsWith(`${first.url}?add=`)).toBe(true)
    const token = add.searchParams.get('add') as string
    expect(await (await fetch(`${first.url}/invitations/${token}`, { method: 'POST' })).json()).toEqual({ kind: 'add', cluster: null })
    expect(await stopped(first.child)).toBe(0)
    // only hashes are kept
    const state = await OrchestratorState.open(dir)
    expect(state.isOperator(operator)).toBe(true)
    await state.close()
    const stored = await readdir(join(dir, 'orchestrator'))
    for (const file of stored.filter((name) => name.endsWith('.log') || name.endsWith('.ldb'))) {
      const bytes = await readFile(join(dir, 'orchestrator', file))
      expect(bytes.includes(Buffer.from(operator)), file).toBe(false)
    }
    const second = await orchestrator(dir)
    expect(second.lines.get('orchestrator id')).toBe(id)
    expect(second.lines.has('operator token')).toBe(false)
    expect(second.lines.has('add a dataset')).toBe(false)
    expect((await fetch(`${second.url}/clusters`, { headers: { authorization: `Bearer ${operator}` } })).status).toBe(200)
    expect(await stopped(second.child)).toBe(0)
  })

  it('CLI-2.2: minderal orchestrator token --reset makes a new operator token, and invite a new dataset invitation', async () => {
    const dir = await data()
    const { child, lines } = await orchestrator(dir)
    const old = (lines.get('operator token') as string).replace('(shown once) ', '')
    await stopped(child)
    const reset = await run(['orchestrator', 'token', '--reset', '--data', dir])
    expect(reset.code).toBe(0)
    const fresh = reset.out.trim().split('(shown once) ')[1] as string
    const invite = await run(['orchestrator', 'invite', '--data', dir])
    expect(invite.out).toMatch(/add a dataset {4}http:\/\/127\.0\.0\.1:\d+\/[a-z2-7]{26}\?add=[A-Za-z0-9_-]{43}/)
    const restarted = await orchestrator(dir)
    expect((await fetch(`${restarted.url}/clusters`, { headers: { authorization: `Bearer ${old}` } })).status).toBe(403)
    expect((await fetch(`${restarted.url}/clusters`, { headers: { authorization: `Bearer ${fresh}` } })).status).toBe(200)
    const token = new URL(invite.out.trim().split(/\s+/).at(-1) as string).searchParams.get('add') as string
    expect((await fetch(`${restarted.url}/invitations/${token}`, { method: 'POST' })).status).toBe(200)
    // a running orchestrator holds its directory
    expect((await run(['orchestrator', 'invite', '--data', dir])).err).toContain('in use')
  })

  it('CLI-2.5: its rules, which only the operator reads and changes; a change that is no rule is refused', async () => {
    const dir = await data()
    const { lines, url } = await orchestrator(dir)
    const operator = (lines.get('operator token') as string).replace('(shown once) ', '')
    const headers = { authorization: `Bearer ${operator}`, 'content-type': 'application/json' }
    expect(await (await fetch(`${url}/rules`, { headers })).json()).toEqual(DEFAULT_RULES)
    expect((await fetch(`${url}/rules`)).status).toBe(401)
    expect((await fetch(`${url}/rules`, { headers: { authorization: `Bearer ${newToken()}` } })).status).toBe(403)
    const changed = await fetch(`${url}/rules`, { method: 'PUT', headers, body: JSON.stringify({ main_node_copies: false, max_clusters: 3 }) })
    expect(await changed.json()).toEqual({ ...DEFAULT_RULES, main_node_copies: false, max_clusters: 3 })
    expect((await fetch(`${url}/rules`, { method: 'PUT', headers, body: JSON.stringify({ max_clusters: -1 }) })).status).toBe(400)
    expect((await fetch(`${url}/rules`, { method: 'PUT', headers, body: JSON.stringify({ anything: true }) })).status).toBe(400)
  })
})

describe('cli.md §3 URLs and the control API', () => {
  it('CLI-3.1: every route is under <base>/<orchestrator id>/, and beyond localhost the base is https', async () => {
    expect(baseOf({}, 4000)).toBe('http://127.0.0.1:4000')
    expect(baseOf({ publicUrl: 'https://minderal.example.org/' }, 4000)).toBe('https://minderal.example.org')
    expect(baseOf({ publicUrl: 'http://localhost:8080' }, 4000)).toBe('http://localhost:8080')
    expect(() => baseOf({ publicUrl: 'http://minderal.example.org' }, 4000)).toThrow(/https/)
    expect(() => baseOf({ host: '0.0.0.0' }, 4000)).toThrow(/https/)
    const dir = await data()
    const { url } = await orchestrator(dir)
    const base = url.slice(0, url.lastIndexOf('/'))
    expect((await fetch(`${base}/aaaaaaaaaaaaaaaaaaaaaaaaaa`)).status).toBe(404)
    expect(await (await fetch(url)).json()).toEqual({ orchestrator: url.slice(url.lastIndexOf('/') + 1) })
    const refused = await run(['orchestrator', '--data', await data(), '--port', '0', '--public-url', 'http://minderal.example.org'])
    expect([refused.code, refused.err]).toEqual([1, expect.stringContaining('https')])
  })

  it('CLI-3.2: JSON for every origin, its own echoed back with credentials allowed, with tokens in a header, never cookies', async () => {
    const { url } = await orchestrator(await data())
    const preflight = await fetch(`${url}/rules`, { method: 'OPTIONS', headers: { origin: 'https://minderal.com', 'access-control-request-headers': 'authorization' } })
    expect(preflight.status).toBe(204)
    expect(preflight.headers.get('access-control-allow-origin')).toBe('https://minderal.com')
    expect(preflight.headers.get('access-control-allow-credentials')).toBe('true')
    expect(preflight.headers.get('access-control-allow-headers')).toContain('authorization')
    const answer = await fetch(url, { headers: { origin: 'https://anything.example' } })
    expect(answer.headers.get('access-control-allow-origin')).toBe('https://anything.example')
    expect(answer.headers.get('access-control-allow-credentials')).toBe('true')
    // a request with no origin, as from a server, is answered for any
    expect((await fetch(url)).headers.get('access-control-allow-origin')).toBe('*')
    expect(answer.headers.get('content-type')).toBe('application/json')
    expect(answer.headers.get('set-cookie')).toBe(null)
  })
})

describe('cli.md §7 processes', () => {
  const quick = { initialMs: 50, maxMs: 400, healthyAfterMs: 1500, stopGraceMs: 300 }

  async function until(check: () => boolean, timeout = 10_000): Promise<void> {
    const started = Date.now()
    while (!check()) {
      if (Date.now() - started > timeout) throw new Error('timed out')
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
  }

  it('CLI-7.2: a process that stops is started again after 1 second, then twice as long each time up to 60 seconds', async () => {
    expect(BACKOFF).toEqual({ initialMs: 1000, maxMs: 60_000, healthyAfterMs: 300_000, stopGraceMs: 10_000 })
    const dir = await data()
    const supervisor = new Supervisor({ command: process.execPath, args: ['-e', 'process.exit(1)'], log: join(dir, 'logs', 'crashing.log') }, quick)
    supervisor.start()
    await until(() => supervisor.delays.length >= 5)
    await supervisor.stop()
    expect(supervisor.delays.slice(0, 5)).toEqual([50, 100, 200, 400, 400])
  })

  it('CLI-7.2: one that ran long enough starts again after the first wait; stopping gives it time to close, then kills it', async () => {
    const dir = await data()
    const supervisor = new Supervisor({ command: process.execPath, args: ['-e', 'setTimeout(() => process.exit(1), 1600)'], log: join(dir, 'logs', 'slow.log') }, quick)
    supervisor.start()
    await until(() => supervisor.delays.length >= 2, 15_000)
    expect(supervisor.delays.slice(0, 2)).toEqual([50, 50])
    await supervisor.stop()
    // a process that will not close
    const stubborn = new Supervisor({ command: process.execPath, args: ['-e', "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000)"], log: join(dir, 'logs', 'stubborn.log') }, quick)
    stubborn.start()
    await until(() => stubborn.running)
    await new Promise((resolve) => setTimeout(resolve, 200))
    const started = Date.now()
    await stubborn.stop()
    expect(Date.now() - started).toBeGreaterThanOrEqual(250)
    expect(stubborn.running).toBe(false)
    expect(stubborn.starts).toBe(1)
  })

  it('CLI-7.3: the orchestrator stops cleanly on SIGTERM, as the host that keeps it running expects', async () => {
    const { child, url } = await orchestrator(await data())
    expect(await stopped(child)).toBe(0)
    await expect(fetch(url)).rejects.toThrow()
  })
})
