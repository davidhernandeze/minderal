import { CapabilityUnavailableError, capabilities, DocumentConflictError, openDataset } from '@minderal/core'
import { describe, expect, inject, it } from 'vitest'
import { createTracked, freshHome, joinTracked, templateIds, track } from '../support/datasets.js'
import { HarnessCluster } from '../support/harness.js'
import { rawDocuments } from '@minderal/core/testing'


const runtime = inject('runtime')
const quickly = { timeout: 8000 }
const clientMode = { storage: { engine: 'none' } } as const

describe('client mode: a core without a copy of the dataset', () => {
  it('joins without copying anything and does not announce the data', async () => {
    const cluster = await HarnessCluster.start()
    await cluster.put('neuron:1', { title: 'Stays on the orchestrator' })
    const core = await joinTracked(cluster.endpoint, clientMode)

    expect(core.holdsData).toBe(false)
    expect(core.role).toBe('member')
    expect(core.cluster.self?.capabilities).not.toContain(capabilities.database.id)
    expect(await core.sync()).toEqual({ pushed: 0, pulled: 0 })
    await expect.poll(async () => cluster.online(), quickly).toContain(core.nodeId)
  })

  it('cluster.md CL-3.4: reads and writes through the cluster', async () => {
    const cluster = await HarnessCluster.start()
    await cluster.put('neuron:1', { title: 'From the orchestrator' })
    const core = await joinTracked(cluster.endpoint, clientMode)

    expect(await rawDocuments(core).get('neuron:1')).toMatchObject({ title: 'From the orchestrator' })
    const { rev } = await rawDocuments(core).put({ _id: 'neuron:2', title: 'From the client' })
    expect(await cluster.get('neuron:2')).toMatchObject({ _rev: rev, title: 'From the client' })
    expect(await rawDocuments(core).get('neuron:2')).toMatchObject({ _rev: rev })
    expect(await rawDocuments(core).get('missing')).toBeUndefined()
  })

  it('lists, removes, and reports conflicts like a local copy', async () => {
    const cluster = await HarnessCluster.start()
    const core = await joinTracked(cluster.endpoint, clientMode)
    const first = await rawDocuments(core).put({ _id: 'b', n: 2 })
    await rawDocuments(core).put({ _id: 'a', n: 1 })
    // and what the template wrote (DS-28.6)
    const template = await templateIds(async (id) => rawDocuments(core).get(id))
    expect((await rawDocuments(core).list()).map((document) => document._id).sort()).toEqual(['a', 'b', ...template].sort())

    await rawDocuments(core).put({ _id: 'b', _rev: first.rev, n: 3 })
    await expect(rawDocuments(core).put({ _id: 'b', _rev: first.rev, n: 4 })).rejects.toThrow(DocumentConflictError)

    const current = await rawDocuments(core).get('b')
    await rawDocuments(core).remove('b', current!._rev)
    expect(await rawDocuments(core).get('b')).toBeUndefined()
    expect((await rawDocuments(core).list()).map((document) => document._id).sort()).toEqual(['a', ...template].sort())
  })

  it('tells watchers about changes made anywhere', async () => {
    const cluster = await HarnessCluster.start()
    const core = await joinTracked(cluster.endpoint, clientMode)
    const seen: string[] = []
    const stop = core.dataset.watch((change) => seen.push(change.id))
    await new Promise((resolve) => setTimeout(resolve, 300))
    await cluster.put('neuron:1', { title: 'Written elsewhere' })
    await expect.poll(() => seen, quickly).toContain('neuron:1')
    stop()
  })

  it('reads data held by members when the orchestrator holds none', async () => {
    const cluster = await HarnessCluster.start({ storage: 'none' })
    const holder = await joinTracked(cluster.endpoint)
    await rawDocuments(holder).put({ _id: 'neuron:1', title: 'Held by a member' })
    await expect.poll(async () => cluster.online(), quickly).toContain(holder.nodeId)

    const client = await joinTracked(cluster.endpoint, clientMode)
    await expect.poll(() => client.cluster.isOnline(holder.nodeId), quickly).toBe(true)
    expect(await rawDocuments(client).get('neuron:1')).toMatchObject({ title: 'Held by a member' })
    await rawDocuments(client).put({ _id: 'neuron:2', title: 'Written by the client' })
    expect(await rawDocuments(holder).get('neuron:2')).toMatchObject({ title: 'Written by the client' })
  })

  it('cluster.md CL-11.3: throws CapabilityUnavailableError while no node holding the data can be reached, and recovers', async () => {
    const cluster = await HarnessCluster.start()
    const core = await joinTracked(cluster.endpoint, clientMode)
    await cluster.stop()
    await expect(rawDocuments(core).get('neuron:1')).rejects.toThrow(CapabilityUnavailableError)

    await cluster.restart()
    await cluster.put('neuron:1', { title: 'Back' })
    await expect.poll(async () => rawDocuments(core).get('neuron:1').catch(() => undefined), quickly).toMatchObject({ title: 'Back' })
  })

  it('reopens without the cluster being reachable, and stays a client', async () => {
    const cluster = await HarnessCluster.start()
    const home = freshHome()
    const joined = await joinTracked(cluster.endpoint, { home, ...clientMode })
    await joined.close()
    await cluster.stop()

    const reopened = track(await openDataset(joined.datasetId, { home }))
    expect(reopened.holdsData).toBe(false)
    await expect(rawDocuments(reopened).list()).rejects.toThrow(CapabilityUnavailableError)
  })
})

describe.runIf(runtime === 'nodejs')("an orchestrator without data, using its members' data", () => {
  it('reads and writes documents through a member holding them', async () => {
    const orchestrator = await createTracked({ storage: { engine: 'none' }, presence: { heartbeatMs: 200, leaseMs: 1000 }, trust: (node) => node.runtime === 'nodejs' })
    const endpoint = await orchestrator.serve()
    await expect(rawDocuments(orchestrator).list()).rejects.toThrow(CapabilityUnavailableError)

    const holder = await joinTracked(endpoint)
    await rawDocuments(holder).put({ _id: 'neuron:1', title: 'On the member' })
    await expect.poll(() => orchestrator.cluster.isOnline(holder.nodeId), quickly).toBe(true)

    expect(await rawDocuments(orchestrator).get('neuron:1')).toMatchObject({ title: 'On the member' })
    await rawDocuments(orchestrator).put({ _id: 'neuron:2', title: 'From the orchestrator' })
    expect(await rawDocuments(holder).get('neuron:2')).toMatchObject({ title: 'From the orchestrator' })
  })
})

describe.runIf(runtime === 'nodejs')('cluster.md CL-2.2, CL-3.4: the publisher first', () => {
  it('a core without a copy, and a node that joins, are served by the publisher while it is online, and by another holder when it is not', async () => {
    const orchestrator = await createTracked({ storage: { engine: 'none' }, presence: { heartbeatMs: 200, leaseMs: 1000 }, trust: (node) => node.runtime === 'nodejs' })
    const endpoint = await orchestrator.serve()
    const publisher = await joinTracked(endpoint)
    const other = await joinTracked(endpoint)
    await expect.poll(() => orchestrator.cluster.publisher?.id, quickly).toBe(publisher.nodeId)
    await expect.poll(() => [publisher, other].every((node) => orchestrator.cluster.isOnline(node.nodeId)), quickly).toBe(true)
    const client = await joinTracked(endpoint, clientMode)
    await expect.poll(() => client.cluster.isOnline(publisher.nodeId), quickly).toBe(true)
    for (let index = 0; index < 5; index += 1) await rawDocuments(client).put({ _id: `neuron:${index}`, n: index })
    expect(await rawDocuments(publisher).get('neuron:4')).toMatchObject({ n: 4 })
    // what the client measured is what served it
    expect(client.cluster.qualityOf(publisher.nodeId)?.successes ?? 0).toBeGreaterThan(0)
    expect(client.cluster.qualityOf(other.nodeId)?.successes ?? 0).toBe(0)
    // with the publisher away, another holder serves, once it has what the publisher had
    await expect.poll(async () => (await rawDocuments(other).get('neuron:4'))?.['n'], quickly).toBe(4)
    await publisher.close()
    await expect.poll(() => orchestrator.cluster.isOnline(publisher.nodeId), quickly).toBe(false)
    const late = await joinTracked(endpoint)
    expect(await rawDocuments(late).get('neuron:4')).toMatchObject({ n: 4 })
  }, 20_000)
})

