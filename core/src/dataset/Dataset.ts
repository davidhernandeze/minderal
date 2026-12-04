import { NeuronRefusedError } from '../errors.js'
import { checkJson, type Json, type JsonObject } from '../neurons/format.js'
import { idForm, isLocalId, listEntryId, singletonId } from '../neurons/ids.js'
import { refusal, type Refusal } from '../neurons/refusals.js'
import { instanceOf, readNeurons, type NeuronInstance } from '../model/instance.js'
import type { ReadValue } from '../model/judge.js'
import { Lists, type LeftOut, type ListItem, type Page, type PageRequest, type Place } from '../model/lists.js'
import { Reading, type Evaluated, type NeuronThing } from '../model/represent.js'
import { applyLayer } from '../model/resolve.js'
import { decodeValue, emit, encodeIndexed, pathKind, type Unindexed } from '../model/emission.js'
import { bindQuery, MAX_RESULT, runQuery } from '../model/queries.js'
import { isDefinerValue, output, readsSpace } from '../model/definers.js'
import { Runner, type Bound, type RunReport } from '../model/functions.js'
import type { RunOptions } from '../model/asking.js'
import { Writer, type CreateOptions, type Impact, type OwnForm as Draft, type ParseReport, type UpdateOptions } from '../model/write.js'
import type { DocumentStore } from './DocumentStore.js'
import { Editing } from './Editing.js'
import { Documents, type DocumentChange, type StoredDocument } from './Documents.js'
import type { Lookups, ReadStats } from './Lookups.js'

/** What a path or a representation gives: a neuron, with its text; a value, with its type; or nothing. */
export type Evaluation =
  | {
      readonly ok: true
      readonly value:
        | { readonly kind: 'neuron'; readonly id: string; readonly text: string | null }
        | {
            readonly kind: 'value'
            readonly value: Json
            readonly type: string
            /** The declaration that types it, with the parameters that apply (DS-18.2). */
            readonly declaration: JsonObject
            /** The neuron and the field it was read from, when it is a field's value (DS-18.2). */
            readonly origin?: { readonly neuron: string; readonly field: string }
          }
        | null
    }
  | { readonly ok: false; readonly refusals: readonly Refusal[] }

/** Where `@minderal/core/testing` finds a core's raw documents. */
export const rawDocuments: unique symbol = Symbol('rawDocuments')
/** Where `@minderal/core/testing` finds how many documents and records a core has read. */
export const readStats: unique symbol = Symbol('readStats')

/** One child of a parent, at its place (DS-20.15). */
export interface Child {
  readonly id: string
  readonly position: string | null
}

/** How a neuron is added to a list (DS-22.4): at a place, through an entry of a definition that extends `core:list-entry`, with its fields. */
export interface AddOptions {
  readonly place?: Place
  readonly as?: string
  readonly values?: JsonObject
}

/**
 * The dataset's neurons (dataset.md §3, §18, §20): read through their definitions, and written only
 * through rules that refuse any write breaking one (DS-3.8). The same API whether the core holds a copy
 * or reads and writes through a node of its cluster that does.
 */
export class Dataset {
  readonly [rawDocuments]: Documents
  readonly [readStats]: ReadStats
  private readonly store: () => DocumentStore
  private readonly guard: () => void
  private readonly lookups: () => Lookups
  private readonly writer: Writer

  /** What the core gives a run beyond its copy: asking capabilities, and keeping a run that waits (DS-24.24, DS-24.28). */
  runOptions: () => RunOptions = () => ({})

  constructor(store: () => DocumentStore, guard: () => void, lookups: () => Lookups, stats: ReadStats = { documents: 0, records: 0 }) {
    this.store = store
    this.guard = guard
    this.lookups = lookups
    this[rawDocuments] = new Documents(store, guard)
    this[readStats] = stats
    this.writer = new Writer(store, lookups)
  }

  /**
   * Reads a neuron through its definitions (DS-18.1): its state (DS-3.9), its values with defaults
   * (DS-8.16), and what it breaks or misses. Reading never writes (DS-3.11). Undefined when not stored.
   */
  async read(id: string): Promise<NeuronInstance | undefined> {
    this.guard()
    const store = this.store()
    // DS-29.12: a local neuron is read from what this device keeps, as a reading of the copy reads it
    if (isLocalId(id)) {
      const reading = await Reading.start(async (wanted) => store.get(wanted, false), [], this.lookups(), [], store.locals)
      const thing = await reading.neuron(id)
      return thing === undefined ? undefined : instanceOf(reading, thing)
    }
    const document = await store.get(id, false)
    if (document === undefined) return undefined
    const [instance] = await readNeurons(async (wanted) => store.get(wanted, false), [document], this.lookups(), store.locals)
    return instance
  }

  /** Reads every neuron of the dataset, deleted ones included, ordered by id, as one snapshot of the copy (DS-9.3). */
  async readAll(): Promise<NeuronInstance[]> {
    this.guard()
    const store = this.store()
    return readNeurons(async (wanted) => store.get(wanted, false), await store.list(), this.lookups(), store.locals)
  }

  /** The deleted neurons of the copy, each saying it is deleted (DS-20.19). */
  async deleted(): Promise<NeuronInstance[]> {
    return (await this.readAll()).filter((instance) => instance.deleted)
  }

  /**
   * Reads the singleton neuron of a singleton definition (§2). While it does not exist, it reads as built
   * from the definition's defaults, at the id it will have, with `rev` empty, and nothing is written (DS-2.9).
   */
  async readSingleton(definition: string): Promise<NeuronInstance> {
    this.guard()
    const store = this.store()
    const derived = await this.read(singletonId(definition))
    if (derived !== undefined) return derived
    // one created before its definition became a singleton keeps its id (DS-2.11)
    const existing = (await store.list()).find((document) => document['@extends'] === definition && (document['@deleted_at'] ?? null) === null)
    if (existing !== undefined) return (await this.read(existing._id)) as NeuronInstance
    const virtual = { _id: singletonId(definition), _rev: '', '@extends': definition } as StoredDocument
    const reading = await Reading.start(async (id) => store.get(id, false), [virtual])
    const instance = await instanceOf(reading, await reading.settled(virtual))
    // a required field reads null until the first write (DS-14.15)
    const values: Record<string, ReadValue> = { ...instance.values }
    const broken: Refusal[] = []
    for (const one of instance.broken) {
      if (one.code === 'required' && typeof one.at[0] === 'string') values[one.at[0]] = { value: null, from: 'default' }
      else broken.push(one)
    }
    return { ...instance, state: instance.state === 'unresolved' ? 'unresolved' : broken.length > 0 ? 'invalid' : 'valid', values, broken }
  }

  /**
   * Converts a neuron to a definition (DS-16.13): its representation under that key of `@to`, such as
   * `core:string`, its text (DS-16.10). Never stored or written (DS-16.1).
   */
  async represent(id: string, key: string = 'core:string'): Promise<Evaluation> {
    this.guard()
    const reading = await this.reading()
    const thing = await reading.neuron(id)
    if (thing === undefined) return { ok: false, refusals: [refusal('nothing_there', 'DS-16.13', [], { id })] }
    return this.reported(reading, await reading.represent(thing, key))
  }

  /** Evaluates a member path from a neuron (DS-16.16, DS-16.17), with a budget of 1,000 steps (DS-16.9). */
  async evaluate(id: string, path: string): Promise<Evaluation> {
    this.guard()
    const reading = await this.reading()
    const thing = await reading.neuron(id)
    if (thing === undefined) return { ok: false, refusals: [refusal('nothing_there', 'DS-16.17', [], { id })] }
    return this.reported(reading, await reading.path(thing, path))
  }

  /**
   * Every neuron of the copy, not deleted, that holds an id in a relation, or in a field whose type is
   * missing, with the names of those fields (DS-15.8). It works whether or not that neuron is in the copy.
   */
  async referrers(id: string): Promise<{ readonly id: string; readonly fields: readonly string[] }[]> {
    this.guard()
    const reading = await this.reading()
    const found: { id: string; fields: string[] }[] = []
    // the records name each neuron holding the id; each is read to tell whether it holds it in a relation
    const holders = [...new Set((await this.lookups().holders(id)).filter((holder) => !holder.deleted).map((holder) => holder.holder))].sort()
    for (const holder of holders) {
      const thing = await reading.neuron(holder)
      if (thing === undefined) continue
      const document = thing.stored as unknown as StoredDocument
      const judged = thing.judged
      const fields = [...judged.fields.values()]
        .filter((field) => (field.kind === 'relation' || field.kind === 'unknown') && judged.values.get(field.name)?.value === id)
        .map((field) => field.name)
      if (fields.length > 0) found.push({ id: document._id, fields })
    }
    return found
  }

  /** The children of a parent, a page at a time, in order (DS-20.12, DS-20.15, DS-22.15). Deleted ones are left out. */
  async children(parent: string, request: PageRequest = {}): Promise<Page<Child>> {
    this.guard()
    const lists = (await this.reading()).lists as Lists
    const page = await lists.children(parent, request)
    return { ...page, items: page.items.map((row) => ({ id: row.child, position: row.position })) }
  }

  /**
   * The items of a list, a page at a time, in order (DS-22.14, DS-22.15): up to `limit` (1,000 at most),
   * from either end, or after or before an entry or child. What is not an item takes no place.
   */
  async items(list: string, request: PageRequest = {}): Promise<Page<ListItem>> {
    this.guard()
    const reading = await this.reading()
    return (reading.lists as Lists).items(await this.list(reading, list, 'read the items of'), request)
  }

  /**
   * What a list's children leave out, and why (DS-22.3). With `itemsExtend`, what they would leave out
   * if the list's `@items_extend` were that definition, to see before changing it (DS-22.7).
   */
  async leftOut(list: string, options: { readonly itemsExtend?: string } = {}): Promise<LeftOut[]> {
    this.guard()
    const reading = await this.reading()
    const thing = await this.list(reading, list, 'read what is left out of')
    return (reading.lists as Lists).leftOut(thing, options.itemsExtend ?? Lists.itemsExtend(thing))
  }

  /** The lists a neuron is an item of (DS-22.16). */
  async listsOf(id: string): Promise<string[]> {
    this.guard()
    return ((await this.reading()).lists as Lists).listsOf(id)
  }

  /**
   * Adds a neuron to a list through its entry (DS-22.4), at a place, the last by default. The entry's id
   * is derived, so copies that add the same neuron apart write the same entry (DS-11.5). A neuron whose
   * entry is deleted gets it back (DS-22.6).
   */
  async add(list: string, item: string, options: AddOptions = {}): Promise<NeuronInstance> {
    this.guard()
    const values = { ...(options.values ?? {}), '@parent': list, '@item': item }
    return this.writer.create(options.as ?? 'core:list-entry', values, options.place === undefined ? {} : { place: options.place })
  }

  /** Takes a neuron out of a list (DS-22.10): deletes its entry or, for a child, clears its `@parent`. */
  async remove(list: string, item: string): Promise<void> {
    this.guard()
    const store = this.store()
    const entry = await store.get(listEntryId(list, item), false)
    if (entry !== undefined && (entry['@deleted_at'] ?? null) === null) {
      await this.writer.delete(entry._id, entry._rev)
      return
    }
    const child = await store.get(item, false)
    if (child !== undefined && child['@parent'] === list) {
      await this.writer.update(child._id, child._rev, { '@parent': null })
      return
    }
    throw new NeuronRefusedError(`remove ${item} from ${list}`, [refusal('nothing_there', 'DS-22.10', [], { list, item })])
  }

  /** Moves a neuron to another place among the children of its parent; only it is written (DS-20.14). */
  async move(id: string, rev: string, place: Place): Promise<NeuronInstance> {
    this.guard()
    return this.writer.move(id, rev, place)
  }

  private async list(reading: Reading, id: string, action: string): Promise<NeuronThing> {
    const thing = await reading.neuron(id)
    if (thing === undefined) throw new NeuronRefusedError(`${action} ${id}`, [refusal('nothing_there', 'DS-22.15', [], { id })])
    if (!Lists.isList(thing)) throw new NeuronRefusedError(`${action} ${id}`, [refusal('not_valid', 'DS-14.27', [], { id, reason: 'not_a_list' })])
    return thing
  }

  private async reading(): Promise<Reading> {
    const store = this.store()
    return Reading.start(async (id) => store.get(id, false), [], this.lookups(), [], store.locals)
  }

  private async reported(reading: Reading, evaluated: Evaluated): Promise<Evaluation> {
    if (!evaluated.ok) return evaluated
    const thing = evaluated.value
    if (thing === null) return { ok: true, value: null }
    if (thing.kind === 'value') return { ok: true, value: { kind: 'value', value: thing.value, type: thing.type, declaration: thing.declaration, ...(thing.origin === undefined ? {} : { origin: thing.origin }) } }
    const text = await reading.text(thing)
    return { ok: true, value: { kind: 'neuron', id: thing.id, text: text.ok ? text.value : null } }
  }

  /**
   * An instance of a neuron to edit (DS-18.9): its revision as it is now, to which edits are made in memory and
   * saved as a whole (DS-18.10). Undefined when the neuron is not stored.
   */
  async edit(id: string): Promise<Editing | undefined> {
    this.guard()
    const stored = await this.store().get(id, false)
    if (stored === undefined) return undefined
    const editing = new Editing(this.store, this.lookups, () => this.writer, stored, '')
    await editing.open()
    return editing
  }

  /** A new neuron of a definition to edit (DS-18.8): it has no id until it is saved, and MAY lack required fields until then. */
  draft(definition: string): Editing {
    this.guard()
    return new Editing(this.store, this.lookups, () => this.writer, undefined, definition)
  }

  /**
   * Parses an input into a definition's own form (§19): a draft, with no id or revision, each draft its relations
   * hold nested. `kind` names what the input is (DS-19.9). Never writes (DS-19.2). Throws NeuronRefusedError.
   */
  async parse(input: unknown, definition: string, options: CreateOptions & { readonly kind?: string } = {}): Promise<Draft> {
    this.guard()
    return this.writer.parse(input, definition, options)
  }

  /** Parses an input into a definition (§19) and says how (DS-19.33): the result or every refusal, and the keys it went through. Never writes. */
  async parseReport(input: unknown, definition: string, options: { readonly kind?: string } = {}): Promise<ParseReport> {
    this.guard()
    return this.writer.parseReport(input, definition, options)
  }

  /**
   * Runs a function of a neuron (DS-24.14): by its name, or a core one such as `@set`, with the inputs and parameters
   * given as JSON. It writes as a whole or not at all (DS-24.16), and gives a report (DS-24.21).
   */
  async run(id: string, name: string, inputs: JsonObject = {}, options: { readonly signal?: AbortSignal } = {}): Promise<RunReport> {
    this.guard()
    // a person MAY cancel a run while it waits (DS-24.27)
    return new Runner(this.store, this.lookups, Date.now, { ...this.runOptions(), signal: options.signal }).run(id, { ...inputs, '@extends': `${name}()` }, { literal: true })
  }

  /**
   * The neurons that implement a definition, directly or not, and emitted the search form of a value for a path
   * (DS-20.32): from the index, in order of their ids. With `core:def`, custom definitions by `@name` (DS-20.25). An
   * empty search form finds nothing.
   */
  async lookup(definition: string, path: string, value: Json): Promise<string[]> {
    this.guard()
    const broken = checkJson(value)
    if (broken.length > 0) throw new NeuronRefusedError('look up a value', broken)
    const reading = await this.reading()
    await reading.stored(definition)
    const encoded = encodeIndexed(value, pathKind(reading, definition, path))
    if (encoded === undefined) return []
    const ids: string[] = []
    let after: string | undefined
    while (true) {
      const rows = await this.lookups().entries(definition, path, after === undefined ? { equal: encoded, limit: 500 } : { equal: encoded, limit: 500, after })
      ids.push(...rows.map((row) => row.id))
      if (rows.length < 500) return [...new Set(ids)].sort()
      after = rows.at(-1)?.key
    }
  }

  /**
   * Runs a query (§25), written at a neuron, the app neuron by default (DS-25.7): its values and the source of a list
   * query are read from there. It gives the neurons in order, a window of them when `offset` or `limit` are given,
   * whether there are more, and whether it may have missed some (DS-25.13) or be behind (DS-25.24).
   */
  async query(query: Json, options: { readonly at?: string; readonly offset?: number; readonly limit?: number } = {}): Promise<{ readonly ids: readonly string[]; readonly more: boolean; readonly missed: boolean; readonly behind: boolean }> {
    this.guard()
    const reading = await this.reading()
    const at = options.at ?? singletonId('core:app')
    const start = (await reading.neuron(at)) ?? reading.thingOf({ _id: at, _rev: '', '@extends': 'core:app' } as unknown as StoredDocument)
    const bound = await bindQuery(reading, query, start)
    if (!bound.ok) throw new NeuronRefusedError('run a query', bound.refusals)
    const window = options.offset === undefined && options.limit === undefined ? undefined : { offset: options.offset ?? 0, limit: options.limit ?? MAX_RESULT }
    const result = await runQuery(reading, this.lookups(), bound.value, window)
    if (!result.ok) throw new NeuronRefusedError('run a query', result.refusals)
    return result.value
  }

  /**
   * The output of a definer value that a neuron holds at a path (DS-26.4), such as `["@to", "core:ui"]`, for the
   * definition expected there: what a core UI shows before an author keeps or copies it (core-ui.md UI-4.9). A definer
   * that reads the space has an output only where it is shown, and says so.
   */
  async definerOutput(id: string, path: readonly string[]): Promise<{ readonly output: Json } | { readonly space: true } | { readonly refusals: readonly Refusal[] }> {
    this.guard()
    const reading = await this.reading()
    const stored = await reading.stored(id)
    let value: Json | undefined = stored as unknown as Json
    for (const key of path) value = value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, Json>)[key] : undefined
    if (value === undefined || !isDefinerValue(reading.snapshot, value)) return { refusals: [refusal('not_valid', 'DS-26.3', [...path], { reason: 'no definer value there' })] }
    if (readsSpace(reading.snapshot, value['@extends'] as string)) return { space: true }
    const last = path.at(-1) ?? ''
    const wanted = path[0] === '@fields' ? 'core:primitive' : path[0] === '@from' ? 'core:conversion' : idForm(last) === 'core' || idForm(last) === 'def' ? last : 'core:ui'
    const given = output({ snapshot: reading.snapshot, resolve: (wantedId) => reading.judge.resolve(wantedId), primitives: reading.judge.primitives }, value, wanted, path)
    if ('refusals' in given) return given
    return isDefinerValue(reading.snapshot, given.output) ? { space: true } : { output: given.output }
  }

  /**
   * Copies a definer value a neuron holds at a path (DS-26.7): its output is stored in its place, which the neuron then
   * owns, and no later change of the definer touches. A core does so only when an author asks.
   */
  async copyDefiner(id: string, rev: string, path: readonly string[]): Promise<NeuronInstance> {
    this.guard()
    const stored = await this.store().get(id, false)
    const top = path[0]
    if (stored === undefined || top === undefined) throw new NeuronRefusedError(`copy a definer of ${id}`, [refusal('nothing_there', 'DS-26.7', [...path], { id })])
    return this.writer.update(id, rev, { [top]: stored[top] as Json }, { copy: [path] })
  }

  /**
   * What a neuron puts in the index (DS-20.27): each path with the values it emits, as a person reads them, and each
   * path that emits nothing for a reason a write reports (DS-20.29).
   */
  async indexed(id: string): Promise<{ readonly entries: readonly { readonly path: string; readonly value: Json }[]; readonly unindexed: readonly Unindexed[] }> {
    this.guard()
    const store = this.store()
    const document = await store.get(id, false)
    if (document === undefined) return { entries: [], unindexed: [] }
    const reading = await this.reading()
    const emitted = await emit(reading, document)
    const seen = new Set<string>()
    const entries: { path: string; value: Json }[] = []
    for (const entry of emitted.entries) {
      const key = `${entry.path} ${entry.value}`
      if (seen.has(key)) continue
      seen.add(key)
      entries.push({ path: entry.path, value: decodeValue(entry.value) })
    }
    return { entries, unindexed: emitted.unindexed }
  }

  /**
   * The names of the functions a neuron offers (DS-24.14): those its definitions and itself declare, the core's
   * among them (DS-24.12), sorted with authors' first.
   */
  async functions(id: string): Promise<string[]> {
    this.guard()
    const reading = await this.reading()
    const thing = await reading.neuron(id)
    if (thing === undefined || thing.judged.state === 'unresolved') return []
    const base = reading.judge.resolve(thing.judged.extends)
    const functions = idForm(id) === 'data' ? applyLayer(reading.snapshot, base, thing.stored, true).resolved.functions : (base?.functions ?? new Map())
    return [...functions.keys()].sort((a, b) => Number(a.startsWith('@')) - Number(b.startsWith('@')) || (a < b ? -1 : a > b ? 1 : 0))
  }

  /**
   * Runs a step on a neuron, as an event does (DS-23.24): its values are templates and paths, which start at the
   * neuron, or at one of `names`.
   */
  async runStep(id: string, step: Json, names: ReadonlyMap<string, Bound | null> = new Map(), options: { readonly workspace?: string } = {}): Promise<RunReport> {
    this.guard()
    const object = typeof step === 'string' ? { '@extends': step } : (step as JsonObject)
    // DS-29.14: within a workspace, it reads and writes the local values kept there
    return new Runner(this.store, this.lookups, Date.now, { ...this.runOptions(), workspace: options.workspace }).run(id, object, { names })
  }

  /**
   * What an update to a definition would do (DS-14.22): the neurons of the copy whose values would be outdated,
   * invalid or unresolved after it, and the definition as it would be written. Nothing is written.
   */
  async impact(id: string, rev: string, values: unknown): Promise<Impact> {
    this.guard()
    return this.writer.impact(id, rev, values)
  }

  /**
   * Creates a neuron from the definition it extends directly (DS-8.6): a data neuron, or with
   * `{ as: 'definition' }` a custom definition. The core gives it its id and `@created_at` (DS-11.3,
   * DS-11.6, DS-20.2). Throws NeuronRefusedError with every refusal when a rule refuses it.
   */
  async create(definition: string, values: unknown, options: CreateOptions = {}): Promise<NeuronInstance> {
    this.guard()
    return this.writer.create(definition, values, options)
  }

  /**
   * Updates the fields `values` sets, from the revision the write started from (DS-18.16, DS-18.18). A
   * neuron given another `@parent` goes to the place asked for, or the last one (DS-20.14).
   */
  async update(id: string, rev: string, values: unknown, options: UpdateOptions = {}): Promise<NeuronInstance> {
    this.guard()
    return this.writer.update(id, rev, values, options)
  }

  /** Deletes a neuron (DS-20.17). Undefined when it broke the format, which purges it (DS-20.23). */
  async delete(id: string, rev: string): Promise<NeuronInstance | undefined> {
    this.guard()
    return this.writer.delete(id, rev)
  }

  /** Restores a deleted neuron (DS-20.17, DS-20.20). */
  async restore(id: string, rev: string): Promise<NeuronInstance> {
    this.guard()
    return this.writer.restore(id, rev)
  }

  /** Purges a deleted neuron, for good, from every copy (DS-20.21). */
  async purge(id: string, rev: string): Promise<void> {
    this.guard()
    return this.writer.purge(id, rev)
  }

  /** Creates a definition from a data neuron, and with `adopt` makes the neuron extend it (DS-8.23). */
  async defineFrom(id: string, rev: string, options: { readonly name?: string; readonly adopt?: boolean } = {}): Promise<{ definition: NeuronInstance; neuron: NeuronInstance }> {
    this.guard()
    return this.writer.defineFrom(id, rev, options)
  }

  /** Calls the listener for every change from now on, local or synced in. Returns the stop function. */
  watch(listener: (change: DocumentChange) => void): () => void {
    return this[rawDocuments].watch(listener)
  }

  /** Stops every watcher; the core calls it when it closes. */
  stopWatching(): void {
    this[rawDocuments].stopWatching()
  }

  /** Writes the recommended template when a dataset is created; nothing else writes it (DS-1.12). */
  async writeTemplate(documents: readonly { readonly _id: string }[]): Promise<void> {
    return this.writer.writeTemplate(documents)
  }
}
