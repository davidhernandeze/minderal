import type { SupersededWrite } from '@minderal/core'
import { describe, expect, it } from 'vitest'
import { Publisher } from '../../src/dataset/Publisher.js'
import { noteOwnWrite, SupersededWatcher } from '../../src/dataset/superseded.js'
import { currentLeaf, liveLeaves, older, readCurrent, revisionId, revisionTime, timeAfter, writeRevisions, writtenAt, type Revision } from '../../src/storage/revisions.js'
import { createTracked } from '../support/datasets.js'
import { memoryDatabase } from '../support/replicationClient.js'

/**
 * Revisions, publishing and superseded writes (cluster.md §5, §6, §7; dataset.md DS-3.4–3.6, DS-20.4), on copies made
 * directly. Node.js only: in-memory databases. The cluster cases are in publishing.test.ts.
 */

const LAMP = 'data:0a0a0a0a-0a0a-4a0a-8a0a-0a0a0a0a1a3b'
const at = (iso: string) => () => Date.parse(iso)

describe('cluster.md §5 revisions and write time', () => {
  it('CL-5.1: <generation>-<12 hex ms><24 hex>, the hash the first 96 bits of SHA-256 of what it follows, a deletion flag and the canonical content', async () => {
    const time = Date.parse('2026-11-28T10:00:00.000Z')
    const rev = await revisionId('1-0193a7c200000000000000000000000000', false, { _id: LAMP, price: 12, '@extends': 'def:x' }, time)
    expect(rev).toMatch(/^2-[0-9a-f]{12}[0-9a-f]{24}$/)
    expect(rev.slice(2, 14)).toBe(time.toString(16).padStart(12, '0'))
    const text = `1-0193a7c200000000000000000000000000\n0\n{"@extends":"def:x","price":12}`
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
    expect(rev.slice(14)).toBe([...digest.slice(0, 12)].map((byte) => byte.toString(16).padStart(2, '0')).join(''))
    // the same write gives the same id; a deletion or another time does not
    expect(await revisionId('1-0193a7c200000000000000000000000000', false, { price: 12, '@extends': 'def:x' }, time)).toBe(rev)
    expect(await revisionId('1-0193a7c200000000000000000000000000', true, { price: 12, '@extends': 'def:x' }, time)).not.toBe(rev)
    expect((await revisionId(undefined, false, {}, time)).startsWith('1-')).toBe(true)
  })

  it('CL-5.2, CL-5.3, DS-20.4: the time is the clock, never before the revision it follows; an id of another form has none', async () => {
    const parent = await revisionId(undefined, false, {}, Date.parse('2026-11-28T10:00:00.000Z'))
    expect(timeAfter(parent, Date.parse('2026-11-28T09:00:00.000Z'))).toBe(Date.parse('2026-11-28T10:00:00.001Z'))
    expect(timeAfter(parent, Date.parse('2026-11-28T11:00:00.000Z'))).toBe(Date.parse('2026-11-28T11:00:00.000Z'))
    expect(revisionTime('3-917c0f1e5b0a2a5c67a3f8f0a1b2c3d4')).toBe(null)
    expect(writtenAt('3-917c0f1e5b0a2a5c67a3f8f0a1b2c3d4')).toBe(null)
    // a core writes with them, and a neuron instance gives when it was last written
    const core = await createTracked()
    const before = Date.now()
    const one = await core.dataset.create('core:neuron', { '@fields': { a: 'core:string' }, a: 'x' })
    expect(one.rev).toMatch(/^1-[0-9a-f]{36}$/)
    expect(Date.parse(one.written_at as string)).toBeGreaterThanOrEqual(before - 1)
    expect(one.written_at).toBe(new Date(revisionTime(one.rev) as number).toISOString())
  })
})

describe('cluster.md §6 publishing', () => {
  it('CL-6.4, CL-6.5: the published leaf is current; otherwise the oldest, then the smaller id, and one without a time last', () => {
    const leaf = (rev: string): Revision => ({ _id: LAMP, _rev: rev })
    const a = leaf('3-0193a7c2f000aaaaaaaaaaaaaaaaaaaaaaaa')
    const b = leaf('3-0193a7c3e000bbbbbbbbbbbbbbbbbbbbbbbb')
    const old = leaf('3-917c0f1e5b0a2a5c67a3f8f0a1b2c3d4')
    expect(currentLeaf([b, a], undefined)).toBe(a)
    expect(currentLeaf([b, a], b._rev)).toBe(b)
    expect(currentLeaf([old, b], undefined)).toBe(b)
    expect(older('3-0193a7c2f000aaaaaaaaaaaaaaaaaaaaaaaa', '3-0193a7c2f000bbbbbbbbbbbbbbbbbbbbbbbb')).toBeLessThan(0)
  })

  it('CL-5.4, CL-6.3, CL-6.6, DS-3.6: two phones away from the desk agree on the older write and end nothing; the desk publishes it, and ends the other', async () => {
    const desk = memoryDatabase()
    const phoneA = memoryDatabase()
    const phoneB = memoryDatabase()
    const [base] = await writeRevisions(desk, [{ _id: LAMP, price: 12 }], at('2026-11-28T10:00:00Z'))
    await phoneA.replicate.from(desk)
    await phoneB.replicate.from(desk)
    const rev = (base as { rev: string }).rev
    await writeRevisions(phoneA, [{ _id: LAMP, _rev: rev, price: 13 }], at('2026-11-28T10:05:00Z'))
    await writeRevisions(phoneB, [{ _id: LAMP, _rev: rev, price: 15 }], at('2026-11-28T10:07:00Z'))
    await phoneA.replicate.to(phoneB)
    await phoneB.replicate.to(phoneA)
    for (const phone of [phoneA, phoneB]) {
      expect((await readCurrent(phone, LAMP, false))?.['price']).toBe(13)
      expect(await liveLeaves(phone, LAMP)).toHaveLength(2)
    }
    // the desk publishes; both reach it in one request
    const publisher = new Publisher(desk, () => true)
    await phoneA.replicate.to(desk)
    await publisher.settle([LAMP])
    expect((await liveLeaves(desk, LAMP)).map((one) => one['price'])).toEqual([13])
    await phoneB.replicate.from(desk)
    expect((await liveLeaves(phoneB, LAMP)).map((one) => one['price'])).toEqual([13])
    for (const database of [desk, phoneA, phoneB]) await database.destroy()
  })

  it('CL-6.2, CL-6.3, CL-6.7, DS-3.5: what the publisher published first stays, though older writes that did not know of it arrive later: a clock changes no published order', async () => {
    const desk = memoryDatabase()
    const phone = memoryDatabase()
    const publisher = new Publisher(desk, () => true)
    const [base] = await writeRevisions(desk, [{ _id: LAMP, price: 12 }], at('2026-11-28T10:00:00Z'))
    await publisher.settle([LAMP])
    await phone.replicate.from(desk)
    const rev = (base as { rev: string }).rev
    await writeRevisions(phone, [{ _id: LAMP, _rev: rev, price: 13 }], at('2026-11-28T10:05:00Z'))
    await writeRevisions(desk, [{ _id: LAMP, _rev: rev, price: 14 }], at('2026-11-28T10:30:00Z'))
    await publisher.settle([LAMP])
    await phone.replicate.to(desk)
    await publisher.settle([LAMP])
    expect((await readCurrent(desk, LAMP, true))?.['price']).toBe(14)
    expect((await readCurrent(desk, LAMP, true))?.['_conflicts'] ?? []).toEqual([])
    // the ending replicates: the phone reads the published write
    await phone.replicate.from(desk)
    expect((await readCurrent(phone, LAMP, true))?.['price']).toBe(14)
    await desk.destroy()
    await phone.destroy()
  })
})

describe('cluster.md §7 superseded writes', () => {
  it('CL-7.1, CL-7.2, CL-7.3: a write whose branch the publisher ends is kept on the copy that made it, and reported', async () => {
    const desk = memoryDatabase()
    const phone = memoryDatabase()
    const publisher = new Publisher(desk, () => true)
    const watcher = new SupersededWatcher(phone, at('2026-11-28T11:40:00Z'))
    const told: SupersededWrite[] = []
    watcher.watch((write) => told.push(write))
    const [base] = await writeRevisions(desk, [{ _id: LAMP, price: 12 }], at('2026-11-28T10:00:00Z'))
    await phone.replicate.from(desk)
    const rev = (base as { rev: string }).rev
    const [mine] = await writeRevisions(phone, [{ _id: LAMP, _rev: rev, price: 13 }], at('2026-11-28T10:12:03Z'), async (id, written, parent) => noteOwnWrite(phone, id, written, parent))
    const [theirs] = await writeRevisions(desk, [{ _id: LAMP, _rev: rev, price: 14 }], at('2026-11-28T10:30:00Z'))
    await publisher.settle([LAMP])
    await phone.replicate.to(desk)
    await publisher.settle([LAMP])
    await phone.replicate.from(desk)
    await watcher.check(LAMP)
    const kept = { neuron: LAMP, rev: (mine as { rev: string }).rev, follows: rev, time: '2026-11-28T10:12:03.000Z', content: { price: 13 }, superseded_by: (theirs as { rev: string }).rev, learned_at: '2026-11-28T11:40:00.000Z' }
    expect(told).toEqual([kept])
    expect((await phone.get('_local/minderal-superseded')) as unknown as { writes: unknown[] }).toMatchObject({ writes: [kept] })
    // kept on the phone alone: nothing of it replicates
    await phone.replicate.to(desk)
    await expect(desk.get('_local/minderal-superseded')).rejects.toBeDefined()
    await desk.destroy()
    await phone.destroy()
  })

})

describe('cluster.md §8 groups and §10 received writes, on copies made directly', () => {
  const ADDRESS = 'data:0a0a0a0a-0a0a-4a0a-8a0a-0a0a0a0a2b4c'

  it('CL-8.1, CL-8.2: a group is written with one time, and its record first, naming each write in order', async () => {
    const phone = memoryDatabase()
    const results = await writeRevisions(phone, [{ _id: ADDRESS, street: 'Main 1' }, { _id: LAMP, home: ADDRESS }], at('2026-11-28T10:00:00Z'), undefined, { group: true })
    const revs = results.map((one) => (one as { rev: string }).rev)
    expect(revs.map((rev) => revisionTime(rev))).toEqual([Date.parse('2026-11-28T10:00:00Z'), Date.parse('2026-11-28T10:00:00Z')])
    const changes = await phone.changes({ include_docs: true })
    expect(changes.results[0]?.id).toMatch(/^sys:group:/)
    expect(changes.results[0]?.doc).toMatchObject({ writes: [{ id: ADDRESS, rev: revs[0] }, { id: LAMP, rev: revs[1] }] })
    // a group is all or none: one write that names an old revision writes nothing
    const refused = await writeRevisions(phone, [{ _id: ADDRESS, _rev: revs[0], street: 'Main 2' }, { _id: LAMP, _rev: 'x', home: null }], Date.now, undefined, { group: true })
    expect(refused.every((one) => 'error' in one)).toBe(true)
    expect((await readCurrent(phone, ADDRESS, false))?.['street']).toBe('Main 1')
    await phone.destroy()
  })

  it('CL-8.3, CL-8.4: the publisher holds the writes of a group until it has all of them, then publishes them together and drops the record', async () => {
    const phone = memoryDatabase()
    const desk = memoryDatabase()
    const publisher = new Publisher(desk, () => true)
    await writeRevisions(phone, [{ _id: ADDRESS, street: 'Main 1' }, { _id: LAMP, home: ADDRESS }], at('2026-11-28T10:00:00Z'), undefined, { group: true })
    const group = ((await phone.changes({})).results[0] as { id: string }).id
    // the record and the address arrive; the lamp does not yet
    await phone.replicate.to(desk, { doc_ids: [group, ADDRESS] })
    await publisher.settle([group, ADDRESS])
    expect(await publisher.held(ADDRESS)).toBe(null)
    await phone.replicate.to(desk)
    await publisher.settle([LAMP])
    expect(await publisher.held(ADDRESS)).toBe(undefined)
    expect((await readCurrent(desk, LAMP, false))?.['home']).toBe(ADDRESS)
    expect(await liveLeaves(desk, group)).toEqual([])
    await phone.destroy()
    await desk.destroy()
  })

  it('CL-10.2, CL-10.3: a revision of a purged neuron is refused, not stored, and refused again on the next pull', async () => {
    const away = memoryDatabase()
    const copy = memoryDatabase()
    await writeRevisions(away, [{ _id: LAMP, price: 99 }])
    const { ReceivedGate } = await import('../../src/dataset/received.js')
    for (let pull = 0; pull < 2; pull += 1) {
      const gate = new ReceivedGate({ purged: new Set([LAMP]) })
      await copy.replicate.from(away, { filter: gate.filter, checkpoint: false })
      await gate.flush(copy)
      expect(await readCurrent(copy, LAMP, false)).toBeUndefined()
    }
    const { refusedReceived } = await import('../../src/dataset/received.js')
    expect((await refusedReceived(copy)).map((one) => [one.id, one.refusals[0]?.rule])).toEqual([
      [LAMP, 'DS-20.21'],
      [LAMP, 'DS-20.21'],
    ])
    await away.destroy()
    await copy.destroy()
  })

  it('CL-6.2, CL-8.3, CL-9.2: a group that reaches the publisher after a revision it stored, settled or not, gives way to it', async () => {
    const phone = memoryDatabase()
    const desk = memoryDatabase()
    const publisher = new Publisher(desk, () => true)
    const [created] = await writeRevisions(desk, [{ _id: LAMP, price: 12 }], at('2026-11-28T10:00:00Z'))
    const [deleted] = await writeRevisions(desk, [{ _id: LAMP, _rev: (created as { rev: string }).rev, price: 12, '@deleted_at': '2026-11-28T10:01:00.000Z' }], at('2026-11-28T10:01:00Z'))
    await publisher.settle([LAMP])
    await phone.replicate.from(desk)
    const rev = (deleted as { rev: string }).rev
    // the phone purges; the desk stores a restore, which it has not settled when the purge arrives
    await writeRevisions(phone, [{ _id: `sys:purge:${LAMP}` }, { _id: LAMP, _rev: rev, _deleted: true }], at('2026-11-28T10:02:00Z'), undefined, { group: true })
    await writeRevisions(desk, [{ _id: LAMP, _rev: rev, price: 12 }], at('2026-11-28T10:03:00Z'))
    await phone.replicate.to(desk)
    const records = (await desk.allDocs({ startkey: 'sys:', endkey: 'sys:\uffff' })).rows.map((row) => row.id)
    await publisher.settle(records.sort())
    expect((await readCurrent(desk, LAMP, false))?.['price']).toBe(12)
    expect(await liveLeaves(desk, `sys:purge:${LAMP}`)).toEqual([])
    await phone.destroy()
    await desk.destroy()
  })
})

