import { isSystemId } from '../neurons/ids.js'
import { StorageError } from '../errors.js'
import { CORE_VERSION } from '../version.js'
import type { StoredDocument } from './Documents.js'
import { entryBounds, entryRow, keysIn, memberBounds, valueRecords, type EntryRange, type EntryRow } from './IndexRecords.js'
import { childBounds, childRow, HIGHEST, recordsOf, type ChildRange, type ChildRow, type HolderRow, type Lookups, type ReadStats } from './Lookups.js'

/** The version of the records' format: a copy's index of another format is built again. */
const FORMAT = 2
/** How many changes the indexer emits in one batch. */
const BATCH = 500
const META = 'meta'

interface Meta {
  readonly _id: string
  readonly _rev?: string
  readonly seq: number | string
  readonly format: number
  /** The core library version that emitted it: another emits other entries (DS-20.30). */
  readonly library?: string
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
  /** The neurons of the first part of composed definitions whose rows a write concerns, to emit again (DS-25.23). */
  private readonly pending = new Map<string, Set<string>>()
  private readonly workingOn = new Set<string>()
  private working: Promise<void> | undefined
  private readonly rowListeners = new Set<() => void>()
  private resumed = false
  /** One emission at a time, whether the indexer's or the rows' (DS-25.24). */
  private exclusive: Promise<void> = Promise.resolve()

  constructor(copy: PouchDB.Database, records: PouchDB.Database, datasetId: string, stats: ReadStats) {
    this.copy = copy
    this.records = records
    this.datasetId = datasetId
    this.stats = stats
  }

  /** Its records, for another holder to seed from. */
  get recordsDatabase(): PouchDB.Database {
    return this.records
  }

  async children(parent: string, range: ChildRange): Promise<ChildRow[]> {
    await this.ready()
    return this.childrenNow(parent, range)
  }

  private async childrenNow(parent: string, range: ChildRange): Promise<ChildRow[]> {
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
    return this.holdersNow(target, field)
  }

  private async holdersNow(target: string, field?: string): Promise<HolderRow[]> {
    const prefix = field === undefined ? `r/${target}/` : `r/${target}/${field}/`
    const { rows } = await this.attempt('read holders', async () => this.records.allDocs({ startkey: prefix, endkey: `${prefix}${HIGHEST}`, include_docs: true }))
    this.stats.records += rows.length
    return rows.map((row) => {
      const parts = row.id.split('/')
      return { holder: parts[3] as string, field: parts[2] as string, deleted: (row.doc as Row | undefined)?.deleted === true }
    })
  }

  async entries(definition: string, path: string, range: EntryRange): Promise<EntryRow[]> {
    await this.ready()
    return this.entriesNow(definition, path, range)
  }

  private async entriesNow(definition: string, path: string, range: EntryRange): Promise<EntryRow[]> {
    const { first, end } = entryBounds(definition, path, range)
    const keys = await this.range(first, end, range.after, range.descending === true, range.limit)
    return keys.map(entryRow)
  }

  async members(definition: string, range: { readonly after?: string; readonly limit: number }): Promise<string[]> {
    await this.ready()
    return this.membersNow(definition, range)
  }

  private async membersNow(definition: string, range: { readonly after?: string; readonly limit: number }): Promise<string[]> {
    const { first, end } = memberBounds(definition)
    const keys = await this.range(first, end, range.after === undefined ? undefined : `${first}${range.after}`, false, range.limit)
    return keys.map((key) => key.slice(first.length))
  }

  /** The keys from `first` to before `end`, after a key, up or down, up to a limit: one `allDocs` range. */
  private async range(first: string, end: string, after: string | undefined, descending: boolean, limit: number): Promise<string[]> {
    const low = !descending && after !== undefined && after > first ? after : first
    const high = descending && after !== undefined && after < end ? after : end
    const { rows } = await this.attempt('read the index', async () =>
      this.records.allDocs(descending ? { startkey: high, endkey: low, descending: true, limit: limit + 1 } : { startkey: low, endkey: high, limit: limit + 1 }),
    )
    this.stats.records += rows.length
    return rows
      .map((row) => row.id)
      .filter((key) => key >= first && key < end && key !== after)
      .slice(0, limit)
  }

  async behind(definition: string): Promise<boolean> {
    await this.ready()
    return (this.pending.get(definition)?.size ?? 0) > 0 || this.workingOn.has(definition)
  }

  async cut(definition: string): Promise<boolean> {
    await this.ready()
    const prefix = `t/${definition}/`
    const { rows } = await this.attempt('read the index', async () => this.records.allDocs({ startkey: prefix, endkey: `${prefix}${HIGHEST}`, limit: 1 }))
    return rows.length > 0
  }

  async unemitted(definition: string, path: string): Promise<boolean> {
    await this.ready()
    const prefix = `m/${definition}/${encodeURIComponent(path)}/`
    const { rows } = await this.attempt('read the index', async () => this.records.allDocs({ startkey: prefix, endkey: `${prefix}${HIGHEST}`, limit: 1 }))
    return rows.length > 0
  }

  /**
   * The lookups emission reads through, with the children and holders of the batch being emitted, whose records are
   * written only after it, so a neuron of the first part of a composed definition sees its lists as they are.
   */
  private unlockedWith(batch: readonly StoredDocument[]): Lookups {
    const base = this.unlocked
    const ids = new Set(batch.map((document) => document._id))
    const records = batch.flatMap((document) => [...recordsOf(document)])
    return {
      ...base,
      children: async (parent, range) => {
        const { first, end } = childBounds(parent)
        const kept = (await base.children(parent, { ...range, limit: range.limit + batch.length })).filter((row) => !ids.has(row.child))
        const added = records.map(([key]) => key).filter((key) => key >= first && key < end)
        return keysIn([...kept.map((row) => row.key), ...added].sort(), first, end, range.after, range.descending === true, range.limit).map(childRow)
      },
      holders: async (target, field) => {
        const kept = (await base.holders(target, field)).filter((row) => !ids.has(row.holder))
        const prefix = field === undefined ? `r/${target}/` : `r/${target}/${field}/`
        for (const [key, value] of records) {
          if (!key.startsWith(prefix)) continue
          const parts = key.split('/')
          kept.push({ holder: parts[3] as string, field: parts[2] as string, deleted: value.deleted === true })
        }
        return kept
      },
    }
  }

  /** The lookups emission reads through: the records as they are, without waiting for the indexer that is emitting. */
  private get unlocked(): Lookups {
    return {
      children: async (parent, range) => this.childrenNow(parent, range),
      holders: async (target, field) => this.holdersNow(target, field),
      entries: async (definition, path, range) => this.entriesNow(definition, path, range),
      members: async (definition, range) => this.membersNow(definition, range),
      behind: async () => false,
      cut: async () => false,
      unemitted: async () => false,
    }
  }

  /** Catches the records up to the copy's current seq. Concurrent lookups share one run. */
  async ready(): Promise<void> {
    while (this.catching !== undefined) await this.catching
    this.catching = this.catchUp().finally(() => {
      this.catching = undefined
    })
    await this.catching
    this.startRows()
  }

  private async catchUp(): Promise<void> {
    let meta = await this.meta()
    await this.resume()
    while (true) {
      const since = meta.seq
      const changes = await this.attempt('follow the copy', async () => this.copy.changes({ since, include_docs: true, limit: BATCH }))
      const results = changes.results.filter((change) => !isSystemId(change.id))
      if (results.length > 0) await this.alone(async () => this.emit(results.map((change) => change.doc as unknown as StoredDocument)))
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
    if (meta?.format === FORMAT && meta.library === CORE_VERSION) return meta
    if (meta !== undefined) await this.clear()
    const fresh: Meta = { _id: META, seq: 0, format: FORMAT, library: CORE_VERSION }
    const written = await this.attempt('start the index', async () => this.records.put(meta === undefined ? fresh : { ...fresh, _rev: meta._rev }))
    return { ...fresh, _rev: written.rev }
  }

  private async clear(): Promise<void> {
    const { rows } = await this.attempt('clear the index', async () => this.records.allDocs())
    const stale = rows.filter((row) => row.id !== META).map((row) => ({ _id: row.id, _rev: row.value.rev, _deleted: true }))
    if (stale.length > 0) await this.attempt('clear the index', async () => this.records.bulkDocs(stale))
  }

  /** Replaces the records of each neuron with those it emits now, using its `n/` record to find the old ones. */
  private async emit(documents: readonly StoredDocument[], again = false, rows = false): Promise<void> {
    const marks = await this.attempt('read the index', async () => this.records.allDocs({ keys: documents.map((document) => `n/${document._id}`), include_docs: true }))
    const previous = new Map<string, Emitted>()
    for (const row of marks.rows) if ('doc' in row && row.doc !== undefined && row.doc !== null) previous.set(row.id.slice(2), row.doc as unknown as Emitted)

    // a neuron emitted from the revision it has is skipped, unless a definition above it changed (DS-20.31)
    const changed = documents.filter((document) => again || previous.get(document._id)?.rev !== document._rev)
    const composed = await this.composedOf(changed)
    const values = await valueRecords(async (id) => this.read(id), changed, this.unlockedWith(changed), composed)
    const wanted = new Map<string, { readonly deleted?: boolean }>()
    const unwanted = new Set<string>()
    const writes: object[] = []
    for (const document of changed) {
      const before = previous.get(document._id)
      const records = recordsOf(document)
      for (const [key, value] of values.get(document._id)?.records ?? []) records.set(key, value)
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
    // the rows each write concerns are emitted again, after it (DS-25.23, DS-25.24)
    if (!rows) await this.concerned(changed, composed)
    // a written definition: every neuron below it emits again, those of definitions below it too (DS-20.31)
    const definitions = changed.filter((document) => document._id.startsWith('def:')).map((document) => document._id)
    if (definitions.length > 0) await this.emitBelow(definitions)
  }

  /** The composed definitions of the copy, and those a batch writes (DS-25.19). */
  private async composedOf(changed: readonly StoredDocument[]): Promise<string[]> {
    const { rows } = await this.attempt('read the index', async () => this.records.allDocs({ startkey: 'k/', endkey: `k/${HIGHEST}` }))
    const ids = new Set(rows.map((row) => row.id.slice(2)))
    for (const document of changed) {
      if (!document._id.startsWith('def:')) continue
      if (document['@extends'] === 'core:composed' && (document['@deleted_at'] ?? null) === null && document._deleted !== true) ids.add(document._id)
      else ids.delete(document._id)
    }
    return [...ids].sort()
  }

  /**
   * DS-25.23: the neurons of the first part whose rows a write concerns: those whose rows reached the neuron written,
   * or the list it is in, and every one of a composed definition that is written. They wait to be emitted again.
   */
  private async concerned(changed: readonly StoredDocument[], composed: readonly string[]): Promise<void> {
    for (const definition of composed) {
      const firsts = new Set<string>()
      for (const document of changed) {
        const reached = [document._id, typeof document['@parent'] === 'string' ? document['@parent'] : undefined, typeof document['@item'] === 'string' ? document['@item'] : undefined]
        for (const id of reached) {
          if (id === undefined) continue
          const prefix = `w/${definition}/${id}/`
          const { rows } = await this.attempt('read the index', async () => this.records.allDocs({ startkey: prefix, endkey: `${prefix}${HIGHEST}` }))
          for (const row of rows) firsts.add(row.id.slice(prefix.length))
        }
        if (document._id === definition) {
          // a written composed definition: every neuron of its first part
          const parts = document['@parts']
          const first = Array.isArray(parts) && parts[0] !== null && typeof parts[0] === 'object' ? (parts[0] as Record<string, unknown>)['@from'] : undefined
          if (typeof first === 'string') {
            const { first: low, end } = memberBounds(first)
            const { rows } = await this.attempt('read the index', async () => this.records.allDocs({ startkey: low, endkey: end }))
            for (const row of rows) firsts.add(row.id.slice(low.length))
          }
        }
      }
      if (firsts.size === 0) continue
      await this.wait(definition, firsts)
    }
    // also the rows of a composed definition that was deleted, or is no longer composed
    for (const document of changed) {
      if (!document._id.startsWith('def:') || composed.includes(document._id)) continue
      const prefix = `x/${document._id}/`
      const { rows } = await this.attempt('read the index', async () => this.records.allDocs({ startkey: prefix, endkey: `${prefix}${HIGHEST}`, limit: 1 }))
      if (rows.length === 0) continue
      const all = await this.attempt('read the index', async () => this.records.allDocs({ startkey: prefix, endkey: `${prefix}${HIGHEST}` }))
      await this.wait(document._id, new Set(all.rows.flatMap((row) => row.id.slice(prefix.length).split('+').slice(1, 2))))
    }
  }

  /**
   * Rows that wait to be emitted again, kept as `q/` records too: their own progress, beside the copy's seq, so a core
   * that stops before it emits them takes them up again when it starts (decision 3 of docs/implementation.md).
   */
  private async wait(definition: string, firsts: ReadonlySet<string>): Promise<void> {
    const waiting = this.pending.get(definition) ?? new Set<string>()
    const fresh = [...firsts].filter((id) => !waiting.has(id))
    for (const id of firsts) waiting.add(id)
    this.pending.set(definition, waiting)
    if (fresh.length === 0) return
    const keys = fresh.map((id) => `q/${definition}/${id}`)
    const { rows } = await this.attempt('read the index', async () => this.records.allDocs({ keys }))
    const writes = rows.filter((row) => !('value' in row) || row.value === undefined || 'error' in row || (row.value as { deleted?: boolean }).deleted === true).map((row) => ({ _id: row.key }))
    if (writes.length > 0) await this.attempt('write the index', async () => this.records.bulkDocs(writes))
  }

  /** Forgets rows that were emitted: their `q/` records go. */
  private async done(definition: string, firsts: readonly string[]): Promise<void> {
    const { rows } = await this.attempt('read the index', async () => this.records.allDocs({ keys: firsts.map((id) => `q/${definition}/${id}`) }))
    const deletions = rows.flatMap((row) => ('value' in row && row.value !== undefined && !('error' in row) && (row.value as { deleted?: boolean }).deleted !== true ? [{ _id: row.id, _rev: (row.value as { rev: string }).rev, _deleted: true }] : []))
    if (deletions.length > 0) await this.attempt('write the index', async () => this.records.bulkDocs(deletions))
  }

  /** The rows that waited when the core stopped: its `q/` records. */
  private async resume(): Promise<void> {
    if (this.resumed) return
    this.resumed = true
    const { rows } = await this.attempt('read the index', async () => this.records.allDocs({ startkey: 'q/', endkey: `q/${HIGHEST}` }))
    for (const row of rows) {
      const [, definition, id] = row.id.split('/')
      if (definition === undefined || id === undefined) continue
      const waiting = this.pending.get(definition) ?? new Set<string>()
      waiting.add(id)
      this.pending.set(definition, waiting)
    }
  }

  /** Emits the waiting rows in the background, a batch at a time, never blocking a write or a lookup for long (DS-25.24). */
  private startRows(): void {
    if (this.working !== undefined || [...this.pending.values()].every((ids) => ids.size === 0)) return
    this.working = (async () => {
      try {
        while (true) {
          const next = [...this.pending].find(([, ids]) => ids.size > 0)
          if (next === undefined) return
          const [definition, ids] = next
          const batch = [...ids].slice(0, 100)
          for (const id of batch) ids.delete(id)
          this.workingOn.add(definition)
          try {
            const { rows } = await this.attempt('read the copy', async () => this.copy.allDocs({ keys: batch, include_docs: true }))
            const documents = rows.flatMap((row) => ('doc' in row && row.doc !== undefined && row.doc !== null ? [row.doc as unknown as StoredDocument] : []))
            await this.alone(async () => this.emit(documents, true, true))
            await this.done(definition, batch)
          } finally {
            this.workingOn.delete(definition)
          }
        }
      } catch {
        // a failed batch is emitted again by the next write that concerns it
      } finally {
        this.working = undefined
        // what read rows that waited reads them again (UI-4.4)
        for (const listener of this.rowListeners) listener()
      }
    })()
  }

  watchRows(listener: () => void): () => void {
    this.rowListeners.add(listener)
    return () => this.rowListeners.delete(listener)
  }

  /** Runs an emission while no other runs. */
  private async alone(run: () => Promise<void>): Promise<void> {
    const before = this.exclusive
    let release: () => void = () => undefined
    this.exclusive = new Promise((resolve) => {
      release = resolve
    })
    await before
    try {
      await run()
    } finally {
      release()
    }
  }

  /** Waits until the rows that wait are emitted: for tests and tools, since queries say instead that they are behind. */
  async settled(): Promise<void> {
    await this.ready()
    while (this.working !== undefined) await this.working
  }

  /**
   * Seeds this index from another holder's on the same library and format version (decision 3 of
   * docs/implementation.md), instead of emitting every neuron: its records are copied, and one pass over this copy's
   * feed keeps a neuron's entries when its revision is that of its `n/` record and every key it lists is there, and
   * emits it again otherwise. A record that no `n/` lists is dropped, so an entry that does not match this copy never
   * survives, and the source needs no trust. It gives how many neurons were kept and how many emitted again.
   */
  async seed(source: PouchDB.Database): Promise<{ readonly kept: number; readonly emitted: number }> {
    let theirs: Meta | undefined
    try {
      theirs = (await source.get(META)) as unknown as Meta
    } catch {
      theirs = undefined
    }
    if (theirs?.format !== FORMAT || theirs.library !== CORE_VERSION) throw new StorageError(this.datasetId, 'seed the index', new Error('another library or format version'))
    await this.clear()
    const meta = await this.meta()
    const { rows } = await this.attempt('read the source index', async () => source.allDocs({ include_docs: true }))
    const copied = rows.filter((row) => row.id !== META && 'doc' in row && row.doc !== undefined && row.doc !== null).map((row) => {
      const { _rev: _theirs, ...rest } = row.doc as unknown as Record<string, unknown>
      return rest
    })
    for (let start = 0; start < copied.length; start += BATCH) {
      const part = copied.slice(start, start + BATCH)
      await this.attempt('seed the index', async () => this.records.bulkDocs(part as PouchDB.Core.PutDocument<object>[]))
    }
    await this.attempt('seed the index', async () => this.records.put({ ...meta, seq: 0 }))

    // one pass over this copy: its own documents, against the n/ records that came with the seed
    const marks = new Map<string, Emitted>()
    const all = await this.attempt('read the index', async () => this.records.allDocs({ startkey: 'n/', endkey: `n/${HIGHEST}`, include_docs: true }))
    for (const row of all.rows) if ('doc' in row && row.doc !== undefined && row.doc !== null) marks.set(row.id.slice(2), row.doc as unknown as Emitted)
    const present = new Set((await this.attempt('read the index', async () => this.records.allDocs())).rows.map((row) => row.id))
    const documents = (await this.attempt('read the copy', async () => this.copy.allDocs({ include_docs: true }))).rows.flatMap((row) =>
      'doc' in row && row.doc !== undefined && row.doc !== null && !isSystemId(row.id) ? [row.doc as unknown as StoredDocument] : [],
    )
    const listed = new Set<string>()
    const stale: StoredDocument[] = []
    let kept = 0
    for (const document of documents) {
      const mark = marks.get(document._id)
      if (mark !== undefined && mark.rev === document._rev && mark.keys.every((key) => present.has(key))) {
        for (const key of mark.keys) listed.add(key)
        kept += 1
      } else stale.push(document)
    }
    // whatever no kept neuron lists goes, the entries of neurons emitted again among it; they emit theirs anew
    const dropped = [...present].filter((key) => key !== META && !key.startsWith('n/') && !listed.has(key))
    const marksOfStale = stale.flatMap((document) => (marks.has(document._id) ? [`n/${document._id}`] : []))
    const ids = new Set(documents.map((document) => document._id))
    const strays = [...marks.keys()].filter((id) => !ids.has(id)).map((id) => `n/${id}`)
    const removing = [...dropped, ...marksOfStale, ...strays]
    if (removing.length > 0) {
      const { rows: current } = await this.attempt('read the index', async () => this.records.allDocs({ keys: removing }))
      const deletions = current.flatMap((row) => ('value' in row && row.value !== undefined && !('error' in row) ? [{ _id: row.id, _rev: (row.value as { rev: string }).rev, _deleted: true }] : []))
      for (let start = 0; start < deletions.length; start += BATCH) {
        const part = deletions.slice(start, start + BATCH)
        await this.attempt('seed the index', async () => this.records.bulkDocs(part))
      }
    }
    for (let start = 0; start < stale.length; start += BATCH) await this.emit(stale.slice(start, start + BATCH), true)
    // the feed from here on is followed as usual
    const info = await this.attempt('read the copy', async () => this.copy.info())
    const now = (await this.records.get(META)) as unknown as Meta
    await this.attempt('seed the index', async () => this.records.put({ ...now, seq: info.update_seq }))
    return { kept, emitted: stale.length }
  }

  /** Emits again every neuron that extends one of the definitions, directly or not. */
  private async emitBelow(definitions: readonly string[]): Promise<void> {
    const seen = new Set<string>(definitions)
    let level = [...definitions]
    while (level.length > 0) {
      const below: string[] = []
      for (const definition of level) {
        const prefix = `e/${definition}/`
        const { rows } = await this.attempt('read the index', async () => this.records.allDocs({ startkey: prefix, endkey: `${prefix}${HIGHEST}` }))
        for (const row of rows) {
          const id = row.id.slice(prefix.length)
          if (seen.has(id)) continue
          seen.add(id)
          below.push(id)
        }
      }
      for (let start = 0; start < below.length; start += BATCH) {
        const ids = below.slice(start, start + BATCH)
        const { rows } = await this.attempt('read the copy', async () => this.copy.allDocs({ keys: ids, include_docs: true }))
        const documents = rows.flatMap((row) => ('doc' in row && row.doc !== undefined && row.doc !== null ? [row.doc as unknown as StoredDocument] : []))
        await this.emit(documents.filter((document) => !document._id.startsWith('def:')), true)
      }
      level = below.filter((id) => id.startsWith('def:'))
      if (level.length > 0) {
        const { rows } = await this.attempt('read the copy', async () => this.copy.allDocs({ keys: level, include_docs: true }))
        const documents = rows.flatMap((row) => ('doc' in row && row.doc !== undefined && row.doc !== null ? [row.doc as unknown as StoredDocument] : []))
        await this.emitOnly(documents)
      }
    }
  }

  /** Emits definitions again without following them below, which `emitBelow` does level by level. */
  private async emitOnly(documents: readonly StoredDocument[]): Promise<void> {
    const marks = await this.attempt('read the index', async () => this.records.allDocs({ keys: documents.map((document) => `n/${document._id}`), include_docs: true }))
    const stale = documents.filter((document, index) => {
      const row = marks.rows[index]
      return row === undefined || !('doc' in row) || row.doc === null || row.doc === undefined || (row.doc as unknown as Emitted).rev !== document._rev
    })
    if (stale.length > 0) await this.emit(stale)
  }

  /** A document of the copy as it is now, or undefined. */
  private async read(id: string): Promise<StoredDocument | undefined> {
    try {
      return (await this.copy.get(id)) as unknown as StoredDocument
    } catch (error) {
      if ((error as { status?: number }).status === 404) return undefined
      throw new StorageError(this.datasetId, `read document ${id}`, error)
    }
  }

  private async attempt<Result>(action: string, operation: () => Promise<Result>): Promise<Result> {
    try {
      return await operation()
    } catch (error) {
      throw new StorageError(this.datasetId, action, error)
    }
  }
}
