import type { StoredDocument } from '../dataset/Documents.js'
import type { Lookups } from '../dataset/Lookups.js'
import type { Json, JsonObject, StoredNeuron } from '../neurons/format.js'
import { idForm, isLocalId, parseRowKey, singletonId } from '../neurons/ids.js'
import { localDocument } from './localNeurons.js'
import { partsOf } from './composed.js'
import { refusal, type Refusal } from '../neurons/refusals.js'
import type { RepresentationCode } from '../parsing/code.js'
import { canonicalJson } from '../util/canonicalJson.js'
import { Judge, type Judgment, type ReadValue } from './judge.js'
import { conditionHolds } from './conditions.js'
import { Lists } from './lists.js'
import { Draft, Parser } from './parse.js'
import { bindQuery, definedAs, runQuery } from './queries.js'
import { isQueryValue, sourcePath } from '../library/code/ui.js'
import { library } from '../library/Library.js'
import type { LocalValues } from '../dataset/locals.js'
import { decimalOf, divideDecimal, formatDecimal, parseDecimal, sumDecimals } from '../util/decimal.js'
import { parseInputPath, parseMemberPath, parseTemplate, type Argument } from './paths.js'
import { chainOf, type Field } from './resolve.js'
import { Snapshot } from './Snapshot.js'

/** Reads one stored document of the copy, or undefined. */
export type ReadStored = (id: string) => Promise<StoredDocument | undefined>

/** A neuron of the copy, read through its definitions. */
export interface NeuronThing {
  readonly kind: 'neuron'
  readonly id: string
  readonly stored: StoredNeuron
  readonly judged: Judgment
}

/** A value of a field, with the declaration that types it (DS-18.2). */
export interface ValueThing {
  readonly kind: 'value'
  readonly value: Json
  readonly type: string
  readonly declaration: JsonObject
  /** The neuron and the inline field it was read from, as a whole: what an input on it edits (DS-23.19). */
  readonly origin?: { readonly neuron: string; readonly field: string }
}

/** What a path or a representation reaches: a neuron, a value, or nothing. */
export type Thing = NeuronThing | ValueThing

/**
 * The names `@each` gives the items of the elements around a value (DS-23.22), innermost first: a path
 * that starts with one starts at its item, before a member of the same name.
 */
export type Scope = ReadonlyMap<string, Thing | null>

/** What an entry or a conversion gives before it is parsed: a thing a path reached, or JSON. */
export type Raw = { readonly thing: Thing | null } | { readonly json: Json }

export type Evaluated = { readonly ok: true; readonly value: Thing | null } | { readonly ok: false; readonly refusals: readonly Refusal[] }

/** The step budget of evaluating a path or a representation (DS-16.9). */
export const EVALUATION_BUDGET = 1000
/** The longest result of a representation (DS-16.9). */
export const MAX_RESULT_CHARACTERS = 100_000

/** The budget and the stack of one evaluation: what it is converting, to stop a cycle (DS-13.7, DS-13.8). */
export class Budget {
  steps = 0
  readonly converting: string[] = []
  constructor(readonly limit: number = EVALUATION_BUDGET) {}
}

class OutOfBudget extends Error {}

const ok = (value: Thing | null): Evaluated => ({ ok: true, value })
const failed = (...refusals: Refusal[]): Evaluated => ({ ok: false, refusals })
const isObject = (value: unknown): value is JsonObject => value !== null && typeof value === 'object' && !Array.isArray(value)

/** The declaration `core:string` converts with: a whole text, in as many lines as it has (DS-16.13). */
const TEXT = { '@extends': 'core:string', '@multiline': true, '@max': MAX_RESULT_CHARACTERS } as const

/**
 * One reading of the copy (DS-9.3): neurons read through their definitions, the relations between them,
 * member paths, and representations (§16). Every evaluation has a budget, and stops at a cycle
 * (DS-13.7–13.9). Definitions and neurons are read once and kept for the reading's life.
 */
export class Reading {
  readonly snapshot: Snapshot
  readonly judge: Judge
  /** The lists of the copy, read through its system records; undefined where a reading has none. */
  readonly lists: Lists | undefined
  /** Parses inputs into the definitions of this reading (§19). */
  readonly parser: Parser
  private readonly read: ReadStored
  private readonly neurons: Map<string, Promise<NeuronThing | undefined>>
  /** The theoretical neuron each outdated relation reads, by neuron and field (DS-14.19). */
  private readonly outdatedThings = new Map<string, NeuronThing>()

  /** What the reading looks up without reading the whole copy: children, holders and the index. */
  /** Set while a step evaluates a capability's arguments: a secret's value stays a marker its node fills (CP-2.4). */
  secretsInArguments = false
  /** The device's local values, laid over the neurons it judges (dataset.md §29); none for the index (DS-29.2). */
  locals: LocalValues | undefined
  readonly lookups: Lookups | undefined

  private constructor(read: ReadStored, snapshot: Snapshot, lookups: Lookups | undefined) {
    this.lookups = lookups
    this.read = read
    this.snapshot = snapshot
    this.judge = new Judge(snapshot)
    this.neurons = new Map()
    this.lists = lookups === undefined ? undefined : new Lists(this, lookups)
    this.parser = new Parser(this)
  }

  /**
   * A reading of the copy: `documents` are read as if they were stored, and the definitions `gather` names are
   * gathered with theirs, such as those of a write that has no id yet.
   */
  static async start(read: ReadStored, documents: readonly StoredDocument[] = [], lookups?: Lookups, gather: readonly Json[] = [], locals?: LocalValues): Promise<Reading> {
    const snapshot = await Snapshot.gather(async (id) => (await read(id)) as unknown as Json | undefined, [...(documents as unknown as Json[]), ...gather])
    const reading = new Reading(read, snapshot, lookups)
    reading.locals = locals
    for (const document of documents) reading.neurons.set(document._id, reading.settledStored(document))
    return reading
  }

  /**
   * A document read as if it were stored, such as a theoretical neuron (DS-18.7), whose definitions the reading
   * already holds. It is judged as it is: what it holds was parsed to make it.
   */
  add(document: JsonObject): NeuronThing {
    const thing = this.thingOf(document as unknown as StoredDocument)
    this.neurons.set(thing.id, Promise.resolve(thing))
    return thing
  }

  /** A neuron of the copy, read through its definitions; undefined when it is not stored or deleted (DS-20.18). */
  async neuron(id: string): Promise<NeuronThing | undefined> {
    const thing = await this.load(id)
    return thing === undefined || isDeleted(thing.stored) ? undefined : thing
  }

  /**
   * The library's definitions, readable as neurons of this reading (DS-25.26): what a query from `core:def` gives besides
   * the dataset's own. Gives their ids.
   */
  includeCoreDefinitions(): string[] {
    const ids = library.ids()
    for (const id of ids) {
      if (this.neurons.has(id)) continue
      const thing = this.coreDefinition(id)
      if (thing !== undefined) this.neurons.set(id, Promise.resolve(thing))
    }
    return ids
  }

  /** A definition of the library, valid by what it is: a dataset may not store it (DS-8.4), but it is there. */
  private coreDefinition(id: string): NeuronThing | undefined {
    const stored = library.storedForm(id)
    if (stored === undefined) return undefined
    const thing = this.thingOf(stored as unknown as StoredDocument)
    return { ...thing, judged: { ...thing.judged, state: 'valid', broken: [], missing: [] } }
  }

  /** A stored neuron, deleted or not; undefined when it is not stored. */
  async stored(id: string): Promise<StoredNeuron | undefined> {
    return (await this.load(id))?.stored
  }

  /**
   * DS-29.14: the workspace the reading is in, whose local values it reads for every neuron but the app and the local
   * neurons; with none, those kept outside any workspace.
   */
  workspace: string | undefined

  /** Called with each local neuron the reading reads, so that a part that read one is asked for again when it changes (DS-29.5). */
  readsLocal: ((id: string) => void) | undefined

  /** Called with each id the reading is asked for, read before or not: how the index tells what a path reads (DS-20.29). */
  watcher: ((id: string) => void) | undefined

  private async load(id: string): Promise<NeuronThing | undefined> {
    this.watcher?.(id)
    let known = this.neurons.get(id)
    if (known === undefined && parseRowKey(id) !== undefined) {
      known = this.row(id)
      this.neurons.set(id, known)
    }
    if (known === undefined && isLocalId(id)) {
      known = this.local(id)
      this.neurons.set(id, known)
    }
    if (known === undefined) {
      known = (async () => {
        const document = await this.read(id)
        // a definition of the library reads as the library has it, read first or by a query from core:def (DS-25.26)
        if (document === undefined) return this.coreDefinition(id)
        await this.snapshot.include(async (wanted) => (await this.read(wanted)) as unknown as Json | undefined, [document as unknown as Json])
        return this.settledStored(document)
      })()
      this.neurons.set(id, known)
    }
    // its local values are read each time, within the workspace the reading is in now (DS-29.14)
    const thing = await known
    return thing === undefined ? undefined : this.localized(thing)
  }

  /**
   * A local neuron (DS-29.12): its document as this device keeps it, read through its definitions as any neuron. A
   * router whose page is no longer there, or that shows nothing, shows the app's home, with no breadcrumb unless it
   * shows a query (DS-29.10, DS-23.32).
   */
  private async local(id: string): Promise<NeuronThing | undefined> {
    this.readsLocal?.(id)
    const document = localDocument(this.locals, id)
    if (document === undefined) return undefined
    await this.snapshot.include(async (wanted) => (await this.read(wanted)) as unknown as Json | undefined, [document as unknown as Json])
    const thing = await this.settledStored(document)
    if (!thing.judged.fields.has('core:breadcrumb') || !thing.judged.fields.has('core:data-neuron-id')) return thing
    const page = thing.judged.values.get('core:data-neuron-id')?.value
    if (typeof page === 'string' && (await this.neuron(page)) !== undefined) return thing
    const home = (await this.neuron(singletonId('core:app')))?.judged.values.get('core:neuron')?.value ?? null
    const values = new Map(thing.judged.values)
    values.set('core:data-neuron-id', { value: home, from: 'default' })
    // one that shows a query keeps the way it went there (DS-23.32)
    const query = thing.judged.values.get('@query')?.value
    if (query === null || query === undefined) values.set('core:breadcrumb', { value: [], from: 'default' })
    return { ...thing, judged: { ...thing.judged, values } }
  }

  /**
   * A row of a composed definition (DS-25.21), read as a data neuron of it whose only fields are its parts. Undefined
   * when a part is missing, deleted, invalid or unresolved, or the definition's parts do not hold.
   */
  private async row(key: string): Promise<NeuronThing | undefined> {
    const parsed = parseRowKey(key) as NonNullable<ReturnType<typeof parseRowKey>>
    const definition = await this.stored(parsed.composed)
    if (definition === undefined) return undefined
    const parts = partsOf(this.snapshot, (id) => this.judge.resolve(id), definition['@parts'] ?? null)
    if (!('parts' in parts) || parts.parts.length !== parsed.parts.length) return undefined
    const document: Record<string, Json> = { _id: key, _rev: '', '@extends': parsed.composed }
    for (const [index, part] of parts.parts.entries()) {
      const id = parsed.parts[index] as string
      const thing = await this.neuron(id)
      if (thing === undefined || thing.judged.state !== 'valid') return undefined
      if (index === 0) document['@created_at'] = (thing.stored['@created_at'] as Json | undefined) ?? null
      document[part.name] = id
    }
    const stored = document as unknown as StoredNeuron
    return { kind: 'neuron', id: key, stored, judged: this.judge.judge(stored, { row: true }) }
  }

  /** A stored neuron, deleted or not, as a thing, judged without settling what may be outdated: see `settled`. */
  thingOf(document: StoredDocument): NeuronThing {
    const stored = document as unknown as StoredNeuron
    return { kind: 'neuron', id: document._id, stored, judged: this.judge.judge(stored) }
  }

  /**
   * A stored neuron, deleted or not, as a thing, its outdated values settled (DS-14.19–14.21, DS-14.24): each value
   * that breaks its field but is valid for a type in its `@was` reads as what parsing it into the field gives. A
   * refused one breaks the field, and one refused for a missing definition makes the neuron unresolved.
   */
  async settled(document: StoredDocument): Promise<NeuronThing> {
    return this.localized(await this.settledStored(document))
  }

  /**
   * DS-29.2, DS-29.4: a local field reads its local value, parsed into the field, or its default; one stored in the
   * neuron is refused. The state never depends on a local value: one that does not parse reads as the default.
   */
  private async localized(thing: NeuronThing): Promise<NeuronThing> {
    const local = [...thing.judged.fields.values()].filter((field) => field.kind === 'inline' && field.declaration['@local'] === true)
    if (local.length === 0) return thing
    const values = new Map(thing.judged.values)
    const broken = [...thing.judged.broken]
    // DS-29.14: the app's own are the device's, as one app has them; any other neuron's are its workspace's
    const scope = thing.id === singletonId('core:app') ? undefined : this.workspace
    for (const field of local) {
      if (Object.hasOwn(thing.stored, field.name)) broken.push(refusal('not_allowed', 'DS-29.2', [field.name], { field: field.name, reason: 'a local value is never stored' }))
      const kept = this.locals?.get(thing.id, field.name, scope)
      if (kept === undefined) {
        // DS-29.9: a local default of exactly one ${field} reads that stored field of the same neuron
        const from = soleField(field.declaration['@default'])
        if (from !== undefined && from !== field.name && !local.some((one) => one.name === from)) values.set(field.name, { value: values.get(from)?.value ?? null, from: 'default' })
        continue
      }
      const parsed = await this.parser.field(kept, field)
      if (parsed.ok && !(parsed.value instanceof Draft)) values.set(field.name, { value: parsed.value, from: 'local' })
    }
    const judged = { ...thing.judged, values, broken, ...(broken.length > thing.judged.broken.length && thing.judged.state === 'valid' ? { state: 'invalid' as const } : {}) }
    return { ...thing, judged }
  }

  async settledStored(document: StoredDocument): Promise<NeuronThing> {
    const thing = this.thingOf(document)
    const candidates = thing.judged.candidates
    if (candidates === undefined) return thing
    const values = new Map(thing.judged.values)
    const broken = [...thing.judged.broken]
    const missing = [...thing.judged.missing]
    for (const candidate of candidates) {
      const name = candidate.field.name
      if (candidate.neuron) {
        // DS-14.20: its input is the instance of the neuron it names; the state never depends on it
        const named = await this.neuron(candidate.stored as string)
        const parsed = named === undefined || named.judged.state !== 'valid' ? undefined : await this.parser.field(named, candidate.field)
        const read: ReadValue =
          parsed?.ok === true && !(parsed.value instanceof Draft)
            ? { value: parsed.value, from: 'outdated', stored: candidate.stored, readsNeuron: true }
            : { value: null, from: 'outdated', stored: candidate.stored, dangling: true, readsNeuron: true }
        values.set(name, read)
        continue
      }
      const parsed = await this.parser.field(candidate.stored, candidate.field)
      if (parsed.ok) {
        const value = parsed.value
        values.set(name, value instanceof Draft ? { value: value.ownForm(), from: 'outdated', stored: candidate.stored, throughNull: parsed.throughNull, draft: value } : { value, from: 'outdated', stored: candidate.stored, throughNull: parsed.throughNull })
        continue
      }
      // a value refused for a missing definition makes its neuron unresolved (DS-14.24)
      const absent = parsed.refusals.filter((one) => one.code === 'missing_definition')
      if (absent.length > 0) missing.push(...absent.map((one) => ({ id: String(one.values.id ?? ''), reason: this.snapshot.missing(String(one.values.id ?? '')) ?? ('absent' as const) })))
      else broken.push(...candidate.refusals)
    }
    const { candidates: _settled, ...rest } = thing.judged
    const judged: Judgment =
      missing.length > 0 ? { ...rest, state: 'unresolved', broken: [], missing, values: new Map(), fields: new Map() } : { ...rest, state: broken.length > 0 ? 'invalid' : 'valid', broken, values }
    return { ...thing, judged }
  }

  /** The theoretical neuron an outdated relation reads (DS-14.19), the same one for the reading's life. */
  private outdatedTarget(holder: string, field: string, draft: Draft): NeuronThing {
    const marker = `${holder} ${field}`
    const known = this.outdatedThings.get(marker)
    if (known !== undefined) return known
    const made = this.parser.materialize(draft)
    this.outdatedThings.set(marker, made)
    return made
  }

  /** Evaluates a member path from a neuron (DS-16.17). */
  async path(start: Thing, path: string, budget: Budget = new Budget()): Promise<Evaluated> {
    return this.guarded(budget, async () => this.memberPath(start, path, budget))
  }

  /**
   * Evaluates a path where it starts (DS-23.14): a member path from a neuron, an input path on a value
   * (DS-16.6), with the names of a scope first (DS-23.22). Running out of budget throws, for the caller
   * that holds the budget to report.
   */
  async reach(start: Thing, path: string, budget: Budget, scope?: Scope): Promise<Evaluated> {
    return start.kind === 'neuron' ? this.memberPath(start, path, budget, scope) : this.inputPath(start, path, budget, scope)
  }

  /** Whether a definition is a UI definition: one that implements `core:ui` (DS-23.1). */
  isUi(id: string): boolean {
    const chain = chainOf(this.snapshot, id)
    return chain.ok && chain.chain.includes('core:ui')
  }

  /** Whether an error is the end of a budget, which the one holding it reports (DS-13.8). */
  static outOfBudget(error: unknown): boolean {
    return error instanceof OutOfBudget
  }

  /** Counts one step against a budget (DS-13.8), and throws past its limit. */
  count(budget: Budget): void {
    this.step(budget)
  }

  /** Converts a neuron or a value to a definition (DS-16.13): the representation under that key of `@to`. */
  async represent(thing: Thing, key: string, budget: Budget = new Budget()): Promise<Evaluated> {
    return this.guarded(budget, async () => this.convert(thing, key, budget))
  }

  /** The text of a thing (DS-16.10): its `core:string`, or null for nothing. */
  /**
   * DS-29.10: what a person calls a neuron: its `@name`, else the name of its kind (DS-16.11), else its text. A `@name`
   * that is empty is no name on purpose (DS-28.1): it is called nothing, and shows by its icon.
   */
  async label(thing: NeuronThing, budget: Budget = new Budget()): Promise<string> {
    const name = thing.judged.values.get('@name')?.value
    if (typeof name === 'string') return name
    // DS-28.1: a widget with no name reads "Unnamed", whatever its kind
    const extendsId = thing.stored['@extends']
    const chain = typeof extendsId === 'string' && thing.id.startsWith('data:') ? chainOf(this.snapshot, extendsId) : undefined
    if (chain?.ok === true && chain.chain.includes('core:widget')) return 'Unnamed'
    const kind = await this.represent(thing, 'core:def-name', budget)
    if (kind.ok && kind.value?.kind === 'value' && typeof kind.value.value === 'string' && kind.value.value !== '') return kind.value.value
    const text = await this.text(thing, budget)
    return text.ok && text.value !== null ? text.value : thing.id
  }

  async text(thing: Thing | null, budget: Budget = new Budget()): Promise<{ ok: true; value: string | null } | { ok: false; refusals: readonly Refusal[] }> {
    if (thing === null) return { ok: true, value: null }
    const converted = await this.represent(thing, 'core:string', budget)
    if (!converted.ok) return converted
    const value = converted.value
    return { ok: true, value: value === null ? null : value.kind === 'value' ? (value.value as string) : value.id }
  }

  /**
   * The relations of a neuron that dangle (DS-12.9): their target is missing from the copy or deleted, no
   * longer implements the declared definition, or no longer meets its target conditions.
   */
  async dangling(thing: NeuronThing): Promise<string[]> {
    const names: string[] = []
    for (const field of thing.judged.fields.values()) {
      const value = thing.judged.values.get(field.name)?.value
      if (typeof value !== 'string' || idForm(value) !== 'data') continue
      if (field.kind !== 'relation' && field.kind !== 'unknown') continue
      if ((await this.target(field, value)) === undefined) names.push(field.name)
    }
    return names
  }

  /** The neuron a relation reaches, or undefined when it dangles (DS-12.9). */
  async target(field: Field, id: string): Promise<NeuronThing | undefined> {
    const target = await this.neuron(id)
    // a field whose type is missing holds an id as a dangling relation (DS-14.25)
    if (target === undefined || target.judged.state === 'unresolved' || field.kind === 'unknown') return undefined
    if (field.type !== 'core:neuron' && !target.judged.chain.includes(field.type)) return undefined
    for (const [condition, wanted] of Object.entries(field.declaration)) {
      if (['@extends', '@nullable', '@default', '@label', '@was'].includes(condition)) continue
      if (canonicalJson(target.judged.values.get(condition)?.value ?? null) !== canonicalJson(wanted as Json)) return undefined
    }
    return target
  }

  private async guarded(budget: Budget, run: () => Promise<Evaluated>): Promise<Evaluated> {
    try {
      return await run()
    } catch (error) {
      if (error instanceof OutOfBudget) return failed(refusal('too_many_steps', 'DS-16.9', [], { limit: budget.limit }))
      throw error
    }
  }

  private step(budget: Budget): void {
    budget.steps += 1
    if (budget.steps > budget.limit) throw new OutOfBudget()
  }

  private async memberPath(start: Thing, path: string, budget: Budget, scope?: Scope): Promise<Evaluated> {
    const parsed = parseMemberPath(path)
    if (!parsed.ok) return failed(refusal('not_valid', 'DS-16.16', [], { type: 'core:member-path', path, reason: parsed.reason }))
    let current: Thing = start
    for (const [position, segment] of parsed.value.entries()) {
      this.step(budget)
      if (position === 0 && (segment.kind === 'name' || segment.kind === 'core-name') && segment.call === undefined && scope?.has(segment.name) === true) {
        // a name that @each gives comes before a member of the same name (DS-23.22)
        const item = scope.get(segment.name) ?? null
        if (item === null) return ok(null)
        current = item
      } else if (segment.call !== undefined) {
        // a call computes: on an id it converts, on a name it is a function, which only a step runs (DS-16.17, DS-16.18)
        const isFunction = segment.kind === 'id' ? this.isFunctionDefinition(segment.name) : current.kind === 'neuron' && this.judge.resolve(current.judged.extends)?.functions.has(segment.name) === true
        if (isFunction) return failed(refusal('not_valid', 'DS-16.18', [], { path, key: segment.name, reason: 'a function runs in a step' }))
        if (segment.kind !== 'id') return failed(refusal('not_valid', 'DS-16.17', [], { path, key: segment.name, reason: 'a field is read without ()' }))
        const args = await this.args(start, segment.call, budget, scope)
        if (!args.ok) return args
        const converted = await this.convert(current, segment.name, budget, args.value)
        if (!converted.ok || converted.value === null) return converted
        current = converted.value
      } else {
        // after a value, the next segment is a call (DS-16.17)
        if (current.kind !== 'neuron') return failed(refusal('not_valid', 'DS-16.17', [], { path, segment: segment.name, reason: 'a value has no members: convert it with ()' }))
        // `T[n]` reads the field `T[]` when a T takes no number index (DS-16.17)
        const name = segment.kind === 'id' && typeof segment.indexes[0] === 'number' && !this.takesNumberIndex(segment.name) ? `${segment.name}[]` : segment.name
        const field = current.judged.fields.get(name)
        if (field === undefined) {
          const isFunction = this.judge.resolve(current.judged.extends)?.functions.has(name) === true
          return failed(refusal(isFunction ? 'not_valid' : 'unknown_key', isFunction ? 'DS-16.18' : 'DS-16.17', [], { path, key: name }))
        }
        const read = current.judged.values.get(name)
        const value = read?.value ?? null
        if (field.kind === 'relation' && read?.draft instanceof Draft) {
          // an outdated relation reads as the theoretical neuron of its draft (DS-14.19)
          current = this.outdatedTarget(current.id, name, read.draft)
        } else if (field.kind === 'relation' || (field.kind === 'unknown' && typeof value === 'string' && idForm(value) === 'data')) {
          // an empty or dangling relation ends the path with null (DS-16.17)
          if (typeof value !== 'string') return ok(null)
          const target = await this.target(field, value)
          if (target === undefined) return ok(null)
          current = target
        } else if (field.kind === 'inline') {
          // DS-16.22: a path that goes on past a data neuron id follows it to the neuron it names, as a relation does
          const chain = chainOf(this.snapshot, field.type)
          if (position < parsed.value.length - 1 && segment.indexes.length === 0 && chain.ok && (chain.chain.includes('core:data-neuron-id') || chain.chain.includes('core:local-neuron-id'))) {
            if (typeof value !== 'string') return ok(null)
            const named = await this.neuron(value)
            if (named === undefined) return ok(null)
            current = named
          } else current = { kind: 'value', value, type: field.type, declaration: field.declaration, origin: { neuron: current.id, field: name } }
        } else return failed(refusal('missing_definition', 'DS-14.25', [], { id: field.type }))
      }
      for (const index of segment.indexes) {
        this.step(budget)
        const indexed = await this.index(current, index, path)
        if (!indexed.ok || indexed.value === null) return indexed
        current = indexed.value
      }
    }
    return ok(current)
  }

  /** The values of a call's arguments: literals as they are, paths from where the path holding them starts (DS-16.16). */
  async args(start: Thing, call: readonly Argument[], budget: Budget, scope?: Scope): Promise<{ ok: true; value: ReadonlyMap<string, Json> } | { ok: false; refusals: readonly Refusal[] }> {
    const values = new Map<string, Json>()
    for (const one of call) {
      this.step(budget)
      if (one.value.kind === 'literal') {
        values.set(one.name, one.value.value)
        continue
      }
      const reached = await this.reach(start, one.value.path, budget, scope)
      if (!reached.ok) return reached
      const thing = reached.value
      values.set(one.name, thing === null ? null : thing.kind === 'neuron' ? thing.id : thing.value)
    }
    return { ok: true, value: values }
  }

  /**
   * Whether a value of a definition can take a number index (DS-16.17): a list neuron, an inline list, or a
   * value of `core:primitive` itself, which can be any JSON. One whose chain is broken is read as it is written.
   */
  private takesNumberIndex(id: string): boolean {
    const chain = chainOf(this.snapshot, id)
    if (!chain.ok) return true
    if (chain.chain.includes('core:list') || chain.chain.includes('core:inline-list')) return true
    return chain.chain.find((one) => idForm(one) === 'core') === 'core:primitive'
  }

  /** Whether an id is that of a function definition, which implements `core:function` (DS-24.1). */
  private isFunctionDefinition(id: string): boolean {
    const chain = chainOf(this.snapshot, id)
    return chain.ok && chain.chain.includes('core:function')
  }

  /**
   * An index takes one item out of a list neuron, and moves to it (DS-22.14), or out of an inline list, or
   * one key's value out of an inline dictionary (DS-16.17).
   */
  private async index(current: Thing, index: number | string, path: string): Promise<Evaluated> {
    if (current.kind === 'neuron') {
      if (typeof index !== 'number' || !Lists.isList(current) || this.lists === undefined) return failed(refusal('not_valid', 'DS-16.17', [], { path, index, reason: 'nothing to index' }))
      const item = await this.lists.itemAt(current, index)
      return ok(item === null ? null : ((await this.neuron(item.id)) ?? null))
    }
    const configured = this.judge.primitives.configure(current.declaration)
    const args = configured.ok ? configured.value.args : new Map<string, Json>()
    if (Array.isArray(current.value) && typeof index === 'number') {
      const items = current.value as readonly Json[]
      const item = items[index < 0 ? items.length + index : index]
      if (item === undefined) return ok(null)
      const type = typeof args.get('@items_extend') === 'string' ? (args.get('@items_extend') as string) : 'core:primitive'
      return ok({ kind: 'value', value: item, type, declaration: { '@extends': type } })
    }
    if (isObject(current.value) && typeof index === 'string') {
      if (!Object.hasOwn(current.value, index)) return ok(null)
      const type = typeof args.get('@values_extend') === 'string' ? (args.get('@values_extend') as string) : 'core:primitive'
      return ok({ kind: 'value', value: current.value[index] as Json, type, declaration: { '@extends': type } })
    }
    return failed(refusal('not_valid', 'DS-16.17', [], { path, index, reason: 'nothing to index' }))
  }

  /** DS-16.13: the entry under the key, its own or inherited; its result is parsed into the key's definition. */
  private async convert(thing: Thing, key: string, budget: Budget, args: ReadonlyMap<string, Json> = new Map()): Promise<Evaluated> {
    this.step(budget)
    // a UI key gives an element, which §23 works out (DS-16.14)
    if (this.isUi(key)) return failed(refusal('not_valid', 'DS-16.14', [], { key, reason: 'a UI key gives an element' }))
    // a conversion that declares no inputs takes no arguments (DS-16.17)
    const [given] = args.keys()
    if (given !== undefined) return failed(refusal('unknown_key', 'DS-16.17', [], { key, input: given, reason: 'takes no such input' }))
    return this.entry(thing, key, budget, async (raw) => this.into(raw, key, budget))
  }

  /**
   * What the entry under a key gives (DS-16.13), before it becomes the result: what parsing an input neuron through the
   * `@to` of DS-19.6 reads, configured by the declaration it is parsed into.
   */
  async raw(thing: Thing, key: string, budget: Budget): Promise<Raw | { readonly refusals: readonly Refusal[] }> {
    const evaluated = await this.entry(thing, key, budget, async (raw) => ({ ok: true, value: null, raw }) as Evaluated & { raw: Raw })
    if (!evaluated.ok) return { refusals: evaluated.refusals }
    return (evaluated as unknown as { raw: Raw }).raw
  }

  /** Evaluates the entry under a key on a thing, and hands what it gives on, within the marker that stops a cycle (DS-13.7). */
  private async entry(thing: Thing, key: string, budget: Budget, then: (raw: Raw) => Promise<Evaluated>): Promise<Evaluated> {
    const marker = `${thing.kind === 'neuron' ? thing.id : `${thing.type} ${canonicalJson(thing.value)}`} → ${key}`
    // a representation that reaches itself again stops with an error (DS-13.7)
    if (budget.converting.includes(marker)) return failed(refusal('not_valid', 'DS-13.7', [], { reason: 'cycle', key }))
    budget.converting.push(marker)
    try {
      const entry = this.entryOf(thing, key)
      if (entry === undefined) return failed(refusal('not_valid', 'DS-16.15', [], { key, reason: 'no such key' }))
      let raw: Raw
      // in a primitive's @to, @ is the value as the definition below the one holding the entry reads it,
      // so an entry that gives the text of its own input does not reach itself
      const input: Thing = thing.kind === 'value' ? this.below(thing, entry.owner) : thing
      if (entry.kind === 'code' && entry.owner === 'core:list' && key === 'core:count' && thing.kind === 'neuron') {
        // a list counts its items from the records, reading no more than it must (DS-22.15)
        if (this.lists === undefined) return failed(refusal('not_valid', 'DS-22.15', [], { key, reason: 'no records to count from' }))
        raw = { json: await this.lists.count(thing) }
      } else if (entry.kind === 'code' && entry.owner === 'core:composed' && key === 'core:string') {
        // a row's text is the texts of its parts, joined: the template the code gives, evaluated on the row (DS-25.21)
        const expression = entry.code.give({ kind: thing.kind, value: thing.kind === 'neuron' ? (thing.stored as unknown as Json) : thing.value, definition: (id) => this.snapshot.storedForm(id) })
        const rendered = await this.template(input, String(expression), budget)
        if (!rendered.ok) return rendered
        raw = { json: rendered.value }
      } else if (entry.kind === 'code' && entry.owner === 'core:secret' && key === 'core:secret-value') {
        // CP-5.2: only in a capability's arguments, which the node that performs it fills (CP-2.4)
        if (!this.secretsInArguments) return failed(refusal('not_permitted', 'CP-5.2', [], { key, reason: 'a secret value is given only to a capability that puts it in' }))
        raw = { json: entry.code.give({ kind: thing.kind, value: thing.kind === 'neuron' ? (thing.stored as unknown as Json) : thing.value, definition: (id) => this.snapshot.storedForm(id) }) }
      } else if (entry.kind === 'code') {
        raw = { json: entry.code.give({ kind: thing.kind, value: thing.kind === 'neuron' ? (thing.stored as unknown as Json) : thing.value, definition: (id) => this.snapshot.storedForm(id) }) }
      } else if (typeof entry.value === 'string') {
        const reached = input.kind === 'neuron' ? await this.memberPath(input, entry.value, budget) : await this.inputPath(input, entry.value, budget)
        if (!reached.ok) return reached
        raw = { thing: reached.value }
      } else if (isObject(entry.value)) {
        const converted = await this.conversion(input, entry.value, budget, undefined, key)
        if ('refusals' in converted) return failed(...converted.refusals.map((one) => ({ ...one, values: { ...one.values, key } })))
        raw = converted
      } else return failed(refusal('not_valid', 'DS-16.2', [], { key, reason: 'neither a path nor a conversion' }))
      return await then(raw)
    } finally {
      budget.converting.pop()
    }
  }

  /**
   * Evaluates a conversion in object form (DS-17.11) on an input, with the names of a scope (DS-23.22):
   * `core:to-string-template` and `core:to-choice`.
   */
  async conversion(input: Thing, given: JsonObject, budget: Budget, scope?: Scope, key?: string): Promise<Raw | { readonly refusals: readonly Refusal[] }> {
    // a definer value means its output, a conversion (DS-26.3)
    const defined = await definedAs(this, given, 'core:conversion')
    if ('refusals' in defined) return { refusals: defined.refusals }
    if (!isObject(defined.value)) return { refusals: [refusal('not_valid', 'DS-26.5', [], { reason: 'an output that is no conversion' })] }
    const entry = defined.value
    const kind = entry['@extends']
    if (kind === 'core:to-string-template' && typeof entry['@expression'] === 'string') {
      const rendered = await this.template(input, entry['@expression'], budget, scope)
      return rendered.ok ? { json: rendered.value } : { refusals: rendered.refusals }
    }
    if (kind === 'core:to-choice') return this.choice(input, entry, budget, scope)
    if (kind === 'core:to-total') return this.total(input, entry, budget, scope)
    if (typeof kind === 'string' && kind.startsWith('core:parse-') && kind !== 'core:parse-switch') {
      // the kinds of DS-17.14–17.21 serve @to too (DS-17.10); a result that fits nothing is the evaluation's error
      return this.parser.kindOn(entry, input, budget, key)
    }
    return { refusals: [refusal('not_valid', 'DS-16.2', [], { kind: typeof kind === 'string' ? kind : null, reason: 'a conversion kind this library does not evaluate' })] }
  }

  /**
   * DS-25.17: the sum, least, greatest or average of a path read from each item of a list, an inline list or a query's
   * result, at most 10,000 of them. Values that are `null` or no numbers are left out; no items gives `null`. A sum of
   * decimals is exact, and an average a decimal with up to 20 decimals, rounded half to even.
   */
  private async total(input: Thing, entry: JsonObject, budget: Budget, scope?: Scope): Promise<Raw | { readonly refusals: readonly Refusal[] }> {
    const source = entry['@of'] as Json
    const path = entry['@path']
    const operation = entry['@operation']
    if (typeof path !== 'string' || typeof operation !== 'string') return { refusals: [refusal('required', 'DS-25.17', [], { field: typeof path !== 'string' ? '@path' : '@operation' })] }
    const items: Thing[] = []
    const tooMany = { refusals: [refusal('too_long', 'DS-25.17', ['@of'], { limit: 10_000 })] }
    if (isQueryValue(source)) {
      const bound = await bindQuery(this, source, input, scope ?? new Map(), budget)
      if (!bound.ok) return { refusals: bound.refusals }
      const found = await runQuery(this, this.lookups, bound.value, { offset: 0, limit: 10_001 })
      if (!found.ok) return { refusals: found.refusals }
      if (found.value.ids.length > 10_000) return tooMany
      for (const id of found.value.ids) {
        const thing = await this.neuron(id)
        if (thing !== undefined) items.push(thing)
      }
    } else {
      const sole = sourcePath(source)
      if (sole === undefined) return { refusals: [refusal('not_valid', 'DS-25.17', ['@of'], { type: 'core:source' })] }
      const reached = await this.reach(input, sole, budget, scope)
      if (!reached.ok) return { refusals: reached.refusals }
      const list = reached.value
      if (list?.kind === 'neuron' && Lists.isList(list) && this.lists !== undefined) {
        let after: string | undefined
        while (true) {
          const page = await this.lists.items(list, after === undefined ? { limit: 1000 } : { limit: 1000, after })
          for (const item of page.items) {
            const thing = await this.neuron(item.id)
            if (thing !== undefined) items.push(thing)
          }
          if (items.length > 10_000) return tooMany
          if (page.next === null) break
          after = page.next
        }
      } else if (list?.kind === 'value' && Array.isArray(list.value)) {
        if (list.value.length > 10_000) return tooMany
        const type = typeof list.declaration['@items_extend'] === 'string' ? (list.declaration['@items_extend'] as string) : 'core:primitive'
        for (const value of list.value as Json[]) items.push({ kind: 'value', value, type, declaration: { '@extends': type } })
      }
    }
    const numbers: number[] = []
    const decimals: { text: string; scaled: NonNullable<ReturnType<typeof parseDecimal>> }[] = []
    for (const item of items) {
      this.step(budget)
      const reached = await this.reach(item, path, budget, scope)
      if (!reached.ok || reached.value === null || reached.value.kind !== 'value') continue
      const value = reached.value.value
      const chain = chainOf(this.snapshot, reached.value.type)
      if (typeof value === 'string' && chain.ok && chain.chain.includes('core:decimal')) {
        const scaled = parseDecimal(value)
        if (scaled !== undefined) decimals.push({ text: value, scaled })
      } else if (typeof value === 'number' && Number.isFinite(value)) numbers.push(value)
    }
    if (numbers.length + decimals.length === 0) return { json: null }
    const exact = [...decimals.map((one) => one.scaled), ...numbers.map((one) => decimalOf(one)).filter((one) => one !== undefined)]
    switch (operation) {
      case 'sum':
        return { json: decimals.length === 0 ? numbers.reduce((total, one) => total + one, 0) : formatDecimal(sumDecimals(exact)) }
      case 'average':
        return { json: formatDecimal(divideDecimal(sumDecimals(exact), exact.length)) }
      case 'min':
      case 'max': {
        const all = [...decimals.map((one) => ({ value: one.text as Json, number: Number(one.text) })), ...numbers.map((one) => ({ value: one as Json, number: one }))]
        const pick = all.reduce((best, one) => ((operation === 'min' ? one.number < best.number : one.number > best.number) ? one : best))
        return { json: pick.value }
      }
      default:
        return { refusals: [refusal('not_an_option', 'DS-25.17', ['@operation'], { options: ['sum', 'min', 'max', 'average'] })] }
    }
  }

  /** DS-17.22: the `@then` of the first case whose `@if` holds, or `@else`; each a value or a conversion on the same input. */
  private async choice(input: Thing, entry: JsonObject, budget: Budget, scope?: Scope): Promise<Raw | { readonly refusals: readonly Refusal[] }> {
    const cases = entry['@cases']
    if (!Array.isArray(cases) || cases.length === 0) return { refusals: [refusal('not_valid', 'DS-17.22', ['@cases'], { reason: 'a non-empty array of cases' })] }
    let chosen: Json = Object.hasOwn(entry, '@else') ? (entry['@else'] as Json) : null
    for (const [index, one] of cases.entries()) {
      this.step(budget)
      if (!isObject(one) || !Object.hasOwn(one, '@if') || !Object.hasOwn(one, '@then')) return { refusals: [refusal('not_valid', 'DS-17.22', ['@cases', index], { reason: 'a case holds @if and @then' })] }
      const holds = await conditionHolds(one['@if'] as Json, async (path) => this.reach(input, path, budget, scope))
      if ('refusals' in holds) return { refusals: holds.refusals.map((refused) => ({ ...refused, at: ['@cases', index, '@if', ...refused.at] })) }
      if (holds.value) {
        chosen = one['@then'] as Json
        break
      }
    }
    if (isObject(chosen) && typeof chosen['@extends'] === 'string') return this.conversion(input, chosen, budget, scope)
    return { json: chosen }
  }

  /** What an entry gives becomes the result: null stays null, a neuron of the key is itself, the rest is parsed (DS-16.13). */
  private async into(raw: Raw, key: string, budget: Budget): Promise<Evaluated> {
    const keyChain = chainOf(this.snapshot, key)
    if (!keyChain.ok) return failed(refusal('missing_definition', 'DS-16.13', [], { id: key }))
    const inline = keyChain.chain.includes('core:primitive')
    let value: Json
    if ('thing' in raw) {
      const thing = raw.thing
      if (thing === null) return ok(null)
      if (thing.kind === 'neuron') {
        if (!inline) return thing.judged.chain.includes(key) || key === 'core:neuron' ? ok(thing) : failed(refusal('no_conversion', 'DS-16.13', [], { key }))
        // core:string reads a neuron as its text (DS-17.19)
        if (!keyChain.chain.includes('core:string')) return failed(refusal('no_conversion', 'DS-16.13', [], { key, form: 'neuron' }))
        const text = await this.text(thing, budget)
        if (!text.ok) return text
        value = text.value
      } else value = thing.value
    } else value = raw.json
    if (value === null) return ok(null)
    const declaration = key === 'core:string' ? TEXT : ({ '@extends': key } as JsonObject)
    this.step(budget)
    // anything else is parsed into the key's definition, by its chain alone: a value, or a draft when it is not inline
    const parsed = await this.parser.parse(value, key, inline ? { declaration } : {})
    if (!parsed.ok) return failed(...parsed.refusals.map((one) => ({ ...one, values: { ...one.values, key } })))
    if (parsed.value instanceof Draft) return ok(this.parser.materialize(parsed.value))
    if (parsed.value === null) return ok(null)
    return ok({ kind: 'value', value: parsed.value, type: key, declaration })
  }

  /**
   * The entry under a key (DS-9.6, DS-16.4, DS-16.5): a data neuron's own first, then each definition of
   * its chain, nearest first; a definition reads core:def's, then core:neuron's; a value reads its type's chain.
   */
  private entryOf(thing: Thing, key: string): { kind: 'stored'; value: Json; owner: string } | { kind: 'code'; code: RepresentationCode; owner: string } | undefined {
    let chain: readonly string[]
    if (thing.kind === 'neuron') {
      if (thing.judged.state === 'unresolved') return undefined
      const own = thing.stored['@to']
      const isDefinition = idForm(thing.id) !== 'data' && !isLocalId(thing.id) && parseRowKey(thing.id) === undefined
      if (!isDefinition && isObject(own) && Object.hasOwn(own, key)) return { kind: 'stored', value: own[key] as Json, owner: thing.id }
      chain = isDefinition ? ['core:def', 'core:neuron'] : thing.judged.chain
    } else {
      // the @to of a definition that is not inline applies to neurons, never to values (DS-16.5)
      const of = chainOf(this.snapshot, thing.type)
      chain = of.ok ? of.chain.filter((id) => id !== 'core:neuron') : []
    }
    for (const id of chain) {
      const entries = this.snapshot.storedForm(id)?.['@to']
      if (!isObject(entries) || !Object.hasOwn(entries, key)) continue
      const value = entries[key] as Json
      if (isObject(value) && Object.hasOwn(value, '@reads') && !Object.hasOwn(value, '@extends')) {
        const code = this.snapshot.code(id)?.representations?.find((representation) => representation.key === key)
        if (code !== undefined) return { kind: 'code', code, owner: id }
      }
      return { kind: 'stored', value, owner: id }
    }
    return undefined
  }

  /**
   * The value as the definition after `owner` in its type's chain reads it. Past the primitives, it is
   * read as `core:primitive`.
   */
  private below(thing: ValueThing, owner: string): ValueThing {
    const chain = chainOf(this.snapshot, thing.type)
    const index = chain.ok ? chain.chain.indexOf(owner) : -1
    if (index === -1) return thing
    const next = chain.ok ? chain.chain[index + 1] : undefined
    const type = next === undefined || next === 'core:inline' || next === 'core:neuron' ? 'core:primitive' : next
    return { ...thing, type, declaration: { '@extends': type } }
  }

  /** DS-16.19: literal text, with each `${path}` replaced by the text of its result. */
  async template(thing: Thing, expression: string, budget: Budget, scope?: Scope): Promise<{ ok: true; value: string | null } | { ok: false; refusals: readonly Refusal[] }> {
    const parts = parseTemplate(expression)
    if (!parts.ok) return { ok: false, refusals: [refusal('not_valid', 'DS-16.19', [], { type: 'core:string-template', reason: parts.reason })] }
    let out = ''
    let paths = 0
    let empty = 0
    for (const part of parts.value) {
      this.step(budget)
      if (part.kind === 'text') {
        out += part.text
        continue
      }
      paths += 1
      const reached = await this.reach(thing, part.path, budget, scope)
      if (!reached.ok) return reached
      const text = await this.text(reached.value, budget)
      if (!text.ok) return text
      if (text.value === null) empty += 1
      out += text.value ?? ''
      if (out.length > MAX_RESULT_CHARACTERS) return { ok: false, refusals: [refusal('too_long', 'DS-16.9', [], { limit: MAX_RESULT_CHARACTERS })] }
    }
    // with input paths, a template whose paths all give null gives null (DS-16.19)
    if (thing.kind === 'value' && paths > 0 && empty === paths) return { ok: true, value: null }
    return { ok: true, value: out }
  }

  /** An input path on a value (DS-17.23): `@`, then ids that convert; or keys and indexes into its JSON. */
  private async inputPath(thing: ValueThing, path: string, budget: Budget, scope?: Scope): Promise<Evaluated> {
    const parsed = parseInputPath(path)
    if (!parsed.ok) return failed(refusal('not_valid', 'DS-17.23', [], { path, reason: parsed.reason }))
    let current: Thing = thing
    for (const [position, step] of parsed.value.steps.entries()) {
      this.step(budget)
      if (position === 0 && !parsed.value.input && step.kind === 'key' && scope?.has(step.key) === true) {
        // a name that @each gives comes first (DS-23.22)
        const item = scope.get(step.key) ?? null
        if (item === null) return ok(null)
        current = item
        continue
      }
      if (step.kind === 'id') {
        const args = await this.args(thing, step.call, budget, scope)
        if (!args.ok) return args
        const converted = await this.convert(current, step.id, budget, args.value)
        if (!converted.ok || converted.value === null) return converted
        current = converted.value
        continue
      }
      if (current.kind !== 'value') return ok(null)
      const container = current.value
      const next = step.kind === 'key' ? (isObject(container) && Object.hasOwn(container, step.key) ? container[step.key] : undefined) : Array.isArray(container) ? container[step.index] : undefined
      if (next === undefined || next === null) return ok(null)
      current = { kind: 'value', value: next as Json, type: 'core:primitive', declaration: { '@extends': 'core:primitive' } }
    }
    return ok(current)
  }
}

function isDeleted(stored: StoredNeuron): boolean {
  return stored['@deleted_at'] !== undefined && stored['@deleted_at'] !== null
}

/** The field a local default names, when it is exactly one `${name}` (DS-29.9). */
function soleField(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const match = /^\$\{([^${}.()]+)\}$/.exec(value)
  return match?.[1]
}

