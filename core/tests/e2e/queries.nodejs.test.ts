import { createDataset, NeuronRefusedError } from '@minderal/core'
import { describe, expect, it } from 'vitest'
import { rawDocuments } from '@minderal/core/testing'
import { freshHome, track } from '../support/datasets.js'

/** A large definition (dataset.md DS-25.12): what a table query reads without an index. Node.js only, for its size. */

describe('DS-25.12: needs_index', () => {
  it('ordering 300,000 persons by a path that is not indexed gives needs_index, naming it; the index of @created_at still pages them', async () => {
    const core = track(await createDataset({ home: freshHome() }))
    const person = await core.dataset.create('core:neuron', { '@name': 'person', '@fields': { last_name: 'core:string', country: 'core:string' }, '@indexed_by': ['country'] }, { as: 'definition' })
    const raw = rawDocuments(core)
    const count = 300_000
    for (let start = 0; start < count; start += 2000) {
      const batch = []
      for (let index = start; index < start + 2000; index += 1) {
        batch.push({ _id: `data:01936f2a-7c4e-7b21-9d3f-${String(index).padStart(12, '0')}`, '@extends': person.id, '@created_at': `2025-01-01T00:00:00.${String(index % 1000).padStart(3, '0')}Z`, last_name: `Name ${index % 997}`, country: index % 100 === 0 ? 'MX' : 'US' })
      }
      await raw.bulk(batch as never)
    }
    let refusal: unknown
    try {
      await core.dataset.query({ '@extends': 'core:query-table', '@from': person.id, '@order_by': ['last_name'], '@limit': 10 })
    } catch (error) {
      refusal = error
    }
    expect(refusal).toBeInstanceOf(NeuronRefusedError)
    expect((refusal as NeuronRefusedError).refusals.map((one) => [one.code, one.values['paths']])).toEqual([['needs_index', ['last_name']]])
    // an indexed condition rules out all but 3,000
    const mexican = await core.dataset.query({ '@extends': 'core:query-table', '@from': person.id, '@where': { country: 'MX' }, '@order_by': ['last_name'], '@limit': 3 })
    expect(mexican.ids).toHaveLength(3)
    // the newest first, from the index of @created_at alone
    const newest = await core.dataset.query({ '@extends': 'core:query-table', '@from': person.id, '@order_by': [{ '@path': '@created_at', '@descending': true }], '@limit': 2 })
    expect(newest.ids).toHaveLength(2)
  }, 900_000)
})
