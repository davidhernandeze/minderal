import type { DocumentChange } from '../dataset/Documents.js'

/**
 * The changes of a copy, told to every listener through one live feed of it, opened for the first and cancelled a
 * moment after the last. Each live feed adds a listener to the copy until it ends: a feed for each part a UI draws, or
 * for each pull a member waits on, would go past what PouchDB expects; and one cancelled the instant its last part
 * redraws would be opened again at once.
 */
const shared = new WeakMap<PouchDB.Database, { readonly listeners: Set<(change: DocumentChange) => void>; readonly cancel: () => void; idle?: ReturnType<typeof setTimeout> | undefined }>()
/** How long a feed with no listener stays open, for one that comes back. */
const FEED_GRACE_MS = 1000

export function watchChanges(database: PouchDB.Database, listener: (change: DocumentChange) => void): () => void {
  let entry = shared.get(database)
  if (entry === undefined) {
    const listeners = new Set<(change: DocumentChange) => void>()
    const feed = database.changes({ since: 'now', live: true })
    feed.on('change', (change) => {
      const told: DocumentChange = { id: change.id, deleted: change.deleted === true }
      for (const one of [...listeners]) one(told)
    })
    feed.on('error', () => undefined)
    // a copy that closes ends its feed then, not a moment later
    const closed = (): void => {
      if (shared.get(database) === entry) shared.delete(database)
      if (entry?.idle !== undefined) clearTimeout(entry.idle)
      feed.cancel()
    }
    database.once('closed', closed)
    entry = {
      listeners,
      cancel: () => {
        database.removeListener('closed', closed)
        feed.cancel()
      },
    }
    shared.set(database, entry)
  }
  const current = entry
  if (current.idle !== undefined) clearTimeout(current.idle)
  current.idle = undefined
  current.listeners.add(listener)
  return () => {
    if (!current.listeners.delete(listener) || current.listeners.size > 0) return
    current.idle = setTimeout(() => {
      if (current.listeners.size > 0 || shared.get(database) !== current) return
      shared.delete(database)
      current.cancel()
    }, FEED_GRACE_MS)
    // a feed waiting to be cancelled keeps no process alive
    ;(current.idle as { unref?: () => void }).unref?.()
  }
}
