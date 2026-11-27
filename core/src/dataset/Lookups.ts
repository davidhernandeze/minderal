import { idForm } from '../neurons/ids.js'
import type { DocumentStore } from './DocumentStore.js'
import type { StoredDocument } from './Documents.js'

/**
 * One child of a parent (DS-20.12), at its place among the others (DS-20.15). Its key sorts as the
 * children do: by position, compared by code point, then by id, and those with no position last.
 */
export interface ChildRow {
  readonly key: string
  readonly position: string | null
  readonly child: string
}

/** A neuron holding an id at the top of its content, in a field such as a relation or `@parent` (DS-15.8). */
export interface HolderRow {
  readonly holder: string
  readonly field: string
  readonly deleted: boolean
}

/** A range of a parent's children: after and before a key, both left out, read up or down. */
export interface ChildRange {
  readonly after?: string | undefined
  readonly before?: string | undefined
  readonly descending?: boolean
  readonly limit: number
}

/** How many documents and index records a core has read: tests count them (DS-22.15). */
export interface ReadStats {
  documents: number
  records: number
}

/**
 * What a core looks up without reading the whole copy: the children of a parent in order, and the
 * neurons that hold an id. A core holding a copy answers from its system records (decision 3 of
 * docs/implementation.md); a client core, for now, from the documents of the copy it reads through.
 */
export interface Lookups {
  children(parent: string, range: ChildRange): Promise<ChildRow[]>
  holders(target: string, field?: string): Promise<HolderRow[]>
}

/** A character after every one of a key, to end a range of keys that share a prefix. */
export const HIGHEST = String.fromCharCode(0xffff)

/** Sorts after every position: children with no position come last (DS-20.15). */
export const NO_POSITION = '~'

/** The key of a child among its parent's children. `/` sorts before every character of a position. */
export function childKey(parent: string, position: string | null, child: string): string {
  return `c/${parent}/${position ?? NO_POSITION}/${child}`
}

export function childRow(key: string): ChildRow {
  const parts = key.split('/')
  const position = parts[parts.length - 2] as string
  return { key, position: position === NO_POSITION ? null : position, child: parts[parts.length - 1] as string }
}

/** The first key of a parent's children, and the key after its last one. */
export function childBounds(parent: string): { readonly first: string; readonly end: string } {
  return { first: `c/${parent}/`, end: `c/${parent}0` }
}

export function holderKey(target: string, field: string, holder: string): string {
  return `r/${target}/${field}/${holder}`
}

const isDeleted = (document: StoredDocument): boolean => document['@deleted_at'] !== undefined && document['@deleted_at'] !== null

/**
 * The records a stored neuron emits, by key: its place among its parent's children, while it is not
 * deleted (DS-20.18), and one for each id it holds at the top of its content. They depend on the neuron
 * alone, so emitting it again gives the same records (DS-20.30).
 */
export function recordsOf(document: StoredDocument): Map<string, { readonly deleted?: boolean }> {
  const records = new Map<string, { readonly deleted?: boolean }>()
  if (document._deleted === true) return records
  const deleted = isDeleted(document)
  const parent = document['@parent']
  if (typeof parent === 'string' && !deleted) {
    const position = typeof document['@position'] === 'string' ? document['@position'] : null
    records.set(childKey(parent, position, document._id), {})
  }
  for (const [field, value] of Object.entries(document)) {
    if (field.startsWith('_') || typeof value !== 'string') continue
    const form = idForm(value)
    if (form === 'data' || form === 'def') records.set(holderKey(value, field, document._id), { deleted })
  }
  return records
}

/** Takes a range of sorted keys: after and before its bounds, both left out, up or down, up to its limit. */
export function inRange(keys: readonly string[], first: string, end: string, range: ChildRange): string[] {
  const low = range.after ?? first
  const high = range.before ?? end
  const within = keys.filter((key) => key > low && key < high && key >= first && key < end)
  if (range.descending === true) within.reverse()
  return within.slice(0, range.limit)
}

/**
 * Lookups of a client core, which holds no copy: from every document of the copy it reads through.
 * Reading every document for one page is what DS-22.15 forbids; a node holding the copy answers from
 * its system records once a capability serves them (deferred in docs/implementation.md).
 */
export function scanLookups(store: () => DocumentStore): Lookups {
  const records = async (): Promise<Map<string, { readonly deleted?: boolean }>> => {
    const all = new Map<string, { readonly deleted?: boolean }>()
    for (const document of await store().list()) for (const [key, value] of recordsOf(document)) all.set(key, value)
    return all
  }
  return {
    async children(parent, range) {
      const { first, end } = childBounds(parent)
      const keys = [...(await records()).keys()].filter((key) => key.startsWith('c/')).sort()
      return inRange(keys, first, end, range).map(childRow)
    },
    async holders(target, field) {
      const prefix = field === undefined ? `r/${target}/` : `r/${target}/${field}/`
      return [...(await records())]
        .filter(([key]) => key.startsWith(prefix))
        .map(([key, value]) => {
          const parts = key.split('/')
          return { holder: parts[3] as string, field: parts[2] as string, deleted: value.deleted === true }
        })
    },
  }
}
