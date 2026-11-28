
import { emit, type Unindexed } from '../model/emission.js'
import { Reading, type ReadStored } from '../model/represent.js'
import type { StoredDocument } from './Documents.js'
import { HIGHEST, type Lookups } from './Lookups.js'

/**
 * The index entries of the copy as system records (dataset.md DS-20.27–20.32, decision 3 of docs/implementation.md):
 * `i/<definition>/<path>/<value>/<neuron>` for each value a neuron emits, under each definition of its chain, and
 * `x/<definition>/<neuron>` for each definition a neuron implements, so the neurons of a definition are read in order
 * of their ids. Unlike the other records, they depend on the definitions, so a definition write emits again every
 * neuron below it (DS-20.31).
 */

export type Records = Map<string, { readonly deleted?: boolean }>

/** One entry: the value as the index keeps it (`emission.ts`), and the neuron that emitted it. */
export interface EntryRow {
  readonly key: string
  readonly value: string
  readonly id: string
}

/**
 * Which entries of a path to read, in the order of their values and then of their ids: equal to a value, from and to
 * a value, or starting with a text, after a key that an earlier read ended at, up or down.
 */
export interface EntryRange {
  readonly equal?: string
  readonly from?: { readonly value: string; readonly inclusive: boolean }
  readonly to?: { readonly value: string; readonly inclusive: boolean }
  readonly prefix?: string
  readonly after?: string
  readonly descending?: boolean
  readonly limit: number
}

export function entryKey(definition: string, path: string, value: string, id: string): string {
  return `${entryBase(definition, path)}${value}/${id}`
}

function entryBase(definition: string, path: string): string {
  return `i/${definition}/${encodeURIComponent(path)}/`
}

/** The first key of a range and the key after its last one. */
export function entryBounds(definition: string, path: string, range: EntryRange): { readonly first: string; readonly end: string } {
  const base = entryBase(definition, path)
  if (range.equal !== undefined) return { first: `${base}${range.equal}/`, end: `${base}${range.equal}/${HIGHEST}` }
  if (range.prefix !== undefined) return { first: `${base}${range.prefix}`, end: `${base}${range.prefix}${HIGHEST}` }
  const first = range.from === undefined ? base : `${base}${range.from.value}/${range.from.inclusive ? '' : HIGHEST}`
  const end = range.to === undefined ? `${base}${HIGHEST}` : `${base}${range.to.value}/${range.to.inclusive ? HIGHEST : ''}`
  return { first, end }
}

export function entryRow(key: string): EntryRow {
  const slash = key.lastIndexOf('/')
  const id = key.slice(slash + 1)
  const parts = key.slice(0, slash).split('/')
  // i / definition / path / value…: a value never holds the separator after its kind, but keep what follows the path
  const value = parts.slice(3).join('/')
  return { key, value, id }
}

/** That a row of a composed definition, given by a neuron of its first part, reached a neuron or followed a list (DS-25.23). */
export function involvedKey(composed: string, reached: string, first: string): string {
  return `w/${composed}/${reached}/${first}`
}

export function memberKey(definition: string, id: string): string {
  return `x/${definition}/${id}`
}

/** The neurons that implement a definition, by id, after one, up to a limit. */
export function memberBounds(definition: string): { readonly first: string; readonly end: string } {
  return { first: `x/${definition}/`, end: `x/${definition}/${HIGHEST}` }
}

/**
 * The value records of documents, read through one reading of the copy: their entries and the definitions they
 * implement, with what each path that emits nothing gives as its reason (DS-20.29).
 */
export async function valueRecords(read: ReadStored, documents: readonly StoredDocument[], lookups?: Lookups, composed: readonly string[] = []): Promise<Map<string, { records: Records; unindexed: readonly Unindexed[] }>> {
  const reading = await Reading.start(read, [], lookups)
  const all = new Map<string, { records: Records; unindexed: readonly Unindexed[] }>()
  for (const document of documents) {
    const records: Records = new Map()
    if (document._deleted === true) {
      all.set(document._id, { records, unindexed: [] })
      continue
    }
    const emitted = await emit(reading, document, composed)
    for (const entry of emitted.entries) records.set(entryKey(entry.definition, entry.path, entry.value, entry.row ?? document._id), {})
    // a value read through another neuron emits nothing: a query on its path says it may have missed it (DS-25.13)
    const thing = (document['@deleted_at'] ?? null) === null ? await reading.neuron(document._id) : undefined
    for (const one of emitted.unindexed) {
      if (one.reason !== 'reads_another_neuron' || thing === undefined || !document._id.startsWith('data:')) continue
      for (const definition of thing.judged.chain) records.set(`m/${definition}/${encodeURIComponent(one.path)}/${document._id}`, {})
    }
    // the rows it gives, and what they reached, which a write to finds them by (DS-25.20, DS-25.23)
    for (const rows of emitted.rows ?? []) {
      for (const key of rows.keys) records.set(memberKey(rows.composed, key), {})
      for (const id of rows.involved) records.set(involvedKey(rows.composed, id, document._id), {})
      // more than 1,000 rows: those after them are left out, and reported (DS-25.20)
      if (rows.cut) records.set(`t/${rows.composed}/${document._id}`, {})
    }
    // a composed definition, which an indexer reads the rows of (DS-25.19)
    if (document._id.startsWith('def:') && document['@extends'] === 'core:composed' && (document['@deleted_at'] ?? null) === null) records.set(`k/${document._id}`, {})
    if (thing !== undefined && thing.judged.state !== 'unresolved') {
      const definitions = document._id.startsWith('data:') ? thing.judged.chain : document._id.startsWith('def:') ? ['core:def'] : []
      for (const definition of definitions) records.set(memberKey(definition, document._id), {})
    }
    all.set(document._id, { records, unindexed: emitted.unindexed })
  }
  return all
}

/** A range of sorted keys, as `inRange` does for children, by the bounds of an entry range. */
export function keysIn(keys: readonly string[], first: string, end: string, after: string | undefined, descending: boolean, limit: number): string[] {
  const within = keys.filter((key) => key >= first && key < end && (after === undefined || (descending ? key < after : key > after)))
  if (descending) within.reverse()
  return within.slice(0, limit)
}

