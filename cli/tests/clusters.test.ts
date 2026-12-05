import { execSync, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { attachDataset, createDataset, joinDataset } from '@minderal/core'
import { afterEach, describe, expect, it } from 'vitest'
import { type } from 'node:os'
import { LOGIN_FAILURE_MS } from '../src/acl.js'
import { deviceName } from '../src/host.js'
import { newToken } from '../src/tokens.js'
import { attached, call, cleanUp, cores, data, login, main, orchestrator, root, run, running, slowly, stopped, tsx } from './support.js'

/**
 * Clusters on an orchestrator (cli.md §5, §6, §7, §8; capabilities.md §4; cluster.md CL-1.6 to CL-1.8, CL-2.4): Ana
 * attaches her dataset, invites Luis, who links his phone; a trusted CLI node joins, and a browser cannot.
 */

afterEach(async () => {
  for (const core of cores.splice(0)) await core.close().catch(() => undefined)
  await cleanUp()
})

describe('cli.md CLI-5.5: the name of a node a user owns', () => {
  it('their username and what the device is, by the OS it says it runs', () => {
    const named = (os: string | undefined, runtime: 'browser' | 'nodejs' = 'browser') => deviceName('david', { os, runtime })
    expect([named('Android'), named('iOS'), named('macOS'), named('Windows'), named('Chrome OS'), named('Linux')]).toEqual(['david android', 'david ios', 'david macos', 'david pc', 'david chromeos', 'david linux'])
    // a Node.js node says its kernel
    expect([named('Darwin 24.4.0 (arm64)', 'nodejs'), named('Windows_NT 10.0 (x64)', 'nodejs'), named('Linux 6.1 (x64)', 'nodejs')]).toEqual(['david macos', 'david pc', 'david linux'])
    expect([named(undefined), named(undefined, 'nodejs')]).toEqual(['david browser', 'david pc'])
  })
})

describe('cli.md §6 attaching a dataset', () => {
  it('CLI-6.1, CLI-6.2, CLI-6.3, CLI-6.4, CL-1.7, CL-1.8, CLI-2.4: the cluster is the dataset; its main node copies it, makes the admin, and records every node; the core that attached is a member the admin owns', async () => {
    const { ana, note, cluster, started, endpoint } = await attached()
    const main = ana.cluster.publisher
    // the main node: trusted, the publisher, offering acl@1, spawned by the orchestrator, which holds no copy
    expect(main).toMatchObject({ trusted: true, runtime: 'nodejs' })
    expect(main?.capabilities).toEqual(expect.arrayContaining(['acl@1', 'database@1']))
    expect(ana.cluster.orchestrator?.capabilities).not.toContain('database@1')
    expect(ana.cluster.self?.trusted).toBeUndefined()
    expect(ana.isTrusted()).toBe(false)
    const admin = ana.cluster.self?.owner as string
    // CLI-5.5: the core that attached is named by the first admin and what the device is
    expect(ana.cluster.self?.name).toBe(deviceName('ana', { runtime: 'nodejs', os: type() }))
    // the admin, the cluster and the nodes, written by system on the main node
    await expect.poll(async () => (await ana.dataset.read(admin))?.stored, slowly).toMatchObject({ username: 'ana', roles: ['admin'], '@created_by': 'system' })
    await expect.poll(async () => (await ana.dataset.lookup('core:node', 'node_id', ana.nodeId)).length, slowly).toBe(1)
    const [own] = await ana.dataset.lookup('core:node', 'node_id', ana.nodeId)
    // the owner comes once the orchestrator recorded it, after the main node made the admin
    await expect.poll(async () => (await ana.dataset.read(own as string))?.stored, slowly).toMatchObject({ owner: admin, trusted: false })
    const [mainNeuron] = await ana.dataset.lookup('core:node', 'node_id', main?.id as string)
    // its picture by its runtime (dataset.md DS-27.10)
    expect((await ana.dataset.read(mainNeuron as string))?.stored).toMatchObject({ trusted: true, runtime: 'nodejs', '@icon': 'laptop' })
    // what Ana wrote before is the dataset's still, and what she writes now as herself is published (CL-6.8)
    expect((await ana.dataset.read(note.id))?.stored['text']).toBe('before attaching')
    ana.actAs(admin)
    const later = await ana.dataset.create('core:neuron', { '@fields': { text: 'core:string' }, text: 'after' })
    await ana.sync()
    expect(await ana.superseded()).toEqual([])
    expect((await ana.dataset.read(later.id))?.stored['@created_by']).toBe(admin)
    // CLI-6.4: once attachDataset gives the member back, the main node holds the copy: with Ana away, a new node reads it
    const session = await login(started.url, 'ana', 'ana-password-1')
    const link = await call(`${endpoint}/link`, 'POST', session)
    await ana.close()
    const phone = await joinDataset(endpoint, { home: await data(), token: link.json['token'] as string })
    cores.push(phone)
    await expect.poll(async () => (await phone.dataset.read(later.id))?.stored['text'], slowly).toBe('after')
    expect((await phone.dataset.read(note.id))?.stored['text']).toBe('before attaching')
    // CLI-6.1: the same dataset is not attached twice
    const again = await call(`${started.url}/datasets`, 'POST', started.lines.get('add a dataset')?.split('?add=')[1], { dataset: cluster })
    expect(again.status).toBe(403)
    expect((await call(`${endpoint}/_minderal/status`, 'GET')).status).toBe(401)
  }, 120_000)
})

describe('capabilities.md §4 acl@1 and cli.md §5 invitations', () => {
  it('CP-4.1, CP-4.2, CP-4.3, CP-4.4, CP-4.5, CLI-4.3, CLI-5.1, CLI-5.2, CLI-5.3, CLI-3.3, CL-2.4: logging in, a user invitation, and a device link for a node its user owns', async () => {
    const { ana, cluster, started, endpoint } = await attached()
    const url = started.url
    // CP-4.2: a session for the right password; the same refusal, after the same wait, for a wrong one or a wrong user
    const session = await login(url, 'ana', 'ana-password-1')
    for (const [username, password] of [['ana', 'wrong'], ['nobody', 'ana-password-1']] as const) {
      const before = Date.now()
      const refused = await call(`${url}/login`, 'POST', undefined, { username, password })
      expect([refused.status, refused.json['error']]).toEqual([403, 'not_permitted'])
      expect(Date.now() - before).toBeGreaterThanOrEqual(LOGIN_FAILURE_MS - 20)
    }
    expect((await call(`${url}/clusters`, 'GET', session)).json).toEqual({ clusters: [cluster] })
    // CLI-5.2: an admin invites Luis, who chooses his username and password; the invitation is used once
    const invite = await call(`${endpoint}/users/invite`, 'POST', session, { roles: ['accounting'] })
    expect(invite.status).toBe(201)
    expect(invite.json['url']).toBe(`${url}?invite=${invite.json['token'] as string}`)
    const made = await call(`${endpoint}/users`, 'POST', invite.json['token'] as string, { username: 'luis', password: 'luis-password-1' })
    expect(made.json).toMatchObject({ username: 'luis', roles: ['accounting'] })
    expect((await call(`${endpoint}/users`, 'POST', invite.json['token'] as string, { username: 'eve', password: 'x' })).status).toBe(403)
    const luisSession = await login(url, 'luis', 'luis-password-1')
    // CP-4.3: only an admin invites; Luis sets his own password
    expect((await call(`${endpoint}/users/invite`, 'POST', luisSession)).status).toBe(403)
    expect((await call(`${endpoint}/users/luis`, 'PATCH', luisSession, { password: 'luis-password-2' })).status).toBe(200)
    expect((await call(`${url}/login`, 'POST', undefined, { username: 'luis', password: 'luis-password-1' })).status).toBe(403)
    await login(url, 'luis', 'luis-password-2')
    // CP-4.1, CP-4.5: the user neuron holds no hash, and nothing of the dataset does
    const luis = made.json['user'] as string
    await expect.poll(async () => (await ana.dataset.read(luis))?.stored, slowly).toBeDefined()
    expect(Object.keys((await ana.dataset.read(luis))?.stored ?? {}).filter((key) => !key.startsWith('@') && key !== '_id' && key !== '_rev').sort()).toEqual(['roles', 'username'])
    // CLI-5.2, CL-2.4: Luis links his phone, which joins as his node, never trusted
    const link = await call(`${endpoint}/link`, 'POST', luisSession)
    expect(link.json['url']).toBe(`${url}?link=${link.json['token'] as string}`)
    const phone = await joinDataset(endpoint, { home: await data(), token: link.json['token'] as string })
    cores.push(phone)
    expect(phone.cluster.self).toMatchObject({ owner: luis })
    // CLI-5.5: named by his username and what the device is, here this machine
    expect(phone.cluster.self?.name).toBe(deviceName('luis', { runtime: 'nodejs', os: type() }))
    expect(phone.isTrusted()).toBe(false)
    // a link is used once (CLI-5.1)
    expect((await call(`${endpoint}/_minderal/join`, 'POST', link.json['token'] as string, { node: { name: 'x', runtime: 'browser', coreVersion: '0', capabilities: [] } })).status).toBe(403)
    // CLI-5.3: once he owns as many nodes as the cluster allows, no more links
    expect((await call(`${endpoint}/rules`, 'PUT', luisSession, { max_nodes_per_user: 1 })).status).toBe(403)
    expect((await call(`${endpoint}/rules`, 'PUT', session, { max_nodes_per_user: 1 })).status).toBe(200)
    expect((await call(`${endpoint}/link`, 'POST', luisSession)).status).toBe(403)
    // the phone reads what Ana wrote, through the cluster
    await expect.poll(async () => (await phone.dataset.read(luis))?.stored['username'], slowly).toBe('luis')
  }, 120_000)

  it('CLI-5.4, CL-1.6, CLI-7.1, CLI-4.2, CLI-1.2: a trusted-node invitation joins one CLI node, as trusted; a browser that opens one is refused; the protocol needs a node token', async () => {
    const { ana, started, endpoint, cluster } = await attached()
    const session = await login(started.url, 'ana', 'ana-password-1')
    const trust = await call(`${endpoint}/trusted-nodes/invite`, 'POST', session)
    expect(trust.json['url']).toBe(`${started.url}?trust=${trust.json['token'] as string}`)
    // a browser is refused, and so is a node that is not trusted offering acl@1 (CP-1.3)
    const browser = await call(`${endpoint}/_minderal/join`, 'POST', trust.json['token'] as string, { node: { name: 'Chrome', runtime: 'browser', coreVersion: '0', capabilities: ['database@1'] } })
    expect([browser.status, browser.json['error']]).toEqual([403, 'not_permitted'])
    const link = await call(`${endpoint}/link`, 'POST', session)
    const linked = await call(`${endpoint}/_minderal/join`, 'POST', link.json['token'] as string, { node: { name: 'x', runtime: 'nodejs', coreVersion: '0', capabilities: ['acl@1'] } })
    expect(linked.status).toBe(403)
    // minderal node joins with its one URL, the orchestrator's with the cluster and the token, holding a copy where
    // --data says, and keeps its token: stopped and started again, it rejoins; it takes no other option
    const dir = await data()
    const url = new URL(started.url)
    url.searchParams.set('cluster', cluster)
    url.searchParams.set('token', trust.json['token'] as string)
    expect((await run(['node', url.toString(), '--name', 'x'])).code).not.toBe(0)
    const before = new Set(ana.cluster.nodes.map((one) => one.id))
    const args = [main, 'node', url.toString(), '--data', dir]
    const node = spawn(tsx, args, { cwd: root })
    running.push(node)
    const added = () => ana.cluster.nodes.find((one) => !before.has(one.id))
    await expect.poll(() => added()?.trusted, slowly).toBe(true)
    const id = added()!.id
    await expect.poll(() => ana.cluster.isOnline(id), slowly).toBe(true)
    expect(existsSync(join(dir, 'logs'))).toBe(true)
    expect(await stopped(node)).toBe(0)
    const again = spawn(tsx, args, { cwd: root })
    running.push(again)
    await expect.poll(() => ana.cluster.isOnline(id), slowly).toBe(true)
    expect(ana.cluster.nodes.filter((one) => !before.has(one.id))).toHaveLength(1)
    // CLI-4.2: the cluster protocol needs a node's token, and a node speaks for itself alone
    expect((await call(`${endpoint}/_changes`, 'GET')).status).toBe(401)
    expect((await call(`${endpoint}/_changes`, 'GET', newToken())).status).toBe(403)
    // CLI-3.3, spawn@1: an admin asks the orchestrator for a local node
    const spawned = await call(`${endpoint}/nodes`, 'POST', session, { name: 'worker', capabilities: ['database@1', 'fetch@1'] })
    expect(spawned.status).toBe(201)
    await expect.poll(() => ana.cluster.nodes.find((one) => one.id === spawned.json['node'])?.trusted, slowly).toBe(true)
  }, 180_000)
})

describe('cli.md §8 persistence', () => {
  it('CLI-8.2, CLI-2.3, CLI-7.2: restarted, an orchestrator serves the same clusters at the same URLs and spawns its nodes again; members reconnect with their tokens', async () => {
    const { ana, dir, started } = await attached()
    const port = new URL(started.url).port
    const main = ana.cluster.publisher?.id as string
    expect(await stopped(started.child)).toBe(0)
    await expect.poll(() => ana.cluster.isOnline(main), slowly).toBe(false)
    // CLI-7.2: stopping the orchestrator stopped its nodes
    await expect.poll(() => execSync('ps -ax -o command').toString().split('\n').filter((line) => line.includes(`cluster=${ana.datasetId}`)), slowly).toEqual([])
    const invited = await run(['orchestrator', 'invite', '--data', dir])
    const add = invited.out.trim().split(/\s+/).pop() as string
    const restarted = await orchestrator(dir, ['--port', port])
    expect(restarted.url).toBe(started.url)
    await expect.poll(() => ana.cluster.isOnline(main), slowly).toBe(true)
    const session = await login(restarted.url, 'ana', 'ana-password-1')
    // CLI-2.3: a second dataset makes a second cluster, with its own main node
    const home = await data()
    const own = await createDataset({ home })
    cores.push(own)
    const pau = await attachDataset(own, add, { home, admin: { username: 'pau', password: 'pau-password-1' } })
    cores.push(pau)
    expect(pau.cluster.publisher?.id).not.toBe(main)
    const operator = started.lines.get('operator token') as string
    expect((await call(`${restarted.url}/clusters`, 'GET', operator.replace('(shown once) ', ''))).json['clusters']).toHaveLength(2)
    expect((await call(`${restarted.url}/clusters`, 'GET', session)).json).toEqual({ clusters: [ana.datasetId] })
  }, 180_000)
})
