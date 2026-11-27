import type { WrittenChange } from '../database/couchApi.js'
import { DocumentConflictError, StorageError } from '../errors.js'
import type { DocumentStore } from './DocumentStore.js'
import type { ReadStats } from './Lookups.js'
import type { StoredDocument } from './Documents.js'

/** Documents in the core's own copy of the dataset. */
export function localStore(
  database: PouchDB.Database,
  datasetId: string,
  onWrite: (changes: WrittenChange[]) => void = () => undefined,
  stats: ReadStats = { documents: 0, records: 0 },
): DocumentStore {
  return {
    async get(id, conflicts) {
      try {
        const document = (await database.get(id, { conflicts })) as unknown as StoredDocument
        stats.documents += 1
        return document
      } catch (error) {
        if (statusOf(error) === 404) return undefined
        throw new StorageError(datasetId, `read document ${id}`, error)
      }
    },

    async put(document) {
      try {
        const { id, rev } = await database.put({ ...document })
        onWrite([{ id, deleted: false }])
        return { id, rev }
      } catch (error) {
        if (statusOf(error) === 409) throw new DocumentConflictError(datasetId, document._id)
        throw new StorageError(datasetId, `write document ${document._id}`, error)
      }
    },

    async bulk(documents) {
      let results: (PouchDB.Core.Response | PouchDB.Core.Error)[]
      try {
        results = await database.bulkDocs(documents.map((document) => ({ ...document })))
      } catch (error) {
        throw new StorageError(datasetId, 'write documents', error)
      }
      const written = results.flatMap((result) => ('ok' in result && result.ok === true && result.id !== undefined && result.rev !== undefined ? [{ id: result.id, rev: result.rev }] : []))
      if (written.length > 0) onWrite(written.map(({ id }) => ({ id, deleted: documents.find((document) => document._id === id)?._deleted === true })))
      const failed = results.find((result) => !('ok' in result) || result.ok !== true) as PouchDB.Core.Error | undefined
      if (failed !== undefined) {
        if (failed.status === 409) throw new DocumentConflictError(datasetId, failed.id ?? '')
        throw new StorageError(datasetId, `write document ${failed.id ?? ''}`, failed)
      }
      return written
    },

    async remove(id, rev) {
      try {
        await database.remove(id, rev)
        onWrite([{ id, deleted: true }])
      } catch (error) {
        if (statusOf(error) === 409) throw new DocumentConflictError(datasetId, id)
        throw new StorageError(datasetId, `remove document ${id}`, error)
      }
    },

    async list() {
      try {
        const { rows } = await database.allDocs({ include_docs: true })
        stats.documents += rows.length
        return rows.flatMap((row) => (row.id.startsWith('_') || row.doc === undefined ? [] : [row.doc as unknown as StoredDocument]))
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

export function statusOf(error: unknown): number | undefined {
  return typeof error === 'object' && error !== null && 'status' in error && typeof error.status === 'number' ? error.status : undefined
}
