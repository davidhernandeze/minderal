import { createDataset, NeuronRefusedError, type Core, type NeuronInstance } from '@minderal/core'
import { describe, expect, it } from 'vitest'
import { freshHome, joinTracked, track } from '../support/datasets.js'
import { HarnessCluster } from '../support/harness.js'

/** Instances that are edited and saved (dataset.md §18): theoretical content, saving as a whole, adapting. */

const definition = { as: 'definition' } as const

async function fresh(): Promise<Core> {
  return track(await createDataset({ home: freshHome() }))
}

async function refusedCodes(write: Promise<unknown>): Promise<string[]> {
  try {
    await write
    return ['written']
  } catch (error) {
    if (!(error instanceof NeuronRefusedError)) throw error
    return error.refusals.map((one) => `${one.code} ${one.rule} ${one.at.join('.')}`)
  }
}

/** §14's employee, whose boss is a relation to an employee, and Luis. */
async function office(): Promise<{ core: Core; employee: NeuronInstance; luis: NeuronInstance }> {
  const core = await fresh()
  const draft = await core.dataset.create('core:neuron', { '@name': 'employee', '@fields': { name: 'core:string', nickname: { '@extends': 'core:string', '@max': 12, '@nullable': true } }, '@to': { 'core:string': 'name' } }, definition)
  const employee = await core.dataset.update(draft.id, draft.rev, { '@fields': { ...(draft.stored['@fields'] as object), boss: { '@extends': draft.id, '@nullable': true } } })
  const luis = await core.dataset.create(employee.id, { name: 'Luis' })
  return { core, employee, luis }
}

describe('§18 editing an instance', () => {
  it('DS-18.7–18.10, DS-18.14, DS-19.19, DS-19.20: a relation set to an object holds a theoretical neuron, edited at depth, read as if stored, and created by saving', async () => {
    const { core, employee, luis } = await office()
    const editing = (await core.dataset.edit(luis.id))!
    expect(await editing.set('boss', { name: 'Ana' })).toEqual({ ok: true })
    // read: boss is a theoretical employee named Ana, and paths read through it (DS-18.7)
    let read = await editing.read()
    expect([read.isNew, read.theoretical, read.drafts['boss']?.values['name']?.value, read.instance.text]).toEqual([false, ['boss', 'boss.name'], 'Ana', 'Luis'])
    expect(await editing.set('boss.name', 'Ana López')).toEqual({ ok: true })
    read = await editing.read()
    expect(read.drafts['boss']?.values['name']?.value).toBe('Ana López')
    // an edit stores nothing, and no other instance sees it (DS-18.9)
    expect((await core.dataset.read(luis.id))?.stored['boss']).toBeUndefined()
    expect((await core.dataset.evaluate(luis.id, 'boss.name'))).toEqual({ ok: true, value: null })
    // what saving would do (DS-18.14)
    expect(await editing.plan()).toEqual({ create: [{ path: 'boss', definition: employee.id, values: { name: 'Ana López' } }], replace: [{ field: 'boss', old: undefined, value: { name: 'Ana López' } }] })
    // a draft is stored only by saving (DS-19.20)
    expect(await refusedCodes(core.dataset.update(luis.id, luis.rev, { boss: { name: 'Ana' } }))).toEqual(['not_allowed DS-19.20 boss'])
    const saved = await editing.save()
    const boss = saved.stored['boss'] as string
    expect((await core.dataset.read(boss))?.values['name']?.value).toBe('Ana López')
    expect(await core.dataset.evaluate(luis.id, 'boss.name')).toMatchObject({ ok: true, value: { kind: 'value', value: 'Ana López' } })
    // saved, it starts again from the new revision, with no edits
    expect([editing.rev, editing.edited, await editing.behind()]).toEqual([saved.rev, false, false])
  })

  it('DS-18.9, DS-18.13, DS-20.3: a refused edit leaves the content as it was; a neuron named by its id is edited on its own; what only the core sets is not edited', async () => {
    const { core, employee, luis } = await office()
    const ana = await core.dataset.create(employee.id, { name: 'Ana' })
    const editing = (await core.dataset.edit(luis.id))!
    expect(await editing.set('nickname', 'Lu')).toEqual({ ok: true })
    const refused = await editing.set('nickname', 'a nickname far too long')
    expect(refused).toMatchObject({ ok: false, refusals: [{ code: 'too_long', at: ['nickname'] }] })
    expect((await editing.read()).instance.values['nickname']?.value).toBe('Lu')
    expect(await editing.set('nothing', 1)).toMatchObject({ ok: false, refusals: [{ code: 'unknown_key', rule: 'DS-19.4' }] })
    expect(await editing.set('@created_at', '2020-01-01T00:00:00Z')).toMatchObject({ ok: false, refusals: [{ rule: 'DS-20.3' }] })
    expect(await editing.set('boss', ana.id)).toEqual({ ok: true })
    expect(await editing.set('boss.name', 'Ana R.')).toMatchObject({ ok: false, refusals: [{ code: 'not_allowed', rule: 'DS-18.13', at: ['boss'] }] })
    // an instance of the target is its id; another neuron is no employee
    expect(await editing.set('boss', (await core.dataset.read(ana.id))!)).toEqual({ ok: true })
    expect((await editing.read()).edits['boss']).toBe(ana.id)
    // a relation set to another neuron drops the theoretical one it held (DS-18.9)
    await editing.set('boss', { name: 'Someone' })
    await editing.set('boss', null)
    expect([(await editing.read()).theoretical, Object.keys((await editing.read()).drafts)]).toEqual([['nickname', 'boss'], []])
    editing.discard('boss')
    editing.discard()
    expect(editing.edited).toBe(false)
  })

  it('DS-18.8, DS-18.10: a new neuron has no id until saved, MAY lack required fields on the way, and saving checks every neuron before writing any', async () => {
    const { core, employee } = await office()
    const member = await core.dataset.create('core:neuron', { '@name': 'member', '@fields': { born: 'core:date', nickname: { '@extends': 'core:string', '@nullable': true } } }, definition)
    const required = await core.dataset.create('core:neuron', { '@name': 'team', '@fields': { due: 'core:date', lead: member.id } }, definition)
    void employee
    const editing = core.dataset.draft(required.id)
    expect([editing.id, editing.rev]).toEqual([null, null])
    expect((await editing.read()).isNew).toBe(true)
    // the lead is a theoretical member whose birthday is missing: saving refuses all of it, and writes nothing
    expect(await editing.set('lead', { nickname: 'boss' })).toEqual({ ok: true })
    const before = (await core.dataset.readAll()).length
    expect(await refusedCodes(editing.save())).toEqual(['required DS-14.15 lead.born', 'required DS-14.15 due'])
    expect((await core.dataset.readAll()).length).toBe(before)
    await editing.set('due', '2026-12-31')
    await editing.set('lead.born', '1990-07-02')
    const saved = await editing.save()
    expect(saved.values['due']?.value).toBe('2026-12-31')
    expect(await core.dataset.evaluate(saved.id, 'lead.born')).toMatchObject({ ok: true, value: { value: '1990-07-02' } })
    expect((await core.dataset.readAll()).length).toBe(before + 2)
    // the theoretical neuron was created first, the deepest first (DS-18.10)
    const lead = await core.dataset.read(saved.stored['lead'] as string)
    expect((lead?.stored['@created_at'] as string) <= (saved.stored['@created_at'] as string)).toBe(true)
  })

  it('DS-18.11, DS-18.18: an instance whose neuron has a newer revision is behind, is not saved, and adapting keeps the edits to fields that did not change', async () => {
    const { core, luis } = await office()
    const editing = (await core.dataset.edit(luis.id))!
    await editing.set('nickname', 'Lu')
    await editing.set('boss', { name: 'Ana Ruiz' })
    // another writer of this copy changes the boss and not the nickname
    const other = (await core.dataset.edit(luis.id))!
    await other.set('boss', { name: 'Ana López' })
    await other.save()
    expect(await editing.behind()).toBe(true)
    expect(await refusedCodes(editing.save())).toEqual(['behind DS-18.18 '])
    const adapted = await editing.adapt()
    expect(adapted.gaveWay).toEqual([{ path: 'boss', value: { name: 'Ana Ruiz' } }])
    expect(await editing.behind()).toBe(false)
    const saved = await editing.save()
    expect(saved.values['nickname']?.value).toBe('Lu')
    expect(await core.dataset.evaluate(luis.id, 'boss.name')).toMatchObject({ ok: true, value: { value: 'Ana López' } })
  })

  it('DS-18.15, DS-18.6: theoretical content is not in the dataset: reverse lookups do not find it', async () => {
    const { core, employee, luis } = await office()
    const ana = await core.dataset.create(employee.id, { name: 'Ana' })
    const editing = (await core.dataset.edit(luis.id))!
    await editing.set('boss', ana.id)
    expect(await core.dataset.referrers(ana.id)).toEqual([])
    await editing.save()
    expect(await core.dataset.referrers(ana.id)).toEqual([{ id: luis.id, fields: ['boss'] }])
  })

  it('DS-18.17: pipeline runs share no state, so edits parsed at once each give their own result', async () => {
    const { core, luis } = await office()
    const [one, two] = [(await core.dataset.edit(luis.id))!, (await core.dataset.edit(luis.id))!]
    const results = await Promise.all([one.set('nickname', '  One  '), two.set('nickname', 'a nickname far too long'), one.set('boss', { name: 'A' }), two.set('boss', { name: 'B' })])
    expect(results.map((result) => result.ok)).toEqual([true, false, true, true])
    expect([(await one.read()).edits, (await two.read()).edits]).toEqual([{ nickname: '  One  ', boss: { name: 'A' } }, { boss: { name: 'B' } }])
  })
})

describe('DS-23.19, DS-18.7: inputs edit their field, and a UI reads an instance as if it were stored', () => {
  it('an input whose @value is one path to an inline field edits it; not what only the core sets; the overlay shows the edits', async () => {
    const { core, luis } = await office()
    const form = (await core.ui.element(luis.id, 'core:ui-form')).element
    const inputs = Object.fromEntries(form.children.map((child) => [child.key, child.edits]))
    expect(inputs['name']).toEqual({ neuron: luis.id, field: 'name' })
    expect(inputs['nickname']).toEqual({ neuron: luis.id, field: 'nickname' })
    // a relation is a picker of what it may name, which sets it (DS-23.62)
    expect(inputs['boss']).toEqual({ neuron: luis.id, field: 'boss' })
    // a custom input on a path, and one on a field only the core sets
    const kind = await core.dataset.create('core:neuron', { '@fields': { title: 'core:string' }, '@to': { 'core:string': 'title', 'core:ui-grid-row': { box: { '@extends': 'core:ui-text-input', '@value': '${title}' }, made: { '@extends': 'core:ui-text-input', '@order': 1, '@value': '${@created_at}' }, shout: { '@extends': 'core:ui-text-input', '@order': 2, '@value': '${title.core:uppercase()}' } } } }, definition)
    const one = await core.dataset.create(kind.id, { title: 'Hi' })
    const row = (await core.ui.element(one.id, 'core:ui-grid-row')).element
    expect(row.children.map((child) => [child.key, child.edits ?? null])).toEqual([
      ['box', { neuron: one.id, field: 'title' }],
      ['made', null],
      ['shout', null],
    ])
    // an edit, read through the UI as if it were stored, and by no one else
    const editing = (await core.dataset.edit(one.id))!
    await editing.set('title', 'Hello')
    const edited = (await core.ui.element(one.id, 'core:ui-grid-row', undefined, { overlay: editing.documents() })).element
    expect(edited.children.find((child) => child.key === 'box')?.attributes['@value']).toBe('Hello')
    expect((await core.ui.element(one.id, 'core:ui-grid-row')).element.children.find((child) => child.key === 'box')?.attributes['@value']).toBe('Hi')
  })
})

describe('§18 two devices (DS-18.11, cluster e2e)', () => {
  it('two devices edit one neuron; one saves; the other receives it, adapts, and reports what gave way, keeping the rest', async () => {
    const cluster = await HarnessCluster.start()
    const online = await joinTracked(cluster.endpoint, { name: 'Online' })
    const draft = await online.dataset.create('core:neuron', { '@name': 'employee', '@fields': { name: 'core:string', nickname: { '@extends': 'core:string', '@nullable': true } }, '@to': { 'core:string': 'name' } }, definition)
    const kind = await online.dataset.update(draft.id, draft.rev, { '@fields': { ...(draft.stored['@fields'] as object), boss: { '@extends': draft.id, '@nullable': true } } })
    const luis = await online.dataset.create(kind.id, { name: 'Luis' })
    await online.sync()
    const offline = await joinTracked(cluster.endpoint, { name: 'Offline' })
    await offline.sync()
    // both read Luis and edit him
    const there = (await offline.dataset.edit(luis.id))!
    const here = (await online.dataset.edit(luis.id))!
    expect(await here.set('boss', { name: 'Ana López' })).toEqual({ ok: true })
    expect(await there.set('boss', { name: 'Ana Ruiz' })).toEqual({ ok: true })
    expect(await there.set('nickname', 'Lu')).toEqual({ ok: true })
    // the online device saves, and the other receives it
    await here.save()
    await online.sync()
    await offline.sync()
    await expect.poll(async () => there.behind(), { timeout: 5000 }).toBe(true)
    const adapted = await there.adapt()
    expect(adapted.gaveWay).toEqual([{ path: 'boss', value: { name: 'Ana Ruiz' } }])
    const read = await there.read()
    expect([read.edits, read.instance.values['nickname']?.value]).toEqual([{ nickname: 'Lu' }, 'Lu'])
    expect(await offline.dataset.evaluate(luis.id, 'boss.name')).toMatchObject({ ok: true, value: { value: 'Ana López' } })
    // what kept, saved, reaches the other device
    await there.save()
    await offline.sync()
    await online.sync()
    await expect.poll(async () => (await online.dataset.read(luis.id))?.values['nickname']?.value, { timeout: 5000 }).toBe('Lu')
  })
})
