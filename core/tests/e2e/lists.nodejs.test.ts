import { createDataset, listEntryId } from '@minderal/core'
import { rawDocuments, readCounts } from '@minderal/core/testing'
import { describe, expect, it } from 'vitest'
import { freshHome, track } from '../support/datasets.js'

const SIZE = 100_000
const CREATED = '2026-11-27T00:00:00.000Z'

describe('DS-22.15 a list of 100,000 items', () => {
  it('reads one page, one item and the next page without reading the rest, counted in reads', { timeout: 600_000 }, async () => {
    const core = track(await createDataset({ home: freshHome() }))
    const person = await core.dataset.create('core:neuron', { '@name': 'person', '@fields': { name: 'core:string' } }, { as: 'definition' })
    const list = await core.dataset.create('core:list', { '@items_extend': person.id })
    // half the items are children of the list and half come through entries; positions go up with the index
    const id = (index: number) => `data:00000000-0000-7000-8000-${index.toString(16).padStart(12, '0')}`
    const position = (index: number) => `${index.toString(36).padStart(4, '0')}1`
    const raw = rawDocuments(core)
    for (let start = 0; start < SIZE; start += 5000) {
      const batch: { _id: string; [key: string]: unknown }[] = []
      for (let index = start; index < Math.min(SIZE, start + 5000); index += 1) {
        const neuron = { _id: id(index), '@extends': person.id, '@created_at': CREATED, name: `P${index}` }
        if (index % 2 === 0) batch.push({ ...neuron, '@parent': list.id, '@position': position(index) })
        else {
          batch.push(neuron)
          batch.push({ _id: listEntryId(list.id, id(index)), '@extends': 'core:list-entry', '@created_at': CREATED, '@parent': list.id, '@item': id(index), '@position': position(index) })
        }
      }
      await raw.bulk(batch as never)
    }
    // the first lookup builds the index from the changes feed; what follows is counted
    await core.dataset.items(list.id, { limit: 1 })

    const before = readCounts(core)
    const page = await core.dataset.items(list.id, { limit: 100 })
    const reads = { documents: readCounts(core).documents - before.documents, records: readCounts(core).records - before.records }
    expect(page.items.map((item) => item.id)).toEqual(Array.from({ length: 100 }, (_, index) => id(index)))
    // the list, its definitions, each child and each entry's item: nowhere near 100,000
    expect(reads.documents).toBeLessThan(200)
    expect(reads.records).toBeLessThan(300)

    const atNext = readCounts(core)
    const next = await core.dataset.items(list.id, { limit: 100, after: page.next as string })
    expect(next.items[0]?.id).toBe(id(100))
    expect(readCounts(core).documents - atNext.documents).toBeLessThan(250)

    const atLast = readCounts(core)
    const tail = await core.dataset.items(list.id, { limit: 1, from: 'end' })
    expect(tail.items[0]?.id).toBe(id(SIZE - 1))
    expect(readCounts(core).documents - atLast.documents).toBeLessThan(20)
  })
})
