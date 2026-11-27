import { StorageError } from '../errors.js'
import type { StoredDocument } from './Documents.js'
import { childBounds, childRow, HIGHEST, recordsOf, type ChildRange, type ChildRow, type HolderRow, type Lookups, type ReadStats } from './Lookups.js'

/** The version of the records' format: a copy's index of another format is built again. */
const FORMAT = 1
/** How many changes the indexer emits in one batch. */
const BATCH = 500
const META = 'meta'

interface Meta {
  readonly _id: string
  readonly _rev?: string
  readonly seq: number | string
  readonly format: number
}

interface Emitted {
  readonly _id: string
  readonly _rev?: string
  readonly rev: string
  readonly keys: readonly string[]
}

type Row = { readonly _id: string; readonly _rev?: string; readonly deleted?: boolean }

/**
 * The derived system records of a copy (DS-4.3, decision 3 of docs/implementation.md), in a local
 * database beside it, never replicated: each neuron's place among its parent's children, and the ids it
 * holds. An indexer follows the copy's changes feed; every lookup first catches it up to the copy's
 * current seq, so no lookup misses a write (DS-20.31). Emitting a neuron again gives the same records, so
 * an interrupted batch only means the next lookup emits it once more.
 */
export class SystemIndex implements Lookups {
  private readonly copy: PouchDB.Database
  private readonly records: PouchDB.Database
  private readonly datasetId: string
  private readonly stats: ReadStats
  private catching: Promise<void> | undefined

  constructor(copy: PouchDB.Database, records: PouchDB.Database, datasetId: string, stats: ReadStats) {
    this.copy = copy
    this.records = records
    this.datasetId = datasetId
    this.stats = stats
  }

  async children(parent: string, range: ChildRange): Promise<ChildRow[]> {
    await this.ready()
    const { first, end } = childBounds(parent)
    const low = range.after ?? first
    const high = range.before ?? end
    const descending = range.descending === true
    // one more than asked, since a bound that is a key is itself left out
    const { rows } = await this.attempt('read children', async () =>
      this.records.allDocs(descending ? { startkey: high, endkey: low, descending: true, limit: range.limit + 1 } : { startkey: low, endkey: high, limit: range.limit + 1 }),
    )
    const keys = rows.map((row) => row.id).filter((key) => key > low && key < high)
    this.stats.records += keys.length
    return keys.slice(0, range.limit).map(childRow)
  }

  async holders(target: string, field?: string): Promise<HolderRow[]> {
    await this.ready()
    const prefix = field === undefined ? `r/${target}/` : `r/${target}/${field}/`
    const { rows } = await this.attempt('read holders', async () => this.records.allDocs({ startkey: prefix, endkey: `${prefix}${HIGHEST}`, include_docs: true }))
    this.stats.records += rows.length
    return rows.map((row) => {
      const parts = row.id.split('/')
      return { holder: parts[3] as string, field: parts[2] as string, deleted: (row.doc as Row | undefined)?.deleted === true }
    })
  }

  /** Catches the records up to the copy's current seq. Concurrent lookups share one run. */
  async ready(): Promise<void> {
    while (this.catching !== undefined) await this.catching
    this.catching = this.catchUp().finally(() => {
      this.catching = undefined
    })
    await this.catching
  }

  private async catchUp(): Promise<void> {
    let meta = await this.meta()
    while (true) {
      const since = meta.seq
      const changes = await this.attempt('follow the copy', async () => this.copy.changes({ since, include_docs: true, limit: BATCH }))
      const results = changes.results.filter((change) => !change.id.startsWith('_'))
      if (results.length > 0) await this.emit(results.map((change) => change.doc as unknown as StoredDocument))
      if (changes.results.length === 0) return
      meta = { ...meta, seq: changes.last_seq }
      const written = await this.attempt('advance the index', async () => this.records.put(meta))
      meta = { ...meta, _rev: written.rev }
      if (changes.results.length < BATCH) return
    }
  }

  /** The index's progress; an index of another format starts again from the beginning. */
  private async meta(): Promise<Meta> {
    let meta: Meta | undefined
    try {
      meta = (await this.records.get(META)) as unknown as Meta
    } catch (error) {
      if ((error as { status?: number }).status !== 404) throw new StorageError(this.datasetId, 'read the index', error)
    }
    if (meta?.format === FORMAT) return meta
    if (meta !== undefined) await this.clear()
    const fresh: Meta = { _id: META, seq: 0, format: FORMAT }
    const written = await this.attempt('start the index', async () => this.records.put(meta === undefined ? fresh : { ...fresh, _rev: meta._rev }))
    return { ...fresh, _rev: written.rev }
  }

  private async clear(): Promise<void> {
    const { rows } = await this.attempt('clear the index', async () => this.records.allDocs())
    const stale = rows.filter((row) => row.id !== META).map((row) => ({ _id: row.id, _rev: row.value.rev, _deleted: true }))
    if (stale.length > 0) await this.attempt('clear the index', async () => this.records.bulkDocs(stale))
  }

  /** Replaces the records of each neuron with those it emits now, using its `n/` record to find the old ones. */
  private async emit(documents: readonly StoredDocument[]): Promise<void> {
    const marks = await this.attempt('read the index', async () => this.records.allDocs({ keys: documents.map((document) => `n/${document._id}`), include_docs: true }))
    const previous = new Map<string, Emitted>()
    for (const row of marks.rows) if ('doc' in row && row.doc !== undefined && row.doc !== null) previous.set(row.id.slice(2), row.doc as unknown as Emitted)

    const wanted = new Map<string, { readonly deleted?: boolean }>()
    const unwanted = new Set<string>()
    const writes: object[] = []
    for (const document of documents) {
      const before = previous.get(document._id)
      if (before !== undefined && before.rev === document._rev) continue
      const records = recordsOf(document)
      for (const key of before?.keys ?? []) if (!records.has(key)) unwanted.add(key)
      for (const [key, value] of records) wanted.set(key, value)
      if (document._deleted === true) {
        if (before !== undefined) writes.push({ _id: before._id, _rev: before._rev, _deleted: true })
      } else writes.push({ _id: `n/${document._id}`, ...(before?._rev === undefined ? {} : { _rev: before._rev }), rev: document._rev, keys: [...records.keys()] })
    }
    const keys = [...new Set([...wanted.keys(), ...unwanted])]
    if (keys.length > 0) {
      const { rows } = await this.attempt('read the index', async () => this.records.allDocs({ keys, include_docs: true }))
      for (const row of rows) {
        const current = 'doc' in row && row.doc !== undefined && row.doc !== null ? (row.doc as unknown as Row) : undefined
        const value = wanted.get(row.key)
        if (value === undefined) {
          if (current !== undefined && !unwanted.has(row.key)) continue
          if (current !== undefined) writes.push({ _id: current._id, _rev: current._rev, _deleted: true })
        } else if (current === undefined) writes.push({ _id: row.key, ...value })
        else if ((current.deleted === true) !== (value.deleted === true)) writes.push({ _id: row.key, _rev: current._rev, ...value })
      }
    }
    if (writes.length > 0) await this.attempt('write the index', async () => this.records.bulkDocs(writes as PouchDB.Core.PutDocument<object>[]))
  }

  private async attempt<Result>(action: string, operation: () => Promise<Result>): Promise<Result> {
    try {
      return await operation()
    } catch (error) {
      throw new StorageError(this.datasetId, action, error)
    }
  }
}
