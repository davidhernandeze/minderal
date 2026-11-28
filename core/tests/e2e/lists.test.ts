import { createDataset, library, listEntryId, logListId, NeuronRefusedError, type Core, type NeuronInstance } from '@minderal/core'
import { rawDocuments } from '@minderal/core/testing'
import { describe, expect, it } from 'vitest'
import { freshHome, joinTracked, track } from '../support/datasets.js'
import { HarnessCluster } from '../support/harness.js'

const quickly = { timeout: 8000 }
const definition = { as: 'definition' } as const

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

interface Family {
  core: Core
  person: NeuronInstance
  cat: NeuronInstance
  list: NeuronInstance
  ana: NeuronInstance
  luis: NeuronInstance
}

/** The §22 example: persons, a cat, and a list of persons. */
async function family(core?: Core): Promise<Family> {
  const on = core ?? (await fresh())
  const draft = await on.dataset.create('core:neuron', { '@name': 'person', '@fields': { first_name: 'core:string', last_name: 'core:string' } }, definition)
  const person = await on.dataset.update(draft.id, draft.rev, {
    '@fields': { first_name: 'core:string', last_name: 'core:string', mother: { '@extends': draft.id, '@nullable': true } },
    '@to': { 'core:string': { '@extends': 'core:to-string-template', '@expression': '${first_name} ${last_name}' } },
  })
  const cat = await on.dataset.create('core:neuron', { '@name': 'cat', '@fields': { name: 'core:string' } }, definition)
  const list = await on.dataset.create('core:list', { '@items_extend': person.id })
  const ana = await on.dataset.create(person.id, { first_name: 'Ana', last_name: 'López' })
  const luis = await on.dataset.create(person.id, { first_name: 'Luis', last_name: 'Pérez', mother: ana.id })
  return { core: on, person, cat, list, ana, luis }
}

const ids = async (core: Core, list: string): Promise<string[]> => (await core.dataset.items(list, { limit: 1000 })).items.map((item) => item.id)
const stored = async (core: Core, id: string) => rawDocuments(core).get(id)

describe('§22 definitions and entries', () => {
  it('DS-22.1, DS-14.26, DS-14.27: the core definitions of lists; a list is a data neuron holding its settings', async () => {
    expect(library.storedForm('core:list')?.['@fields']).toEqual({
      '@items_extend': { '@extends': 'core:def-id', '@default': 'core:neuron' },
      '@max_items': { '@extends': 'core:integer', '@nullable': true, '@min': 0 },
    })
    expect(library.storedForm('core:list-entry')?.['@fields']).toEqual({ '@item': 'core:neuron' })
    expect(library.chain('core:log-list')).toEqual(['core:log-list', 'core:list', 'core:neuron'])
    // a list is not a primitive, so a field of it is a relation (DS-14.26)
    expect(library.chain('core:list')).not.toContain('core:primitive')
    const { core, person, list } = await family()
    expect(list).toMatchObject({ state: 'valid', role: 'data', values: { '@items_extend': { value: person.id }, '@max_items': { value: null, from: 'default' } } })
    const team = await core.dataset.create('core:neuron', { '@fields': { members: { '@extends': 'core:list', '@items_extend': person.id } } }, definition)
    expect(await refused(core.dataset.create(team.id, { members: ['data:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d07'] }))).toEqual(['wrong_form DS-12.7'])
    const one = await core.dataset.create(team.id, { members: list.id })
    expect(one.state).toBe('valid')
    // a list holds none of its items (DS-14.27)
    await core.dataset.add(list.id, (await core.dataset.create(person.id, { first_name: 'Rosa', last_name: 'Ruiz' })).id)
    expect(Object.keys((await stored(core, list.id)) ?? {}).sort()).toEqual(['@created_at', '@extends', '@items_extend', '_id', '_rev'])
  })

  it('DS-11.5, DS-22.4: an entry has the id derived from its list and its item, and keeps both', async () => {
    const { core, list, ana } = await family()
    const entry = await core.dataset.add(list.id, ana.id)
    expect(entry.id).toBe(listEntryId(list.id, ana.id))
    expect(entry).toMatchObject({ state: 'valid', extends: 'core:list-entry', values: { '@parent': { value: list.id }, '@item': { value: ana.id }, '@position': { value: 'i' } } })
    // a log list's id comes from the same namespace, named by its neuron and `@logs`
    expect(logListId(ana.id)).toBe(listEntryId(ana.id, '@logs'))
    const other = await core.dataset.create('core:list', {})
    expect(await refused(core.dataset.update(entry.id, entry.rev, { '@parent': other.id }))).toEqual(['not_allowed DS-22.4'])
    // an entry whose id is not the derived one, or that has no list, is invalid
    const raw = rawDocuments(core)
    await raw.put({ _id: 'data:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d07', '@extends': 'core:list-entry', '@created_at': '2026-11-27T00:00:00.000Z', '@parent': list.id, '@item': ana.id })
    expect((await core.dataset.read('data:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d07'))?.broken.map((one) => one.rule)).toEqual(['DS-22.4'])
    const orphan = listEntryId('none', ana.id)
    await raw.put({ _id: orphan, '@extends': 'core:list-entry', '@created_at': '2026-11-27T00:00:00.000Z', '@item': ana.id })
    expect((await core.dataset.read(orphan))?.broken.map((one) => `${one.code} ${one.rule}`)).toEqual(['required DS-22.4'])
  })

  it('DS-22.2: @items_extend names a definition that is not inline, not core:def, and no entry; one missing makes the list unresolved', async () => {
    const { core } = await family()
    expect(await refused(core.dataset.create('core:list', { '@items_extend': 'core:def' }))).toEqual(['not_valid DS-22.2'])
    expect(await refused(core.dataset.create('core:list', { '@items_extend': 'core:string' }))).toEqual(['not_valid DS-22.2'])
    expect(await refused(core.dataset.create('core:list', { '@items_extend': 'core:list-entry' }))).toEqual(['not_valid DS-22.2'])
    const missing = 'def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d99'
    await rawDocuments(core).put({ _id: 'data:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d08', '@extends': 'core:list', '@created_at': '2026-11-27T00:00:00.000Z', '@items_extend': missing })
    expect(await core.dataset.read('data:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d08')).toMatchObject({ state: 'unresolved', missing: [{ id: missing, reason: 'absent' }] })
  })

  it('DS-22.7: what a new @items_extend would leave out is listed before the update; a singleton entry definition is invalid', async () => {
    const { core, cat, list, ana } = await family()
    await core.dataset.add(list.id, ana.id)
    const whiskers = await core.dataset.create(cat.id, { name: 'Whiskers' })
    const pets = await core.dataset.create('core:list', {})
    await core.dataset.add(pets.id, ana.id)
    await core.dataset.add(pets.id, whiskers.id)
    expect(await core.dataset.leftOut(pets.id, { itemsExtend: cat.id })).toEqual([{ child: listEntryId(pets.id, ana.id), item: ana.id, reason: 'does_not_fit' }])
    const updated = await core.dataset.update(pets.id, (await core.dataset.read(pets.id))?.rev as string, { '@items_extend': cat.id })
    expect(updated.state).toBe('valid')
    expect(await ids(core, pets.id)).toEqual([whiskers.id])
    // the items that no longer fit are left out and none of them changes
    expect((await core.dataset.read(listEntryId(pets.id, ana.id)))?.state).toBe('valid')
    expect(await refused(core.dataset.create('core:list-entry', { '@unique': true }, definition))).toEqual(['not_allowed DS-22.7'])
    expect(await refused(core.dataset.create('core:log-list', { '@unique': true }, definition))).toEqual(['not_allowed DS-22.7'])
  })
})

describe('§22 the list table', () => {
  it('DS-22.5: Ana added twice on one copy, a cat, a parent that is no list, an invalid list, a full list: refused', async () => {
    const { core, person, cat, list, ana, luis } = await family()
    await core.dataset.add(list.id, ana.id)
    expect(await refused(core.dataset.add(list.id, ana.id))).toEqual(['not_allowed DS-22.5'])
    const whiskers = await core.dataset.create(cat.id, { name: 'Whiskers' })
    expect(await refused(core.dataset.add(list.id, whiskers.id))).toEqual(['not_allowed DS-22.5'])
    // a definition is not an item either
    expect(await refused(core.dataset.add(list.id, person.id))).toMatchObject(['wrong_form DS-12.7'])
    expect(await refused(core.dataset.add(luis.id, ana.id))).toEqual(['not_allowed DS-22.5'])
    // as a child, the same rules
    expect(await refused(core.dataset.update(whiskers.id, whiskers.rev, { '@parent': list.id }))).toEqual(['not_allowed DS-22.5'])
    const full = await core.dataset.create('core:list', { '@items_extend': person.id, '@max_items': 1 })
    await core.dataset.add(full.id, ana.id)
    expect(await refused(core.dataset.add(full.id, luis.id))).toEqual(['too_long DS-22.5'])
    const broken = await core.dataset.create('core:list', { '@items_extend': person.id })
    await rawDocuments(core).put({ ...((await stored(core, broken.id)) as object), '@max_items': -1 } as never)
    expect(await refused(core.dataset.add(broken.id, ana.id))).toEqual(['not_allowed DS-22.5'])
  })

  it('DS-22.5, DS-22.3: a neuron of a definition that extends the items\' one fits, as a child or through an entry', async () => {
    const { core, person, list, ana } = await family()
    const employee = await core.dataset.create(person.id, { '@name': 'employee', '@fields': { badge: 'core:string' } }, definition)
    const luis = await core.dataset.create(employee.id, { first_name: 'Luis', last_name: 'Pérez', badge: 'L-042', '@parent': list.id })
    const rosa = await core.dataset.create(employee.id, { first_name: 'Rosa', last_name: 'Ruiz', badge: 'R-007' })
    await core.dataset.add(list.id, rosa.id)
    await core.dataset.add(list.id, ana.id, { place: 'first' })
    expect(await ids(core, list.id)).toEqual([ana.id, luis.id, rosa.id])
  })

  it('DS-22.5: another copy may fill a list past @max_items, and that makes nothing invalid', async () => {
    const { core, person, ana, luis } = await family()
    const full = await core.dataset.create('core:list', { '@items_extend': person.id, '@max_items': 1 })
    await core.dataset.add(full.id, ana.id)
    // what another copy wrote apart, as it arrives
    await rawDocuments(core).put({ _id: listEntryId(full.id, luis.id), '@extends': 'core:list-entry', '@created_at': '2026-11-27T00:00:00.000Z', '@parent': full.id, '@item': luis.id, '@position': 'i0000001' })
    expect(await ids(core, full.id)).toEqual([ana.id, luis.id])
    expect((await core.dataset.read(full.id))?.state).toBe('valid')
    expect((await core.dataset.read(listEntryId(full.id, luis.id)))?.state).toBe('valid')
  })

  it('DS-22.6: Ana removed and added again gets her entry back, at the end', async () => {
    const { core, list, ana, luis } = await family()
    const first = await core.dataset.add(list.id, ana.id)
    await core.dataset.add(list.id, luis.id)
    await core.dataset.remove(list.id, ana.id)
    expect(await ids(core, list.id)).toEqual([luis.id])
    expect((await core.dataset.read(first.id))?.deleted).toBe(true)
    const again = await core.dataset.add(list.id, ana.id)
    expect(again.id).toBe(first.id)
    expect(again.deleted).toBe(false)
    expect(await ids(core, list.id)).toEqual([luis.id, ana.id])
  })

  it('DS-22.8, DS-22.9, DS-22.12, DS-22.3: Ana deleted takes her entries with her; restored, they come back, and the one left out is back too', async () => {
    const { core, person, list, ana, luis } = await family()
    const other = await core.dataset.create('core:list', { '@items_extend': person.id })
    await core.dataset.add(list.id, ana.id)
    await core.dataset.add(list.id, luis.id)
    await core.dataset.add(other.id, ana.id)
    const deleted = await core.dataset.delete(ana.id, (await core.dataset.read(ana.id))?.rev as string)
    const at = deleted?.stored['@deleted_at']
    expect((await stored(core, listEntryId(list.id, ana.id)))?.['@deleted_at']).toBe(at)
    expect((await stored(core, listEntryId(other.id, ana.id)))?.['@deleted_at']).toBe(at)
    expect(await ids(core, list.id)).toEqual([luis.id])
    // another copy adds her meanwhile: the entry dangles and is left out
    const third = await core.dataset.create('core:list', { '@items_extend': person.id })
    await rawDocuments(core).put({ _id: listEntryId(third.id, ana.id), '@extends': 'core:list-entry', '@created_at': '2026-11-27T00:00:00.000Z', '@parent': third.id, '@item': ana.id, '@position': 'i' })
    expect(await core.dataset.leftOut(third.id)).toEqual([{ child: listEntryId(third.id, ana.id), item: ana.id, reason: 'dangling' }])
    // an entry whose item is deleted is not restored by itself
    const entry = await core.dataset.read(listEntryId(list.id, ana.id))
    expect(await refused(core.dataset.restore(entry?.id as string, entry?.rev as string))).toEqual(['missing_target DS-22.9'])

    await core.dataset.restore(ana.id, deleted?.rev as string)
    expect(await ids(core, list.id)).toEqual([ana.id, luis.id])
    expect(await ids(core, other.id)).toEqual([ana.id])
    expect(await ids(core, third.id)).toEqual([ana.id])
  })

  it('DS-22.8: an unresolved entry is not deleted with its item (DS-3.14)', async () => {
    const { core, list, ana } = await family()
    const ghost = 'def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d77'
    const id = listEntryId(list.id, ana.id)
    await rawDocuments(core).put({ _id: id, '@extends': ghost, '@created_at': '2026-11-27T00:00:00.000Z', '@parent': list.id, '@item': ana.id })
    await core.dataset.delete(ana.id, ana.rev)
    expect((await stored(core, id))?.['@deleted_at']).toBeUndefined()
  })

  it('DS-22.10: the list deleted, the persons stay; restored, it has its persons again', async () => {
    const { core, list, ana, luis } = await family()
    await core.dataset.add(list.id, ana.id)
    await core.dataset.add(list.id, luis.id)
    const entryRev = (await stored(core, listEntryId(list.id, ana.id)))?._rev
    const gone = await core.dataset.delete(list.id, (await core.dataset.read(list.id))?.rev as string)
    expect((await core.dataset.read(ana.id))?.deleted).toBe(false)
    expect((await stored(core, listEntryId(list.id, ana.id)))?._rev).toBe(entryRev)
    expect(await refused(core.dataset.items(list.id))).toEqual(['nothing_there DS-22.15'])
    expect(await core.dataset.listsOf(ana.id)).toEqual([])
    await core.dataset.restore(list.id, gone?.rev as string)
    expect(await ids(core, list.id)).toEqual([ana.id, luis.id])
  })

  it('DS-22.11, DS-22.12: purging a neuron purges the entries that name it, and its log list with its log entries', async () => {
    const { core, person, list, ana, luis } = await family()
    const other = await core.dataset.create('core:list', { '@items_extend': person.id })
    await core.dataset.add(list.id, ana.id)
    await core.dataset.add(other.id, ana.id)
    await core.dataset.remove(other.id, ana.id)
    // a log list and a log entry, as functions will write them (phase 12)
    const raw = rawDocuments(core)
    const logs = logListId(ana.id)
    await raw.put({ _id: logs, '@extends': 'core:log-list', '@created_at': '2026-11-27T00:00:00.000Z' })
    const log = 'data:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d55'
    await raw.put({ _id: log, '@extends': 'core:neuron-log', '@created_at': '2026-11-27T00:00:00.000Z', '@parent': logs, '@position': 'i', '@event_type': 'renamed', '@message': 'Ana' })
    const deleted = await core.dataset.delete(ana.id, (await core.dataset.read(ana.id))?.rev as string)
    await core.dataset.purge(ana.id, deleted?.rev as string)
    for (const id of [ana.id, listEntryId(list.id, ana.id), listEntryId(other.id, ana.id), logs, log]) expect(await stored(core, id), id).toBeUndefined()

    // a purged list takes its entries, deleted or not
    await core.dataset.add(list.id, luis.id)
    const team = await core.dataset.delete(list.id, (await core.dataset.read(list.id))?.rev as string)
    await core.dataset.purge(list.id, team?.rev as string)
    expect(await stored(core, listEntryId(list.id, luis.id))).toBeUndefined()
    expect((await core.dataset.read(luis.id))?.deleted).toBe(false)
  })

  it('DS-22.3, DS-22.14: items in the order of their entries and children; one there both ways counts once, as a child', async () => {
    const { core, person, list, ana, luis } = await family()
    const rosa = await core.dataset.create(person.id, { first_name: 'Rosa', last_name: 'Ruiz' })
    await core.dataset.add(list.id, ana.id)
    const child = await core.dataset.update(luis.id, luis.rev, { '@parent': list.id })
    await core.dataset.add(list.id, rosa.id, { place: 'first' })
    expect(child.values['@position']?.value).toBe('i0000001')
    expect((await core.dataset.items(list.id)).items).toEqual([
      { id: rosa.id, entry: listEntryId(list.id, rosa.id), position: 'hzzzzzzz' },
      { id: ana.id, entry: listEntryId(list.id, ana.id), position: 'i' },
      { id: luis.id, entry: null, position: 'i0000001' },
    ])
    expect(await refused(core.dataset.add(list.id, luis.id))).toEqual(['not_allowed DS-22.5'])
    // written apart by another copy: an entry for the child
    await rawDocuments(core).put({ _id: listEntryId(list.id, luis.id), '@extends': 'core:list-entry', '@created_at': '2026-11-27T00:00:00.000Z', '@parent': list.id, '@item': luis.id, '@position': 'a' })
    expect(await ids(core, list.id)).toEqual([rosa.id, ana.id, luis.id])
    expect(await core.dataset.leftOut(list.id)).toEqual([{ child: listEntryId(list.id, luis.id), item: luis.id, reason: 'child_too' }])
    // a child of a list that is a list entry of another list is not an item; a definition child neither
    expect((await core.dataset.read(list.id))?.state).toBe('valid')
  })

  it('DS-22.16: the lists a neuron is in', async () => {
    const { core, person, list, ana, luis } = await family()
    const other = await core.dataset.create('core:list', { '@items_extend': person.id })
    await core.dataset.add(list.id, ana.id)
    await core.dataset.update(ana.id, ana.rev, { '@parent': other.id })
    expect(await core.dataset.listsOf(ana.id)).toEqual([list.id, other.id].sort())
    expect(await core.dataset.listsOf(luis.id)).toEqual([])
  })

  it('two copies apart add the same person, and leave one entry (DS-11.5, DS-3.5)', async () => {
    const cluster = await HarnessCluster.start()
    const first = await joinTracked(cluster.endpoint)
    const second = await joinTracked(cluster.endpoint)
    await expect.poll(async () => cluster.online(), quickly).toEqual([cluster.nodeId, first.nodeId, second.nodeId].sort())
    const { list, ana } = await family(first)
    await expect.poll(async () => (await second.dataset.read(ana.id))?.state, quickly).toBe('valid')
    await expect.poll(async () => (await second.dataset.read(list.id))?.state, quickly).toBe('valid')

    await cluster.stop()
    await expect.poll(() => first.cluster.isOnline(cluster.nodeId) || second.cluster.isOnline(cluster.nodeId), quickly).toBe(false)
    const a = await first.dataset.add(list.id, ana.id)
    const b = await second.dataset.add(list.id, ana.id)
    expect(a.id).toBe(b.id)
    await cluster.restart()
    await expect.poll(async () => (await first.dataset.read(a.id))?.rev === (await second.dataset.read(a.id))?.rev, quickly).toBe(true)
    expect(await ids(first, list.id)).toEqual([ana.id])
    expect(await ids(second, list.id)).toEqual([ana.id])
  })
})

describe('§20 parents and positions', () => {
  it('DS-20.12, DS-20.14, DS-20.15: a neuron gets the place asked for among the children of its parent', async () => {
    const core = await fresh()
    const folder = await core.dataset.create('core:neuron', { '@fields': { title: 'core:string' }, title: 'Folder' })
    const note = (title: string, place?: Parameters<Core['dataset']['create']>[2]) =>
      core.dataset.create('core:neuron', { '@fields': { title: 'core:string' }, title, '@parent': folder.id }, place)
    const a = await note('a')
    const b = await note('b')
    const first = await note('first', { place: 'first' })
    const middle = await note('middle', { place: { after: a.id } })
    const before = await note('before b', { place: { before: b.id } })
    expect([a, b, first, middle].map((one) => one.values['@position']?.value)).toEqual(['i', 'i0000001', 'hzzzzzzz', 'i0000000i'])
    const order = async () => (await core.dataset.children(folder.id)).items.map((child) => child.id)
    expect(await order()).toEqual([first.id, a.id, middle.id, before.id, b.id])
    // a definition may hold @parent too, and any neuron may be a parent: being a child means nothing more (DS-20.12)
    const kind = await core.dataset.create('core:neuron', { '@parent': folder.id }, { as: 'definition' })
    expect(kind.state).toBe('valid')
    expect(await order()).toEqual([first.id, a.id, middle.id, before.id, b.id, kind.id])

    // moving writes that neuron only (DS-20.14)
    const revs = new Map((await Promise.all([a, b, first, before].map(async (one) => [one.id, (await core.dataset.read(one.id))?.rev] as const))))
    const moved = await core.dataset.move(middle.id, middle.rev, 'first')
    expect(moved.values['@position']?.value).toBe('hzzzzzzy')
    for (const [id, rev] of revs) expect((await core.dataset.read(id))?.rev).toBe(rev)
    expect((await order())[0]).toBe(middle.id)

    // another parent and no place: the last one; no parent: no position
    const other = await core.dataset.create('core:neuron', { '@fields': { title: 'core:string' }, title: 'Other' })
    const elsewhere = await core.dataset.update(a.id, (await core.dataset.read(a.id))?.rev as string, { '@parent': other.id })
    expect(elsewhere.values['@position']?.value).toBe('i')
    const loose = await core.dataset.update(a.id, elsewhere.rev, { '@parent': null })
    expect(loose.values['@position']?.value).toBeNull()
    expect(await refused(core.dataset.move(a.id, loose.rev, 'first'))).toEqual(['not_allowed DS-20.14'])
    // the place is set by the core only (DS-20.3)
    expect(await refused(core.dataset.update(b.id, (await core.dataset.read(b.id))?.rev as string, { '@position': 'a' }))).toEqual(['not_allowed DS-20.3'])
  })

  it('DS-20.15, DS-20.16: children sharing a position are ordered by id, those with none come last; a place by a shared position goes past all who share it', async () => {
    const core = await fresh()
    const folder = await core.dataset.create('core:neuron', {})
    const raw = rawDocuments(core)
    const child = (id: string, position?: string) =>
      raw.put({ _id: id, '@extends': 'core:neuron', '@created_at': '2026-11-27T00:00:00.000Z', '@parent': folder.id, ...(position === undefined ? {} : { '@position': position }) })
    const id = (n: number) => `data:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d${String(n).padStart(2, '0')}`
    // two copies apart, each placing after i: both i0000001
    await child(id(5), 'i0000001')
    await child(id(3), 'i0000001')
    await child(id(1), 'i')
    await child(id(9))
    await child(id(7))
    expect((await core.dataset.children(folder.id)).items.map((one) => one.id)).toEqual([id(1), id(3), id(5), id(7), id(9)])
    const after = await core.dataset.create('core:neuron', { '@parent': folder.id }, { place: { after: id(5) } })
    expect(after.values['@position']?.value).toBe('i0000002')
    const before = await core.dataset.create('core:neuron', { '@parent': folder.id }, { place: { before: id(3) } })
    expect(before.values['@position']?.value).toBe('i0000000i')
    const last = await core.dataset.create('core:neuron', { '@parent': folder.id })
    expect(last.values['@position']?.value).toBe('i0000003')
    // placed by a child with no position: after every one that holds one
    const byNone = await core.dataset.create('core:neuron', { '@parent': folder.id }, { place: { before: id(9) } })
    expect(byNone.values['@position']?.value).toBe('i0000004')
  })

  it('DS-20.13: a write after which following @parent leads back to the neuron is refused', async () => {
    const core = await fresh()
    const a = await core.dataset.create('core:neuron', {})
    const b = await core.dataset.create('core:neuron', { '@parent': a.id })
    const c = await core.dataset.create('core:neuron', { '@parent': b.id })
    expect(await refused(core.dataset.update(a.id, a.rev, { '@parent': c.id }))).toEqual(['not_allowed DS-20.13'])
    expect(await refused(core.dataset.update(a.id, a.rev, { '@parent': a.id }))).toEqual(['not_allowed DS-20.13'])
    // copies apart may make a loop: following parents stops where it has been
    await rawDocuments(core).put({ ...((await rawDocuments(core).get(a.id)) as object), '@parent': c.id } as never)
    expect((await core.dataset.children(a.id)).items.map((one) => one.id)).toEqual([b.id])
    const d = await core.dataset.create('core:neuron', {})
    expect(await refused(core.dataset.update(d.id, d.rev, { '@parent': b.id }))).toEqual(['written'])
  })
})

describe('DS-22.15 reading a list in pages', () => {
  it('pages from either end, after or before an entry; an item added meanwhile does not shift what comes after it', async () => {
    const { core, person, list } = await family()
    const people: string[] = []
    for (let index = 0; index < 25; index += 1) {
      const one = await core.dataset.create(person.id, { first_name: `P${index}`, last_name: 'X' })
      await core.dataset.add(list.id, one.id)
      people.push(one.id)
    }
    const entry = (id: string) => listEntryId(list.id, id)
    const first = await core.dataset.items(list.id, { limit: 10 })
    expect(first.items.map((item) => item.id)).toEqual(people.slice(0, 10))
    expect(first).toMatchObject({ previous: null, next: entry(people[9] as string) })
    // one added at the start meanwhile shifts nothing after the page read
    const newcomer = await core.dataset.create(person.id, { first_name: 'New', last_name: 'X' })
    await core.dataset.add(list.id, newcomer.id, { place: 'first' })
    const second = await core.dataset.items(list.id, { limit: 10, after: first.next as string })
    expect(second.items.map((item) => item.id)).toEqual(people.slice(10, 20))
    const third = await core.dataset.items(list.id, { limit: 10, after: second.next as string })
    expect(third.items.map((item) => item.id)).toEqual(people.slice(20))
    expect(third.next).toBeNull()
    const end = await core.dataset.items(list.id, { limit: 3, from: 'end' })
    expect(end.items.map((item) => item.id)).toEqual(people.slice(22))
    expect(end.next).toBeNull()
    const back = await core.dataset.items(list.id, { limit: 3, before: end.previous as string })
    expect(back.items.map((item) => item.id)).toEqual(people.slice(19, 22))
    expect((await core.dataset.items(list.id, { limit: 5 })).items[0]?.id).toBe(newcomer.id)
    expect((await core.dataset.items(list.id, { limit: 5000 })).items).toHaveLength(26)
  })
})

describe('§22 paths from a widget (DS-16.17, DS-22.14)', () => {
  it('the §22 path table', async () => {
    const { core, person, list, ana, luis } = await family()
    const widget = await core.dataset.create(
      'core:neuron',
      {
        '@name': 'widget',
        '@fields': {
          person_list: { '@extends': 'core:list', '@items_extend': person.id },
          tags: { '@extends': 'core:inline-list', '@items_extend': 'core:string', '@max_items': 10 },
          settings: { '@extends': 'core:inline-dictionary', '@values_extend': 'core:string', '@max_items': 10 },
          first_name: 'core:string',
        },
      },
      definition,
    )
    const empty = await core.dataset.create('core:list', { '@items_extend': person.id })
    const one = await core.dataset.create(widget.id, { person_list: list.id, tags: ['vip', 'new'], settings: { color: 'blue' }, first_name: 'W' })
    const none = await core.dataset.create(widget.id, { person_list: empty.id, tags: [], settings: {}, first_name: 'N' })
    await core.dataset.add(list.id, ana.id)
    await core.dataset.add(list.id, luis.id)
    const at = async (from: string, path: string): Promise<unknown> => {
      const result = await core.dataset.evaluate(from, path)
      if (!result.ok) return `error ${result.refusals[0]?.rule}`
      if (result.value === null) return null
      return result.value.kind === 'neuron' ? `neuron ${result.value.text}` : result.value.value
    }
    expect(await at(one.id, 'person_list[0]')).toBe('neuron Ana López')
    expect(await at(one.id, 'person_list[-1].first_name')).toBe('Luis')
    expect(await at(none.id, 'person_list[-1]')).toBeNull()
    expect(await at(one.id, 'person_list.core:count()')).toBe(2)
    expect(await at(none.id, 'person_list.core:count()')).toBe(0)
    expect(await at(one.id, 'person_list[-1].mother')).toBe('neuron Ana López')
    expect(await at(one.id, 'person_list[5]')).toBeNull()
    expect(await at(one.id, 'tags[0].core:uppercase()')).toBe('VIP')
    expect(await at(one.id, 'settings["color"]')).toBe('blue')
    expect(await at(one.id, 'person_list["color"]')).toBe('error DS-16.17')
    expect(await at(one.id, 'first_name[0]')).toBe('error DS-16.17')
  })
})
