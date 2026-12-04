import { NeuronRefusedError, type Core, type NeuronInstance } from '@minderal/core'
import { rawDocuments } from '@minderal/core/testing'
import { describe, expect, inject, it } from 'vitest'
import { createTracked, joinTracked } from '../support/datasets.js'
import { HarnessCluster } from '../support/harness.js'

/** Identity and authorship (dataset.md §27), and the publisher's check of each write (cluster.md CL-6.8, CL-6.9). */

const definition = { as: 'definition' } as const
const runtime = inject('runtime')
const quickly = { timeout: 8000 }

async function refused(work: Promise<unknown>): Promise<string[]> {
  try {
    await work
    return ['done']
  } catch (error) {
    if (!(error instanceof NeuronRefusedError)) throw error
    return error.refusals.map((one) => `${one.code} ${one.rule}`)
  }
}

/** An office: users Ana (admin) and Luis (accounting) and Pau (none), and invoices only accounting writes. */
async function office(core: Core) {
  const data = core.dataset
  core.actAs('system')
  const ana = await data.create('core:user', { username: 'ana', roles: ['admin'] })
  const luis = await data.create('core:user', { username: 'luis', roles: ['accounting'] })
  const pau = await data.create('core:user', { username: 'pau' })
  const invoice = await data.create('core:neuron', { '@name': 'invoice', '@written_by_roles': ['accounting'], '@log_updates': true, '@fields': { total: 'core:integer' } }, definition)
  core.actAs(null)
  return { data, ana, luis, pau, invoice }
}

describe('§27 users and authors', () => {
  it('DS-27.1, DS-27.2, DS-27.3: users are neurons that only system writes; a core acts for one author; a username is unique', async () => {
    const core = await createTracked()
    expect(core.author).toBe(null)
    // the one node of a dataset it created is trusted, and may act as system (cluster.md CL-1.6)
    expect(core.isTrusted()).toBe(true)
    const { data, ana } = await office(core)
    expect(ana.stored).toMatchObject({ username: 'ana', roles: ['admin'], '@created_by': 'system', '@updated_by': 'system' })
    expect(ana.text).toBe('ana')
    core.actAs('system')
    expect(await refused(data.create('core:user', { username: 'ana' }))).toEqual(['not_allowed DS-27.1'])
    core.actAs(ana.id)
    expect(core.author).toBe(ana.id)
    expect(await refused(data.create('core:user', { username: 'eve' }))).toEqual(['not_permitted DS-27.7'])
    expect(() => core.actAs('nobody')).toThrow(TypeError)
  })

  it('DS-27.2, cluster.md CL-1.6: a node that joined a cluster is not trusted unless the orchestrator admits it so, and only then acts as system', async () => {
    const cluster = await HarnessCluster.start()
    const member = await joinTracked(cluster.endpoint)
    // the harness trusts the Node.js nodes that join it; a browser, never
    expect(member.isTrusted()).toBe(runtime === 'nodejs')
    if (runtime !== 'nodejs') expect(() => member.actAs('system')).toThrow(NeuronRefusedError)
    if (runtime !== 'nodejs') return
    const orchestrator = await createTracked()
    const plain = await joinTracked(await orchestrator.serve())
    expect(plain.isTrusted()).toBe(false)
    expect(() => plain.actAs('system')).toThrow(NeuronRefusedError)
  })
})

describe('§27 authorship', () => {
  it('DS-27.4, DS-20.3: every write gives @updated_by its author, the first @created_by too; only the core sets them; no author leaves them null', async () => {
    const core = await createTracked()
    const { data, ana, luis } = await office(core)
    core.actAs(ana.id)
    const note = await data.create('core:neuron', { '@fields': { text: 'core:string' }, text: 'a' })
    expect(note.stored).toMatchObject({ '@created_by': ana.id, '@updated_by': ana.id })
    core.actAs(luis.id)
    const changed = await data.update(note.id, note.rev, { text: 'b' })
    expect(changed.stored).toMatchObject({ '@created_by': ana.id, '@updated_by': luis.id })
    expect(await refused(data.update(note.id, changed.rev, { '@updated_by': ana.id }))).toEqual(['not_allowed DS-20.3'])
    // with no author the keys are left out, and read null
    core.actAs(null)
    const anonymous = await data.update(note.id, changed.rev, { text: 'c' })
    expect(anonymous.stored['@updated_by']).toBeUndefined()
    expect(anonymous.values['@updated_by']).toEqual({ value: null, from: 'default' })
    expect(anonymous.stored['@created_by']).toBe(ana.id)
  })
})

describe('§27 who may write', () => {
  it('DS-27.5, DS-27.7: the roles of the nearest definition that names them write its neurons, deleting included; system writes everything', async () => {
    const core = await createTracked()
    const { data, luis, pau, invoice } = await office(core)
    core.actAs(luis.id)
    const one = await data.create(invoice.id, { total: 120 })
    core.actAs(pau.id)
    expect(await refused(data.update(one.id, one.rev, { total: 0 }))).toEqual(['not_permitted DS-27.7'])
    expect(await refused(data.delete(one.id, one.rev))).toEqual(['not_permitted DS-27.7'])
    expect(await refused(data.create(invoice.id, { total: 1 }))).toEqual(['not_permitted DS-27.7'])
    // a definition below it that names no roles keeps the nearest one's
    core.actAs('system')
    const credit = await data.create(invoice.id, { '@name': 'credit note' }, definition)
    core.actAs(pau.id)
    expect(await refused(data.create(credit.id, { total: 5 }))).toEqual(['not_permitted DS-27.7'])
    // anything else, every author writes
    expect((await data.create('core:neuron', { '@fields': { a: 'core:string' }, a: 'x' })).state).toBe('valid')
    core.actAs('system')
    expect((await data.update(one.id, one.rev, { total: 99 })).stored['total']).toBe(99)
  })

  it('DS-27.6: core:cluster, core:node, core:capability, core:user and core:secret are written by system alone', async () => {
    const core = await createTracked()
    const { data, ana } = await office(core)
    core.actAs(ana.id)
    for (const [id, values] of [
      ['core:node', { node_id: 'n1', name: 'Phone', runtime: 'browser' }],
      ['core:capability', { id: 'fetch@1' }],
      ['core:secret', { name: 'key' }],
      ['core:cluster', {}],
    ] as const) {
      expect(await refused(data.create(id, values)), id).toEqual(['not_permitted DS-27.7'])
    }
    core.actAs('system')
    const node = await data.create('core:node', { node_id: 'n1', name: 'Phone', runtime: 'browser', owner: ana.id })
    expect(node.stored).toMatchObject({ owner: ana.id, '@created_by': 'system' })
    expect(await refused(data.create('core:capability', { id: 'not a capability' }))).toEqual(['not_valid CP-1.1'])
  })

  it('DS-27.7: a run whose author may not make one of its writes fails, and writes nothing', async () => {
    const core = await createTracked()
    const { data, luis, pau, invoice } = await office(core)
    core.actAs(luis.id)
    const one = await data.create(invoice.id, { total: 1 })
    const board = await data.create('core:neuron', { '@fields': { target: invoice.id, n: 'core:integer' }, '@functions': { zero: ['n.@increment()', { '@extends': 'target.@set()', '@values': { total: 0 } }] }, target: one.id, n: 0 })
    core.actAs(pau.id)
    const run = await data.run(board.id, 'zero')
    expect([run.ok, run.failed?.refusals[0]?.code]).toEqual([false, 'not_permitted'])
    expect((await data.read(board.id))?.stored['n']).toBe(0)
    expect((await data.read(one.id))?.stored['total']).toBe(1)
  })
})

describe('§27 logs', () => {
  it('DS-27.8, DS-27.9, DS-22.19: a definition that logs its updates gets an entry with each, triggered by its author; a run’s entries say who ran it', async () => {
    const core = await createTracked()
    const { data, luis, invoice } = await office(core)
    core.actAs(luis.id)
    const one = await data.create(invoice.id, { total: 1 })
    expect(one.stored['@logs']).toBeUndefined()
    const changed = await data.update(one.id, one.rev, { total: 2 })
    const logs = changed.stored['@logs'] as string
    expect(logs).toBeDefined()
    const entries = (await data.children(logs)).items
    expect(entries).toHaveLength(1)
    expect((await data.read(entries[0]!.id))?.stored).toMatchObject({ '@event_type': 'updated', '@triggered_by': luis.id })
    // a function's own entries
    const noted = await data.create('core:neuron', { '@fields': { a: 'core:string' }, '@functions': { note: [{ '@extends': '@log()', '@message': 'noted' }] }, a: 'x' })
    await data.run(noted.id, 'note')
    const list = ((await data.read(noted.id)) as NeuronInstance).stored['@logs'] as string
    const [entry] = (await data.children(list)).items
    expect((await data.read(entry!.id))?.stored).toMatchObject({ '@message': 'noted', '@triggered_by': luis.id })
  })
})

describe.runIf(runtime === 'nodejs')('cluster.md CL-6.8, CL-6.9: the publisher checks who wrote what', () => {
  it('a node that writes as a user it does not belong to is refused there: its write ends, it keeps nothing of it, and it is reported', async () => {
    const orchestrator = await createTracked()
    const endpoint = await orchestrator.serve()
    const { data, ana, luis, invoice } = await office(orchestrator)
    orchestrator.actAs('system')
    const one = await data.create(invoice.id, { total: 1 })
    const phone = await joinTracked(endpoint)
    await data.create('core:node', { node_id: phone.nodeId, name: 'Phone', runtime: 'nodejs', owner: ana.id })
    await phone.sync()
    // Luis may write invoices, and the phone's own copy lets it act as him; but the phone is Ana's
    phone.actAs(luis.id)
    await phone.dataset.update(one.id, (await phone.dataset.read(one.id))!.rev, { total: 9 })
    await phone.sync()
    await expect.poll(async () => (await phone.dataset.read(one.id))?.stored['total'], quickly).toBe(1)
    expect((await data.read(one.id))?.stored['total']).toBe(1)
    expect(await phone.superseded()).toEqual([])
    // the update, and the log list and entry it wrote with it (DS-27.8), all as Luis
    const reports = await orchestrator.forbiddenWrites()
    expect(reports.find((report) => report.neuron === one.id)).toMatchObject({ node: phone.nodeId, refusal: { code: 'not_permitted', rule: 'CL-6.8' } })
    expect(reports.every((report) => report.node === phone.nodeId)).toBe(true)
  }, 30_000)

  it('a revision whose author may not write it is refused, from any node; only the publisher reports forbidden writes', async () => {
    const orchestrator = await createTracked()
    const endpoint = await orchestrator.serve()
    const { data, pau, luis, invoice } = await office(orchestrator)
    orchestrator.actAs(luis.id)
    const one = await data.create(invoice.id, { total: 1 })
    const phone = await joinTracked(endpoint)
    await phone.sync()
    // a dishonest node skips its own checks, and stores Pau's write as it is
    const stored = (await rawDocuments(phone).get(one.id))!
    const { _id, _rev, ...content } = stored
    const forged = { ...content, _id, _rev: `${Number(_rev.split('-')[0]) + 1}-0193a7c3e000aaaaaaaaaaaaaaaaaaaaaaaa`, _revisions: { start: Number(_rev.split('-')[0]) + 1, ids: ['0193a7c3e000aaaaaaaaaaaaaaaaaaaaaaaa', _rev.slice(_rev.indexOf('-') + 1)] }, total: 0, '@updated_by': pau.id }
    const pushed = await fetch(`${endpoint}/_bulk_docs`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-minderal-node': phone.nodeId }, body: JSON.stringify({ docs: [forged], new_edits: false }) })
    expect(pushed.ok).toBe(true)
    expect((await data.read(one.id))?.stored['total']).toBe(1)
    expect((await orchestrator.forbiddenWrites()).map((one) => [one.node, one.refusal.rule])).toEqual([[phone.nodeId, 'DS-27.7']])
    // a report from a node that is not the publisher is refused
    const report = await fetch(`${endpoint}/_minderal/forbidden`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ from: phone.nodeId, node: null, neuron: one.id, rev: '1-x', refusal: { code: 'not_permitted', rule: 'DS-27.7', at: [], values: {} } }) })
    expect(report.status).toBe(403)
  })
})
