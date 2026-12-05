import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { recipe } from '@minderal/kit'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { cleanUp, connect, orchestrator, temporary, type Connected } from './support.js'

/**
 * End to end against a real `minderal orchestrator`: an admin's server makes a dataset, a second server joins it in
 * client mode with a session, a third with a device link pasted by the user; they author, query and write it, and a
 * restart opens the connection again without spending a node.
 */
describe('minderal-mcp against an orchestrator', () => {
  let orch: { url: string; add: string }
  let admin: Connected
  let agent: Connected
  let agentHome: string
  let agentNode: string
  let cluster: string
  const ana = { MINDERAL_USERNAME: 'ana', MINDERAL_PASSWORD: 'ana-password-1' }

  beforeAll(async () => {
    orch = await orchestrator()
    admin = await connect({ MINDERAL_MCP_HOME: await temporary(), MINDERAL_ORCHESTRATOR: orch.url, ...ana })
  }, 120_000)

  afterAll(cleanUp, 120_000)

  it('dataset_create makes a dataset with the template from the invitation the user gives, attached with Ana as its first admin', async () => {
    expect(await admin.call('dataset_create', { invitation: orch.add.replace('?add=', '?link='), name: 'club' }, { error: true })).toMatchObject({ error: 'not_a_dataset_invitation' })
    const created = await admin.call('dataset_create', { invitation: orch.add, name: 'club' })
    expect(created['connection']).toMatchObject({ name: 'club', copy: true })
    expect(created['node']).toMatchObject({ owner: expect.stringMatching(/^data:/) })
    cluster = created['connection']['cluster']
    expect((await admin.call('clusters_list'))['clusters'].map((one: { cluster: string }) => one.cluster)).toContain(cluster)
  })

  it('a second server logs in, finds the cluster and joins it in client mode with a device link it makes', async () => {
    agentHome = await temporary()
    agent = await connect({ MINDERAL_MCP_HOME: agentHome, MINDERAL_ORCHESTRATOR: orch.url })
    expect(await agent.call('clusters_list', {}, { error: true })).toMatchObject({ error: 'login_needed' })
    const login = await agent.call('orchestrator_login', { username: ana.MINDERAL_USERNAME, password: ana.MINDERAL_PASSWORD })
    expect(login['clusters']).toEqual([expect.objectContaining({ cluster, roles: ['admin'] })])
    expect(JSON.stringify(login)).not.toMatch(/renewal|token/)
    expect((await agent.call('clusters_list'))['clusters']).toEqual([{ cluster, endpoint: `${orch.url}/clusters/${cluster}`, roles: ['admin'], connection: null }])
    const connected = await agent.call('dataset_connect', { cluster, name: 'remote' })
    expect(connected).toMatchObject({ joined: true, connection: { name: 'remote', copy: false }, publisher: { online: true } })
    agentNode = connected['node']['id']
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

  it('shows the cluster and the caller\'s roles, and has no tool that administers it', async () => {
    // read from the dataset: the user who owns this node, and the nodes it sees
    expect(await agent.call('cluster_info')).toMatchObject({ cluster, endpoint: `${orch.url}/clusters/${cluster}`, connection: 'remote', caller: { username: 'ana', roles: ['admin'] }, node: { id: agentNode } })
    // a server that joined nothing: from logging in, with the password of its environment
    const fresh = await connect({ MINDERAL_MCP_HOME: await temporary(), MINDERAL_ORCHESTRATOR: orch.url, ...ana })
    expect(await fresh.call('cluster_info', { cluster })).toEqual({ cluster, endpoint: `${orch.url}/clusters/${cluster}`, connection: null, caller: { user: expect.stringMatching(/^data:/), username: 'ana', roles: ['admin'] } })
    await fresh.close()
    const names = (await agent.client.listTools()).tools.map((one) => one.name)
    for (const name of ['users_list', 'user_remove', 'nodes_list', 'node_remove', 'invitation_create', 'invitation_revoke', 'secret_set', 'rules_set', 'publisher_set']) expect(names).not.toContain(name)
  })

  it('a third server joins with a device link the user pasted, without any password', async () => {
    // the user makes the device link in the app; here, with Ana's session through the control API
    const link = await admin.ctx.control().deviceLink(cluster)
    const pasted = await connect({ MINDERAL_MCP_HOME: await temporary() })
    const joined = await pasted.call('dataset_connect', { link: link.url, name: 'pasted' })
    expect(joined).toMatchObject({ joined: true, connection: { cluster, copy: false } })
    expect((await pasted.call('definitions_find', { name: 'member' }))['definitions']).toHaveLength(1)
    expect(await pasted.call('dataset_connect', { link: link.url }, { error: true })).toMatchObject({ error: 'invitation_used' })
    await pasted.close()
  })

  it('a restart opens the connection again without joining again: no node is spent', async () => {
    await agent.close()
    const again = await connect({ MINDERAL_MCP_HOME: agentHome, MINDERAL_ORCHESTRATOR: orch.url })
    const reopened = await again.call('dataset_connect', { cluster })
    expect(reopened).toMatchObject({ joined: false, connection: { name: 'remote' }, node: { id: agentNode } })
    expect((await again.call('definitions_find', { name: 'book' }))['definitions']).toHaveLength(1)
    // no password in this server and none kept: the joined dataset needs none, the orchestrator asks for a login
    expect(await again.call('cluster_info', { cluster })).toMatchObject({ caller: { username: 'ana' } })
    expect(await again.call('clusters_list', {}, { error: true })).toMatchObject({ error: 'login_needed' })
    expect(await textUnder(agentHome)).not.toContain(ana.MINDERAL_PASSWORD)
    agent = again
  })
})

/** Every file under a directory, as one text: what a server keeps on disk. */
async function textUnder(dir: string): Promise<string> {
  let text = ''
  for (const entry of await readdir(dir, { withFileTypes: true, recursive: true })) {
    if (entry.isFile()) text += (await readFile(join(entry.parentPath, entry.name))).toString('latin1')
  }
  return text
}
