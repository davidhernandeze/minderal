import type { StoredDocument } from '../dataset/Documents.js'
import type { Json } from '../neurons/format.js'
import { idForm, parseRowKey } from '../neurons/ids.js'
import { partsOf, rowsOf, type Part } from './composed.js'
import { canonicalJson } from '../util/canonicalJson.js'
import { searchForm } from '../util/search.js'
import { Draft } from './parse.js'
import { parseMemberPath } from './paths.js'
import { mentionedIds, parseNeuronString, plainText } from './mentions.js'
import type { NeuronThing, Reading } from './represent.js'
import { chainOf, type Field } from './resolve.js'
import type { Snapshot } from './Snapshot.js'

/**
 * What neurons put in the index (dataset.md DS-20.24–20.29): for each path that applies to a neuron, the search forms
 * of the values it gives, one entry for each definition of its chain, and the paths that emit nothing, which a local
 * write reports. The index keeps them as system records (`dataset/SystemIndex.ts`).
 */

/** One value a neuron emits for a path, under one definition of its chain, encoded so keys sort as DS-25.8 orders. */
export interface Entry {
  readonly definition: string
  readonly path: string
  readonly value: string
  /** For a row of a composed definition that a neuron of its first part gives: the row's key (DS-25.22). */
  readonly row?: string
}

/** Why a path emits nothing, which a local write reports (DS-20.29): not `null`, nor an empty text. */
export interface Unindexed {
  readonly path: string
  readonly reason: 'error' | 'not_valid' | 'reads_another_neuron' | 'theoretical'
}

/** What one neuron emits. */
export interface Emitted {
  readonly entries: readonly Entry[]
  readonly unindexed: readonly Unindexed[]
  /**
   * For a neuron of the first part of composed definitions: the keys of its rows, by composed definition, and every
   * neuron and list they reached, which a write to finds them by (DS-25.23).
   */
  readonly rows?: readonly { readonly composed: string; readonly keys: readonly string[]; readonly involved: readonly string[]; readonly cut: boolean }[]
}

const NOTHING: Emitted = { entries: [], unindexed: [] }

/** How a path's values are encoded: texts by their search form, decimals as numbers, the rest as they are (DS-20.28). */
export type ValueKind = 'text' | 'decimal' | 'plain'

/**
 * The paths that apply to a neuron (DS-20.24, DS-20.25): for a custom definition, `@name` under `core:def`; for a data
 * neuron, those of its chain and its own, each once.
 */
export function pathsOf(reading: Reading, thing: NeuronThing): readonly string[] {
  if (idForm(thing.id) !== 'data') return idForm(thing.id) === 'def' ? ['@name'] : []
  const paths = [...(reading.judge.resolve(thing.judged.extends)?.indexedBy ?? [])]
  const own = thing.stored['@indexed_by']
  if (Array.isArray(own)) for (const path of own) if (typeof path === 'string' && !paths.includes(path)) paths.push(path)
  return paths
}

/** The definitions a neuron's entries are kept under: its chain, or `core:def` for a custom definition (DS-20.25). */
export function definitionsOf(thing: NeuronThing): readonly string[] {
  if (idForm(thing.id) === 'def') return ['core:def']
  return idForm(thing.id) === 'data' ? thing.judged.chain : []
}

/**
 * What a neuron emits (DS-20.27, DS-20.29): nothing when it is deleted or unresolved, and what can be read when invalid.
 * A valid neuron of the first part of one of `composed` also emits its rows (DS-25.20, DS-25.22).
 */
export async function emit(reading: Reading, document: StoredDocument, composed: readonly string[] = []): Promise<Emitted> {
  if ((document['@deleted_at'] ?? null) !== null || document._deleted === true) return NOTHING
  const thing = await reading.neuron(document._id)
  if (thing === undefined || thing.judged.state === 'unresolved') return NOTHING
  const definitions = definitionsOf(thing)
  if (definitions.length === 0) return NOTHING
  const emitted = await emitPaths(reading, thing, definitions, pathsOf(reading, thing), new Set([thing.id]))
  if (composed.length === 0 || idForm(thing.id) !== 'data') return emitted
  const entries = [...emitted.entries]
  const rows: NonNullable<Emitted['rows']>[number][] = []
  for (const id of composed) {
    const definition = await reading.stored(id)
    if (definition === undefined) continue
    const parts = partsOf(reading.snapshot, (wanted) => reading.judge.resolve(wanted), definition['@parts'] ?? null)
    if (!('parts' in parts) || !thing.judged.chain.includes((parts.parts[0] as Part).definition)) continue
    const found = await rowsOf(reading, id, parts.parts, thing)
    const paths = (Array.isArray(definition['@indexed_by']) ? (definition['@indexed_by'] as Json[]) : []).filter((path): path is string => typeof path === 'string')
    for (const key of found.keys) {
      const row = await reading.neuron(key)
      if (row === undefined) continue
      // a row's paths read its parts, and nothing beyond them (DS-20.29, DS-25.22)
      const allowed = new Set<string>([key, ...(parseRowKey(key)?.parts ?? [])])
      const rowEntries = await emitPaths(reading, row, [id], paths, allowed)
      for (const entry of rowEntries.entries) entries.push({ ...entry, row: key })
    }
    rows.push({ composed: id, keys: found.keys, involved: [...found.involved], cut: found.cut })
  }
  return { entries, unindexed: emitted.unindexed, rows }
}

/** The entries of the paths of a neuron, or of a row, under definitions; `allowed` are the neurons its paths MAY read. */
async function emitPaths(reading: Reading, thing: NeuronThing, definitions: readonly string[], paths: readonly string[], allowed: ReadonlySet<string>): Promise<Emitted> {
  const entries: Entry[] = []
  const unindexed: Unindexed[] = []
  for (const path of paths) {
    const values = await valuesOf(reading, thing, path, allowed)
    if ('reason' in values) {
      if (values.reason !== 'nothing') unindexed.push({ path, reason: values.reason })
      continue
    }
    // equal search forms for one path are one entry (DS-20.27)
    const encoded = [...new Set(values.values)]
    for (const definition of definitions) for (const value of encoded) entries.push({ definition, path, value })
  }
  return { entries, unindexed }
}

/** The encoded values a path gives for a neuron, or why it gives none. */
async function valuesOf(reading: Reading, thing: NeuronThing, path: string, allowed: ReadonlySet<string>): Promise<{ values: string[] } | { reason: Unindexed['reason'] | 'nothing' }> {
  const parsed = parseMemberPath(path)
  if (!parsed.ok || parsed.value.length === 0) return { reason: 'error' }
  const [first] = parsed.value
  if (parsed.value.length === 1 && first !== undefined && first.call === undefined && first.indexes.length === 0) {
    const field = thing.judged.fields.get(first.name)
    const read = thing.judged.values.get(first.name)
    if (field !== undefined) {
      // a value that is not valid for its field emits nothing (DS-20.29)
      if (thing.judged.broken.some((one) => one.at[0] === first.name)) return { reason: 'not_valid' }
      if (read === undefined || read.value === null) return { reason: 'nothing' }
      if (field.kind === 'relation') {
        // the id it holds, whether or not it dangles; an outdated one that reads a draft holds none (DS-20.27, DS-25.13)
        if (read.draft instanceof Draft || typeof read.value !== 'string') return { reason: 'theoretical' }
        return { values: [encodeValue(read.value, 'plain')] }
      }
      // an outdated value read through the neuron it names emits nothing (DS-25.13)
      if (field.kind === 'inline' && read.readsNeuron === true) return { reason: 'reads_another_neuron' }
      // a neuron string: its text without its marks, and each id it names (DS-20.27, DS-21.27)
      const types = chainOf(reading.snapshot, field.type)
      if (types.ok && types.chain.includes('core:neuron-string') && typeof read.value === 'string') {
        const parts = parseNeuronString(read.value)
        if (!parts.ok) return { reason: 'not_valid' }
        return encodedValues([plainText(parts.value), ...mentionedIds(parts.value)], 'text', true)
      }
      const list = isList(reading.snapshot, field)
      const items = field.declaration['@items_extend']
      return encodedValues(read.value, kindOfType(reading.snapshot, list && typeof items === 'string' ? items : field.type), list)
    }
  }
  // any other path is evaluated; one that reads another data neuron emits nothing (DS-20.29)
  let other = false
  reading.watcher = (id) => {
    if (!allowed.has(id) && idForm(id) === 'data') other = true
  }
  let result: Awaited<ReturnType<Reading['path']>>
  try {
    result = await reading.path(thing, path)
  } finally {
    reading.watcher = undefined
  }
  if (other) return { reason: 'reads_another_neuron' }
  if (!result.ok) return { reason: 'error' }
  const value = result.value
  if (value === null) return { reason: 'nothing' }
  if (value.kind === 'neuron') return { values: [encodeValue(value.id, 'plain')] }
  const list = Array.isArray(value.value) && (chainOf(reading.snapshot, value.type).ok ? (chainOf(reading.snapshot, value.type) as { chain: readonly string[] }).chain.includes('core:inline-list') : false)
  const itemsType = typeof value.declaration['@items_extend'] === 'string' ? (value.declaration['@items_extend'] as string) : value.type
  return encodedValues(value.value, kindOfType(reading.snapshot, list ? itemsType : value.type), list)
}

function isList(snapshot: Snapshot, field: Field): boolean {
  const chain = chainOf(snapshot, field.type)
  return chain.ok && chain.chain.includes('core:inline-list')
}

/** A value's encodings: each item of an inline list, else the value itself; an empty search form emits nothing. */
function encodedValues(value: Json, kind: ValueKind, list: boolean): { values: string[] } | { reason: 'nothing' } {
  const items = list && Array.isArray(value) ? (value as Json[]) : [value]
  const values: string[] = []
  for (const item of items) {
    if (item === null) continue
    const encoded = encodeIndexed(item, kind)
    if (encoded !== undefined) values.push(encoded)
  }
  return values.length === 0 ? { reason: 'nothing' } : { values }
}

/** How the values of a type are encoded: a text that is not an id by its search form, a decimal as a number. */
export function kindOfType(snapshot: Snapshot, type: string): ValueKind {
  const chain = chainOf(snapshot, type)
  if (!chain.ok) return 'plain'
  if (chain.chain.includes('core:decimal')) return 'decimal'
  if (chain.chain.includes('core:string') && !chain.chain.includes('core:neuron-id')) return 'text'
  return 'plain'
}

/** A value as the index keeps it, or undefined when it emits nothing: a text whose search form is empty (DS-20.28). */
export function encodeIndexed(value: Json, kind: ValueKind): string | undefined {
  if (kind === 'text' && typeof value === 'string') {
    const form = searchForm(value)
    return form === '' ? undefined : encodeValue(form, 'plain')
  }
  return encodeValue(value, kind)
}

/**
 * An order-preserving encoding of a value (DS-25.8): booleans, `false` first;
 * other JSON by its text; numbers, and decimals, as numbers; texts by code point. Each kind keeps to its own range.
 */
export function encodeValue(value: Json, kind: ValueKind): string {
  if (typeof value === 'boolean') return value ? 'b1' : 'b0'
  if (typeof value === 'number') return `n${sortableNumber(value)}`
  if (kind === 'decimal' && typeof value === 'string' && Number.isFinite(Number(value))) return `n${sortableNumber(Number(value))}`
  if (typeof value === 'string') return `s${value}`
  return `j${encodeURIComponent(canonicalJson(value))}`
}

/** A number as 16 hexadecimal digits that sort as the numbers do. */
function sortableNumber(number: number): string {
  const view = new DataView(new ArrayBuffer(8))
  view.setFloat64(0, Object.is(number, -0) ? 0 : number)
  let high = view.getUint32(0)
  let low = view.getUint32(4)
  if ((high & 0x80000000) !== 0) {
    high = ~high >>> 0
    low = ~low >>> 0
  } else high = (high | 0x80000000) >>> 0
  return high.toString(16).padStart(8, '0') + low.toString(16).padStart(8, '0')
}

/**
 * DS-20.26: an indexed path reads one neuron, so a relation is only its last segment, with no index. The problems of
 * a list of paths for a shape: each that breaks it, at its place.
 */
export function indexedPathProblems(paths: readonly Json[], shape: ReadonlyMap<string, Field>): { index: number; reason: string }[] {
  const problems: { index: number; reason: string }[] = []
  for (const [index, path] of paths.entries()) {
    if (typeof path !== 'string') continue
    const parsed = parseMemberPath(path)
    if (!parsed.ok) continue
    let fields: ReadonlyMap<string, Field> | undefined = shape
    for (const [position, segment] of parsed.value.entries()) {
      if (segment.kind === 'id' || segment.call !== undefined) {
        fields = undefined
        continue
      }
      const field = fields?.get(segment.name)
      if (field?.kind === 'relation' && (position < parsed.value.length - 1 || segment.indexes.length > 0)) {
        problems.push({ index, reason: 'a path that reads more than one neuron' })
        break
      }
      fields = undefined
    }
  }
  return problems
}


/**
 * How a definition's path encodes the values it is looked up by: by the type of the field it names, or of the key of
 * `@to` it converts to, or as they are.
 */
export function pathKind(reading: Reading, definition: string, path: string): ValueKind {
  const parsed = parseMemberPath(path)
  if (!parsed.ok) return 'plain'
  const last = parsed.value.at(-1)
  if (last === undefined) return 'plain'
  if (last.kind === 'id') return kindOfType(reading.snapshot, last.name)
  if (parsed.value.length === 1) {
    const field = reading.judge.resolve(definition)?.fields.get(last.name) ?? (definition === 'core:def' ? reading.judge.resolve('core:def')?.fields.get(last.name) : undefined)
    if (field === undefined || field.kind !== 'inline') return 'plain'
    const chain = chainOf(reading.snapshot, field.type)
    const items = field.declaration['@items_extend']
    if (chain.ok && chain.chain.includes('core:inline-list') && typeof items === 'string') return kindOfType(reading.snapshot, items)
    return kindOfType(reading.snapshot, field.type)
  }
  return 'plain'
}

/** An encoded value as a person reads it. */
export function decodeValue(encoded: string): Json {
  const kind = encoded.slice(0, 1)
  const rest = encoded.slice(1)
  if (kind === 'b') return rest === '1'
  if (kind === 's') return rest
  if (kind === 'j') return JSON.parse(decodeURIComponent(rest)) as Json
  if (kind === 'n' && rest.length === 16) {
    let high = Number.parseInt(rest.slice(0, 8), 16) >>> 0
    let low = Number.parseInt(rest.slice(8), 16) >>> 0
    if ((high & 0x80000000) !== 0) high = (high & 0x7fffffff) >>> 0
    else {
      high = ~high >>> 0
      low = ~low >>> 0
    }
    const view = new DataView(new ArrayBuffer(8))
    view.setUint32(0, high)
    view.setUint32(4, low)
    return view.getFloat64(0)
  }
  return encoded
}
