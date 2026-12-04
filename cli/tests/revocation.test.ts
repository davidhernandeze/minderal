import { joinDataset, openDataset } from '@minderal/core'
import { afterEach, describe, expect, it } from 'vitest'
import { attached, call, cleanUp, cores, data, login, slowly } from './support.js'

/**
 * Leaving, removing and revoking nodes and users on an orchestrator (cluster.md §12), the publisher (CL-6.1), and cores
 * without a copy (CL-3.4).
 */

afterEach(async () => {
  for (const core of cores.splice(0)) await core.close().catch(() => undefined)
  await cleanUp()
})

/** Ana's cluster, Luis (accounting), and a phone of his. */
async function withLuis() {
  const setting = await attached()
  const { started, endpoint } = setting
  const session = await login(started.url, 'ana', 'ana-password-1')
  const invite = await call(`${endpoint}/users/invite`, 'POST', session, { roles: ['accounting'] })
  const luis = (await call(`${endpoint}/users`, 'POST', invite.json['token'] as string, { username: 'luis', password: 'luis-password-1' })).json['user'] as string
  const luisSession = await login(started.url, 'luis', 'luis-password-1')
  const device = async (copy = true) => {
    const home = await data()
    const link = await call(`${endpoint}/link`, 'POST', luisSession)
    const core = await joinDataset(endpoint, { home, token: link.json['token'] as string, ...(copy ? {} : { storage: { engine: 'none' as const } }) })
    cores.push(core)
    return { core, home }
  }
  return { ...setting, session, luis, luisSession, device }
}

describe('cluster.md §12 leaving and removal', () => {
  it('CL-12.1, CL-12.2: a node leaves; the orchestrator takes it out, ends its token, and the main node deletes its core:node neuron; its copy exchanges no more writes', async () => {
    const { ana, endpoint, luis, device } = await withLuis()
    const { core: phone, home } = await device()
    await expect.poll(async () => (await ana.dataset.lookup('core:node', 'node_id', phone.nodeId)).length, slowly).toBe(1)
    const id = phone.nodeId
    await phone.leave()
    expect(ana.cluster.nodes.map((node) => node.id)).not.toContain(id)
    await expect.poll(async () => (await ana.dataset.lookup('core:node', 'node_id', id)).length, slowly).toBe(0)
    const left = await openDataset(phone.datasetId, { home })
    cores.push(left)
    expect(left.left).toBe(true)
    left.actAs(luis)
    const note = await left.dataset.create('core:neuron', { '@fields': { text: 'core:string' }, text: 'offline for good' })
    expect(await left.sync()).toEqual({ pushed: 0, pulled: 0 })
    await new Promise((resolve) => setTimeout(resolve, 500))
    expect(await ana.dataset.read(note.id)).toBeUndefined()
    // its token is ended: the cluster refuses whoever still uses it
    expect((await call(`${endpoint}/_changes`, 'GET')).status).toBe(401)
  }, 120_000)

  it('CL-12.1, CL-12.4: an admin removes any node, a user only their own; removing a user removes their nodes and ends their sessions', async () => {
    const { ana, endpoint, session, luisSession, device, started } = await withLuis()
    const { core: phone } = await device()
    const { core: tablet } = await device()
    const adminNode = ana.nodeId
    // Luis may not remove Ana's node, and may remove his own
    expect((await call(`${endpoint}/nodes/${adminNode}`, 'DELETE', luisSession)).status).toBe(403)
    expect((await call(`${endpoint}/nodes/${tablet.nodeId}`, 'DELETE', luisSession)).status).toBe(200)
    expect(ana.cluster.nodes.map((node) => node.id)).not.toContain(tablet.nodeId)
    // the publisher stays
    expect((await call(`${endpoint}/nodes/${ana.cluster.publisher?.id as string}`, 'DELETE', session)).status).toBe(400)
    // removing Luis removes his phone and ends his sessions
    expect((await call(`${endpoint}/users/luis`, 'DELETE', session)).status).toBe(200)
    await expect.poll(() => ana.cluster.nodes.some((node) => node.id === phone.nodeId), slowly).toBe(false)
    expect((await call(`${started.url}/clusters`, 'GET', luisSession)).status).toBe(403)
    expect((await call(`${started.url}/login`, 'POST', undefined, { username: 'luis', password: 'luis-password-1' })).status).toBe(403)
  }, 120_000)

  it('CL-12.3, CL-6.9: a node that sends a forbidden write is revoked; the orchestrator keeps why, for admins', async () => {
    const { ana, endpoint, session, luisSession, device } = await withLuis()
    const { core: phone } = await device()
    const admin = ana.cluster.self?.owner as string
    // once the phone is recorded as Luis's node (CL-1.8), it writes as Ana, whom it does not belong to
    await expect.poll(async () => (await phone.dataset.lookup('core:node', 'node_id', phone.nodeId)).length, slowly).toBe(1)
    phone.actAs(admin)
    const forged = await phone.dataset.create('core:neuron', { '@fields': { text: 'core:string' }, text: 'as Ana' })
    await phone.sync().catch(() => undefined)
    await expect.poll(() => ana.cluster.nodes.some((node) => node.id === phone.nodeId), slowly).toBe(false)
    expect(await ana.dataset.read(forged.id)).toBeUndefined()
    expect((await call(`${endpoint}/revoked`, 'GET', luisSession)).status).toBe(403)
    const revoked = await call(`${endpoint}/revoked`, 'GET', session)
    expect(revoked.json['revoked']).toEqual([expect.objectContaining({ node: phone.nodeId, neuron: forged.id, refusal: expect.objectContaining({ rule: 'CL-6.8' }) })])
  }, 120_000)
})

describe('cluster.md CL-6.1, CL-12.5, CL-3.4: the publisher, and cores without a copy', () => {
  it('CL-6.1, CL-12.5: the main node publishes; another trusted holder is named only once it is gone', async () => {
    const { ana, endpoint, session } = await withLuis()
    const main = ana.cluster.publisher
    expect(main).toMatchObject({ trusted: true, name: 'main' })
    const spawned = await call(`${endpoint}/nodes`, 'POST', session, { name: 'second', capabilities: ['database@1'] })
    const second = spawned.json['node'] as string
    const named = await call(`${endpoint}/publisher`, 'PUT', session, { node: second })
    expect([named.status, named.json['error']]).toEqual([409, 'conflict'])
    expect((await call(`${endpoint}/publisher`, 'PUT', session, { node: ana.nodeId })).status).toBe(400)
  }, 120_000)

  it('CL-3.4: a core without a copy is served by trusted holders, which make its writes with its owner as their author and no other', async () => {
    const { ana, luis, device } = await withLuis()
    const { core: client } = await device(false)
    await expect.poll(() => client.cluster.isOnline(ana.cluster.publisher?.id as string), slowly).toBe(true)
    client.actAs(luis)
    const own = await client.dataset.create('core:neuron', { '@fields': { text: 'core:string' }, text: 'from the client' })
    await expect.poll(async () => (await ana.dataset.read(own.id))?.stored['@updated_by'], slowly).toBe(luis)
    // as another author, the holder refuses the write
    client.actAs(ana.cluster.self?.owner as string)
    await expect(client.dataset.create('core:neuron', { '@fields': { text: 'core:string' }, text: 'as Ana' })).rejects.toThrow()
  }, 120_000)
})
