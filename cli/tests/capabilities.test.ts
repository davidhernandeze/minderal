import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { joinDataset, type Core, type JsonObject } from '@minderal/core'
import { rawDocuments } from '@minderal/core/testing'
import { afterEach, describe, expect, it } from 'vitest'
import { attached, call, cleanUp, cores, data, login, slowly } from './support.js'

/**
 * Capabilities asked by functions, their targets and secrets (capabilities.md §1, §2, §5; cluster.md CL-1.9): a phone
 * runs a step that fetches on the main node, with a secret it never sees.
 */

const servers: Server[] = []

afterEach(async () => {
  for (const core of cores.splice(0)) await core.close().catch(() => undefined)
  for (const server of servers.splice(0)) server.close()
  await cleanUp()
})

/** example.com's API, as a test runs it: it keeps the Authorization header of each request. */
async function api(): Promise<{ url: string; seen: string[] }> {
  const seen: string[] = []
  const server = createServer((request, response) => {
    seen.push(request.headers.authorization ?? '')
    response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ items: 3 }))
  })
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/items`, seen }
}

/** A grant of the capability on a node, as the phone's copy reads it. */
async function grantOn(core: Core, nodeId: string, capability: string): Promise<Record<string, unknown> | undefined> {
  const [node] = await core.dataset.lookup('core:node', 'node_id', nodeId)
  const list = node === undefined ? undefined : (await core.dataset.read(node))?.stored['capabilities']
  if (typeof list !== 'string') return undefined
  for (const item of (await core.dataset.children(list)).items) {
    const one = await core.dataset.read(item.id)
    if (one?.stored['id'] === capability) return one.stored
  }
  return undefined
}

/** Ana's cluster with a secret, and Luis (accounting) with his phone, which holds a function that calls example.com. */
async function setting() {
  const { ana, started, endpoint, cluster } = await attached()
  const session = await login(started.url, 'ana', 'ana-password-1')
  const set = await call(`${endpoint}/secrets/example_key`, 'PUT', session, { value: 'shh-123', description: 'API key of example.com' })
  expect(set.status).toBe(200)
  const invite = await call(`${endpoint}/users/invite`, 'POST', session, { roles: ['accounting'] })
  const luis = (await call(`${endpoint}/users`, 'POST', invite.json['token'] as string, { username: 'luis', password: 'luis-password-1' })).json['user'] as string
  const luisSession = await login(started.url, 'luis', 'luis-password-1')
  const link = await call(`${endpoint}/link`, 'POST', luisSession)
  const phone = await joinDataset(endpoint, { home: await data(), token: link.json['token'] as string })
  cores.push(phone)
  phone.actAs(luis)
  const main = phone.cluster.publisher?.id as string
  // the phone's copy holds the secret's neuron, without its value, and the cluster's, which names the main node
  await expect.poll(async () => (await phone.dataset.lookup('core:secret', 'name', 'example_key')).length, slowly).toBe(1)
  const [secret] = await phone.dataset.lookup('core:secret', 'name', 'example_key')
  await expect.poll(async () => (await phone.dataset.lookup('core:cluster', 'orchestrator', endpoint)).length, slowly).toBe(1)
  const [clusterNeuron] = await phone.dataset.lookup('core:cluster', 'orchestrator', endpoint)
  await expect.poll(async () => (await phone.dataset.read(clusterNeuron as string))?.stored['main_node'], slowly).toBeDefined()
  await expect.poll(async () => grantOn(phone, main, 'fetch@1'), slowly).toMatchObject({ enabled: true, '@used_by_roles': ['admin'] })
  const example = await api()
  const step = (on: string): JsonObject => ({
    '@extends': 'core:function-ask()',
    '@capability': 'fetch@1',
    '@on': on,
    '@args': { url: '${url}', headers: { authorization: 'Bearer ${api_key.core:secret-value()}' } },
    '@result': 'answer',
  })
  const caller = await phone.dataset.create('core:neuron', {
    '@fields': { cluster: 'core:cluster', api_key: 'core:secret', url: 'core:string', items: 'core:integer', other: 'core:string' },
    '@functions': {
      call: { '@extends': 'core:async-function', '@steps': [step('${cluster.main_node}'), { '@extends': '@set()', '@values': { items: '${answer["json"]["items"]}' } }] },
      call_other: { '@extends': 'core:async-function', '@steps': [step('${other}')] },
    },
    cluster: clusterNeuron as string,
    api_key: secret as string,
    url: example.url,
    items: 0,
    other: '',
  })
  return { ana, phone, main, session, endpoint, cluster, caller, example, secret: secret as string }
}

describe('capabilities.md §2, §5: a phone asks the main node to fetch with a secret it never sees', () => {
  it('CP-2.1, CP-2.2, CP-2.3, CP-2.4, CP-5.1, CP-5.2, CP-5.3, CL-1.9, CP-1.3, CP-1.4, DS-24.29: permitted by the roles an admin chose, enabled or not, and the value put in on the main node alone', async () => {
    const { phone, main, session, endpoint, caller, example, secret } = await setting()
    // CP-2.3: fetch@1 on the main node is for admins until an admin says otherwise
    const refused = await phone.dataset.run(caller.id, 'call')
    expect(refused.failed?.refusals[0]).toMatchObject({ code: 'not_permitted', rule: 'CP-2.3' })
    expect(example.seen).toEqual([])
    expect((await call(`${endpoint}/nodes/${main}`, 'PATCH', session, { capabilities: { 'fetch@1': { used_by_roles: ['admin', 'accounting'] } } })).status).toBe(200)
    await expect.poll(async () => (await grantOn(phone, main, 'fetch@1'))?.['@used_by_roles'], slowly).toEqual(['admin', 'accounting'])
    const run = await phone.dataset.run(caller.id, 'call')
    expect(run.ok, JSON.stringify(run.failed)).toBe(true)
    expect((await phone.dataset.read(caller.id))?.stored['items']).toBe(3)
    // CP-2.4, CP-5.1: the main node put the value in; the phone's copy, its report and the neuron hold none of it
    expect(example.seen).toEqual(['Bearer shh-123'])
    expect(JSON.stringify(run)).not.toContain('shh-123')
    expect(JSON.stringify(await rawDocuments(phone).list())).not.toContain('shh-123')
    expect((await phone.dataset.read(secret))?.stored).toMatchObject({ name: 'example_key', description: 'API key of example.com' })
    // CL-1.9: disabled, the main node offers it to nobody
    await call(`${endpoint}/nodes/${main}`, 'PATCH', session, { capabilities: { 'fetch@1': { enabled: false } } })
    await expect.poll(async () => (await grantOn(phone, main, 'fetch@1'))?.['enabled'], slowly).toBe(false)
    expect((await phone.dataset.run(caller.id, 'call')).failed?.refusals[0]).toMatchObject({ code: 'unavailable' })
    // CP-5.3: only an admin sets a secret, and nothing gives a value back
    const luisSession = await login(endpoint.split('/clusters/')[0] as string, 'luis', 'luis-password-1')
    expect((await call(`${endpoint}/secrets/example_key`, 'PUT', luisSession, { value: 'mine' })).status).toBe(403)
    expect(JSON.stringify((await call(`${endpoint}/secrets/example_key`, 'PUT', session, { value: 'shh-456' })).json)).not.toContain('shh-456')
  }, 180_000)

  it('CP-5.4, CP-1.3: a new secrets@1 node holds no value until an admin approves it; then it receives them, encrypted for it alone', async () => {
    const { phone, session, endpoint, caller, example } = await setting()
    const spawned = await call(`${endpoint}/nodes`, 'POST', session, { name: 'vault', capabilities: ['database@1', 'fetch@1', 'secrets@1'] })
    expect(spawned.status).toBe(201)
    const vault = spawned.json['node'] as string
    await call(`${endpoint}/nodes/${vault}`, 'PATCH', session, { capabilities: { 'fetch@1': { used_by_roles: ['accounting'] } } })
    await expect.poll(async () => (await grantOn(phone, vault, 'fetch@1'))?.['@used_by_roles'], slowly).toEqual(['accounting'])
    const [vaultNeuron] = await phone.dataset.lookup('core:node', 'node_id', vault)
    await phone.dataset.update(caller.id, (await phone.dataset.read(caller.id))!.rev, { other: vaultNeuron as string })
    // not approved: it has no value to put in
    expect((await phone.dataset.run(caller.id, 'call_other')).failed?.refusals[0]).toMatchObject({ code: 'not_permitted' })
    expect((await call(`${endpoint}/nodes/${vault}`, 'PATCH', session, { approve_secrets: true })).status).toBe(200)
    const run = await phone.dataset.run(caller.id, 'call_other')
    expect(run.ok, JSON.stringify(run.failed)).toBe(true)
    expect(example.seen).toEqual(['Bearer shh-123'])
    // and a node that does not offer secrets@1 is not approved
    expect((await call(`${endpoint}/nodes/${phone.nodeId}`, 'PATCH', session, { approve_secrets: true })).status).toBe(400)
  }, 180_000)
})
