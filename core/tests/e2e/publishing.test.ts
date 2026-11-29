import type { SupersededWrite } from '@minderal/core'
import { rawDocuments } from '@minderal/core/testing'
import { describe, expect, it } from 'vitest'
import { joinTracked } from '../support/datasets.js'
import { HarnessCluster } from '../support/harness.js'

/** Publishing and superseded writes across a cluster (cluster.md §6, §7; dataset.md DS-3.4, DS-3.5), in both runtimes. */

const LAMP = 'data:0a0a0a0a-0a0a-4a0a-8a0a-0a0a0a0a1a3b'

async function until(check: () => Promise<boolean>, timeout = 8000): Promise<void> {
  const started = Date.now()
  while (!(await check())) {
    if (Date.now() - started > timeout) throw new Error('timed out')
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
}

describe('cluster.md §7 superseded writes, across a cluster', () => {
  it('CL-6.2, CL-7.1–7.4, DS-3.5: the lamp of the cluster.md examples: written offline on a phone while the desk publishes; kept, merged and dismissed (CL-7.4)', async () => {
    const cluster = await HarnessCluster.start()
    const phone = await joinTracked(cluster.endpoint)
    const told: SupersededWrite[] = []
    phone.watchSuperseded((write) => told.push(write))
    const { rev } = await rawDocuments(phone).put({ _id: LAMP, price: 12 })
    await phone.sync()
    await cluster.stop()
    const mine = await rawDocuments(phone).put({ _id: LAMP, _rev: rev, price: 13 })
    await cluster.put(LAMP, { _rev: (await cluster.get(LAMP))?._rev, price: 14 })
    await cluster.restart()
    await phone.sync()
    expect((await rawDocuments(phone).get(LAMP))?.['price']).toBe(14)
    await until(async () => (await phone.superseded()).length === 1)
    const [kept] = await phone.superseded()
    expect(kept).toMatchObject({ neuron: LAMP, rev: mine.rev, follows: rev, content: { price: 13 } })
    expect(told).toEqual([kept])
    expect(await phone.mergeOf(LAMP, mine.rev)).toEqual({ superseded: { price: 13 }, current: { price: 14 }, base: { price: 12 } })
    await phone.dismissSuperseded(LAMP, mine.rev)
    expect(await phone.superseded()).toEqual([])
  })

  it('a write the publisher published is settled, and nothing is kept', async () => {
    const cluster = await HarnessCluster.start()
    const phone = await joinTracked(cluster.endpoint)
    const { rev } = await rawDocuments(phone).put({ _id: LAMP, price: 12 })
    await phone.sync()
    await rawDocuments(phone).put({ _id: LAMP, _rev: rev, price: 13 })
    await phone.sync()
    expect((await cluster.get(LAMP))?.['price']).toBe(13)
    expect(await phone.superseded()).toEqual([])
  })

  it('DS-24.20: each neuron a run wrote settles by itself, and only what gave way is kept and reported', async () => {
    const cluster = await HarnessCluster.start()
    const phone = await joinTracked(cluster.endpoint)
    const data = phone.dataset
    const counter = await data.create('core:neuron', { '@fields': { n: 'core:integer' } }, { as: 'definition' })
    const [a, b] = [await data.create(counter.id, { n: 0 }), await data.create(counter.id, { n: 0 })]
    const both = await data.create('core:neuron', { '@fields': { first: counter.id, second: counter.id }, '@functions': { bump: ['first.n.@increment()', 'second.n.@increment()'] }, first: a!.id, second: b!.id })
    await phone.sync()
    await cluster.stop()
    expect([...(await data.run(both.id, 'bump')).written].sort()).toEqual([a!.id, b!.id].sort())
    const remote = await cluster.get(a!.id)
    await cluster.put(a!.id, { ...remote, n: 10 })
    await cluster.restart()
    await phone.sync()
    await until(async () => (await phone.superseded()).length === 1)
    expect((await phone.superseded()).map((one) => [one.neuron, (one.content as { n: number }).n])).toEqual([[a!.id, 1]])
    expect((await data.read(a!.id))?.stored['n']).toBe(10)
    expect((await data.read(b!.id))?.stored['n']).toBe(1)
  })
})

describe('cluster.md §6 the publisher', () => {
  it('CL-6.1: the orchestrator when it holds a copy; otherwise the first holder that joins, which the orchestrator names', async () => {
    const holding = await HarnessCluster.start()
    const member = await joinTracked(holding.endpoint)
    expect(member.cluster.publisher?.id).toBe(holding.nodeId)
    expect(member.isPublisher()).toBe(false)
    const dataless = await HarnessCluster.start({ storage: 'none' })
    const first = await joinTracked(dataless.endpoint)
    await until(async () => first.cluster.publisher !== undefined)
    expect(first.cluster.publisher?.id).toBe(first.nodeId)
    expect(first.isPublisher()).toBe(true)
    const second = await joinTracked(dataless.endpoint)
    await until(async () => second.cluster.publisher !== undefined)
    expect(second.cluster.publisher?.id).toBe(first.nodeId)
  })
})
