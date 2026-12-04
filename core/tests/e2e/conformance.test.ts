import { createDataset, library, NeuronRefusedError, type Core, type NeuronInstance } from '@minderal/core'
import { rawDocuments } from '@minderal/core/testing'
import { describe, expect, it } from 'vitest'
import { freshHome, track } from '../support/datasets.js'

/**
 * Rules with no test of their own elsewhere: what a dataset is (§1), the
 * system records beside it (§4), ids, fields and relations as they change (§8, §12, §14, §15), the library (§10), and
 * instances (§18).
 */

const definition = { as: 'definition' } as const

async function fresh(): Promise<Core> {
  return track(await createDataset({ home: freshHome() }))
}

async function refused(work: Promise<unknown>): Promise<string[]> {
  try {
    await work
    return ['done']
  } catch (error) {
    if (!(error instanceof NeuronRefusedError)) throw error
    return error.refusals.map((one) => `${one.code} ${one.rule}`)
  }
}

describe('§1 datasets and widgets', () => {
  it('DS-1.1, DS-1.2, DS-1.9: one app neuron per dataset; every neuron belongs to it, led to by the app or not', async () => {
    const core = await fresh()
    const data = core.dataset
    const app = await data.readSingleton('core:app')
    expect((await data.readAll()).filter((one) => one.extends === 'core:app').map((one) => one.id)).toEqual([app.id])
    // a neuron nothing leads to from the app is read, listed and written like any other
    const loose = await data.create('core:neuron', { '@fields': { note: 'core:string' }, note: 'on its own' })
    expect((await data.readAll()).map((one) => one.id)).toContain(loose.id)
    expect((await data.update(loose.id, loose.rev, { note: 'still here' })).stored['note']).toBe('still here')
  })

  it('DS-1.3, DS-1.6, DS-1.8: any neuron groups data, functions and a UI; an author adds, changes and removes each by writing neurons; data and functions work with no UI', async () => {
    const core = await fresh()
    const data = core.dataset
    // a data neuron of its own: fields, a function, and later a UI
    const counter = await data.create('core:neuron', { '@fields': { count: 'core:integer' }, '@functions': { bump: ['count.@increment()'] }, count: 0 })
    expect((await data.run(counter.id, 'bump')).ok).toBe(true)
    expect((await data.read(counter.id))?.stored['count']).toBe(1)
    const shown = await data.update(counter.id, (await data.read(counter.id))!.rev, { '@to': { 'core:ui-grid-row': { 'core:ui-text': { '@text': 'Count: ${count}' } } } })
    expect((await core.ui.element(shown.id, 'core:ui-grid-row')).element.children[0]?.attributes['@text']).toBe('Count: 1')
    // its behavior changes, and it goes, by writes alone
    const changed = await data.update(counter.id, shown.rev, { '@functions': { bump: ['count.@increment()', 'count.@increment()'] } })
    expect((await data.run(changed.id, 'bump')).ok).toBe(true)
    expect((await data.read(counter.id))?.stored['count']).toBe(3)
    expect((await data.delete(counter.id, (await data.read(counter.id))!.rev))?.deleted).toBe(true)
  })

  it('DS-1.5: a widget reads and writes the neurons of another; none owns or hides a neuron', async () => {
    const core = await fresh()
    const data = core.dataset
    const task = await data.create('core:neuron', { '@name': 'task', '@fields': { done: { '@extends': 'core:boolean', '@default': false } } }, definition)
    const chore = await data.create(task.id, {})
    const board = await data.create('core:neuron', { '@fields': { focus: task.id }, '@functions': { finish: [{ '@extends': 'focus.@set()', '@values': { done: true } }] }, focus: chore.id })
    expect((await data.run(board.id, 'finish')).written).toEqual([chore.id])
    expect((await data.read(chore.id))?.stored['done']).toBe(true)
  })

  it('DS-1.7, DS-23.28: a core UI shows every neuron of a dataset, at least as its form', async () => {
    const core = await fresh()
    const data = core.dataset
    const kind = await data.create('core:neuron', { '@fields': { a: 'core:string' } }, definition)
    await data.create(kind.id, { a: 'x' })
    for (const one of await data.readAll()) expect((await core.ui.element(one.id, 'core:ui-form')).element.ui, one.id).toBe('core:ui-form')
  })
})

describe('§4 system records', () => {
  it('DS-4.3: the records of the index are no neurons: no read lists them, and no write reaches them', async () => {
    const core = await fresh()
    const data = core.dataset
    const person = await data.create('core:neuron', { '@fields': { name: 'core:string' }, '@indexed_by': ['name'] }, definition)
    const ana = await data.create(person.id, { name: 'Ana' })
    expect(await data.lookup(person.id, 'name', 'Ana')).toEqual([ana.id])
    const ids = [...(await data.readAll()), ...(await data.deleted())].map((one) => one.id)
    expect(ids.every((id) => /^(core|def|data):/.test(id))).toBe(true)
    expect((await rawDocuments(core).list()).every((document) => /^(core|def|data):/.test(document._id))).toBe(true)
  })
})

describe('§8, §12, §14, §15: ids, fields and relations as they change', () => {
  it('DS-8.3: an id is set when a neuron is created, and never changes', async () => {
    const core = await fresh()
    const one = await core.dataset.create('core:neuron', { '@fields': { a: 'core:string' }, a: 'x' })
    expect(one.id).toMatch(/^data:/)
    expect(await refused(core.dataset.update(one.id, one.rev, { _id: 'data:0a0a0a0a-0a0a-4a0a-8a0a-0a0a0a0a0a0a' }))).toEqual(['not_allowed DS-11.6'])
    expect((await core.dataset.read(one.id))?.id).toBe(one.id)
  })

  it('DS-14.1: a field is stored at the root of its neuron, and its value has no id of its own', async () => {
    const core = await fresh()
    const person = await core.dataset.create('core:neuron', { '@fields': { name: 'core:string', tags: { '@extends': 'core:inline-list', '@max_items': 5 } } }, definition)
    const ana = await core.dataset.create(person.id, { name: 'Ana', tags: ['a'] })
    expect((await rawDocuments(core).get(ana.id))).toMatchObject({ name: 'Ana', tags: ['a'] })
    const value = await core.dataset.evaluate(ana.id, 'tags')
    expect(value.ok && value.value?.kind === 'value' && !('id' in value.value)).toBe(true)
  })

  it('DS-12.4, DS-8.12: renaming a field removes it and declares another; stored values stay, and make implementations invalid until an update removes them', async () => {
    const core = await fresh()
    const data = core.dataset
    const person = await data.create('core:neuron', { '@fields': { name: 'core:string' } }, definition)
    const ana = await data.create(person.id, { name: 'Ana' })
    await data.update(person.id, person.rev, { '@fields': { full_name: { '@extends': 'core:string', '@nullable': true } } })
    const read = (await data.read(ana.id)) as NeuronInstance
    expect([read.state, read.stored['name'], read.stored['full_name']]).toEqual(['invalid', 'Ana', undefined])
    expect(read.broken.map((one) => one.rule)).toContain('DS-8.12')
    // the core moved nothing; an author removes the old value with null, and sets the new one (DS-12.4)
    const updated = await data.update(ana.id, read.rev, { name: null, full_name: 'Ana' })
    expect([updated.state, Object.hasOwn(updated.stored, 'name'), updated.stored['full_name']]).toEqual(['valid', false, 'Ana'])
    // null for a declared name is a value, judged by its declaration, and for a name never held is unknown
    expect(await refused(data.update(ana.id, updated.rev, { full_name: null, typo: null }))).toEqual(['unknown_key DS-19.4'])
  })

  it('DS-15.9: a relation retargeted to another definition leaves those that no longer match dangling, never invalid', async () => {
    const core = await fresh()
    const data = core.dataset
    const person = await data.create('core:neuron', { '@name': 'person', '@fields': { name: 'core:string', mother: { '@extends': 'core:neuron', '@nullable': true } } }, definition)
    const pet = await data.create('core:neuron', { '@name': 'pet', '@fields': { name: 'core:string' } }, definition)
    const ana = await data.create(person.id, { name: 'Ana' })
    const bo = await data.create(person.id, { name: 'Bo', mother: ana.id })
    await data.update(person.id, person.rev, { '@fields': { name: 'core:string', mother: { '@extends': pet.id, '@nullable': true } } })
    const read = (await data.read(bo.id)) as NeuronInstance
    expect([read.state, read.dangling]).toEqual(['valid', ['mother']])
  })
})

describe('§10 the library', () => {
  it('DS-10.7, DS-13.2: definitions come only with the library; a neuron using one this library lacks is unresolved', async () => {
    const core = await fresh()
    expect(library.storedForm('core:not-in-this-library')).toBeUndefined()
    // no runtime adds a definition or a parser to the library
    expect(Object.keys(library).filter((key) => /add|register|plugin|define/i.test(key))).toEqual([])
    await rawDocuments(core).put({ _id: 'data:0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f', '@created_at': '2026-11-28T10:00:00.000Z', '@extends': 'core:not-in-this-library' })
    expect((await core.dataset.read('data:0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f'))?.missing).toEqual([{ id: 'core:not-in-this-library', reason: 'core' }])
  })
})

describe('§14 pipelines', () => {
  it('DS-14.16: given the same input, parameters and library, a pipeline gives the same result on every core', async () => {
    // run in Node.js and in Chromium, each against the same expected results
    const core = await fresh()
    const kind = await core.dataset.create(
      'core:neuron',
      { '@fields': { code: { '@extends': 'core:uppercase', '@trim': true, '@max': 8 }, price: { '@extends': 'core:decimal', '@decimals': 2 }, when: 'core:timestamp', tag: { '@extends': 'core:lowercase', '@remove_any_other_special_characters': ['-'] } } },
      definition,
    )
    const draft = await core.dataset.parse({ code: '  ab-c1  ', price: '12.5', when: '2026-11-28T10:00:00Z', tag: 'Ñandú – Año' }, kind.id)
    expect(draft).toEqual({ code: 'AB-C1', price: '12.5', when: '2026-11-28T10:00:00.000Z', tag: 'ñandú  año' })
  })
})

describe('§18 instances', () => {
  it('DS-18.2: a field read from an instance is a value instance: the value, its declaration, and the neuron and field it came from', async () => {
    const core = await fresh()
    const kind = await core.dataset.create('core:neuron', { '@fields': { code: { '@extends': 'core:string', '@max': 8 } } }, definition)
    const one = await core.dataset.create(kind.id, { code: 'A1' })
    expect(await core.dataset.evaluate(one.id, 'code')).toEqual({
      ok: true,
      value: { kind: 'value', value: 'A1', type: 'core:string', declaration: { '@extends': 'core:string', '@max': 8 }, origin: { neuron: one.id, field: 'code' } },
    })
  })

  it('DS-18.5: an instance holds one revision, and does not change when its neuron does', async () => {
    const core = await fresh()
    const one = await core.dataset.create('core:neuron', { '@fields': { a: 'core:string' }, a: 'first' })
    const later = await core.dataset.update(one.id, one.rev, { a: 'second' })
    expect([one.rev, one.stored['a'], one.values['a']?.value]).toEqual([one.rev, 'first', 'first'])
    expect([later.stored['a'], later.rev === one.rev]).toEqual(['second', false])
  })
})
