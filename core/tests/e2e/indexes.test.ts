import { createDataset, NeuronRefusedError, type Core } from '@minderal/core'
import { describe, expect, it } from 'vitest'
import { rawDocuments, seedIndex, systemIndex } from '@minderal/core/testing'
import { searchForm } from '../../src/util/search.js'
import { freshHome, joinTracked, track } from '../support/datasets.js'
import { HarnessCluster } from '../support/harness.js'

/** The index (dataset.md DS-20.24–20.32): what neurons emit, kept in step with the copy, and found by value. */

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

/** The entries of a neuron, by path, as a person reads them; `@created_at`, which every data neuron emits, left out. */
async function entries(core: Core, id: string): Promise<Record<string, unknown[]>> {
  const { entries: all } = await core.dataset.indexed(id)
  const out: Record<string, unknown[]> = {}
  for (const entry of all) if (entry.path !== '@created_at') (out[entry.path] ??= []).push(entry.value)
  return out
}

/** §20's person, indexed by its text, its last name, its tags and its mother. */
async function people() {
  const core = await fresh()
  const data = core.dataset
  const draft = await data.create('core:neuron', { '@name': 'person', '@fields': { first_name: 'core:string', last_name: 'core:string' } }, definition)
  const person = await data.update(draft.id, draft.rev, {
    '@fields': {
      first_name: 'core:string',
      last_name: 'core:string',
      mother: { '@extends': draft.id, '@nullable': true },
      tags: { '@extends': 'core:inline-list', '@items_extend': 'core:string', '@max_items': 10, '@default': [] },
      email: { '@extends': 'core:email', '@nullable': true },
    },
    '@to': { 'core:string': { '@extends': 'core:to-string-template', '@expression': '${first_name} ${last_name}' }, 'core:email': 'email' },
    '@indexed_by': ['core:string()', 'last_name', 'tags', 'mother'],
  })
  const ana = await data.create(person.id, { first_name: 'Ana', last_name: 'López' })
  const david = await data.create(person.id, { first_name: 'David', last_name: 'Hdz', tags: ['VIP', 'vip', 'New York'], mother: ana.id, email: 'David@Example.com' })
  return { core, data, person, ana, david }
}

describe('§20 examples: what a person emits', () => {
  it('DS-20.24, DS-20.27, DS-20.28: David emits his text, last name, each tag once and his mother', async () => {
    const { core, david, ana } = await people()
    expect(await entries(core, david.id)).toEqual({ 'core:string()': ['david hdz'], last_name: ['hdz'], tags: ['vip', 'new york'], mother: [ana.id] })
    // every data neuron emits when it was created (DS-25.11)
    expect((await core.dataset.indexed(david.id)).entries.some((one) => one.path === '@created_at')).toBe(true)
  })

  it('DS-20.31, DS-20.32: a write replaces the entries; a lookup finds by the search form; a definition write emits every neuron again', async () => {
    const { core, data, person, david } = await people()
    expect(await data.lookup(person.id, 'last_name', 'HDZ')).toEqual([david.id])
    const changed = await data.update(david.id, david.rev, { last_name: 'Hernández' })
    expect(await entries(core, david.id)).toMatchObject({ 'core:string()': ['david hernandez'], last_name: ['hernandez'] })
    expect(await data.lookup(person.id, 'last_name', 'hdz')).toEqual([])
    expect(await data.lookup(person.id, 'last_name', 'hernandez')).toEqual([david.id])
    expect(await data.lookup(person.id, 'core:string()', 'DAVID Hernández')).toEqual([david.id])
    // person changes its text: every person emits core:string again
    const current = (await data.read(person.id))!
    await data.update(person.id, current.rev, { '@to': { ...(current.stored['@to'] as object), 'core:string': { '@extends': 'core:to-string-template', '@expression': '${last_name}, ${first_name}' } } })
    expect(await data.lookup(person.id, 'core:string()', 'hernandez david')).toEqual([david.id])
    // @indexed_by gains core:email, a key of @to
    const again = (await data.read(person.id))!
    await data.update(person.id, again.rev, { '@indexed_by': ['core:string()', 'last_name', 'tags', 'mother', 'core:email()'] })
    expect(await data.lookup(person.id, 'core:email()', 'david@example.com')).toEqual([david.id])
    void changed
  })

  it('DS-20.29: his mother changing her name changes nothing of his; his own text that reads her emits nothing, and the write reports it', async () => {
    const { core, data, ana, david } = await people()
    await data.update(ana.id, ana.rev, { first_name: 'Anna' })
    expect((await entries(core, david.id))['core:string()']).toEqual(['david hdz'])
    const written = await data.update(david.id, david.rev, { '@to': { 'core:string': { '@extends': 'core:to-string-template', '@expression': '${first_name}, ${mother}' } } })
    expect(written.unindexed).toEqual([{ path: 'core:string()', reason: 'reads_another_neuron' }])
    expect((await entries(core, david.id))['core:string()']).toBeUndefined()
  })

  it('DS-20.26, DS-20.25, DS-20.30: a path through a relation is refused; custom definitions are found by @name; two copies give the same entries', async () => {
    const { core, data, person, david } = await people()
    const current = (await data.read(person.id))!
    expect(await refused(data.update(person.id, current.rev, { '@indexed_by': ['mother.last_name'] }))).toEqual(['not_valid DS-20.26 @indexed_by.0'])
    expect(await refused(data.update(person.id, current.rev, { '@indexed_by': ['nickname'] }))).toEqual(['not_valid DS-20.26 @indexed_by.0'])
    expect(await data.lookup('core:def', '@name', 'Person')).toEqual([person.id])
    // the same neurons in another copy give the same entries
    const other = await fresh()
    await other.dataset.writeTemplate((await data.readAll()).filter((one) => one.id !== core.ui.appId).map((one) => ({ ...one.stored, _rev: undefined }) as unknown as { _id: string }))
    expect(await other.dataset.indexed(david.id)).toEqual(await core.dataset.indexed(david.id))
  })
})

describe('DS-20.28: the search form', () => {
  it('folds case, Latin marks and punctuation, keeps other scripts, and stops at 128 characters', () => {
    expect(['Hernández', 'HERNANDEZ', ' hernandez '].map(searchForm)).toEqual(['hernandez', 'hernandez', 'hernandez'])
    expect(searchForm("O'Brien-López")).toBe('o brien lopez')
    expect(['año', 'ano'].map(searchForm)).toEqual(['ano', 'ano'])
    expect(searchForm('Straße')).toBe('strasse')
    expect(searchForm('!!!')).toBe('')
    expect(searchForm('Ελλάδα')).toBe('ελλάδα')
    expect(Array.from(searchForm('a'.repeat(200))).length).toBe(128)
  })
})

describe('decision 3 of docs/implementation.md: seeding an index from another holder', () => {
  it('DS-20.30: a holder keeps the entries whose revision matches, emits the rest again, drops a tampered entry, and ends with the index it would have built', async () => {
    const cluster = await HarnessCluster.start()
    const first = await joinTracked(cluster.endpoint, { name: 'First' })
    const data = first.dataset
    const person = await data.create('core:neuron', { '@name': 'person', '@fields': { last_name: 'core:string' }, '@indexed_by': ['last_name'] }, definition)
    const ids: string[] = []
    for (const name of ['Ruiz', 'Mora', 'Vidal', 'Soler']) ids.push((await data.create(person.id, { last_name: name })).id)
    await first.sync()
    const second = await joinTracked(cluster.endpoint, { name: 'Second' })
    await second.sync()
    await expect.poll(async () => (await second.dataset.readAll()).length, { timeout: 5000 }).toBe((await data.readAll()).length)
    // the second holder edits one neuron, away from the others, so the first's index is behind; and one entry of the
    // first's index is tampered with
    await cluster.stop()
    const mora = (await second.dataset.read(ids[1]!))!
    await second.dataset.update(mora.id, mora.rev, { last_name: 'Morales' })
    expect(await data.lookup(person.id, 'last_name', 'ruiz')).toEqual([ids[0]])
    const source = first[systemIndex]!.recordsDatabase
    const { rows } = await source.allDocs({ include_docs: true })
    const ruiz = rows.find((row) => row.id.startsWith(`i/${person.id}/last_name/sruiz/`))!
    await source.remove(ruiz.id, ruiz.value.rev)
    await source.put({ _id: ruiz.id.replace('sruiz', 'sfalse'), ...(ruiz.doc as object), _rev: undefined } as never)
    const seeded = await seedIndex(second, first)
    expect(seeded.emitted).toBeGreaterThanOrEqual(1)
    expect(seeded.kept).toBeGreaterThan(0)
    expect(await second.dataset.lookup(person.id, 'last_name', 'ruiz')).toEqual([ids[0]])
    expect(await second.dataset.lookup(person.id, 'last_name', 'false')).toEqual([])
    expect(await second.dataset.lookup(person.id, 'last_name', 'morales')).toEqual([ids[1]])
    expect(await second.dataset.lookup(person.id, 'last_name', 'mora')).toEqual([])
    // the same as one built from scratch on a third holder of the same copy
    await cluster.restart()
    await second.sync()
    const third = await joinTracked(cluster.endpoint, { name: 'Third' })
    await third.sync()
    await expect.poll(async () => (await third.dataset.read(ids[1]!))?.values['last_name']?.value, { timeout: 5000 }).toBe('Morales')
    await third.dataset.lookup(person.id, 'last_name', 'x')
    const keys = async (core: typeof first): Promise<string[]> => (await core[systemIndex]!.recordsDatabase.allDocs()).rows.map((row) => row.id).filter((id) => id !== 'meta')
    expect(await keys(second)).toEqual(await keys(third))
    void rawDocuments
  })
})
