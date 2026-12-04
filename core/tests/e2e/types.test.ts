import { createDataset, NeuronRefusedError, type Core, type NeuronInstance } from '@minderal/core'
import { describe, expect, it } from 'vitest'
import { freshHome, joinTracked, track } from '../support/datasets.js'
import { HarnessCluster } from '../support/harness.js'

/**
 * Changing a field's type (dataset.md DS-14.17–14.25): stored values keep working, as outdated values read through
 * the new type's conversions, until a write replaces them.
 */

const definition = { as: 'definition' } as const

async function fresh(): Promise<Core> {
  return track(await createDataset({ home: freshHome() }))
}

async function refused(write: Promise<unknown>): Promise<string[]> {
  try {
    await write
    return ['written']
  } catch (error) {
    if (!(error instanceof NeuronRefusedError)) throw error
    return error.refusals.map((one) => `${one.code} ${one.rule}${one.at.length > 0 ? ` ${one.at.join('.')}` : ''}`)
  }
}

/** A field's type changed in a definition, as an author writes it: the core adds `@was` (DS-14.18). */
async function retype(core: Core, id: string, field: string, declaration: unknown): Promise<NeuronInstance> {
  const current = (await core.dataset.read(id))!
  return core.dataset.update(id, current.rev, { '@fields': { ...(current.stored['@fields'] as object), [field]: declaration } })
}

const read = async (core: Core, id: string, field: string): Promise<[string, unknown, string | undefined]> => {
  const one = (await core.dataset.read(id))!
  return [one.state, one.values[field]?.value, one.values[field]?.from]
}

describe('§14 examples: position, job and boss', () => {
  it('DS-14.17–14.19: a string field becomes a position; "engineer" is valid, "Eng" outdated, "Boss" invalid', async () => {
    const core = await fresh()
    const data = core.dataset
    const employee = await data.create('core:neuron', { '@name': 'employee', '@fields': { position: 'core:string' } }, definition)
    const [engineer, eng, boss] = await Promise.all(['engineer', 'Eng', 'Boss'].map((position) => data.create(employee.id, { position })))
    const position = await data.create(
      'core:string',
      { '@name': 'position', '@options': ['engineer', 'designer'], '@default': 'engineer', '@from': { 'core:string': { '@extends': 'core:parse-values', '@values': [{ '@equals': 'Eng', '@then': 'engineer' }] } } },
      definition,
    )
    const changed = await retype(core, employee.id, 'position', position.id)
    expect((changed.stored['@fields'] as Record<string, unknown>)['position']).toEqual({ '@extends': position.id, '@was': ['core:string'] })
    expect(await read(core, engineer!.id, 'position')).toEqual(['valid', 'engineer', 'stored'])
    expect(await read(core, eng!.id, 'position')).toEqual(['valid', 'engineer', 'outdated'])
    expect((await data.read(eng!.id))?.values['position']).toMatchObject({ stored: 'Eng', throughNull: false })
    expect((await read(core, boss!.id, 'position'))[0]).toBe('invalid')
    // a type that does not read the old values is refused (DS-14.17)
    expect(await refused(retype(core, employee.id, 'position', 'core:boolean'))).toEqual(['not_allowed DS-14.17 @fields.position'])
  })

  it('DS-17.13, DS-19.26, DS-14.21: with core:null in @returns, "Boss" reads through core:null and stays stored until the field is set or the neuron saved', async () => {
    const core = await fresh()
    const data = core.dataset
    const employee = await data.create('core:neuron', { '@name': 'employee', '@fields': { position: 'core:string', name: { '@extends': 'core:string', '@nullable': true } } }, definition)
    const boss = await data.create(employee.id, { position: 'Boss' })
    const position = await data.create(
      'core:string',
      {
        '@name': 'position',
        '@options': ['engineer', 'designer'],
        '@default': 'engineer',
        '@use_default_on_null': true,
        '@from': { 'core:string': { '@extends': 'core:parse-values', '@values': [{ '@equals': 'Eng', '@then': 'engineer' }], '@returns': ['@self', 'core:null'] } },
      },
      definition,
    )
    await retype(core, employee.id, 'position', position.id)
    expect(await read(core, boss.id, 'position')).toEqual(['valid', 'engineer', 'outdated'])
    expect((await data.read(boss.id))?.values['position']).toMatchObject({ stored: 'Boss', throughNull: true })
    // another write leaves it (DS-14.21); saving the neuron replaces it
    const written = await data.update(boss.id, boss.rev, { name: 'Ana' })
    expect(written.stored['position']).toBe('Boss')
    const editing = (await data.edit(boss.id))!
    const saved = await editing.save()
    expect(saved.stored['position']).toBe('engineer')
  })

  it('DS-19.12, DS-19.8: a second change; "Eng" reads as a position and re-enters as a job; "engineer" matches both keys and position wins', async () => {
    const core = await fresh()
    const data = core.dataset
    const employee = await data.create('core:neuron', { '@name': 'employee', '@fields': { position: 'core:string' } }, definition)
    const [eng, engineer] = await Promise.all(['Eng', 'engineer'].map((position) => data.create(employee.id, { position })))
    const position = await data.create(
      'core:string',
      { '@name': 'position', '@options': ['engineer', 'designer'], '@default': 'engineer', '@from': { 'core:string': { '@extends': 'core:parse-values', '@values': [{ '@equals': 'Eng', '@then': 'engineer' }] } } },
      definition,
    )
    await retype(core, employee.id, 'position', position.id)
    const job = await data.create(
      'core:string',
      {
        '@name': 'job',
        '@options': ['software_engineer', 'product_designer'],
        '@default': 'software_engineer',
        '@from': {
          'core:string': [position.id],
          [position.id]: { '@extends': 'core:parse-values', '@values': [{ '@equals': 'engineer', '@then': 'software_engineer' }, { '@equals': 'designer', '@then': 'product_designer' }] },
        },
      },
      definition,
    )
    const changed = await retype(core, employee.id, 'position', { '@extends': job.id, '@was': ['core:string'] })
    expect((changed.stored['@fields'] as Record<string, unknown>)['position']).toEqual({ '@extends': job.id, '@was': ['core:string', position.id] })
    expect(await read(core, eng!.id, 'position')).toEqual(['valid', 'software_engineer', 'outdated'])
    expect(await read(core, engineer!.id, 'position')).toEqual(['valid', 'software_engineer', 'outdated'])
    const report = await data.parseReport('engineer', job.id)
    expect(report.passed).toEqual([position.id])
  })

  it('DS-14.19, DS-14.20, DS-17.19: boss was a string and is now a relation; a string reads as a draft employee, "" as null; and the way back reads an id as its text', async () => {
    const core = await fresh()
    const data = core.dataset
    const draft = await data.create('core:neuron', { '@name': 'employee', '@fields': { name: 'core:string', boss: { '@extends': 'core:string', '@nullable': true } }, '@to': { 'core:string': 'name' } }, definition)
    const employee = await data.update(draft.id, draft.rev, { '@from': { 'core:string': { '@extends': 'core:parse-into-field', '@field': 'name', '@null_when': ['', '-'] }, 'core:null': ['@self'] } })
    const luis = await data.create(employee.id, { name: 'Luis', boss: 'Ana' })
    const eve = await data.create(employee.id, { name: 'Eve', boss: '' })
    await retype(core, employee.id, 'boss', { '@extends': employee.id, '@nullable': true })
    expect(((await data.read(employee.id))?.stored['@fields'] as Record<string, unknown>)['boss']).toEqual({ '@extends': employee.id, '@nullable': true, '@was': ['core:string'] })
    const boss = (await data.read(luis.id))!
    expect([boss.state, boss.values['boss']?.from, boss.values['boss']?.value]).toEqual(['valid', 'outdated', { name: 'Ana' }])
    expect(await data.evaluate(luis.id, 'boss.name')).toMatchObject({ ok: true, value: { value: 'Ana' } })
    expect(await read(core, eve.id, 'boss')).toEqual(['valid', null, 'outdated'])
    // a data: id is the relation itself
    const ana = await data.create(employee.id, { name: 'Ana López' })
    const bo = await data.create(employee.id, { name: 'Bo', boss: ana.id })
    expect(await read(core, bo.id, 'boss')).toEqual(['valid', ana.id, 'stored'])
    // the way back: an id in a string field reads as the employee's text (DS-14.20, DS-17.19)
    await retype(core, employee.id, 'boss', { '@extends': 'core:string', '@nullable': true })
    expect(((await data.read(employee.id))?.stored['@fields'] as Record<string, unknown>)['boss']).toEqual({ '@extends': 'core:string', '@nullable': true, '@was': [employee.id] })
    expect(await read(core, bo.id, 'boss')).toEqual(['valid', 'Ana López', 'outdated'])
    // the neuron it names deleted: the field reads null, and the state does not depend on it (DS-14.20)
    const anaNow = (await data.read(ana.id))!
    await data.delete(ana.id, anaNow.rev)
    expect(await read(core, bo.id, 'boss')).toEqual(['valid', null, 'outdated'])
  })

  it('DS-14.17, DS-14.18, DS-14.25: a nullable field made required is refused without a default, and accepted with @use_default_on_null; types that have not arrived', async () => {
    const core = await fresh()
    const data = core.dataset
    const card = await data.create('core:neuron', { '@fields': { label: { '@extends': 'core:string', '@nullable': true, '@default': null } } }, definition)
    const empty = await data.create(card.id, { label: null })
    expect(await refused(retype(core, card.id, 'label', { '@extends': 'core:string', '@options': ['a'] }))).toEqual(['not_allowed DS-14.17 @fields.label'])
    const changed = await retype(core, card.id, 'label', { '@extends': 'core:string', '@use_default_on_null': true, '@default': 'untitled' })
    expect(((changed.stored['@fields'] as Record<string, unknown>)['label'] as { '@was': unknown })['@was']).toEqual(['core:null'])
    expect(await read(core, empty.id, 'label')).toEqual(['valid', 'untitled', 'outdated'])
    // a type that has not arrived: an id is a dangling relation, text makes the neuron unresolved (DS-14.25)
    const later = 'def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d66'
    await core.dataset.writeTemplate([
      { _id: 'def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d65', '@created_at': '2025-01-01T00:00:00.000Z', '@fields': { other: { '@extends': later, '@nullable': true } } } as { _id: string },
      { _id: 'data:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d64', '@extends': 'def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d65', '@created_at': '2025-01-01T00:00:00.000Z', other: empty.id } as { _id: string },
      { _id: 'data:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d63', '@extends': 'def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d65', '@created_at': '2025-01-01T00:00:00.000Z', other: 'text' } as { _id: string },
    ])
    const dangling = (await data.read('data:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d64'))!
    expect([dangling.state, dangling.dangling]).toEqual(['valid', ['other']])
    expect((await data.read('data:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d63'))?.state).toBe('unresolved')
  })
})

describe('DS-14.21–14.23: replacing outdated values, and what an update would do', () => {
  async function positions() {
    const core = await fresh()
    const data = core.dataset
    const employee = await data.create('core:neuron', { '@name': 'employee', '@fields': { position: 'core:string', name: { '@extends': 'core:string', '@nullable': true } } }, definition)
    const eng = await data.create(employee.id, { position: 'Eng' })
    const boss = await data.create(employee.id, { position: 'Boss' })
    const fine = await data.create(employee.id, { position: 'engineer' })
    const position = await data.create(
      'core:string',
      { '@name': 'position', '@options': ['engineer', 'designer'], '@default': 'engineer', '@from': { 'core:string': { '@extends': 'core:parse-values', '@values': [{ '@equals': 'Eng', '@then': 'engineer' }] } } },
      definition,
    )
    return { core, data, employee, eng, boss, fine, position }
  }

  it('DS-14.22: before an update, the neurons whose values would be outdated, invalid or unresolved', async () => {
    const { data, employee, eng, boss, fine, position } = await positions()
    const current = (await data.read(employee.id))!
    const impact = await data.impact(employee.id, current.rev, { '@fields': { ...(current.stored['@fields'] as object), position: position.id } })
    expect(impact.outdated).toEqual([{ id: eng.id, fields: ['position'] }])
    expect(impact.invalid).toEqual([boss.id])
    expect(impact.unresolved).toEqual([])
    expect(impact.outdated.some((one) => one.id === fine.id)).toBe(false)
    expect((impact.definition['@fields'] as Record<string, unknown>)['position']).toEqual({ '@extends': position.id, '@was': ['core:string'] })
    // nothing is written
    expect((await data.read(employee.id))?.rev).toBe(current.rev)
  })

  it('DS-14.21: the next write an author makes replaces an outdated inline value with its result', async () => {
    const { core, data, employee, eng, position } = await positions()
    await retype(core, employee.id, 'position', position.id)
    const written = await data.update(eng.id, eng.rev, { name: 'Eve' })
    expect([written.stored['position'], written.values['position']?.from]).toEqual(['engineer', 'stored'])
  })

  it('DS-14.23: a data neuron that changes the type of its own field parses its value into it in the same write', async () => {
    const core = await fresh()
    const own = await core.dataset.create('core:neuron', { '@fields': { count: 'core:string' }, count: '3' })
    const changed = await core.dataset.update(own.id, own.rev, { '@fields': { count: 'core:number' } })
    expect([changed.stored['count'], (changed.stored['@fields'] as Record<string, unknown>)['count']]).toEqual([3, 'core:number'])
  })
})

describe('§18 examples: Luis, whose boss is now a relation', () => {
  async function office(core: Core) {
    const data = core.dataset
    const draft = await data.create('core:neuron', { '@name': 'employee', '@fields': { name: 'core:string', boss: { '@extends': 'core:string', '@nullable': true } }, '@to': { 'core:string': 'name' } }, definition)
    const employee = await data.update(draft.id, draft.rev, { '@from': { 'core:string': { '@extends': 'core:parse-into-field', '@field': 'name', '@null_when': ['', '-'] }, 'core:null': ['@self'] } })
    const luis = await data.create(employee.id, { name: 'Luis', boss: 'Ana' })
    await retype(core, employee.id, 'boss', { '@extends': employee.id, '@nullable': true })
    return { employee, luis }
  }

  it('DS-18.7, DS-14.19, DS-14.21: read, boss is a theoretical Ana; set boss.name; save creates Ana López', async () => {
    const core = await fresh()
    const { employee, luis } = await office(core)
    const editing = (await core.dataset.edit(luis.id))!
    let read = await editing.read()
    expect([read.drafts['boss']?.values['name']?.value, editing.edited, (await core.dataset.read(luis.id))?.stored['boss']]).toEqual(['Ana', false, 'Ana'])
    expect(await editing.set('boss.name', 'Ana López')).toEqual({ ok: true })
    read = await editing.read()
    expect([read.drafts['boss']?.values['name']?.value, editing.edited, (await core.dataset.read(luis.id))?.stored['boss']]).toEqual(['Ana López', true, 'Ana'])
    const saved = await editing.save()
    const boss = (await core.dataset.read(saved.stored['boss'] as string))!
    expect([boss.extends, boss.values['name']?.value, saved.values['boss']?.from]).toEqual([employee.id, 'Ana López', 'stored'])
  })

  it('DS-18.11: two devices, one offline; the online one saves Ana López, the offline one adapts and reports Ana Ruiz', async () => {
    const cluster = await HarnessCluster.start()
    const online = await joinTracked(cluster.endpoint, { name: 'Online' })
    const { luis } = await office(online)
    await online.sync()
    const offline = await joinTracked(cluster.endpoint, { name: 'Offline' })
    await offline.sync()
    await expect.poll(async () => (await offline.dataset.read(luis.id))?.values['boss']?.from, { timeout: 5000 }).toBe('outdated')
    const here = (await online.dataset.edit(luis.id))!
    const there = (await offline.dataset.edit(luis.id))!
    // both read a theoretical Ana
    expect([(await here.read()).drafts['boss']?.values['name']?.value, (await there.read()).drafts['boss']?.values['name']?.value]).toEqual(['Ana', 'Ana'])
    expect(await here.set('boss.name', 'Ana López')).toEqual({ ok: true })
    await here.save()
    await online.sync()
    expect(await there.set('boss.name', 'Ana Ruiz')).toEqual({ ok: true })
    expect((await there.read()).drafts['boss']?.values['name']?.value).toBe('Ana Ruiz')
    await offline.sync()
    await expect.poll(async () => there.behind(), { timeout: 5000 }).toBe(true)
    const adapted = await there.adapt()
    expect(adapted.gaveWay).toEqual([{ path: 'boss', value: { name: 'Ana Ruiz' } }])
    expect(await offline.dataset.evaluate(luis.id, 'boss.name')).toMatchObject({ ok: true, value: { value: 'Ana López' } })
    expect((await there.read()).drafts['boss']).toBeUndefined()
  })
})
