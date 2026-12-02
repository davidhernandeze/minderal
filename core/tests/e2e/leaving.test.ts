import { openDataset } from '@minderal/core'
import { rawDocuments } from '@minderal/core/testing'
import { describe, expect, it } from 'vitest'
import { freshHome, joinTracked, track } from '../support/datasets.js'
import { HarnessCluster } from '../support/harness.js'

/** Leaving a cluster, another publisher, and what a cluster does with which nodes online (cluster.md §11, §12). */


describe('cluster.md §12 leaving', () => {
  it('CL-12.1, CL-12.2: a node leaves by telling the orchestrator; it keeps its copy, which exchanges no more writes', async () => {
    const cluster = await HarnessCluster.start()
    const home = freshHome()
    const phone = await joinTracked(cluster.endpoint, { home })
    await rawDocuments(phone).put({ _id: 'data:0a0a0a0a-0a0a-4a0a-8a0a-0a0a0a0a0a01', '@extends': 'core:neuron', title: 'Pushed' })
    await phone.sync()
    await phone.leave()
    expect(phone.isClosed).toBe(true)
    expect((await cluster.nodes()).map((node) => node.id)).not.toContain(phone.nodeId)
    // opened again: its copy, and no cluster to exchange with
    const left = track(await openDataset(phone.datasetId, { home }))
    expect(left.left).toBe(true)
    expect(await rawDocuments(left).get('data:0a0a0a0a-0a0a-4a0a-8a0a-0a0a0a0a0a01')).toMatchObject({ title: 'Pushed' })
    await rawDocuments(left).put({ _id: 'data:0a0a0a0a-0a0a-4a0a-8a0a-0a0a0a0a0a02', '@extends': 'core:neuron', title: 'Never published' })
    expect(await left.sync()).toEqual({ pushed: 0, pulled: 0 })
    await new Promise((resolve) => setTimeout(resolve, 500))
    expect(await cluster.get('data:0a0a0a0a-0a0a-4a0a-8a0a-0a0a0a0a0a02')).toBeUndefined()
  })
})
