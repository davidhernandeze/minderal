import type { WrittenChange } from '../database/couchApi.js'
import { DocumentConflictError, StorageError } from '../errors.js'
import type { DocumentStore } from './DocumentStore.js'
import type { ReadStats } from './Lookups.js'
import type { NewDocument, StoredDocument } from './Documents.js'
import { readCurrent, writeRevisions, type WriteResult } from '../storage/revisions.js'
import { noteOwnWrite } from './superseded.js'

/** Documents in the core's own copy of the dataset. */
export function localStore(
  database: PouchDB.Database,
  datasetId: string,
  onWrite: (changes: WrittenChange[]) => void = () => undefined,
  stats: ReadStats = { documents: 0, records: 0 },
  now: () => number = Date.now,
): DocumentStore {
  const write = async (documents: readonly NewDocument[]): Promise<WriteResult[]> => {
    try {
      return await writeRevisions(database, documents, now, async (id, rev, parent) => noteOwnWrite(database, id, rev, parent))
    } catch (error) {
      throw new StorageError(datasetId, 'write documents', error)
    }
  }
  return {
    // the current revision of a neuron is the core's to choose among competing leaves (cluster.md CL-6.5)
    async get(id, conflicts) {
      try {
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

    async bulk(documents) {
      const results = await write(documents)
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
          if (row.id.startsWith('_') || row.doc === undefined) continue
          const conflicted = ((row.doc as { _conflicts?: string[] })._conflicts ?? []).length > 0
          const chosen = conflicted ? await readCurrent(database, row.id, false) : withoutConflicts(row.doc as unknown as StoredDocument)
          if (chosen !== undefined) documents.push(chosen as unknown as StoredDocument)
        }
        return documents
      } catch (error) {
        throw new StorageError(datasetId, 'list documents', error)
      }
    },

    watch(listener) {
      const feed = database.changes({ since: 'now', live: true })
      feed.on('change', (change) => listener({ id: change.id, deleted: change.deleted === true }))
      feed.on('error', () => undefined)
      return () => feed.cancel()
    },
  }
}

function withoutConflicts(document: StoredDocument): StoredDocument {
  if (!('_conflicts' in document)) return document
  const { _conflicts: _dropped, ...rest } = document
  return rest as StoredDocument
}

export function statusOf(error: unknown): number | undefined {
  return typeof error === 'object' && error !== null && 'status' in error && typeof error.status === 'number' ? error.status : undefined
}
