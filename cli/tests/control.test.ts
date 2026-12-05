import { joinDataset, singletonId } from '@minderal/core'
import { afterEach, describe, expect, it } from 'vitest'
import { attached, call, cleanUp, cores, data, login, orchestrator, slowly } from './support.js'

/** The routes of the control API that tools reach for (cli.md CLI-3.3, CLI-5.1): sessions, the cluster, invitations. */

afterEach(async () => {
  await Promise.all(cores.splice(0).map((core) => core.close().catch(() => undefined)))
  await cleanUp()
})

describe('cli.md §3 the control API', () => {
  it('CLI-3.3, CLI-2.2: POST /invitations gives the operator a dataset invitation, and no one else', async () => {
    const started = await orchestrator(await data())
    const operator = (started.lines.get('operator token') as string).replace('(shown once) ', '')
    expect((await call(`${started.url}/invitations`, 'POST')).status).toBe(401)
    expect((await call(`${started.url}/invitations`, 'POST', 'not-the-operator-token-at-all')).status).toBe(403)
    const made = await call(`${started.url}/invitations`, 'POST', operator)
    expect(made.status).toBe(201)
    const url = new URL(made.json['url'] as string)
    expect(url.searchParams.get('add')).toBe(made.json['token'])
    expect((await call(`${started.url}/invitations/${made.json['token'] as string}`, 'POST')).json).toEqual({ kind: 'add', cluster: null })
  })

  it('CLI-3.3: POST /sessions/renew trades a renewal token for a new session of its cluster; a session token renews nothing', async () => {
    const { started, cluster } = await attached()
    const sessions = (await call(`${started.url}/login`, 'POST', undefined, { username: 'ana', password: 'ana-password-1' })).json['sessions'] as { cluster: string; token: string; renewal: string }[]
    const first = sessions[0]!
    expect((await call(`${started.url}/sessions/renew`, 'POST')).status).toBe(401)
    expect((await call(`${started.url}/sessions/renew`, 'POST', first.token)).status).toBe(403)
    const renewed = await call(`${started.url}/sessions/renew`, 'POST', first.renewal)
    expect(renewed.status).toBe(200)
    expect(renewed.json['cluster']).toBe(cluster)
    expect(renewed.json['token']).toEqual(expect.any(String))
    expect(renewed.json['token']).not.toBe(first.token)
    // the new session works
    expect((await call(`${started.url}/clusters/${cluster}`, 'GET', renewed.json['token'] as string)).status).toBe(200)
  })

  it('CLI-3.3: GET /clusters/<id> gives the operator or a session the cluster; a node token still reaches the CouchDB root', async () => {
    const { started, cluster, endpoint } = await attached()
    const operator = (started.lines.get('operator token') as string).replace('(shown once) ', '')
    const session = await login(started.url, 'ana', 'ana-password-1')
    const seen = await call(`${started.url}/clusters/${cluster}`, 'GET', session)
    expect(seen.status).toBe(200)
    expect(seen.json).toMatchObject({ cluster, endpoint, main_node_copy: true, rules: { max_nodes_per_user: 5 } })
    expect(seen.json['created_at']).toEqual(expect.any(String))
    expect(seen.json['caller']).toMatchObject({ username: 'ana', roles: ['admin'] })
    expect((await call(`${started.url}/clusters/${cluster}`, 'GET', operator)).json['caller']).toEqual({ operator: true })
    expect((await call(`${started.url}/clusters/${cluster}`, 'GET')).status).toBe(401)
    // a node of the cluster reads the dataset's root, as replication does
    const link = await call(`${endpoint}/link`, 'POST', session)
    const device = await joinDataset(endpoint, { home: await data(), token: link.json['token'] as string, storage: { engine: 'none' } })
    cores.push(device)
    await expect.poll(() => device.cluster.publisher !== undefined && device.cluster.isOnline(device.cluster.publisher.id), slowly).toBe(true)
    expect((await device.dataset.read(singletonId('core:app')))?.extends).toBe('core:app')
  })

  it('CLI-3.3, CLI-5.1: GET /clusters/<id>/invitations lists live invitations by id, never by token; their admin or maker ends them', async () => {
    const { started, cluster, endpoint } = await attached()
    const session = await login(started.url, 'ana', 'ana-password-1')
    const invite = await call(`${endpoint}/users/invite`, 'POST', session, { roles: [] })
    const luis = (await call(`${endpoint}/users`, 'POST', (await call(`${endpoint}/users/invite`, 'POST', session)).json['token'] as string, { username: 'luis', password: 'luis-password-1' })).json['user'] as string
    const luisSession = await login(started.url, 'luis', 'luis-password-1')
    const link = await call(`${endpoint}/link`, 'POST', luisSession)
    const trust = await call(`${endpoint}/trusted-nodes/invite`, 'POST', session)

    const all = (await call(`${endpoint}/invitations`, 'GET', session)).json['invitations'] as { id: string; kind: string; maker: string | null; made_at: string; expires_at: string }[]
    const kinds = all.map((one) => one.kind).sort()
    expect(kinds).toEqual(expect.arrayContaining(['invite', 'link', 'trust']))
    for (const one of all) {
      expect(one.id).toMatch(/^[0-9a-f]{16}$/)
      expect(JSON.stringify(one)).not.toContain(invite.json['token'] as string)
      expect(Date.parse(one.expires_at)).toBeGreaterThan(Date.parse(one.made_at))
    }
    expect(all.find((one) => one.kind === 'link')?.maker).toBe(luis)
    // a user who is no admin sees their own device links alone
    const own = (await call(`${endpoint}/invitations`, 'GET', luisSession)).json['invitations'] as { id: string; kind: string }[]
    expect(own.map((one) => one.kind)).toEqual(['link'])
    const trustId = all.find((one) => one.kind === 'trust')!.id
    expect((await call(`${endpoint}/invitations/${trustId}`, 'DELETE', luisSession)).status).toBe(403)
    // the maker ends their own link; it no longer joins anything
    expect((await call(`${endpoint}/invitations/${own[0]!.id}`, 'DELETE', luisSession)).status).toBe(200)
    await expect(joinDataset(endpoint, { home: await data(), token: link.json['token'] as string, storage: { engine: 'none' } })).rejects.toThrow()
    // an admin ends any; a second time there is nothing to end
    expect((await call(`${endpoint}/invitations/${trustId}`, 'DELETE', session)).status).toBe(200)
    expect((await call(`${endpoint}/invitations/${trustId}`, 'DELETE', session)).status).toBe(404)
    expect((await call(`${started.url}/invitations/${trust.json['token'] as string}`, 'POST')).status).toBe(404)
    expect((await call(`${endpoint}/invitations`, 'GET')).status).toBe(401)
    void cluster
  })
})
