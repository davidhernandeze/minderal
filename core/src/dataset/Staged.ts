import type { LocalValues } from './locals.js'
import type { DocumentStore } from './DocumentStore.js'
import type { DocumentChange, NewDocument, StoredDocument } from './Documents.js'
import { entryBounds, entryRow, keysIn, memberBounds, valueRecords, type EntryRange, type EntryRow } from './IndexRecords.js'
import { childBounds, childRow, inRange, recordsOf, type ChildRange, type ChildRow, type HolderRow, type Lookups } from './Lookups.js'

/**
 * The writes of a run, held apart from the copy until the run ends (dataset.md DS-24.16): a store that reads the copy
 * through what the run wrote, and stores nothing in it. At the end, every neuron is checked and they are stored
 * together or not at all. A mark taken before a step lets a skipped step give back what it wrote (DS-24.17).
 */
export class StagedStore implements DocumentStore {
  private staged = new Map<string, StoredDocument>()
  /** The revision each neuron had in the copy before the run, or null for one it created. */
  private readonly base = new Map<string, string | null>()
  private counter = 0

  constructor(private readonly copy: DocumentStore) {}

  /** The local values of the copy it stages over (dataset.md §29): a run reads them as they are. */
  get locals(): LocalValues | undefined {
    return this.copy.locals
  }

  /** What the run wrote, each neuron once, as it is now. */
  get written(): readonly StoredDocument[] {
    return [...this.staged.values()]
  }

  /** The revision a neuron had in the copy before the run wrote it, or null when the run created it. */
  baseRev(id: string): string | null {
    return this.base.get(id) ?? null
  }

  /** What the run has written so far, to give back to later. */
  mark(): Map<string, StoredDocument> {
    return new Map(this.staged)
  }

  rollback(mark: Map<string, StoredDocument>): void {
    for (const id of this.staged.keys()) if (!mark.has(id)) this.base.delete(id)
    this.staged = new Map(mark)
  }

  async get(id: string, conflicts: boolean): Promise<StoredDocument | undefined> {
    return this.staged.get(id) ?? this.copy.get(id, conflicts)
  }

  async put(document: NewDocument): Promise<{ id: string; rev: string }> {
    const id = document._id
    const current = await this.get(id, false)
    if (current !== undefined && document._rev !== current._rev) throw Object.assign(new Error(`conflict on ${id}`), { status: 409 })
    if (!this.base.has(id)) this.base.set(id, current === undefined || this.staged.has(id) ? null : current._rev)
    this.counter += 1
    const rev = `${this.counter}-staged`
    this.staged.set(id, { ...(document as unknown as StoredDocument), _id: id, _rev: rev })
    return { id, rev }
  }

  async bulk(documents: readonly NewDocument[]): Promise<{ id: string; rev: string }[]> {
    const results: { id: string; rev: string }[] = []
    for (const document of documents) results.push(await this.put(document))
    return results
  }

  async remove(): Promise<void> {
    throw new Error('A run never purges a neuron')
  }

  async list(): Promise<StoredDocument[]> {
    const all = new Map((await this.copy.list()).map((document) => [document._id, document]))
    for (const [id, document] of this.staged) all.set(id, document)
    return [...all.values()].sort((a, b) => (a._id < b._id ? -1 : a._id > b._id ? 1 : 0))
  }

  /** The author the copy writes as (dataset.md DS-27.3), for what a run writes. */
  author(): string | null {
    const copy = this.copy as DocumentStore & { author?: () => string | null }
    return copy.author?.() ?? null
  }

  watch(listener: (change: DocumentChange) => void): () => void {
    return this.copy.watch(listener)
  }
}

/** The lookups of the copy, read through what a run wrote: its children and holders as they now are. */
export function stagedLookups(copy: Lookups, store: StagedStore): Lookups {
  return {
    async children(parent: string, range: ChildRange): Promise<ChildRow[]> {
      const written = store.written
      const ids = new Set(written.map((document) => document._id))
      const base = (await copy.children(parent, { ...range, limit: range.limit + written.length })).filter((row) => !ids.has(row.child))
      const { first, end } = childBounds(parent)
      const added = written.flatMap((document) => [...recordsOf(document).keys()].filter((key) => key >= first && key < end))
      const keys = [...base.map((row) => row.key), ...added].sort()
      return inRange(keys, first, end, range).map(childRow)
    },
    async holders(target: string, field?: string): Promise<HolderRow[]> {
      const written = store.written
      const ids = new Set(written.map((document) => document._id))
      const rows = (await copy.holders(target, field)).filter((row) => !ids.has(row.holder))
      const prefix = field === undefined ? `r/${target}/` : `r/${target}/${field}/`
      for (const document of written) {
        for (const [key, value] of recordsOf(document)) {
          if (!key.startsWith(prefix)) continue
          const parts = key.split('/')
          rows.push({ holder: parts[3] as string, field: parts[2] as string, deleted: value.deleted === true })
        }
      }
      return rows
    },
    // the index read through what the run wrote, as a step after a write reads it (DS-24.15)
    async entries(definition: string, path: string, range: EntryRange): Promise<EntryRow[]> {
      const written = store.written
      const ids = new Set(written.map((document) => document._id))
      const base = (await copy.entries(definition, path, { ...range, limit: range.limit + written.length })).filter((row) => !ids.has(row.id))
      const { first, end } = entryBounds(definition, path, range)
      const added = await stagedKeys(written, first, end)
      return keysIn([...base.map((row) => row.key), ...added].sort(), first, end, range.after, range.descending === true, range.limit).map(entryRow)
    },
    async members(definition: string, range: { readonly after?: string; readonly limit: number }): Promise<string[]> {
      const written = store.written
      const ids = new Set(written.map((document) => document._id))
      const { first, end } = memberBounds(definition)
      const base = (await copy.members(definition, { ...range, limit: range.limit + written.length })).filter((id) => !ids.has(id)).map((id) => `${first}${id}`)
      const added = await stagedKeys(written, first, end)
      return keysIn([...base, ...added].sort(), first, end, range.after === undefined ? undefined : `${first}${range.after}`, false, range.limit).map((key) => key.slice(first.length))
    },
    async behind(definition: string): Promise<boolean> {
      return copy.behind(definition)
    },
    async cut(definition: string): Promise<boolean> {
      return copy.cut(definition)
    },
    async unemitted(definition: string, path: string): Promise<boolean> {
      return copy.unemitted(definition, path)
    },
  }

  async function stagedKeys(written: readonly StoredDocument[], first: string, end: string): Promise<string[]> {
    const values = await valueRecords(async (id) => store.get(id, false), written)
    const keys: string[] = []
    for (const one of values.values()) for (const key of one.records.keys()) if (key >= first && key < end) keys.push(key)
    return keys
  }
}
