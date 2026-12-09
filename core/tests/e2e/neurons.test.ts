import { createDataset, type NewDocument } from '@minderal/core'
import { describe, expect, it } from 'vitest'
import { freshHome, joinTracked, track } from '../support/datasets.js'
import { HarnessCluster } from '../support/harness.js'
import { rawDocuments } from '@minderal/core/testing'

const CREATED = '2026-11-13T20:00:00.000Z'
const PERSON = 'def:9a1e0c44-2f7b-4d8e-b3a6-61c0e5d9f2b7'
const DAVID = 'data:3f6c2a9e-8b1d-4c57-9e0a-5d2b7f41c8a6'

const person: NewDocument = {
  _id: PERSON,
  '@created_at': CREATED,
  '@name': 'person',
  '@fields': { first_name: 'core:string', last_name: { '@extends': 'core:string', '@default': '' } },
}
const david: NewDocument = { _id: DAVID, '@created_at': CREATED, '@extends': PERSON, first_name: 'David' }
const quickly = { timeout: 8000 }

describe('reading neurons (§3, §18)', () => {
  it('DS-18.1, DS-8.16: reads a neuron through its definitions, with its state and defaults', async () => {
    const core = track(await createDataset({ home: freshHome() }))
    await rawDocuments(core).put(person)
    await rawDocuments(core).put(david)
    const read = await core.dataset.read(DAVID)
    expect(read).toMatchObject({ id: DAVID, state: 'valid', role: 'data', extends: PERSON, chain: [PERSON, 'core:neuron'], broken: [], missing: [] })
    expect(read?.values.last_name).toEqual({ value: '', from: 'default' })
    expect(read?.values['@created_at']).toEqual({ value: CREATED, from: 'stored' })
    expect(await core.dataset.read('data:00000000-0000-4000-8000-000000000000')).toBeUndefined()
  })

  it('DS-3.10, DS-3.11, DS-18.4: keeps and returns invalid neurons as stored, and reading never writes', async () => {
    const core = track(await createDataset({ home: freshHome() }))
    await rawDocuments(core).put(person)
    const { rev } = await rawDocuments(core).put({ ...david, first_name: 42 })
    const read = await core.dataset.read(DAVID)
    expect(read).toMatchObject({ state: 'invalid', rev, values: { first_name: { value: 42, from: 'stored' } }, broken: [{ code: 'wrong_form', at: ['first_name'] }] })
    expect((await rawDocuments(core).get(DAVID))?._rev).toBe(rev)
  })

  it('DS-3.15, DS-18.3: an unresolved neuron reads as stored, with the ids of what it misses', async () => {
    const core = track(await createDataset({ home: freshHome() }))
    await rawDocuments(core).put(david)
    const read = await core.dataset.read(DAVID)
    expect(read).toMatchObject({ state: 'unresolved', values: {}, missing: [{ id: PERSON, reason: 'absent' }], stored: { first_name: 'David' } })
  })

  it('DS-9.3: reads every neuron as one snapshot of the copy', async () => {
    const core = track(await createDataset({ home: freshHome() }))
    await rawDocuments(core).put(person)
    await rawDocuments(core).put(david)
    // what the template wrote aside, but the app neuron (DS-28.6)
    const all = (await core.dataset.readAll()).filter((instance) => !['core:widget-folder', 'core:widget-favorites', 'core:list', 'core:list-entry'].includes(instance.extends))
    expect(all.map((instance) => [instance.id, instance.state, instance.role])).toEqual([
      [DAVID, 'valid', 'data'],
      ['data:497ea57d-5866-5e37-934a-bd1f48a830c4', 'valid', 'data'],
      [PERSON, 'valid', 'definition'],
    ])
  })
})

describe('states across copies (DS-3.9, DS-8.18)', () => {
  it('a neuron that arrives before its definition is unresolved, and valid once the definition arrives', async () => {
    const cluster = await HarnessCluster.start()
    const first = await joinTracked(cluster.endpoint)
    const second = await joinTracked(cluster.endpoint)
    await expect.poll(async () => cluster.online(), quickly).toEqual([cluster.nodeId, first.nodeId, second.nodeId].sort())

    await rawDocuments(first).put(david)
    await expect.poll(async () => (await second.dataset.read(DAVID))?.state, quickly).toBe('unresolved')
    await rawDocuments(first).put(person)
    await expect.poll(async () => (await second.dataset.read(DAVID))?.state, quickly).toBe('valid')
  })

  it('a stricter definition written on one node makes its implementations invalid on another', async () => {
    const cluster = await HarnessCluster.start()
    const first = await joinTracked(cluster.endpoint)
    const second = await joinTracked(cluster.endpoint)
    await expect.poll(async () => cluster.online(), quickly).toEqual([cluster.nodeId, first.nodeId, second.nodeId].sort())
    const { rev } = await rawDocuments(first).put(person)
    await rawDocuments(first).put(david)
    await expect.poll(async () => (await second.dataset.read(DAVID))?.state, quickly).toBe('valid')

    await rawDocuments(first).put({ ...person, _rev: rev, '@fields': { first_name: { '@extends': 'core:string', '@max': 3 }, last_name: { '@extends': 'core:string', '@default': '' } } })
    await expect.poll(async () => (await second.dataset.read(DAVID))?.state, quickly).toBe('invalid')
    expect((await second.dataset.read(DAVID))?.broken).toMatchObject([{ code: 'too_long', at: ['first_name'] }])
  })

  it('DS-9.2: a core without a copy reads neurons through the cluster, judged the same way', async () => {
    const cluster = await HarnessCluster.start()
    const holder = await joinTracked(cluster.endpoint)
    const client = await joinTracked(cluster.endpoint, { storage: { engine: 'none' } })
    await expect.poll(async () => cluster.online(), quickly).toContain(client.nodeId)
    await rawDocuments(holder).put(person)
    await rawDocuments(holder).put(david)
    await expect.poll(async () => (await client.dataset.read(DAVID))?.state, quickly).toBe('valid')
    const { stored: _a, ...fromClient } = (await client.dataset.read(DAVID)) ?? {}
    const { stored: _b, ...fromHolder } = (await holder.dataset.read(DAVID)) ?? {}
    expect(fromClient).toEqual(fromHolder)
  })
})
