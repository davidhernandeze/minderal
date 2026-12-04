import { createDataset, NeuronRefusedError, singletonId, type Core, type NeuronInstance } from '@minderal/core'
import { rawDocuments } from '@minderal/core/testing'
import { describe, expect, it } from 'vitest'
import { freshHome, joinTracked, track } from '../support/datasets.js'
import { HarnessCluster } from '../support/harness.js'

const APP = 'data:497ea57d-5866-5e37-934a-bd1f48a830c4'
const quickly = { timeout: 8000 }

/** The rules a refused write names, or `written` when it was not refused. */
async function refused(write: Promise<unknown>): Promise<string[]> {
  try {
    await write
    return ['written']
  } catch (error) {
    if (!(error instanceof NeuronRefusedError)) throw error
    return error.refusals.map((one) => `${one.code} ${one.rule}`)
  }
}

async function fresh(): Promise<Core> {
  return track(await createDataset({ home: freshHome() }))
}

/** A person definition, and one person. */
async function people(core: Core): Promise<{ person: NeuronInstance; david: NeuronInstance }> {
  const person = await core.dataset.create('core:neuron', { '@name': 'person', '@fields': { first_name: 'core:string', last_name: { '@extends': 'core:string', '@default': '' } } }, { as: 'definition' })
  const david = await core.dataset.create(person.id, { first_name: ' David ' })
  return { person, david }
}

describe('§1 the app neuron', () => {
  it('DS-1.10, DS-1.12, DS-1.13, DS-1.14: a new dataset holds the app neuron, from the recommended template, valid', async () => {
    const core = await fresh()
    const app = await core.dataset.read(APP)
    expect(app).toMatchObject({ state: 'valid', role: 'data', extends: 'core:app', broken: [] })
    // its home is the template's widget list, named by its icon alone (DS-23.31, DS-28.6)
    const home = app?.values['core:neuron']?.value as string
    expect((await core.dataset.read(home))?.stored).toMatchObject({ '@extends': 'core:widget-list', '@name': '', '@icon': 'brain' })
  })

  it('DS-1.11, DS-2.5: the app neuron is updated like any other, and only through the rules', async () => {
    const core = await fresh()
    const app = (await core.dataset.read(APP)) as NeuronInstance
    const { person } = await people(core)
    const home = await core.dataset.create(person.id, { first_name: 'Home' })
    expect(await core.dataset.update(APP, app.rev, { 'core:neuron': home.id })).toMatchObject({ values: { 'core:neuron': { value: home.id } } })
  })

  it('DS-1.12: joining never creates it; a creator without a copy writes it through the first node holding the data', async () => {
    const cluster = await HarnessCluster.start({ storage: 'none' })
    const holder = await joinTracked(cluster.endpoint)
    await expect.poll(async () => (await holder.dataset.read(APP))?.state, quickly).toBe('valid')
    const neurons = (await rawDocuments(holder).list()).filter((document) => document['@extends'] === 'core:app')
    expect(neurons.map((document) => document._id)).toEqual([APP])
  })
})

describe('§2 singletons', () => {
  it('DS-2.2–2.6, the §2 table: duplicates, extensions and deletion are refused, leaving the dataset unchanged', async () => {
    const core = await fresh()
    const app = (await core.dataset.read(APP)) as NeuronInstance
    expect(await refused(core.dataset.create('core:app', {}))).toEqual(['behind DS-18.18'])
    expect(await refused(core.dataset.create(APP, {}))).toEqual(['not_valid DS-8.5'])
    expect(await refused(core.dataset.create('core:app', {}, { as: 'definition' }))).toContain('not_allowed DS-2.3')
    expect(await refused(core.dataset.delete(APP, app.rev))).toEqual(['not_allowed DS-2.4'])
  })

  it('DS-2.1, DS-2.7–2.9: a custom singleton reads from its defaults until its first write creates it, at the derived id', async () => {
    const core = await fresh()
    const settings = await core.dataset.create('core:neuron', { '@name': 'Family settings', '@unique': true, '@fields': { first_year: { '@extends': 'core:string', '@default': '1900' } } }, { as: 'definition' })
    const before = await core.dataset.readSingleton(settings.id)
    expect(before).toMatchObject({ id: singletonId(settings.id), rev: '', values: { first_year: { value: '1900', from: 'default' } } })
    expect(await rawDocuments(core).get(singletonId(settings.id))).toBeUndefined()

    const created = await core.dataset.create(settings.id, { first_year: '1950' })
    expect(created.id).toBe(singletonId(settings.id))
    expect(await refused(core.dataset.create(settings.id, {}))).toEqual(['behind DS-18.18'])
  })

  it('DS-2.10–2.12: a definition becomes a singleton only while one neuron extends it, and may stop being one', async () => {
    const core = await fresh()
    const { person } = await people(core)
    await core.dataset.create(person.id, { first_name: 'Ana' })
    expect(await refused(core.dataset.update(person.id, person.rev, { '@unique': true }))).toEqual(['not_allowed DS-2.10'])

    const place = await core.dataset.create('core:neuron', { '@fields': { name: 'core:string' } }, { as: 'definition' })
    const only = await core.dataset.create(place.id, { name: 'Home' })
    const unique = await core.dataset.update(place.id, place.rev, { '@unique': true })
    // the one created before keeps its id, and is the singleton neuron (DS-2.11)
    expect((await core.dataset.readSingleton(place.id)).id).toBe(only.id)
    expect(await refused(core.dataset.create(place.id, { name: 'Second' }))).toEqual(['not_allowed DS-2.2'])
    const plain = await core.dataset.update(place.id, unique.rev, { '@unique': false })
    expect(plain.state).toBe('valid')
    expect((await core.dataset.create(place.id, { name: 'Second' })).state).toBe('valid')
  })

  it('DS-11.4, DS-3.3: two copies apart that first write one singleton meet as one neuron', async () => {
    const cluster = await HarnessCluster.start()
    const first = await joinTracked(cluster.endpoint)
    const second = await joinTracked(cluster.endpoint)
    await expect.poll(async () => cluster.online(), quickly).toEqual([cluster.nodeId, first.nodeId, second.nodeId].sort())
    const settings = await first.dataset.create('core:neuron', { '@unique': true, '@fields': { note: 'core:string' } }, { as: 'definition' })
    await expect.poll(async () => (await second.dataset.read(settings.id))?.state, quickly).toBe('valid')

    await cluster.stop()
    await expect.poll(() => first.cluster.isOnline(cluster.nodeId) || second.cluster.isOnline(cluster.nodeId), quickly).toBe(false)
    const a = await first.dataset.create(settings.id, { note: 'from first' })
    const b = await second.dataset.create(settings.id, { note: 'from second' })
    expect(a.id).toBe(b.id)
    await cluster.restart()
    await expect.poll(async () => (await first.dataset.read(a.id))?.rev === (await second.dataset.read(a.id))?.rev, quickly).toBe(true)
    const singletons = (await rawDocuments(first).list()).filter((document) => document['@extends'] === settings.id)
    expect(singletons).toHaveLength(1)
  })
})

describe('§3, §8, §11 writing through the rules', () => {
  it('DS-11.3, DS-11.6, DS-20.2, DS-8.17: the core gives a new neuron its id and @created_at, from one reading of the clock', async () => {
    const core = await fresh()
    const { david } = await people(core)
    expect(david.id).toMatch(/^data:[0-9a-f]{8}-[0-9a-f]{4}-7/)
    const time = Number.parseInt(david.id.slice(5, 13) + david.id.slice(14, 18), 16)
    expect(david.values['@created_at']?.value).toBe(new Date(time).toISOString())
    expect(await refused(core.dataset.create('core:neuron', { _id: 'data:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d07' }))).toEqual(['not_allowed DS-11.6'])
  })

  it('DS-14.10, DS-18.16: a write parses each value, and an update changes only the fields it sets', async () => {
    const core = await fresh()
    const { david } = await people(core)
    expect(david.values.first_name).toEqual({ value: ' David ', from: 'stored' })
    const updated = await core.dataset.update(david.id, david.rev, { last_name: 'Hdz' })
    expect(updated.values).toMatchObject({ first_name: { value: ' David ' }, last_name: { value: 'Hdz', from: 'stored' } })
    expect(await refused(core.dataset.update(david.id, updated.rev, { nickname: 'D' }))).toEqual(['unknown_key DS-19.4'])
    expect(await refused(core.dataset.update(david.id, updated.rev, { first_name: { text: 'David' } }))).toEqual(['no_conversion DS-19.5'])
    // a number is read as its text (DS-21.8)
    expect((await core.dataset.update(david.id, updated.rev, { first_name: 42 })).values.first_name).toEqual({ value: '42', from: 'stored' })
  })

  it('DS-3.8, DS-8.11: a write that breaks a rule is refused, and the copy is unchanged', async () => {
    const core = await fresh()
    const { person, david } = await people(core)
    expect(await refused(core.dataset.update(david.id, david.rev, { '@fields': { first_name: 'core:string' } }))).toContain('not_allowed DS-8.11')
    expect((await core.dataset.read(david.id))?.rev).toBe(david.rev)
    expect(await refused(core.dataset.update(person.id, person.rev, { first_name: 'x' }))).toEqual(['unknown_key DS-19.4'])
  })

  it('DS-18.18: a write that started from an older revision is refused', async () => {
    const core = await fresh()
    const { david } = await people(core)
    await core.dataset.update(david.id, david.rev, { last_name: 'Hdz' })
    expect(await refused(core.dataset.update(david.id, david.rev, { last_name: 'Other' }))).toEqual(['behind DS-18.18'])
  })

  it('DS-20.3: only the core sets @created_at, @deleted_at, @position and @logs', async () => {
    const core = await fresh()
    const { david } = await people(core)
    expect(await refused(core.dataset.update(david.id, david.rev, { '@created_at': '2020-01-01T00:00:00.000Z' }))).toEqual(['not_allowed DS-20.3'])
    expect(await refused(core.dataset.update(david.id, david.rev, { '@deleted_at': '2020-01-01T00:00:00.000Z' }))).toEqual(['not_allowed DS-20.3'])
    expect((await core.dataset.update(david.id, david.rev, { '@created_at': david.values['@created_at']?.value })).state).toBe('valid')
  })

  it('DS-3.12, DS-3.13: an invalid neuron is updated only into a valid one, and may be deleted', async () => {
    const core = await fresh()
    const { person, david } = await people(core)
    await core.dataset.update(person.id, person.rev, { '@fields': { first_name: { '@extends': 'core:string', '@max': 3 }, last_name: { '@extends': 'core:string', '@default': '' } } })
    expect((await core.dataset.read(david.id))?.state).toBe('invalid')
    expect(await refused(core.dataset.update(david.id, david.rev, { last_name: 'Hdz' }))).toContain('too_long DS-21.7')
    const fixed = await core.dataset.update(david.id, david.rev, { first_name: 'Dav' })
    expect(fixed.state).toBe('valid')
    await core.dataset.update(person.id, (await core.dataset.read(person.id))!.rev, { '@fields': { first_name: { '@extends': 'core:string', '@max': 2 }, last_name: { '@extends': 'core:string', '@default': '' } } })
    expect((await core.dataset.delete(david.id, fixed.rev))?.deleted).toBe(true)
  })

  it('DS-3.14, DS-8.4: an unresolved neuron is never updated or deleted', async () => {
    const core = await fresh()
    const { rev } = await rawDocuments(core).put({ _id: 'ref:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d07' })
    expect(await refused(core.dataset.update('ref:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d07', rev, {}))).toEqual(['missing_definition DS-3.14'])
    expect(await refused(core.dataset.delete('ref:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d07', rev))).toEqual(['missing_definition DS-3.14'])
  })

  it('DS-8.19: a definition that a neuron extends directly is not deleted', async () => {
    const core = await fresh()
    const { person, david } = await people(core)
    expect(await refused(core.dataset.delete(person.id, person.rev))).toEqual(['not_allowed DS-8.19'])
    await core.dataset.delete(david.id, david.rev)
    expect((await core.dataset.delete(person.id, person.rev))?.deleted).toBe(true)
  })

  it('DS-8.20: a new @extends exists and is a definition, and never makes a loop', async () => {
    const core = await fresh()
    const { person, david } = await people(core)
    expect(await refused(core.dataset.update(david.id, david.rev, { '@extends': 'def:0a0a0a0a-0a0a-4a0a-8a0a-0a0a0a0a0a0a' }))).toEqual(['missing_definition DS-19.21'])
    expect(await refused(core.dataset.update(person.id, person.rev, { '@extends': person.id }))).toContain('not_valid DS-8.20')
    const plain = await core.dataset.update(david.id, david.rev, { '@extends': 'core:neuron', '@fields': { first_name: 'core:string' } })
    expect(plain).toMatchObject({ state: 'valid', extends: 'core:neuron' })
  })

  it('DS-8.21: an inline definition stays inline, and a custom primitive keeps its JSON form', async () => {
    const core = await fresh()
    const short = await core.dataset.create('core:string', { '@max': 20 }, { as: 'definition' })
    expect(await refused(core.dataset.update(short.id, short.rev, { '@extends': 'core:number' }))).toContain('not_allowed DS-8.21')
    expect(await refused(core.dataset.update(short.id, short.rev, { '@extends': 'core:neuron' }))).toContain('not_allowed DS-8.21')
    expect((await core.dataset.update(short.id, short.rev, { '@extends': 'core:email' })).state).toBe('valid')
  })

  it('DS-8.23: a definition is created from a data neuron, which may then extend it', async () => {
    const core = await fresh()
    const self = await core.dataset.create('core:neuron', { '@fields': { title: 'core:string' }, title: 'Plan the garden' })
    const { definition, neuron } = await core.dataset.defineFrom(self.id, self.rev, { name: 'Plan', adopt: true })
    expect(definition).toMatchObject({ state: 'valid', role: 'definition', extends: 'core:neuron', stored: { '@name': 'Plan', '@fields': { title: 'core:string' } } })
    expect(neuron).toMatchObject({ state: 'valid', extends: definition.id, values: { title: { value: 'Plan the garden' } } })
    expect(neuron.stored).not.toHaveProperty('@fields')
  })

  it('DS-10.1: nobody writes a core definition', async () => {
    const core = await fresh()
    expect(await refused(core.dataset.update('core:string', '1-a', {}))).toEqual(['not_allowed DS-10.1'])
  })

  it('DS-12.8, DS-15.5: a relation set by a write reaches a neuron of its type, and a required one is set', async () => {
    const core = await fresh()
    const { person, david } = await people(core)
    const withMother = await core.dataset.update(person.id, person.rev, {
      '@fields': { first_name: 'core:string', last_name: { '@extends': 'core:string', '@default': '' }, mother: { '@extends': person.id, '@nullable': true } },
    })
    const ana = await core.dataset.create(person.id, { first_name: 'Ana' })
    expect((await core.dataset.update(david.id, david.rev, { mother: ana.id })).values.mother).toEqual({ value: ana.id, from: 'stored' })
    expect(await refused(core.dataset.create(person.id, { first_name: 'Zoe', mother: 'data:0a0a0a0a-0a0a-4a0a-8a0a-0a0a0a0a0a0a' }))).toEqual(['missing_target DS-12.8'])
    const other = await core.dataset.create('core:neuron', { '@fields': { name: 'core:string' }, name: 'Not a person' })
    expect(await refused(core.dataset.create(person.id, { first_name: 'Zoe', mother: other.id }))).toEqual(['missing_target DS-12.8'])

    const team = await core.dataset.create('core:neuron', { '@fields': { lead: person.id } }, { as: 'definition' })
    expect(await refused(core.dataset.create(team.id, {}))).toEqual(['required DS-15.5'])
    expect(withMother.state).toBe('valid')
  })

  it('DS-14.14: a neuron stored without @created_at gets one on its next write', async () => {
    const core = await fresh()
    const { person } = await people(core)
    const { rev } = await rawDocuments(core).put({ _id: 'data:0b0b0b0b-0b0b-4b0b-8b0b-0b0b0b0b0b0b', '@extends': person.id, first_name: 'Old' })
    const updated = await core.dataset.update('data:0b0b0b0b-0b0b-4b0b-8b0b-0b0b0b0b0b0b', rev, { last_name: 'Neuron' })
    expect(updated).toMatchObject({ state: 'valid', values: { '@created_at': { from: 'stored' } } })
  })

  it('T3 on writing: forbidden keys are refused at every depth, and pollute nothing', async () => {
    const core = await fresh()
    const settings = await core.dataset.create('core:neuron', { '@fields': { settings: { '@extends': 'core:inline-dictionary', '@max_items': 5 } } }, { as: 'definition' })
    for (const key of ['__proto__', 'constructor', 'prototype']) {
      expect(await refused(core.dataset.create(settings.id, JSON.parse(`{ "settings": { "${key}": { "polluted": true } } }`))), key).toEqual(['not_allowed DS-5.5'])
      expect(await refused(core.dataset.create(settings.id, JSON.parse(`{ "${key}": { "polluted": true } }`))), key).toEqual(['not_allowed DS-5.5'])
      let deep: unknown = JSON.parse(`{ "${key}": { "polluted": true } }`)
      for (let level = 0; level < 9; level += 1) deep = { a: deep }
      expect(await refused(core.dataset.create(settings.id, { settings: deep })), key).toEqual(['not_allowed DS-5.5'])
    }
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })
})

describe('§19 parsing without writing', () => {
  it('DS-19.1–19.4, DS-19.10: an input becomes a draft of a definition’s own form, or every refusal', async () => {
    const core = await fresh()
    const { person } = await people(core)
    const dated = await core.dataset.create('core:neuron', { '@fields': { born_at: 'core:timestamp' } }, { as: 'definition' })
    const written = (await rawDocuments(core).list()).length
    expect(await core.dataset.parse({ first_name: 'Ana' }, person.id)).toEqual({ first_name: 'Ana' })
    expect(await refused(core.dataset.parse({ nme: 'Ana' }, person.id))).toEqual(['unknown_key DS-19.4'])
    expect(await refused(core.dataset.parse('Ana', person.id))).toEqual(['no_conversion DS-19.5'])
    expect(await refused(core.dataset.parse({}, dated.id))).toEqual(['required DS-14.15'])
    // parsing writes nothing
    expect((await rawDocuments(core).list()).length).toBe(written)
  })
})

describe('§20 deleting, restoring and purging', () => {
  it('DS-20.17–20.19: deleting sets @deleted_at alone; a deleted neuron is listed, read as deleted, and never updated', async () => {
    const core = await fresh()
    const { david } = await people(core)
    const deleted = (await core.dataset.delete(david.id, david.rev)) as NeuronInstance
    expect(deleted).toMatchObject({ deleted: true, values: { first_name: { value: ' David ' } } })
    expect((await core.dataset.deleted()).map((instance) => instance.id)).toEqual([david.id])
    expect(await refused(core.dataset.update(david.id, deleted.rev, { last_name: 'x' }))).toEqual(['not_allowed DS-20.19'])
    const restored = await core.dataset.restore(david.id, deleted.rev)
    expect(restored).toMatchObject({ deleted: false, state: 'valid' })
  })

  it('DS-20.20: a restore that would leave the neuron unresolved is refused (the §20 table)', async () => {
    const core = await fresh()
    const { person, david } = await people(core)
    const ana = (await core.dataset.delete(david.id, david.rev)) as NeuronInstance
    const gone = (await core.dataset.delete(person.id, person.rev)) as NeuronInstance
    expect(await refused(core.dataset.restore(david.id, ana.rev))).toEqual(['missing_definition DS-20.20'])
    await core.dataset.restore(person.id, gone.rev)
    expect((await core.dataset.restore(david.id, ana.rev)).state).toBe('valid')
  })

  it('DS-20.21, DS-11.7: only a deleted neuron is purged; it is gone for good, and its id names no other neuron', async () => {
    const core = await fresh()
    const { david } = await people(core)
    expect(await refused(core.dataset.purge(david.id, david.rev))).toEqual(['not_allowed DS-20.21'])
    const deleted = (await core.dataset.delete(david.id, david.rev)) as NeuronInstance
    await core.dataset.purge(david.id, deleted.rev)
    expect(await core.dataset.read(david.id)).toBeUndefined()
    expect(await refused(core.dataset.restore(david.id, deleted.rev))).toEqual(['nothing_there DS-18.18'])
  })

  it('DS-20.22: deleting and restoring are writes like any other, from a revision', async () => {
    const core = await fresh()
    const { david } = await people(core)
    await core.dataset.update(david.id, david.rev, { last_name: 'Hdz' })
    expect(await refused(core.dataset.delete(david.id, david.rev))).toEqual(['behind DS-18.18'])
  })

  it('DS-20.23: deleting a neuron that breaks the format purges it', async () => {
    const core = await fresh()
    const { rev } = await rawDocuments(core).put({ _id: 'data:0c0c0c0c-0c0c-4c0c-8c0c-0c0c0c0c0c0c', count: 9007199254740993 })
    expect(await core.dataset.delete('data:0c0c0c0c-0c0c-4c0c-8c0c-0c0c0c0c0c0c', rev)).toBeUndefined()
    expect(await rawDocuments(core).get('data:0c0c0c0c-0c0c-4c0c-8c0c-0c0c0c0c0c0c')).toBeUndefined()
  })
})

describe('client mode', () => {
  it('a core without a copy creates and updates through a node holding the data, by the same rules', async () => {
    const cluster = await HarnessCluster.start()
    const client = await joinTracked(cluster.endpoint, { storage: { engine: 'none' } })
    await expect.poll(async () => cluster.online(), quickly).toContain(client.nodeId)
    const { person, david } = await people(client)
    expect(person.state).toBe('valid')
    expect((await client.dataset.update(david.id, david.rev, { last_name: 'Hdz' })).values.last_name).toEqual({ value: 'Hdz', from: 'stored' })
    expect(await refused(client.dataset.update(david.id, david.rev, { last_name: 'x' }))).toEqual(['behind DS-18.18'])
    expect(await cluster.get(david.id)).toMatchObject({ first_name: ' David ', last_name: 'Hdz' })
  })
})
