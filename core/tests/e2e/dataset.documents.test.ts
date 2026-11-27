import { CoreClosedError, DocumentConflictError } from '@minderal/core'
import { describe, expect, it } from 'vitest'
import { createTracked } from '../support/datasets.js'
import { rawDocuments } from '@minderal/core/testing'

/** Every dataset holds its app neuron from its creation (DS-1.12). */
const APP = 'data:497ea57d-5866-5e37-934a-bd1f48a830c4'

describe('raw documents (@minderal/core/testing)', () => {
  it('writes, reads, lists and removes documents', async () => {
    const core = await createTracked()
    const { rev } = await rawDocuments(core).put({ _id: 'neuron:1', title: 'First' })
    await rawDocuments(core).put({ _id: 'neuron:2', title: 'Second' })

    expect(await rawDocuments(core).get('neuron:1')).toEqual({ _id: 'neuron:1', _rev: rev, title: 'First' })
    expect((await rawDocuments(core).list()).map((document) => document._id)).toEqual([APP, 'neuron:1', 'neuron:2'])

    await rawDocuments(core).remove('neuron:1', rev)
    expect(await rawDocuments(core).get('neuron:1')).toBeUndefined()
  })

  it('never lists or exposes the cluster document', async () => {
    const core = await createTracked()
    expect((await rawDocuments(core).list()).map((document) => document._id)).toEqual([APP])
    await expect(rawDocuments(core).get('_design/cluster')).rejects.toThrow(TypeError)
    await expect(rawDocuments(core).put({ _id: '_design/cluster' })).rejects.toThrow(TypeError)
  })

  it('throws DocumentConflictError when writing over a stale revision', async () => {
    const core = await createTracked()
    const { rev } = await rawDocuments(core).put({ _id: 'neuron:1', title: 'First' })
    await rawDocuments(core).put({ _id: 'neuron:1', _rev: rev, title: 'Edited' })
    await expect(rawDocuments(core).put({ _id: 'neuron:1', _rev: rev, title: 'Stale' })).rejects.toThrow(DocumentConflictError)
  })

  it('tells watchers about changes', async () => {
    const core = await createTracked()
    const seen: string[] = []
    const stop = core.dataset.watch((change) => seen.push(change.id))
    await rawDocuments(core).put({ _id: 'neuron:1' })
    await expect.poll(() => seen).toEqual(['neuron:1'])
    stop()
  })

  it('refuses access once the core is closed', async () => {
    const core = await createTracked()
    await core.close()
    await expect(rawDocuments(core).list()).rejects.toThrow(CoreClosedError)
  })
})
