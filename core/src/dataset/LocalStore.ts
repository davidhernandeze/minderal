import { isSystemId } from '../neurons/ids.js'
import type { WrittenChange } from '../database/couchApi.js'
import { DocumentConflictError, StorageError } from '../errors.js'
import type { DocumentStore } from './DocumentStore.js'
import type { ReadStats } from './Lookups.js'
import type { DocumentChange, NewDocument, StoredDocument } from './Documents.js'
import { GROUP_PREFIX, readCurrent, writeRevisions, type WriteResult } from '../storage/revisions.js'
import { noteOwnWrite } from './superseded.js'

/** Documents in the core's own copy of the dataset. */
export function localStore(
  database: PouchDB.Database,
  datasetId: string,
  onWrite: (changes: WrittenChange[]) => void = () => undefined,
  stats: ReadStats = { documents: 0, records: 0 },
  now: () => number = Date.now,
  held: (id: string) => Promise<string | null | undefined> = async () => undefined,
  settle: (ids: readonly string[]) => Promise<void> = async () => undefined,
  /** Whether this copy publishes: its own writes are then published as they are stored, and none is noted. */
  publishes: () => boolean = () => false,
): DocumentStore {
  const groupsOf = async (ids: readonly string[]): Promise<string[]> => groupsOfIn(database, ids)
  // a neuron whose new writes wait for the rest of their group reads as published (cluster.md CL-8.3)
  const heldRevision = async (id: string): Promise<StoredDocument | null | undefined> => {
    const rev = await held(id)
    if (rev === undefined) return undefined
    if (rev === null) return null
    try {
      return (await database.get(id, { rev })) as unknown as StoredDocument
    } catch {
      return null
    }
  }
  const write = async (documents: readonly NewDocument[], group = false): Promise<WriteResult[]> => {
    let results: WriteResult[]
    try {
      const note = publishes() ? undefined : async (id: string, rev: string, parent: string | undefined) => noteOwnWrite(database, id, rev, parent)
      results = await writeRevisions(database, documents, now, note, { group })
    } catch (error) {
      throw new StorageError(datasetId, 'write documents', error)
    }
    // on the publisher's copy its own writes are published as they are stored (cluster.md CL-6.2)
    const written = results.flatMap((result) => ('rev' in result ? [result.id] : []))
    if (written.length > 0) await settle(group ? [...(await groupsOf(written)), ...written] : written)
    return results
  }
  return {
    // the current revision of a neuron is the core's to choose among competing leaves (cluster.md CL-6.5)
    async get(id, conflicts) {
      try {
        const kept = await heldRevision(id)
        if (kept !== undefined) return kept ?? undefined
        const document = (await readCurrent(database, id, conflicts)) as unknown as StoredDocument | undefined
        if (document !== undefined) stats.documents += 1
        return document
      } catch (error) {
        throw new StorageError(datasetId, `read document ${id}`, error)
      }
    },

    // every write gets a revision id with its time (CL-5.1), on the current revision it names
    async put(document) {
      const [result] = await write([document])
      if (result === undefined || 'error' in result) throw new DocumentConflictError(datasetId, document._id)
      onWrite([{ id: result.id, deleted: false }])
      return { id: result.id, rev: result.rev }
    },

    async bulk(documents, options) {
      const results = await write(documents, options?.group === true)
      const written = results.flatMap((result) => ('rev' in result ? [{ id: result.id, rev: result.rev }] : []))
      if (written.length > 0) onWrite(written.map(({ id }) => ({ id, deleted: documents.find((document) => document._id === id)?._deleted === true })))
      const failed = results.find((result) => 'error' in result)
      if (failed !== undefined) throw new DocumentConflictError(datasetId, failed.id)
      return written
    },

    async remove(id, rev) {
      const [result] = await write([{ _id: id, _rev: rev, _deleted: true }])
      if (result === undefined || 'error' in result) throw new DocumentConflictError(datasetId, id)
      onWrite([{ id, deleted: true }])
    },

    async list() {
      try {
        const { rows } = await database.allDocs({ include_docs: true, conflicts: true })
        stats.documents += rows.length
        const documents: StoredDocument[] = []
        for (const row of rows) {
          if (isSystemId(row.id) || row.doc === undefined) continue
          const kept = await heldRevision(row.id)
          if (kept === null) continue
          const conflicted = ((row.doc as { _conflicts?: string[] })._conflicts ?? []).length > 0
          const chosen = kept !== undefined ? kept : conflicted ? await readCurrent(database, row.id, false) : withoutConflicts(row.doc as unknown as StoredDocument)
          if (chosen !== undefined) documents.push(chosen as unknown as StoredDocument)
        }
        return documents
      } catch (error) {
        throw new StorageError(datasetId, 'list documents', error)
      }
    },

    watch(listener) {
      return watchShared(database, listener)
    },
  }
}

/**
 * The changes of a copy, told to every listener through one live feed of it, opened for the first and cancelled after
 * the last: a feed for each would add a listener to the copy for each part a UI draws, past what PouchDB expects.
 */
const shared = new WeakMap<PouchDB.Database, { readonly listeners: Set<(change: DocumentChange) => void>; readonly cancel: () => void }>()

function watchShared(database: PouchDB.Database, listener: (change: DocumentChange) => void): () => void {
  let entry = shared.get(database)
  if (entry === undefined) {
    const listeners = new Set<(change: DocumentChange) => void>()
    const feed = database.changes({ since: 'now', live: true })
    feed.on('change', (change) => {
      const told: DocumentChange = { id: change.id, deleted: change.deleted === true }
      for (const one of [...listeners]) one(told)
    })
    feed.on('error', () => undefined)
    entry = { listeners, cancel: () => feed.cancel() }
    shared.set(database, entry)
  }
  const current = entry
  current.listeners.add(listener)
  return () => {
    current.listeners.delete(listener)
    if (current.listeners.size === 0 && shared.get(database) === current) {
      shared.delete(database)
      current.cancel()
    }
  }
}

/** The group records a group's writes were written with: whatever is newest under the prefix, read back. */
async function groupsOfIn(database: PouchDB.Database, ids: readonly string[]): Promise<string[]> {
  const { rows } = await database.allDocs({ startkey: GROUP_PREFIX, endkey: `${GROUP_PREFIX}\uffff` })
  const found: string[] = []
  for (const row of rows) {
    const record = (await database.get(row.id).catch(() => undefined)) as { writes?: { id: string }[] } | undefined
    if (record?.writes?.some((write) => ids.includes(write.id)) === true) found.push(row.id)
  }
  return found
}

function withoutConflicts(document: StoredDocument): StoredDocument {
  if (!('_conflicts' in document)) return document
  const { _conflicts: _dropped, ...rest } = document
  return rest as StoredDocument
}

export function statusOf(error: unknown): number | undefined {
  return typeof error === 'object' && error !== null && 'status' in error && typeof error.status === 'number' ? error.status : undefined
}
