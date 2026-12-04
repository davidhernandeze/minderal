import { checkStoredNeuron, FORBIDDEN_KEYS, keyOwner, type Json, type JsonObject, type StoredNeuron } from '../neurons/format.js'
import { idForm, isLocalId, isMalformed, listEntryId } from '../neurons/ids.js'
import { refusal, type Refusal } from '../neurons/refusals.js'
import { Primitives } from '../parsing/primitives.js'
import { canonicalJson } from '../util/canonicalJson.js'
import { parseInputPath, parseMemberPath } from './paths.js'
import { BOUNDS, boundsOf } from './area.js'
import { conversionProblems, fromProblems, type ConversionContext } from './conversions.js'
import { indexedPathProblems } from './emission.js'
import { definedKey, parameterValues } from './definers.js'
import { partFields, partsOf } from './composed.js'
import { applyLayer, chainOf, type Field, type Missing, type Resolved } from './resolve.js'
import type { Snapshot } from './Snapshot.js'

/** A neuron's state, judged against the definitions in the copy when it is read (DS-3.9). */
export type State = 'valid' | 'invalid' | 'unresolved'

/**
 * Where a value an instance reads comes from: stored in the neuron, its default (DS-8.16), or an outdated value read
 * as what parsing it into its field gives (DS-14.19).
 */
export interface ReadValue {
  readonly value: Json
  readonly from: 'stored' | 'default' | 'outdated' | 'local'
  /** For an outdated value: what is stored, which stays until a write replaces it (DS-14.21). */
  readonly stored?: Json
  /** For an outdated value: whether reading it ran the `core:null` key (DS-14.21). */
  readonly throughNull?: boolean
  /** For an outdated relation read as a draft: the theoretical neuron it reads (DS-14.19, DS-18.7). */
  readonly draft?: unknown
  /** For an outdated value in an inline field whose `@was` is not inline, read as null: the neuron it names is missing, not valid or refused (DS-14.20). */
  readonly dangling?: boolean
  /** For an outdated value read through the neuron it names (DS-14.20): the index cannot emit it (DS-25.13). */
  readonly readsNeuron?: boolean
}

/**
 * A stored value that breaks its field, but is valid for a type in its `@was` (DS-14.19, DS-14.20): outdated when
 * parsing it into the field is accepted, which a reading settles, since parsing may convert through templates.
 */
export interface Candidate {
  readonly field: Field
  /** The stored value; an absent one counts as null. */
  readonly stored: Json
  /** What it breaks, should parsing refuse it. */
  readonly refusals: readonly Refusal[]
  /** A `data:` id in an inline field whose `@was` names a type that is not inline: outdated whatever parsing gives (DS-14.20). */
  readonly neuron: boolean
}

export interface Judgment {
  readonly state: State
  /** Every rule an invalid neuron breaks, and where (DS-18.3). */
  readonly broken: readonly Refusal[]
  /** What an unresolved neuron misses (DS-3.15). */
  readonly missing: readonly Missing[]
  /** The definition it extends directly, and its chain (DS-8.6). */
  readonly extends: string
  readonly chain: readonly string[]
  /** Its fields as they read, core-reserved ones included, with defaults (DS-8.16). Empty when unresolved. */
  readonly values: ReadonlyMap<string, ReadValue>
  /** The fields its values are read through: a data neuron's shape, or what a definition may hold. Empty when unresolved. */
  readonly fields: ReadonlyMap<string, Field>
  /** Values that may be outdated (DS-14.19), until a reading settles them; absent once settled. */
  readonly candidates?: readonly Candidate[]
}

/** Keys of a declaration that are not parameters or target conditions (DS-14.8). */
const DECLARATION_KEYS = new Set(['@extends', '@nullable', '@default', '@label', '@was'])
/**
 * Keys of the syntaxes core definitions read: the children of a custom UI (DS-23.3), the cases of `core:to-choice`
 * (DS-17.22), `core:condition` (DS-25.6) and `core:branches` (DS-23.23).
 */
const SYNTAX_KEYS = ['@inverse', '@children', '@fixed_children', '@if', '@then', '@has', '@equals', '@any', '@none', '@is', '@not', '@one_of', '@under', '@over', '@at_least', '@at_most', '@matches', '@starts_with', '@contains']

const isObject = (value: unknown): value is JsonObject => value !== null && typeof value === 'object' && !Array.isArray(value)

/**
 * Judges neurons against one snapshot of the copy (DS-3.9, DS-8.15, §9). Resolved and judged
 * definitions are kept for the snapshot's life only, so nothing stale is ever used (DS-9.3).
 */
export class Judge {
  readonly snapshot: Snapshot
  readonly primitives: Primitives
  private readonly resolvedDefinitions: Map<string, { resolved: Resolved; broken: readonly Refusal[]; declared: readonly string[] } | undefined>
  private readonly judgedDefinitions: Map<string, Judgment>
  private readonly knownCoreKeys: ReadonlySet<string>
  /** The rows of composed definitions being judged: data neurons that no write makes (DS-25.21). */
  private readonly rows = new WeakSet<object>()

  constructor(snapshot: Snapshot) {
    this.snapshot = snapshot
    this.primitives = new Primitives(snapshot)
    this.resolvedDefinitions = new Map()
    this.judgedDefinitions = new Map()
    this.knownCoreKeys = coreKeysOf(snapshot)
  }

  /** The resolved definition of a definition (DS-9.1), or undefined when its chain is missing or broken. */
  resolve(id: string): Resolved | undefined {
    return this.layer(id)?.resolved
  }

  /** Judges a stored neuron: its state, what it breaks or misses, and its values with their defaults. */
  judge(document: StoredNeuron, options: { readonly row?: boolean } = {}): Judgment {
    if (options.row === true) this.rows.add(document)
    const id = document._id
    const broken: Refusal[] = [...checkStoredNeuron(document)]
    const missing: Missing[] = []
    const extended = typeof document['@extends'] === 'string' ? document['@extends'] : 'core:neuron'
    const empty = (): Judgment => ({ state: 'unresolved', broken: [], missing, extends: extended, chain: [], values: new Map(), fields: new Map() })

    // the id says the role (DS-8.2); a dataset stores def: and data: neurons only (DS-8.4); a row's key is no id (DS-25.21)
    const row = this.rows.has(document)
    // a local neuron is a data neuron that one device keeps (DS-29.12)
    const form = row || isLocalId(id) ? 'data' : idForm(id)
    if (form === undefined && !isMalformed(id)) return { ...empty(), missing: [{ id, reason: 'core' }] }
    if (form === undefined) broken.push(refusal('not_valid', 'DS-11.1', ['_id'], { type: id.startsWith('def:') ? 'core:def-neuron-id' : 'core:data-neuron-id' }))
    if (form === 'core') broken.push(refusal('not_allowed', 'DS-8.4', ['_id'], { rule: 'DS-8.4' }))
    const definition = !row && (form === 'def' || form === 'core' || id.startsWith('def:'))

    // a core-reserved key at any depth that this library does not define (DS-3.9, DS-5.8)
    for (const key of coreKeysIn(document)) if (!this.knownCoreKeys.has(key)) missing.push({ id: key, reason: 'core' })

    const chain = chainOf(this.snapshot, extended)
    if (!chain.ok) {
      missing.push(...chain.missing)
      broken.push(...chain.broken)
    }
    if (missing.length > 0) return empty()
    const lineage = chain.ok ? chain.chain : []

    // a chain with an invalid definition makes the neuron invalid; a missing one, unresolved (DS-9.8, DS-9.9)
    for (const member of lineage) {
      if (member.startsWith('core:')) continue
      const judged = this.judgeDefinition(member)
      if (judged.state === 'unresolved') missing.push(...judged.missing)
      else if (judged.state === 'invalid') broken.push(refusal('not_valid', 'DS-9.8', ['@extends'], { definition: member }))
    }
    if (missing.length > 0) return empty()

    const values = new Map<string, ReadValue>()
    const candidates: Candidate[] = []
    let fields: ReadonlyMap<string, Field> = new Map()
    if (chain.ok) {
      fields = definition ? this.judgeDefinitionContent(document, lineage, broken, missing, values) : this.judgeData(document, lineage, broken, missing, values, candidates)
    }
    if (missing.length > 0) return { ...empty(), missing: dedupe(missing) }
    const judged: Judgment = { state: broken.length > 0 ? 'invalid' : 'valid', broken, missing: [], extends: extended, chain: lineage, values, fields }
    return candidates.length > 0 ? { ...judged, candidates } : judged
  }

  /** A definition judged as a neuron, kept for this snapshot (DS-9.8). */
  judgeDefinition(id: string): Judgment {
    const known = this.judgedDefinitions.get(id)
    if (known !== undefined) return known
    const stored = this.snapshot.storedForm(id)
    if (stored === undefined) {
      const reason = this.snapshot.missing(id) ?? 'absent'
      return { state: 'unresolved', broken: [], missing: [{ id, reason }], extends: '', chain: [], values: new Map(), fields: new Map() }
    }
    // mark it while judging, so a loop through relations or types cannot recurse forever
    this.judgedDefinitions.set(id, { state: 'valid', broken: [], missing: [], extends: '', chain: [], values: new Map(), fields: new Map() })
    const judged = this.judge(stored)
    this.judgedDefinitions.set(id, judged)
    return judged
  }

  private layer(id: string): { resolved: Resolved; broken: readonly Refusal[]; declared: readonly string[] } | undefined {
    if (this.resolvedDefinitions.has(id)) return this.resolvedDefinitions.get(id)
    this.resolvedDefinitions.set(id, undefined)
    const stored = this.snapshot.storedForm(id)
    let result: { resolved: Resolved; broken: readonly Refusal[]; declared: readonly string[] } | undefined
    if (stored !== undefined) {
      if (id === 'core:neuron') result = applyLayer(this.snapshot, undefined, stored, false)
      else {
        const chain = chainOf(this.snapshot, id)
        const parent = chain.ok ? this.layer(chain.chain[1] ?? 'core:neuron') : undefined
        if (parent !== undefined) result = applyLayer(this.snapshot, parent.resolved, stored, false)
        // a composed definition's rows have its parts as their fields, each a relation (DS-25.21)
        if (result !== undefined && chain.ok && chain.chain[1] === 'core:composed') {
          const parts = partsOf(this.snapshot, (wanted) => (wanted === id ? undefined : this.resolve(wanted)), stored['@parts'] ?? null)
          if ('parts' in parts) result = { ...result, resolved: { ...result.resolved, fields: new Map([...result.resolved.fields, ...partFields(id, parts.parts)]) } }
        }
      }
    }
    this.resolvedDefinitions.set(id, result)
    return result
  }

  /** The rules of a definition's own content: its keys, its declarations, and what kind it is (§8, §14, §15, §20). */
  private judgeDefinitionContent(
    document: StoredNeuron,
    chain: readonly string[],
    broken: Refusal[],
    missing: Missing[],
    values: Map<string, ReadValue>,
  ): ReadonlyMap<string, Field> {
    const base = this.layer('core:def')
    const neuron = this.layer('core:neuron')
    if (base === undefined || neuron === undefined) return new Map()
    // what a definition may hold: what core:neuron and core:def declare (DS-8.7, DS-8.8)
    const allowed = new Map<string, Field>([...neuron.resolved.fields, ...base.resolved.fields])
    const parent = this.layer(chain[0] ?? 'core:neuron')
    const primitive = chain.includes('core:primitive')
    const inline = chain.includes('core:inline')
    const ui = chain.includes('core:ui')
    const grid = ui && chain.includes('core:ui-grid')
    const threshold = chain.includes('core:area-threshold')
    const fn = chain.includes('core:function')
    const query = chain.includes('core:query')
    const composed = chain.includes('core:composed')
    if ((primitive || ui || threshold || fn || query || composed) && parent !== undefined) {
      // a custom primitive sets parameters of its chain and @default at its root (DS-14.6), a custom UI its attributes
      // (DS-23.3), a custom function the @ parameters of its chain (DS-24.3)
      for (const [name, field] of parent.resolved.fields) if (name.startsWith('@') && !allowed.has(name)) allowed.set(name, field)
      // the @from of a custom query is its source, never conversions (DS-25.1, DS-17.7)
      if (query) {
        const source = parent.resolved.fields.get('@from')
        if (source !== undefined) allowed.set('@from', source)
      }
    }

    for (const key of Object.keys(document)) {
      const owner = keyOwner(key)
      if (owner === 'storage') continue
      if (owner === 'author') {
        broken.push(refusal('not_allowed', 'DS-8.12', [key], { rule: 'DS-8.12' }))
        continue
      }
      if (allowed.has(key) || (primitive && key === '@default') || (ui && key === '@children') || (grid && key === '@fixed_children')) continue
      broken.push(refusal('not_allowed', ui && key === '@fixed_children' ? 'DS-23.3' : 'DS-8.7', [key], { rule: ui && key === '@fixed_children' ? 'DS-23.3' : 'DS-8.7' }))
    }
    for (const field of allowed.values()) {
      // attributes at the root of a custom UI are templates, paths or conversions, judged where they are evaluated (DS-23.9)
      if ((fn || query) && field.declaredBy !== 'core:neuron' && field.declaredBy !== 'core:def' && Object.hasOwn(document, field.name)) {
        // a custom function's parameters are valid for their declarations (DS-24.3, DS-17.4)
        const checked = this.primitives.check(document[field.name] as Json, field.declaration)
        if (!checked.ok) broken.push(...checked.refusals.map((one) => ({ ...one, at: [field.name, ...one.at] })))
        continue
      }
      if ((primitive || ui || threshold || fn || query || composed) && field.declaredBy !== 'core:neuron' && field.declaredBy !== 'core:def') continue
      this.readField(document, field, broken, missing, values)
    }
    if (composed && idForm(document._id) === 'def') this.checkComposed(document, chain, broken)
    if (fn && idForm(document._id) === 'def') this.checkFunction(document, chain, broken)

    if (primitive) {
      // a custom primitive declares no fields or functions (DS-14.6); its @from is checked with the others (DS-17.7)
      if (document['@fields'] !== undefined && document['@fields'] !== null) broken.push(refusal('not_allowed', 'DS-14.6', ['@fields'], { rule: 'DS-14.6' }))
      if (document['@functions'] !== undefined && document['@functions'] !== null) broken.push(refusal('not_allowed', 'DS-14.6', ['@functions'], { rule: 'DS-14.6' }))
      // its root settings, as a declaration of the primitive it extends: valid for their parameters (DS-17.4)
      const parameters = new Set([...(parent?.resolved.fields.keys() ?? [])].filter((name) => !neuron.resolved.fields.has(name) && !base.resolved.fields.has(name)))
      const settings: JsonObject = Object.fromEntries(Object.entries(document).filter(([key]) => parameters.has(key) || key === '@default'))
      const configured = this.primitives.configure({ ...settings, '@extends': chain[0] ?? 'core:primitive' })
      if (!configured.ok) this.sort(configured.refusals, broken, missing)
    }
    if (ui) {
      // a custom UI holds no @fields, @functions, @from, @indexed_by or @to (DS-23.3)
      for (const key of ['@fields', '@functions', '@from', '@to']) {
        if (document[key] !== undefined && document[key] !== null) broken.push(refusal('not_allowed', 'DS-23.3', [key], { rule: 'DS-23.3' }))
      }
      for (const key of ['@children', ...(grid ? ['@fixed_children'] : [])]) {
        if (document[key] !== undefined && !isObject(document[key])) broken.push(refusal('wrong_form', key === '@children' ? 'DS-23.3' : 'DS-23.47', [key], { type: 'object' }))
      }
    }
    if (threshold && idForm(document._id) === 'def') this.checkThreshold(document, chain, broken)
    // an inline definition is never @unique and indexes nothing (DS-20.8, DS-20.24)
    if (inline && document['@unique'] === true) broken.push(refusal('not_allowed', 'DS-20.8', ['@unique'], { rule: 'DS-20.8' }))
    if (inline && document['@indexed_by'] !== undefined && document['@indexed_by'] !== null) {
      broken.push(refusal('not_allowed', 'DS-20.24', ['@indexed_by'], { rule: 'DS-20.24' }))
    }
    // the neurons of list entries and log lists already have derived ids, so none is a singleton (DS-22.7)
    if (document['@unique'] === true && (chain.includes('core:list-entry') || chain.includes('core:log-list'))) {
      broken.push(refusal('not_allowed', 'DS-22.7', ['@unique'], { rule: 'DS-22.7' }))
    }
    // no definition extends a singleton definition (DS-2.3)
    for (const member of chain) {
      if (this.snapshot.storedForm(member)?.['@unique'] === true) broken.push(refusal('not_allowed', 'DS-2.3', ['@extends'], { rule: 'DS-2.3', singleton: member }))
    }

    // its own declarations, over its chain (DS-8.11, DS-14.8–14.13, DS-15.1–15.3)
    const own = parent === undefined ? undefined : applyLayer(this.snapshot, parent.resolved, document, false)
    if (own !== undefined) {
      broken.push(...own.broken)
      for (const name of own.declared) this.checkDeclaration(own.resolved.fields.get(name) as Field, broken, missing)
      // its conversions and neuron parsers, as written (DS-17.6–17.30); a query's @from is its source (DS-25.1)
      if (!query) broken.push(...fromProblems(this.conversionContext, document, chain, own.resolved.fields, missing))
      if (!composed) this.checkIndexed(document, own.resolved.fields, broken)
    }
    // a definer's @to holds output templates, read where its outputs stand (DS-26.2, DS-26.5)
    const definer = chain.includes('core:define')
    if (definer && idForm(document._id) === 'def') this.checkDefiner(document, chain, broken)
    else this.checkRepresentations(document, chain, broken, missing)
    return allowed
  }

  /** What the checks of conversions read (model/conversions.ts). */
  get conversionContext(): ConversionContext {
    return { snapshot: this.snapshot, resolve: (id) => this.resolve(id), primitives: this.primitives }
  }

  /** The rules of a data neuron: its shape, its keys and every value (DS-8.9–8.16, DS-14.11–14.15, DS-15.5). */
  private judgeData(document: StoredNeuron, chain: readonly string[], broken: Refusal[], missing: Missing[], values: Map<string, ReadValue>, candidates: Candidate[]): ReadonlyMap<string, Field> {
    const parent = this.layer(chain[0] ?? 'core:neuron')
    if (parent === undefined) return new Map()
    // no data neuron implements an inline definition (DS-8.13), nor extends a composed one but its rows (DS-25.25)
    if (chain.includes('core:inline')) broken.push(refusal('not_allowed', 'DS-8.13', ['@extends'], { rule: 'DS-8.13' }))
    if (chain.includes('core:composed') && !this.rows.has(document)) broken.push(refusal('not_allowed', 'DS-25.25', ['@extends'], { rule: 'DS-25.25' }))
    // only the singleton neuron extends a singleton definition, and only directly (DS-2.3)
    for (const member of chain.slice(1)) {
      if (this.snapshot.storedForm(member)?.['@unique'] === true) broken.push(refusal('not_allowed', 'DS-2.3', ['@extends'], { rule: 'DS-2.3', singleton: member }))
    }
    const own = applyLayer(this.snapshot, parent.resolved, document, true)
    broken.push(...own.broken)
    for (const name of own.declared) this.checkDeclaration(own.resolved.fields.get(name) as Field, broken, missing)
    const shape = own.resolved.fields

    for (const key of Object.keys(document)) {
      const owner = keyOwner(key)
      if (owner === 'storage' || shape.has(key)) continue
      // DS-8.12: every author key is a field of the shape; DS-8.7: a core key this neuron may not hold; DS-17.7: no @from
      const rule = owner === 'author' ? 'DS-8.12' : key === '@from' ? 'DS-17.7' : 'DS-8.7'
      broken.push(refusal('not_allowed', rule, [key], { rule }))
    }
    this.checkIndexed(document, shape, broken)
    for (const field of shape.values()) this.readField(document, field, broken, missing, values, candidates)
    this.checkNeuronParsers(chain, shape, values, candidates, broken)
    this.checkRepresentations(document, chain, broken, missing)
    if (chain.includes('core:list')) this.checkList(values, broken, missing)
    if (chain.includes('core:live-list')) this.checkLive(values, broken)
    if (chain.includes('core:list-entry')) this.checkEntry(document, broken)
    return shape
  }

  /**
   * DS-25.16: a live list's `@query` is a query; a table query's `@from` is its `@items_extend`, or a definition that
   * extends it, and is not composed.
   */
  private checkLive(values: ReadonlyMap<string, ReadValue>, broken: Refusal[]): void {
    const query = values.get('@query')?.value
    if (!isObject(query) || typeof query['@extends'] !== 'string') {
      broken.push(refusal('not_valid', 'DS-25.16', ['@query'], { reason: 'a query' }))
      return
    }
    const kind = chainOf(this.snapshot, query['@extends'])
    if (!kind.ok || !kind.chain.includes('core:query-table')) return
    const from = typeof query['@from'] === 'string' ? query['@from'] : this.snapshot.storedForm(query['@extends'])?.['@from']
    const itemsExtend = values.get('@items_extend')?.value
    if (typeof from !== 'string' || typeof itemsExtend !== 'string') return
    const fromChain = chainOf(this.snapshot, from)
    if (!fromChain.ok) return
    if (fromChain.chain.includes('core:composed')) broken.push(refusal('not_valid', 'DS-25.16', ['@query', '@from'], { reason: 'a composed definition' }))
    else if (!fromChain.chain.includes(itemsExtend)) broken.push(refusal('not_valid', 'DS-25.16', ['@items_extend'], { reason: 'the @from of its query, or a definition it extends', from }))
  }

  /**
   * DS-22.2: a list's `@items_extend` names a definition that is not inline, is not `core:def`, and does
   * not implement `core:list-entry`. One missing from the copy makes the list unresolved.
   */
  private checkList(values: ReadonlyMap<string, ReadValue>, broken: Refusal[], missing: Missing[]): void {
    const itemsExtend = values.get('@items_extend')?.value
    if (typeof itemsExtend !== 'string') return
    const chain = chainOf(this.snapshot, itemsExtend)
    if (!chain.ok) {
      if (chain.missing.length > 0) missing.push(...chain.missing)
      else broken.push(refusal('not_valid', 'DS-22.2', ['@items_extend'], { id: itemsExtend }))
      return
    }
    if (itemsExtend === 'core:def' || chain.chain.includes('core:inline') || chain.chain.includes('core:list-entry')) {
      broken.push(refusal('not_valid', 'DS-22.2', ['@items_extend'], { id: itemsExtend }))
    }
  }

  /** DS-22.4: a list entry has a `@parent`, and the id DS-11.5 derives from it and its `@item`. */
  private checkEntry(document: StoredNeuron, broken: Refusal[]): void {
    const parent = document['@parent']
    const item = document['@item']
    if (typeof parent !== 'string') {
      broken.push(refusal('required', 'DS-22.4', ['@parent'], { field: '@parent' }))
      return
    }
    if (typeof item === 'string' && document._id !== listEntryId(parent, item)) {
      broken.push(refusal('not_valid', 'DS-22.4', ['_id'], { expected: listEntryId(parent, item) }))
    }
  }

  /**
   * The entries of a neuron's own `@to` (DS-16.2): a member path, or a conversion whose kind is a
   * conversion kind, holds no `@returns`, and sets its parameters to valid values. In a primitive's `@to`
   * a path is an input path (DS-16.6).
   */
  /**
   * DS-25.19, DS-25.22, DS-25.25: a composed definition extends `core:composed` directly and nothing extends it; its
   * `@parts` hold; it declares no `@fields`; its `@to` holds only UI definitions and `core:string`; each path of its
   * `@indexed_by` starts with a part, and the rest reads that part as DS-20.26 says.
   */
  private checkComposed(document: StoredNeuron, chain: readonly string[], broken: Refusal[]): void {
    if (chain[0] !== 'core:composed') {
      broken.push(refusal('not_allowed', 'DS-25.25', ['@extends'], { rule: 'DS-25.25' }))
      return
    }
    if (document['@fields'] !== undefined && document['@fields'] !== null) broken.push(refusal('not_allowed', 'DS-25.19', ['@fields'], { rule: 'DS-25.19' }))
    const parts = partsOf(this.snapshot, (id) => this.resolve(id), document['@parts'] ?? null)
    if ('refusals' in parts) {
      broken.push(...parts.refusals)
      return
    }
    const to = document['@to']
    if (isObject(to)) {
      for (const key of Object.keys(to)) {
        const keyChain = chainOf(this.snapshot, key)
        if (key !== 'core:string' && !(keyChain.ok && keyChain.chain.includes('core:ui'))) broken.push(refusal('not_allowed', 'DS-25.19', ['@to', key], { rule: 'DS-25.19' }))
      }
    }
    const paths = document['@indexed_by']
    if (!Array.isArray(paths)) return
    for (const [index, path] of paths.entries()) {
      if (typeof path !== 'string') continue
      const parsed = parseMemberPath(path)
      const first = parsed.ok ? parsed.value[0] : undefined
      const part = parts.parts.find((one) => one.name === first?.name)
      if (part === undefined || first?.call !== undefined || (first?.indexes.length ?? 0) > 0) {
        broken.push(refusal('not_valid', 'DS-25.22', ['@indexed_by', index], { reason: 'a path that starts with a part' }))
        continue
      }
      const rest = path.slice((first?.name.length ?? 0) + 1)
      if (rest === '') continue
      const shape = this.resolve(part.definition)?.fields ?? new Map<string, Field>()
      if (indexedPathProblems([rest], shape).length > 0) broken.push(refusal('not_valid', 'DS-20.26', ['@indexed_by', index], { reason: 'a path that reads more than one neuron' }))
    }
  }

  /** DS-20.26: each path of `@indexed_by` reads one neuron: a relation only as its last segment, with no index. */
  private checkIndexed(document: StoredNeuron, shape: ReadonlyMap<string, Field>, broken: Refusal[]): void {
    const paths = document['@indexed_by']
    if (!Array.isArray(paths)) return
    for (const problem of indexedPathProblems(paths as Json[], shape)) broken.push(refusal('not_valid', 'DS-20.26', ['@indexed_by', problem.index], { reason: problem.reason }))
  }

  /**
   * DS-26.9: a custom definer that extends `core:define` directly holds `@to`; one that extends another declares new
   * parameters only when it holds a `@to` of its own, and its `@fields` holds overrides otherwise. None holds `@from`,
   * `@functions` or `@indexed_by`, or is `@unique`.
   */
  private checkDefiner(document: StoredNeuron, chain: readonly string[], broken: Refusal[]): void {
    const direct = chain[0] === 'core:define'
    const to = isObject(document['@to'])
    if (direct && !to) broken.push(refusal('required', 'DS-26.9', ['@to'], { field: '@to' }))
    const fields = document['@fields']
    if (!direct && !to && isObject(fields)) {
      for (const [name, declaration] of Object.entries(fields)) {
        if (!isObject(declaration) || Object.keys(declaration).some((key) => key !== '@default')) broken.push(refusal('not_allowed', 'DS-26.9', ['@fields', name], { rule: 'DS-26.9', reason: 'only overrides without a @to of its own' }))
      }
    }
    for (const key of ['@from', '@functions', '@indexed_by']) {
      if (document[key] !== undefined && document[key] !== null) broken.push(refusal('not_allowed', 'DS-26.9', [key], { rule: 'DS-26.9' }))
    }
    if (document['@unique'] === true) broken.push(refusal('not_allowed', 'DS-26.9', ['@unique'], { rule: 'DS-26.9' }))
  }

  /**
   * DS-24.3: a custom function that extends `core:function` or `core:async-function` directly holds `@steps`, and
   * declares inputs in `@fields`; one that extends another holds no `@steps`, and its `@fields` only overrides. None
   * holds `@from`, `@to`, `@functions` or `@indexed_by`, or is `@unique`.
   */
  private checkFunction(document: StoredNeuron, chain: readonly string[], broken: Refusal[]): void {
    const direct = chain[0] === 'core:function' || chain[0] === 'core:async-function'
    const steps = document['@steps'] !== undefined && document['@steps'] !== null
    if (direct && !steps) broken.push(refusal('required', 'DS-24.3', ['@steps'], { field: '@steps' }))
    if (!direct && steps) broken.push(refusal('not_allowed', 'DS-24.3', ['@steps'], { rule: 'DS-24.3' }))
    const fields = document['@fields']
    if (!direct && isObject(fields)) {
      for (const [name, declaration] of Object.entries(fields)) {
        if (!isObject(declaration) || Object.keys(declaration).some((key) => key !== '@default')) broken.push(refusal('not_allowed', 'DS-24.3', ['@fields', name], { rule: 'DS-24.3', reason: 'only overrides' }))
      }
    }
    for (const key of ['@from', '@to', '@functions', '@indexed_by']) {
      if (document[key] !== undefined && document[key] !== null) broken.push(refusal('not_allowed', 'DS-24.3', [key], { rule: 'DS-24.3' }))
    }
    if (document['@unique'] === true) broken.push(refusal('not_allowed', 'DS-24.3', ['@unique'], { rule: 'DS-24.3' }))
  }

  /**
   * DS-23.38: a custom threshold sets its bounds at its root, each a size or null, and the least bound of an axis
   * is below its greatest, as the chain resolves them.
   */
  private checkThreshold(document: StoredNeuron, chain: readonly string[], broken: Refusal[]): void {
    for (const bound of BOUNDS) {
      if (!Object.hasOwn(document, bound) || document[bound] === null) continue
      const checked = this.primitives.check(document[bound] as Json, { '@extends': 'core:size' })
      if (!checked.ok) {
        broken.push(...checked.refusals.map((one) => ({ ...one, at: [bound, ...one.at] })))
        return
      }
    }
    const resolved = { ...boundsOf(this.snapshot, chain[0] ?? 'core:area-threshold') }
    for (const bound of BOUNDS) if (Object.hasOwn(document, bound)) resolved[bound.slice(1) as keyof typeof resolved] = (document[bound] as number | null) ?? null
    for (const axis of ['width', 'height'] as const) {
      const min = resolved[`min_${axis}`]
      const max = resolved[`max_${axis}`]
      if (min !== null && max !== null && min >= max) broken.push(refusal('not_valid', 'DS-23.38', [`@min_${axis}`], { reason: 'its least bound is not below its greatest', min, max }))
    }
  }

  private checkRepresentations(document: StoredNeuron, chain: readonly string[], broken: Refusal[], missing: Missing[]): void {
    const entries = document['@to']
    if (!isObject(entries)) return
    const primitive = chain.includes('core:primitive') && idForm(document._id) === 'def'
    for (const [key, entry] of Object.entries(entries)) {
      const at = ['@to', key]
      if (key === 'core:null') {
        broken.push(refusal('not_allowed', 'DS-16.2', at, { rule: 'DS-16.2' }))
        continue
      }
      const keyChain = chainOf(this.snapshot, key)
      // a key is a primitive, a definition that is not inline, or a UI definition; nothing converts to a threshold or a definer (DS-16.2)
      if (keyChain.ok && keyChain.chain.includes('core:inline') && !keyChain.chain.includes('core:primitive') && !keyChain.chain.includes('core:ui') && !chain.includes('core:define')) {
        broken.push(refusal('not_allowed', 'DS-16.2', at, { rule: 'DS-16.2', reason: 'nothing converts to it' }))
        continue
      }
      if (keyChain.ok && keyChain.chain.includes('core:ui')) {
        // a UI entry: attributes and children, a path to a UI definition, or null (DS-23.5, DS-23.6)
        if (typeof entry === 'string' ? !(primitive ? parseInputPath(entry).ok : parseMemberPath(entry).ok) : entry !== null && !isObject(entry)) {
          broken.push(refusal('not_valid', 'DS-23.5', at, { reason: 'attributes and children, a path, or null' }))
        }
        continue
      }
      // a key whose definition is missing changes no state (DS-16.2)
      if (!keyChain.ok && keyChain.missing.length > 0 && keyChain.broken.length === 0) continue
      if (typeof entry === 'string') {
        if (!(primitive ? parseInputPath(entry).ok : parseMemberPath(entry).ok)) broken.push(refusal('not_valid', 'DS-16.2', at, { type: primitive ? 'input path' : 'core:member-path' }))
        continue
      }
      if (!isObject(entry) || typeof entry['@extends'] !== 'string') {
        broken.push(refusal('not_valid', 'DS-16.2', at, { reason: 'neither a path nor a conversion' }))
        continue
      }
      const kind = entry['@extends']
      const kindChain = chainOf(this.snapshot, kind)
      if (!kindChain.ok) {
        if (kindChain.missing.length > 0) missing.push(...kindChain.missing)
        else broken.push(refusal('not_valid', 'DS-16.2', [...at, '@extends'], { id: kind }))
        continue
      }
      // a definer value stands for a conversion: it defines one (DS-26.3); its output is read where it stands
      if (kindChain.chain.includes('core:define')) {
        const context = { snapshot: this.snapshot, resolve: (id: string) => this.resolve(id), primitives: this.primitives }
        if (typeof definedKey(context, kind, 'core:conversion') !== 'string') broken.push(refusal('not_valid', 'DS-26.3', at, { reason: 'it defines no conversion' }))
        else {
          const parameters = parameterValues(context, entry, at)
          if ('refusals' in parameters) broken.push(...parameters.refusals)
        }
        continue
      }
      if (!kindChain.chain.includes('core:conversion') || kind === 'core:parse-switch' || Object.hasOwn(entry, '@returns')) {
        broken.push(refusal('not_valid', 'DS-16.2', at, { reason: 'not a conversion that @to holds' }))
        continue
      }
      // its parameters: declared by the kind's chain, each valid for its declaration (DS-17.4, DS-17.11)
      broken.push(...conversionProblems(this.conversionContext, entry, at, true, missing))
    }
  }

  /** Reads one field: the stored value judged (DS-14.11, DS-12.7), or its default (DS-8.16), or required (DS-14.15). */
  private readField(document: StoredNeuron, field: Field, broken: Refusal[], missing: Missing[], values: Map<string, ReadValue>, candidates?: Candidate[]): void {
    const name = field.name
    const stored = Object.hasOwn(document, name) ? (document[name] as Json) : undefined
    const nullable = field.declaration['@nullable'] === true
    if (field.kind === 'invalid') return
    // a value that breaks its field is outdated when it is valid for a type in @was and parsing it is accepted (DS-14.19)
    const outdated = (refusals: readonly Refusal[]): boolean => {
      if (candidates === undefined) return false
      const candidate = this.candidate(field, stored === undefined ? null : stored, refusals)
      if (candidate === undefined) return false
      candidates.push(candidate)
      return true
    }
    if (field.kind === 'unknown') {
      // the type is missing: judged by the form of the value (DS-14.25)
      if (typeof stored === 'string' && idForm(stored) === 'data') values.set(name, { value: stored, from: 'stored' })
      else if ((stored === null || stored === undefined) && nullable) values.set(name, { value: null, from: stored === undefined ? 'default' : 'stored' })
      else if (stored === null && !Array.isArray(field.declaration['@was'])) broken.push(refusal('required', 'DS-14.25', [name], { field: name }))
      else missing.push({ id: field.type, reason: this.snapshot.missing(field.type) ?? 'absent' })
      return
    }
    if (field.kind === 'relation') {
      // a relation holds one data: id, or null where its declaration allows it (DS-12.7, DS-15.5, DS-15.6)
      if (stored === undefined || stored === null) {
        if (nullable) values.set(name, { value: null, from: stored === undefined ? 'default' : 'stored' })
        else {
          const refusals = [refusal('required', 'DS-15.5', [name], { field: name })]
          if (!outdated(refusals)) broken.push(...refusals)
        }
      } else if (typeof stored === 'string' && idForm(stored) === 'data') values.set(name, { value: stored, from: 'stored' })
      else {
        const refusals = [refusal('not_valid', 'DS-12.7', [name], { type: 'core:data-neuron-id' })]
        if (!outdated(refusals)) broken.push(...refusals)
      }
      return
    }
    const configured = this.primitives.configure(field.declaration)
    if (!configured.ok) {
      // the declaration is at fault, and its definition is judged for it; the value cannot be judged
      if (configured.refusals.some((one) => one.code === 'missing_definition')) this.sort(configured.refusals, broken, missing)
      return
    }
    if (stored === undefined) {
      if (configured.value.default !== undefined) values.set(name, { value: configured.value.default, from: 'default' })
      else {
        const refusals = [refusal('required', 'DS-14.15', [name], { field: name })]
        if (!outdated(refusals)) broken.push(...refusals)
      }
      return
    }
    // DS-14.20: a data: id in an inline field whose @was names a type that is not inline is outdated whatever the type accepts
    if (candidates !== undefined && typeof stored === 'string' && idForm(stored) === 'data' && this.wasNotInline(field)) {
      candidates.push({ field, stored, refusals: [], neuron: true })
      return
    }
    const checked = this.primitives.check(stored, field.declaration)
    if (checked.ok) values.set(name, { value: stored, from: 'stored' })
    else {
      // DS-18.4: the instance shows the stored value as it is, and reports what it breaks
      values.set(name, { value: stored, from: 'stored' })
      const refusals = checked.refusals.map((one) => ({ ...one, at: [name, ...one.at] }))
      if (!outdated(refusals)) broken.push(...refusals)
    }
  }

  /** Whether a field's `@was` names a type that is not inline (DS-14.20). */
  private wasNotInline(field: Field): boolean {
    const was = field.declaration['@was']
    if (!Array.isArray(was)) return false
    return was.some((type) => {
      if (typeof type !== 'string' || type === 'core:null') return false
      const chain = chainOf(this.snapshot, type)
      return chain.ok && !chain.chain.includes('core:inline')
    })
  }

  /**
   * DS-14.19, DS-14.20: a value that breaks its field is a candidate to be outdated when it is valid for a type in
   * the field's `@was`, configured by its chain alone: `null` for `core:null`, a well-formed `data:` id for a type
   * that is not inline. In an inline field, such an id is outdated whatever the new type accepts.
   */
  private candidate(field: Field, value: Json, refusals: readonly Refusal[]): Candidate | undefined {
    const was = field.declaration['@was']
    if (!Array.isArray(was)) return undefined
    for (const type of was) {
      if (typeof type !== 'string') continue
      if (type === 'core:null') {
        if (value === null) return { field, stored: value, refusals, neuron: false }
        continue
      }
      const chain = chainOf(this.snapshot, type)
      if (!chain.ok) continue
      if (!chain.chain.includes('core:inline')) {
        if (typeof value === 'string' && idForm(value) === 'data') return { field, stored: value, refusals, neuron: field.kind === 'inline' }
        continue
      }
      if (value !== null && this.primitives.check(value, type).ok) return { field, stored: value, refusals, neuron: false }
    }
    return undefined
  }

  /**
   * DS-17.28: a data neuron follows the neuron parsers of its chain when they leave every field value unchanged, as
   * read. A `core:parse-when` whose `@if` holds runs the fields of its `@then` with its parameters. Values a reading
   * has yet to settle are not judged by them here.
   */
  private checkNeuronParsers(chain: readonly string[], shape: ReadonlyMap<string, Field>, values: ReadonlyMap<string, ReadValue>, candidates: readonly Candidate[], broken: Refusal[]): void {
    const entries = this.resolve(chain[0] ?? 'core:neuron')?.neuronParsers ?? []
    const pending = new Set(candidates.map((one) => one.field.name))
    for (const [index, entry] of entries.entries()) {
      if (!isObject(entry) || entry['@extends'] !== 'core:parse-when' || !isObject(entry['@if']) || !isObject(entry['@then'])) continue
      const holds = Object.entries(entry['@if']).every(([name, wanted]) => !pending.has(name) && values.has(name) && canonicalJson(values.get(name)?.value ?? null) === canonicalJson(wanted as Json))
      if (!holds) continue
      for (const [name, parameters] of Object.entries(entry['@then'])) {
        const field = shape.get(name)
        const read = values.get(name)
        if (field?.kind !== 'inline' || !isObject(parameters) || read === undefined || read.value === null || pending.has(name)) continue
        const checked = this.primitives.check(read.value, { ...field.declaration, ...parameters })
        if (!checked.ok) broken.push(...checked.refusals.map((one) => ({ ...one, at: [name, ...one.at], values: { ...one.values, parser: 'core:parse-when', entry: index } })))
      }
    }
  }

  /** A declaration a layer adds or overrides (DS-14.8, DS-14.9, DS-14.13, DS-15.1–15.4, DS-17.4). */
  private checkDeclaration(field: Field, broken: Refusal[], missing: Missing[]): void {
    const at = ['@fields', field.name]
    const declaration = field.declaration
    // a definer value in @fields is always copied: one that is stored there makes the neuron invalid (DS-26.8)
    const typeChain = chainOf(this.snapshot, field.type)
    if (typeChain.ok && typeChain.chain.includes('core:define')) {
      broken.push(refusal('not_allowed', 'DS-26.8', [...at], { rule: 'DS-26.8' }))
      return
    }
    if (field.kind === 'invalid') {
      broken.push(refusal('not_valid', field.type === 'core:null' ? 'DS-19.26' : 'DS-14.2', [...at, '@extends'], { type: field.type }))
      return
    }
    if (declaration['@label'] !== undefined && typeof declaration['@label'] !== 'string') {
      broken.push(refusal('wrong_form', 'DS-16.20', [...at, '@label'], { type: 'core:string' }))
    }
    const was = declaration['@was']
    if (was !== undefined && (!Array.isArray(was) || was.some((entry) => typeof entry !== 'string' || (idForm(entry) !== 'core' && idForm(entry) !== 'def')))) {
      broken.push(refusal('wrong_form', 'DS-14.18', [...at, '@was'], { type: 'core:def-id' }))
    }
    if (field.kind === 'unknown') return
    if (field.kind === 'inline') {
      const configured = this.primitives.configure(declaration)
      if (!configured.ok) this.sort(configured.refusals.map((one) => ({ ...one, at: [...at, ...one.at] })), broken, missing)
      return
    }
    // a relation: no default (DS-15.1); any other key is a target condition (DS-15.2, DS-15.3)
    if (Object.hasOwn(declaration, '@default')) broken.push(refusal('not_allowed', 'DS-15.1', [...at, '@default'], { rule: 'DS-15.1' }))
    if (Object.hasOwn(declaration, '@nullable') && typeof declaration['@nullable'] !== 'boolean') {
      broken.push(refusal('wrong_form', 'DS-14.8', [...at, '@nullable'], { type: 'core:boolean' }))
    }
    const target = this.resolve(field.type)
    for (const [key, value] of Object.entries(declaration)) {
      if (DECLARATION_KEYS.has(key)) continue
      const condition = target?.fields.get(key)
      if (condition === undefined || !key.startsWith('@')) {
        broken.push(refusal('not_valid', 'DS-15.3', [...at, key], { reason: 'not_a_field_of_the_target' }))
        continue
      }
      const checked = condition.kind === 'inline' ? this.primitives.check(value, condition.declaration) : { ok: typeof value === 'string' && idForm(value) === 'data' }
      if (!checked.ok) broken.push(refusal('not_valid', 'DS-15.2', [...at, key], { reason: 'not_valid_for_the_field' }))
    }
  }

  /** Refusals about a missing definition make a neuron unresolved (DS-14.24); the others, invalid. */
  private sort(refusals: readonly Refusal[], broken: Refusal[], missing: Missing[]): void {
    for (const one of refusals) {
      if (one.code === 'missing_definition') {
        const id = String(one.values.id ?? '')
        missing.push({ id, reason: this.snapshot.missing(id) ?? 'absent' })
      } else broken.push(one)
    }
  }
}

/** Every key starting with `@` anywhere in a value. */
function coreKeysIn(value: Json): Set<string> {
  const keys = new Set<string>()
  const stack: Json[] = [value]
  while (stack.length > 0) {
    const current = stack.pop() as Json
    if (current === null || typeof current !== 'object') continue
    if (!Array.isArray(current)) for (const key of Object.keys(current)) if (key.startsWith('@') && !FORBIDDEN_KEYS.has(key)) keys.add(key)
    for (const child of Object.values(current)) stack.push(child as Json)
  }
  return keys
}

/** The core-reserved keys this library defines: those its definitions hold or declare, and those of declarations. */
function coreKeysOf(snapshot: Snapshot): ReadonlySet<string> {
  const keys = new Set<string>([...DECLARATION_KEYS, ...SYNTAX_KEYS, '@self'])
  for (const id of snapshot.library.ids()) for (const key of coreKeysIn(snapshot.library.storedForm(id) as Json)) keys.add(key)
  return keys
}

function dedupe(missing: readonly Missing[]): Missing[] {
  const seen = new Map<string, Missing>()
  for (const one of missing) if (!seen.has(one.id)) seen.set(one.id, one)
  return [...seen.values()]
}
