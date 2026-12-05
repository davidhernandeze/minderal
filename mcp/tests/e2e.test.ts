import { recipe } from '@minderal/kit'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { cleanUp, connect, orchestrator, temporary, type Connected } from './support.js'

/**
 * End to end against a real `minderal orchestrator`: an admin's server makes a dataset, a second server joins it in
 * client mode with a session, a third with a device link pasted by the user; they author, query, write and administer
 * it, and a restart opens the connection again without spending a node.
 */
describe('minderal-mcp against an orchestrator', () => {
  let orch: { url: string; operator: string }
  let admin: Connected
  let agent: Connected
  let agentHome: string
  let cluster: string
  const ana = { MINDERAL_USERNAME: 'ana', MINDERAL_PASSWORD: 'ana-password-1' }

  beforeAll(async () => {
    orch = await orchestrator()
    admin = await connect({ MINDERAL_MCP_HOME: await temporary(), MINDERAL_ORCHESTRATOR: orch.url, MINDERAL_OPERATOR_TOKEN: orch.operator, ...ana })
  }, 120_000)

  afterAll(cleanUp, 120_000)

  it('dataset_create makes a dataset with the template, attached with Ana as its first admin', async () => {
    const created = await admin.call('dataset_create', { name: 'club' })
    expect(created['connection']).toMatchObject({ name: 'club', copy: true })
    expect(created['node']).toMatchObject({ owner: expect.stringMatching(/^data:/) })
    cluster = created['connection']['cluster']
    expect((await admin.call('clusters_list'))['clusters'].map((one: { cluster: string }) => one.cluster)).toContain(cluster)
  })

  it('a second server logs in, finds the cluster and joins it in client mode with a device link it makes', async () => {
    agentHome = await temporary()
    agent = await connect({ MINDERAL_MCP_HOME: agentHome, MINDERAL_ORCHESTRATOR: orch.url })
    expect(await agent.call('clusters_list', {}, { error: true })).toMatchObject({ error: expect.stringMatching(/login_needed|not_permitted|operator_needed/) })
    const login = await agent.call('orchestrator_login', { username: ana.MINDERAL_USERNAME, password: ana.MINDERAL_PASSWORD })
    expect(login['clusters']).toEqual([expect.objectContaining({ cluster, roles: ['admin'] })])
    expect(JSON.stringify(login)).not.toMatch(/renewal|token/)
    const connected = await agent.call('dataset_connect', { cluster, name: 'remote' })
    expect(connected).toMatchObject({ joined: true, connection: { name: 'remote', copy: false }, publisher: { online: true } })
    expect((await agent.call('datasets_list'))['datasets']).toEqual([expect.objectContaining({ name: 'remote', open: true })])
  })

  it('authors the reading club with a bundle: check in a scratch copy, then apply', async () => {
    const ops = recipe('reading-club')!.ops
    const broken = [...ops.slice(0, 2), { create: 'core:widget-note', values: { txt: 1 } }]
    const refused = await agent.call('bundle_check', { bundle: broken, preview: false })
    expect(refused['ok']).toBe(false)
    expect(refused['failures'][0]['refusals'][0]).toMatchObject({ code: 'unknown_key', rule: 'DS-19.4', at: [2, 'values', 'txt'] })
    const checked = await agent.call('bundle_check', { bundle: ops })
    expect(checked).toMatchObject({ ok: true, failures: [], lints: [], ui_problems: [] })
    expect(checked['note']).toMatch(/author_data/)
    const applied = await agent.call('bundle_apply', { bundle: ops, expect_snapshot: checked['snapshot']['hash'] })
    expect(applied).toMatchObject({ applied: true, dataset_changed: false })
    expect(Object.keys(applied['ids']).sort()).toEqual(['$ana', '$book', '$club', '$dune', '$member', '$shelf'])
    const ui = await agent.call('ui_preview', { id: applied['ids']['$shelf'] })
    expect(ui['problems']).toEqual([])
    expect(ui['author_data']['ui']).toMatch(/title-input "Reading club"/)
  })

  it('finds definitions, queries, reads, and updates with the rev it read: a stale rev is refused as behind', async () => {
    const found = await agent.call('definitions_find', { name: 'book' })
    expect(found['definitions']).toHaveLength(1)
    const book = found['definitions'][0]['id'] as string
    expect((await agent.call('definition_describe', { id: book }))['author_data']['text']).toMatch(/lent_to: def:[0-9a-f-]+\?/)
    const rows = (await agent.call('query_run', { query: { '@extends': 'core:query-table', '@from': book, '@where': { title: 'Dune' } } }))['rows']
    expect(rows).toEqual([expect.objectContaining({ extends: book, author_data: { text: 'Dune' } })])
    const dune = rows[0]['id'] as string
    const read = (await agent.call('neuron_read', { ids: [dune], view: 'values' }))['neurons'][0]
    expect(read['functions']).toContain('finish')
    expect(read['author_data']['values']['finished']).toBe(false)
    const updated = await agent.call('neuron_update', { id: dune, rev: read['rev'], values: { author: 'F. Herbert' } })
    const stale = await agent.call('neuron_update', { id: dune, rev: read['rev'], values: { author: 'Someone' } }, { error: true })
    expect(stale).toMatchObject({ error: 'refused', refusals: [expect.objectContaining({ code: 'behind' })], fixes: [expect.objectContaining({ code: 'behind' })] })
    const ran = await agent.call('function_run', { id: dune, name: 'finish' })
    expect(ran).toMatchObject({ ok: true })
    const after = (await agent.call('neuron_read', { ids: [dune], view: 'values' }))['neurons'][0]
    expect(after['author_data']['values']).toMatchObject({ finished: true, author: 'F. Herbert' })
    expect(after['rev']).not.toBe(updated['updated']['rev'])
    // the admin's server, which holds a copy, sees it too
    await expect.poll(async () => (await admin.call('neuron_read', { dataset: 'club', ids: [dune], view: 'values' }))['neurons'][0]['author_data']?.['values']?.['finished'], { timeout: 60_000, interval: 300 }).toBe(true)
  })

  it('administers: users and nodes, invitations as credentials, and destructive tools only with confirm', async () => {
    expect((await agent.call('users_list'))['users']).toEqual([expect.objectContaining({ username: 'ana', roles: ['admin'] })])
    const nodes = (await agent.call('nodes_list'))['nodes']
    expect(nodes.length).toBeGreaterThanOrEqual(3)
    expect(nodes.filter((node: { name: string }) => node.name === 'minderal-mcp').length).toBe(2)
    const invite = await agent.call('invitation_create', { kind: 'invite', roles: [] })
    expect(invite).toMatchObject({ credential: true, url: expect.stringContaining('?invite='), note: expect.stringMatching(/credential/) })
    const live = (await agent.call('invitations_list'))['invitations']
    expect(JSON.stringify(live)).not.toContain(new URL(invite['url']).searchParams.get('invite'))
    const id = live.find((one: { kind: string }) => one.kind === 'invite').id as string
    expect(await agent.call('invitation_revoke', { invitation: id }, { error: true })).toMatchObject({ error: 'confirm_required' })
    expect((await agent.call('invitation_revoke', { invitation: id, confirm: true }))['invitation']).toMatchObject({ id, kind: 'invite' })
    expect((await agent.call('invitations_list'))['invitations'].some((one: { id: string }) => one.id === id)).toBe(false)
    // a dataset invitation without the operator token: by an admin, only once the operator lets admins (CLI-2.5)
    expect(await agent.call('invitation_create', { kind: 'add' }, { error: true })).toMatchObject({ error: 'not_permitted' })
    expect((await admin.call('rules_set', { scope: 'orchestrator', rules: { admins_invite_datasets: true } }))['rules']).toMatchObject({ admins_invite_datasets: true })
    expect(await agent.call('invitation_create', { kind: 'add' })).toMatchObject({ kind: 'add', cluster, credential: true, url: expect.stringContaining('?add=') })
    await admin.call('rules_set', { scope: 'orchestrator', rules: { admins_invite_datasets: false } })
    expect((await agent.call('cluster_info'))).toMatchObject({ cluster, caller: { username: 'ana', roles: ['admin'] } })
    expect(await agent.call('secret_set', { name: 'api_key', value: 'not-for-agents-1234', description: 'The weather API' })).toEqual({ set: 'api_key' })
    await expect.poll(async () => JSON.stringify((await agent.call('secrets_list'))['secrets']), { timeout: 30_000, interval: 300 }).toContain('api_key')
    expect(JSON.stringify(await agent.call('secrets_list'))).not.toContain('not-for-agents-1234')
    expect(await agent.call('secret_remove', { name: 'api_key' }, { error: true })).toMatchObject({ error: 'confirm_required' })
  })

  it('a third server joins with a device link the user pasted, without any password', async () => {
    const link = await admin.call('invitation_create', { dataset: 'club', kind: 'link' })
    const pasted = await connect({ MINDERAL_MCP_HOME: await temporary() })
    const joined = await pasted.call('dataset_connect', { link: link['url'], name: 'pasted' })
    expect(joined).toMatchObject({ joined: true, connection: { cluster, copy: false } })
    expect((await pasted.call('definitions_find', { name: 'member' }))['definitions']).toHaveLength(1)
    expect(await pasted.call('dataset_connect', { link: link['url'] }, { error: true })).toMatchObject({ error: expect.any(String) })
    await pasted.close()
  })

  it('a restart opens the connection again without joining again: no node is spent', async () => {
    const before = (await admin.call('nodes_list', { dataset: 'club' }))['nodes'].length
    await agent.close()
    const again = await connect({ MINDERAL_MCP_HOME: agentHome, MINDERAL_ORCHESTRATOR: orch.url })
    const reopened = await again.call('dataset_connect', { cluster })
    expect(reopened).toMatchObject({ joined: false, connection: { name: 'remote' } })
    expect((await again.call('definitions_find', { name: 'book' }))['definitions']).toHaveLength(1)
    // renewal from the token kept on disk: no password in this server
    expect((await again.call('invitations_list'))['invitations']).toEqual(expect.any(Array))
    expect((await admin.call('nodes_list', { dataset: 'club' }))['nodes'].length).toBe(before)
    agent = again
  })
})
