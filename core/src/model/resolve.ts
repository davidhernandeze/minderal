import type { Json, JsonObject, StoredNeuron } from '../neurons/format.js'
import { idForm } from '../neurons/ids.js'
import { parseTypeExpression } from '../neurons/types.js'
import { refusal, type Refusal } from '../neurons/refusals.js'
import type { MissingReason, Snapshot } from './Snapshot.js'

/** A definition missing from a reading, and why (DS-3.9, DS-3.15, DS-3.16). */
export interface Missing {
  readonly id: string
  readonly reason: MissingReason
}

/** What a field is, by its type (DS-14.2, DS-14.25). */
export type FieldKind = 'inline' | 'relation' | 'unknown' | 'invalid'

/** One field of a shape (DS-8.10): its declaration, with the nearest override as its `@default` (DS-14.13). */
export interface Field {
  readonly name: string
  readonly declaration: JsonObject
  readonly type: string
  readonly kind: FieldKind
  /** The definition, or data neuron, that declares it. */
  readonly declaredBy: string
  /** The nearest definition whose override gives its default, if any. */
  readonly overriddenBy?: string
}

/**
 * A resolved definition (DS-9.1): what a definition and its chain give the neurons that implement it.
 * Its in-memory form is this library's own (DS-9.2).
 */
export interface Resolved {
  readonly id: string
  /** From the definition to `core:neuron` (DS-8.6). */
  readonly chain: readonly string[]
  /** The shape: every field the chain declares (DS-8.10), core-reserved ones included (DS-8.7). */
  readonly fields: ReadonlyMap<string, Field>
  /** Entries of `@to`, the nearest winning (DS-9.6). */
  readonly to: ReadonlyMap<string, Json>
  /** Functions of `@functions`, never replaced (DS-9.5). */
  readonly functions: ReadonlyMap<string, Json>
  /** Conversions of `@from`, the nearest winning (DS-17.8). */
  readonly conversions: ReadonlyMap<string, Json>
  /** Entries of `@self` in `@from`: every one along the chain applies, from the base (DS-17.27). */
  readonly neuronParsers: readonly Json[]
  /** Paths of `@indexed_by`, added up along the chain (DS-20.24). */
  readonly indexedBy: readonly string[]
}

/** The chain of a definition id, or why it has none. */
export type ChainResult =
  | { readonly ok: true; readonly chain: readonly string[] }
  | { readonly ok: false; readonly missing: readonly Missing[]; readonly broken: readonly Refusal[] }

const isObject = (value: unknown): value is JsonObject => value !== null && typeof value === 'object' && !Array.isArray(value)

/** The extends chain of a definition (DS-8.5, DS-8.6), from itself to `core:neuron`. */
export function chainOf(snapshot: Snapshot, id: string): ChainResult {
  const chain: string[] = []
  let current = id
  while (true) {
    const form = idForm(current)
    if (form === 'data') return { ok: false, missing: [], broken: [refusal('not_valid', 'DS-8.5', ['@extends'], { reason: 'extends_a_data_neuron', id: current })] }
    if (form === undefined) return { ok: false, missing: [], broken: [refusal('not_valid', 'DS-8.5', ['@extends'], { reason: 'not_a_definition_id', id: current })] }
    const reason = snapshot.missing(current)
    if (reason !== undefined) return { ok: false, missing: [{ id: current, reason }], broken: [] }
    chain.push(current)
    if (current === 'core:neuron') return { ok: true, chain }
    const stored = snapshot.storedForm(current) as StoredNeuron
    const next = typeof stored['@extends'] === 'string' ? stored['@extends'] : 'core:neuron'
    // only core:neuron extends itself (DS-10.9); any other loop is invalid (DS-8.20)
    if (chain.includes(next)) return { ok: false, missing: [], broken: [refusal('not_valid', 'DS-8.20', ['@extends'], { reason: 'loop', id: next })] }
    current = next
  }
}

/** The kind of a field by its type: inline when a primitive, a relation when not inline (DS-14.2). */
export function kindOf(snapshot: Snapshot, type: string): FieldKind {
  if (idForm(type) !== 'core' && idForm(type) !== 'def') return 'invalid'
  const chain = chainOf(snapshot, type)
  if (!chain.ok) return chain.missing.length > 0 ? 'unknown' : 'invalid'
  if (chain.chain.includes('core:primitive')) return type === 'core:null' ? 'invalid' : 'inline'
  if (chain.chain.includes('core:inline')) return 'invalid'
  // core:def is never a target (DS-15.4)
  if (type === 'core:def') return 'invalid'
  return 'relation'
}

/** What applying one layer, a definition or a data neuron's own declarations, broke. */
export interface Layered {
  readonly resolved: Resolved
  readonly broken: readonly Refusal[]
  /** The fields this layer declared or overrode, to check their declarations. */
  readonly declared: readonly string[]
}

/**
 * Applies one layer over the resolved definition below it (§9). A layer adds fields, and gives an
 * inherited inline field a new default with an override, never redeclaring one (DS-8.11, DS-14.13).
 * `own` is the layer's neuron; `asData` when it is a data neuron's own declarations (DS-8.9).
 */
export function applyLayer(snapshot: Snapshot, base: Resolved | undefined, own: StoredNeuron, asData: boolean): Layered {
  const broken: Refusal[] = []
  const declared: string[] = []
  const fields = new Map(base?.fields ?? [])
  const custom = !own._id.startsWith('core:')
  const declarations = own['@fields']
  if (isObject(declarations)) {
    for (const [name, entry] of Object.entries(declarations)) {
      const given: JsonObject | undefined = typeof entry === 'string' ? { '@extends': entry } : isObject(entry) ? entry : undefined
      if (given === undefined) continue // its form is refused by core:field-declaration
      const inherited = fields.get(name)
      // a key that is a type expression declares the field of that type, which needs no @extends (DS-14.8)
      const byType = parseTypeExpression(name) !== undefined
      if (byType && Object.hasOwn(given, '@extends') && given['@extends'] !== name) {
        broken.push(refusal('not_valid', 'DS-14.8', ['@fields', name, '@extends'], { reason: 'a field keyed by a type is of that type', id: name }))
        continue
      }
      const written: JsonObject = byType && inherited === undefined ? { ...given, '@extends': name } : given
      // T[] and V<K> are lists and dictionaries of their types (DS-14.8)
      const expanded = expandCollection(snapshot, written)
      if ('refusal' in expanded) {
        broken.push({ ...expanded.refusal, at: ['@fields', name, ...expanded.refusal.at] })
        continue
      }
      const declaration = expanded.declaration
      const override = !Object.hasOwn(declaration, '@extends')
      if (override && inherited === undefined) {
        broken.push(refusal('not_valid', 'DS-14.13', ['@fields', name], { reason: 'override_of_no_field' }))
        continue
      }
      if (inherited !== undefined) {
        // the one entry a layer may hold for an inherited field is @default alone (DS-8.11)
        if (!override || Object.keys(declaration).some((key) => key !== '@default')) {
          broken.push(refusal('not_allowed', 'DS-8.11', ['@fields', name], { rule: 'DS-8.11', declared_by: inherited.declaredBy }))
          continue
        }
        if (asData) {
          broken.push(refusal('not_allowed', 'DS-14.13', ['@fields', name], { rule: 'DS-14.13', reason: 'override_in_data_neuron' }))
          continue
        }
        if (inherited.kind === 'relation') {
          broken.push(refusal('not_allowed', 'DS-14.13', ['@fields', name], { rule: 'DS-14.13', reason: 'override_of_relation' }))
          continue
        }
        fields.set(name, { ...inherited, declaration: { ...inherited.declaration, '@default': declaration['@default'] as Json }, overriddenBy: own._id })
        declared.push(name)
        continue
      }
      // authors never define a key starting with @ (DS-5.8): only core definitions declare core-reserved fields
      if (custom && name.startsWith('@')) {
        broken.push(refusal('not_allowed', 'DS-5.8', ['@fields', name], { rule: 'DS-5.8' }))
        continue
      }
      const type = declaration['@extends']
      const kind = typeof type === 'string' ? kindOf(snapshot, type) : 'invalid'
      fields.set(name, { name, declaration, type: typeof type === 'string' ? type : '', kind, declaredBy: own._id })
      declared.push(name)
    }
  }

  const to = new Map(base?.to ?? [])
  if (isObject(own['@to'])) for (const [key, entry] of Object.entries(own['@to'])) to.set(key, entry as Json)

  const functions = new Map(base?.functions ?? [])
  if (isObject(own['@functions'])) {
    for (const [name, entry] of Object.entries(own['@functions'])) {
      if (functions.has(name)) broken.push(refusal('not_allowed', 'DS-9.5', ['@functions', name], { rule: 'DS-9.5' }))
      else functions.set(name, entry as Json)
    }
  }
  // fields and functions share one namespace (DS-9.7)
  for (const name of functions.keys()) {
    if (fields.has(name) && (declared.includes(name) || (isObject(own['@functions']) && Object.hasOwn(own['@functions'], name)))) {
      broken.push(refusal('not_allowed', 'DS-9.7', ['@functions', name], { rule: 'DS-9.7' }))
    }
  }

  const conversions = new Map(base?.conversions ?? [])
  const neuronParsers = [...(base?.neuronParsers ?? [])]
  if (isObject(own['@from'])) {
    for (const [key, entry] of Object.entries(own['@from'])) {
      if (key === '@self') {
        if (Array.isArray(entry)) neuronParsers.push(...(entry as Json[]))
      } else conversions.set(key, entry as Json)
    }
  }

  const indexedBy = [...(base?.indexedBy ?? [])]
  if (Array.isArray(own['@indexed_by'])) for (const path of own['@indexed_by'] as Json[]) if (typeof path === 'string' && !indexedBy.includes(path)) indexedBy.push(path)

  const chain = asData ? (base?.chain ?? []) : [own._id, ...(base?.chain ?? [])]
  return { resolved: { id: own._id, chain, fields, to, functions, conversions, neuronParsers, indexedBy }, broken, declared }
}

/**
 * A declaration whose type is `T[]` or `V<K>`, as the declaration it means (DS-14.8): `T[]` is an inline list of
 * T when T is inline, and else a relation to a list whose items implement T (DS-12.7, §22); `V<K>` is an inline
 * dictionary of V keyed by K, where V is inline. Any other declaration is given back as it is.
 */
export function expandCollection(snapshot: Snapshot, declaration: JsonObject): { declaration: JsonObject } | { refusal: Refusal } {
  const type = declaration['@extends']
  const parsed = typeof type === 'string' ? parseTypeExpression(type) : undefined
  if (parsed === undefined || parsed.kind === 'type') return { declaration }
  for (const key of ['@items_extend', '@values_extend', '@keys_extend']) {
    if (Object.hasOwn(declaration, key)) return { refusal: refusal('not_valid', 'DS-14.8', ['@extends'], { reason: `${type as string} says its items; ${key} is not written beside it` }) }
  }
  const chain = chainOf(snapshot, parsed.of)
  // an item type not in the copy is checked where the items are parsed (DS-21.25)
  const inline = !chain.ok || chain.chain.includes('core:primitive')
  if (chain.ok && chain.chain.includes('core:inline') && !inline) return { refusal: refusal('not_valid', 'DS-14.8', ['@extends'], { reason: 'neither a primitive nor a definition that is not inline', id: parsed.of }) }
  if (parsed.kind === 'list') {
    return { declaration: { ...declaration, '@extends': inline ? 'core:inline-list' : 'core:list', '@items_extend': parsed.of } }
  }
  // a dictionary of neurons has no form yet (design-space-aware-ui.md)
  if (!inline) return { refusal: refusal('not_valid', 'DS-14.8', ['@extends'], { reason: 'a dictionary holds inline values', id: parsed.of }) }
  return { declaration: { ...declaration, '@extends': 'core:inline-dictionary', '@values_extend': parsed.of, '@keys_extend': parsed.key } }
}
