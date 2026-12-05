import { spawn } from 'node:child_process'
import { DatasetManager, joinLink, makeInvitation, nodeCommand, nodeUser, parseInvitation } from '@minderal/core'
import { afterAll, afterEach, describe, expect, it } from 'vitest'
import { attached, call, cleanUp, data, login, main, orchestrator, root, running, slowly, tsx } from './support.js'

/**
 * Joining from an invitation, as an app does (app.md §7): a device's manager of its datasets reads a join link, and
 * joins the dataset as a node of a new user, of the user who made a device link, or attaches a new dataset of its own.
 */
const managers: DatasetManager[] = []
afterEach(async () => {
  await Promise.all(managers.splice(0).map(async (manager) => manager.close()))
})
afterAll(cleanUp)

async function deviceWith(home: string): Promise<DatasetManager> {
  const manager = await DatasetManager.open({ home })
  managers.push(manager)
  await manager.start()
  return manager
}

describe('app.md APP-7.1 to APP-7.5: joining from an invitation', () => {
  it('a user invitation: the new user, and this device a node of theirs, the dataset open in front beside its own', { timeout: 120_000 }, async () => {
    const { started, cluster, endpoint } = await attached()
    const admin = await login(started.url, 'ana', 'ana-password-1')
    const made = await call(`${endpoint}/users/invite`, 'POST', admin, { roles: [] })
    expect(made.status).toBe(201)
    const link = joinLink('https://app.example.org/', parseInvitation(made.json['url'] as string)!)
    const device = await deviceWith(await data())
    const own = device.current!.datasetId
    expect(await device.holds(cluster)).toBe(false)
    const joined = await device.join(link, { username: 'beto', password: 'beto-password-1' })
    expect(joined.datasetId).toBe(cluster)
    expect(device.state).toEqual({ open: [own, cluster], active: cluster })
    expect(await device.holds(cluster)).toBe(true)
    // the node is Beto's, never trusted
    await expect.poll(async () => joined.cluster.self?.owner, { timeout: 30_000 }).toBeDefined()
    expect(joined.isTrusted()).toBe(false)
    // the invitation is used up
    await expect(device.join(link, { username: 'carla', password: 'carla-password-1' })).rejects.toThrow(/used|expired/)
  })

  it('a device link joins as a node of the user who made it, with no credentials', { timeout: 120_000 }, async () => {
    const { started, cluster, endpoint } = await attached()
    const admin = await login(started.url, 'ana', 'ana-password-1')
    const made = await call(`${endpoint}/link`, 'POST', admin)
    const device = await deviceWith(await data())
    const joined = await device.join(made.json['url'] as string)
    expect(joined.datasetId).toBe(cluster)
    expect(device.current).toBe(joined)
  })

  it('a dataset invitation makes a new dataset and attaches it, the credentials its first admin; a trusted-node one is refused', { timeout: 120_000 }, async () => {
    const started = await orchestrator(await data())
    const add = started.lines.get('add a dataset') as string
    const device = await deviceWith(await data())
    const before = device.state.open.length
    const member = await device.join(joinLink('https://app.example.org/', parseInvitation(add)!), { username: 'dora', password: 'dora-password-1' })
    expect(device.state.open).toHaveLength(before + 1)
    expect(device.current).toBe(member)
    expect(member.cluster.orchestrator?.id).not.toBe(member.cluster.self?.id)
    await expect(device.join(`${started.url}?trust=whatever`)).rejects.toThrow(TypeError)
  })
})

describe('app.md APP-8.2, cli.md CLI-2.5: invitations an admin makes through the API, with their password each time', () => {
  it('a user and an admin invitation as the owner of the node; a wrong password is refused; a dataset invitation only where the operator lets admins make them', { timeout: 120_000 }, async () => {
    const { started, ana, cluster } = await attached()
    await expect.poll(async () => nodeUser(ana), { timeout: 30_000 }).toBe('ana')
    // a user invitation: Beto joins with it, with no role
    const user = await makeInvitation(ana, 'user', 'ana-password-1')
    expect(user.kind).toBe('invite')
    const device = await deviceWith(await data())
    await device.join(joinLink('https://app.example.org/', user), { username: 'beto', password: 'beto-password-1' })
    const roles = async (username: string, password: string) => ((await call(`${started.url}/login`, 'POST', undefined, { username, password })).json['sessions'] as { cluster: string; roles: string[] }[]).find((one) => one.cluster === cluster)?.roles
    expect(await roles('beto', 'beto-password-1')).toEqual([])
    // an admin invitation gives the admin role
    const admin = await makeInvitation(ana, 'admin', 'ana-password-1')
    const other = await deviceWith(await data())
    await other.join(joinLink('https://app.example.org/', admin), { username: 'carla', password: 'carla-password-1' })
    expect(await roles('carla', 'carla-password-1')).toEqual(['admin'])
    // the password is asked each time: a wrong one makes nothing
    await expect(makeInvitation(ana, 'user', 'not her password')).rejects.toThrow(/log in/)
    // a dataset invitation: refused until the operator lets admins make them
    await expect(makeInvitation(ana, 'dataset', 'ana-password-1')).rejects.toThrow(/operator/)
    const operator = (started.lines.get('operator token') as string).replace('(shown once)', '').trim()
    expect((await call(`${started.url}/rules`, 'PUT', operator, { admins_invite_datasets: true })).status).toBe(200)
    const dataset = await makeInvitation(ana, 'dataset', 'ana-password-1')
    expect(dataset.kind).toBe('add')
  })
})

describe('dataset.md DS-28.13: the cluster among the favorites, as its main node sets it up', () => {
  it('the cluster, after the home among the favorites, once, shown as its own view', { timeout: 120_000 }, async () => {
    const { ana } = await attached()
    const clusterOf = async () => (await ana.dataset.query({ '@extends': 'core:query-table', '@from': 'core:cluster' })).ids
    await expect.poll(async () => (await clusterOf()).length, { timeout: 30_000 }).toBe(1)
    const [cluster] = await clusterOf()
    // the favorites: the home, then the cluster
    const favorites = (await ana.dataset.read(ana.ui.appId))?.stored['core:widget-favorites'] as string
    const kept = (await ana.dataset.read(favorites))?.stored['core:list'] as string
    const items = async () => Promise.all((await ana.dataset.children(kept, {})).items.map(async (entry) => (await ana.dataset.read(entry.id))?.stored['@item']))
    await expect.poll(async () => (await items()).length, { timeout: 30_000 }).toBe(2)
    expect((await items())[1]).toBe(cluster)
    // its icon, from its definition (DS-27.13), and no widget of it: it is its own view
    expect(await ana.dataset.represent(cluster!, 'core:icon')).toMatchObject({ ok: true, value: { value: 'cluster' } })
  })
})

describe('cli.md CLI-5.4, CLI-7.1, app.md APP-8.2: connecting a trusted node', () => {
  it('an admin makes a trusted-node invitation with their password; the command it gives starts a node of the CLI that joins as trusted', { timeout: 180_000 }, async () => {
    const { ana, cluster } = await attached()
    await expect.poll(async () => nodeUser(ana), { timeout: 30_000 }).toBe('ana')
    const invitation = await makeInvitation(ana, 'node', 'ana-password-1')
    expect(invitation.kind).toBe('trust')
    const command = nodeCommand(invitation, cluster)
    // one argument: the orchestrator's URL with the cluster and the token, quoted for a shell
    const quoted = /^minderal node '([^']+)'$/.exec(command)
    expect(quoted).not.toBeNull()
    const url = new URL(quoted![1]!)
    expect([`${url.origin}${url.pathname}`, url.searchParams.get('cluster'), url.searchParams.get('token')]).toEqual([invitation.orchestrator, cluster, invitation.token])
    // the command as it is given, run where the node lives, which keeps its data there
    const before = new Set(ana.cluster.nodes.map((one) => one.id))
    const node = spawn(tsx, [main, 'node', quoted![1]!], { cwd: await data() })
    running.push(node)
    const added = () => ana.cluster.nodes.find((one) => !before.has(one.id))
    await expect.poll(() => added()?.trusted, slowly).toBe(true)
    const id = added()!.id
    await expect.poll(() => ana.cluster.isOnline(id), slowly).toBe(true)
    // a wrong password makes none
    await expect(makeInvitation(ana, 'node', 'not her password')).rejects.toThrow(/log in/)
  })
})

