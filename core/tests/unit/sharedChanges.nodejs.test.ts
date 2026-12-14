import PouchDB from 'pouchdb-core'
import MemoryAdapter from 'pouchdb-adapter-memory'
import { describe, expect, it } from 'vitest'
import { watchChanges } from '../../src/database/sharedChanges.js'

/** One live feed of a copy for all its watchers (core-ui.md UI-4.4): watchers that come and go reuse it. */
const MemoryPouchDB = PouchDB.plugin(MemoryAdapter)
const destroyedListeners = (database: PouchDB.Database): number => (database as unknown as { listenerCount(event: string): number }).listenerCount('destroyed')

describe('a shared feed of a copy', () => {
  it('parts that redraw, each ending its watch and starting another, keep one feed open, which tells the next', async () => {
    const database = new MemoryPouchDB(`shared-${crypto.randomUUID()}`, { adapter: 'memory' })
    for (let redraw = 0; redraw < 30; redraw += 1) watchChanges(database, () => undefined)()
    const told: string[] = []
    const stop = watchChanges(database, (change) => void told.push(change.id))
    expect(destroyedListeners(database)).toBe(1)
    await database.put({ _id: 'a' })
    const started = Date.now()
    while (told.length === 0 && Date.now() - started < 5000) await new Promise((resolve) => setTimeout(resolve, 20))
    expect(told).toEqual(['a'])
    stop()
    await database.close()
  })

  it('ends with the copy: a copy that closes leaves no feed waiting', async () => {
    const database = new MemoryPouchDB(`shared-${crypto.randomUUID()}`, { adapter: 'memory' })
    watchChanges(database, () => undefined)()
    await database.close()
    expect(destroyedListeners(database)).toBe(0)
  })
})
