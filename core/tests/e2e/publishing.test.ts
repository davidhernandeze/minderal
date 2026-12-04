import type { SupersededWrite } from '@minderal/core'
import { rawDocuments } from '@minderal/core/testing'
import { describe, expect, inject, it } from 'vitest'
import { openDataset } from '@minderal/core'
import { freshHome, joinTracked, track } from '../support/datasets.js'
import { HarnessCluster } from '../support/harness.js'

/** Publishing and superseded writes across a cluster (cluster.md §6, §7; dataset.md DS-3.4, DS-3.5), in both runtimes. */

const runtime = inject('runtime')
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
  it('CL-6.1: the orchestrator when it holds a copy; otherwise the first trusted holder that joins, which the orchestrator names; a node that is not trusted never', async () => {
    const holding = await HarnessCluster.start()
    const member = await joinTracked(holding.endpoint)
    expect(member.cluster.publisher?.id).toBe(holding.nodeId)
    expect(member.isPublisher()).toBe(false)
    const dataless = await HarnessCluster.start({ storage: 'none' })
    const first = await joinTracked(dataless.endpoint)
    if (runtime !== 'nodejs') {
      // a browser is never trusted (CL-1.6), so never the publisher
      await new Promise((resolve) => setTimeout(resolve, 500))
      expect(first.cluster.publisher).toBeUndefined()
      expect(first.isPublisher()).toBe(false)
      return
    }
    await until(async () => first.cluster.publisher !== undefined)
    expect(first.cluster.publisher?.id).toBe(first.nodeId)
    expect(first.isPublisher()).toBe(true)
    const second = await joinTracked(dataless.endpoint)
    await until(async () => second.cluster.publisher !== undefined)
    expect(second.cluster.publisher?.id).toBe(first.nodeId)
  })
})

describe('cluster.md §8 and §9: groups and purges, across a cluster', () => {
  it('CL-8.1, CL-8.3, DS-18.12: a saving whose owner gives way on another copy gives way whole: the neuron it created is gone with it', async () => {
    const cluster = await HarnessCluster.start()
    const phone = await joinTracked(cluster.endpoint)
    const data = phone.dataset
    const address = await data.create('core:neuron', { '@name': 'address', '@fields': { street: 'core:string' } }, { as: 'definition' })
    const person = await data.create('core:neuron', { '@name': 'person', '@fields': { name: 'core:string', home: { '@extends': address.id, '@nullable': true } } }, { as: 'definition' })
    const ana = await data.create(person.id, { name: 'Ana' })
    await phone.sync()
    await cluster.stop()
    const editing = (await data.edit(ana.id))!
    await editing.set('home', { street: 'Main 1' })
    const saved = await editing.save()
    const created = saved.stored['home'] as string
    expect((await data.read(created))?.stored['street']).toBe('Main 1')
    const remote = await cluster.get(ana.id)
    await cluster.put(ana.id, { ...remote, name: 'Ana María' })
    await cluster.restart()
    await phone.sync()
    expect((await data.read(ana.id))?.stored).toMatchObject({ name: 'Ana María' })
    expect(await data.read(created)).toBeUndefined()
    expect(await cluster.get(created)).toBeUndefined()
    await until(async () => (await phone.superseded()).length === 2)
    expect((await phone.superseded()).map((one) => one.neuron).sort()).toEqual([ana.id, created].sort())
  })

  it('CL-9.1, CL-9.3, CL-10.2, DS-20.21: a purge reaches a tablet that was away, which drops what it wrote to the neuron, and the publisher refuses it', async () => {
    const cluster = await HarnessCluster.start()
    const phone = await joinTracked(cluster.endpoint)
    const home = freshHome()
    const tablet = await joinTracked(cluster.endpoint, { home })
    const lamp = await phone.dataset.create('core:neuron', { '@fields': { price: 'core:integer' }, price: 12 })
    await phone.sync()
    await tablet.sync()
    // the tablet goes away, and changes the lamp there
    await cluster.stop()
    await rawDocuments(tablet).put({ ...(await rawDocuments(tablet).get(lamp.id))!, price: 99 })
    await tablet.close()
    await cluster.restart()
    const deleted = await phone.dataset.delete(lamp.id, (await phone.dataset.read(lamp.id))!.rev)
    await phone.dataset.purge(lamp.id, deleted!.rev)
    await phone.sync()
    expect(await cluster.get(lamp.id)).toBeUndefined()
    expect(await cluster.get(`sys:purge:${lamp.id}`)).toBeDefined()
    // back: what it pushes is refused, and the purge it pulls removes the lamp
    const back = track(await openDataset(tablet.datasetId, { home }))
    await back.sync()
    expect(await cluster.get(lamp.id)).toBeUndefined()
    // a pull of its own may bring the record first: the purge is applied as that pull ends
    await until(async () => (await rawDocuments(back).get(lamp.id)) === undefined)
    expect(await back.superseded()).toEqual([])
    await back.sync()
    expect(await rawDocuments(back).get(lamp.id)).toBeUndefined()
  })

  it('CL-9.2, DS-20.22: a purge that reaches the publisher after a restore is superseded, and the copy that purged reads the neuron again', async () => {
    const cluster = await HarnessCluster.start()
    const home = freshHome()
    const joined = await joinTracked(cluster.endpoint, { home })
    const lamp = await joined.dataset.create('core:neuron', { '@fields': { price: 'core:integer' }, price: 12 })
    const deleted = await joined.dataset.delete(lamp.id, lamp.rev)
    await joined.sync()
    await cluster.stop()
    await joined.dataset.purge(lamp.id, deleted!.rev)
    expect(await joined.dataset.read(lamp.id)).toBeUndefined()
    // the phone is away while the desk restores the lamp, so its purge reaches the publisher after the restore
    await joined.close()
    const remote = (await cluster.get(lamp.id))!
    const { '@deleted_at': _gone, ...restored } = remote
    const { rev } = await cluster.put(lamp.id, restored)
    await cluster.restart()
    await until(async () => (await cluster.published(lamp.id)) === rev)
    const phone = track(await openDataset(joined.datasetId, { home }))
    await phone.sync()
    const state = async () => JSON.stringify({ phone: await rawDocuments(phone).get(lamp.id, { conflicts: true }), desk: await cluster.get(lamp.id), record: await cluster.get(`sys:purge:${lamp.id}`), refused: await phone.refusedReceived() })
    expect((await phone.dataset.read(lamp.id))?.stored['price'], await state()).toBe(12)
    expect((await phone.dataset.read(lamp.id))?.deleted).toBe(false)
    expect(await cluster.get(`sys:purge:${lamp.id}`)).toBeUndefined()
  })
})

describe('cluster.md §1 system documents', () => {
  it('CL-1.5: group and purge records replicate with the neurons, and no read of neurons returns them', async () => {
    const cluster = await HarnessCluster.start()
    const phone = await joinTracked(cluster.endpoint)
    const lamp = await phone.dataset.create('core:neuron', { '@fields': { price: 'core:integer' }, price: 12 })
    const deleted = await phone.dataset.delete(lamp.id, lamp.rev)
    await phone.dataset.purge(lamp.id, deleted!.rev)
    await phone.sync()
    expect(await cluster.get(`sys:purge:${lamp.id}`)).toBeDefined()
    const ids = [...(await phone.dataset.readAll()), ...(await phone.dataset.deleted())].map((one) => one.id)
    expect(ids.some((id) => id.startsWith('sys:'))).toBe(false)
    expect((await rawDocuments(phone).list()).some((document) => document._id.startsWith('sys:'))).toBe(false)
  })
})

