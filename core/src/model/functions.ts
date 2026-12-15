import { StagedStore, stagedLookups } from '../dataset/Staged.js'
import type { DocumentStore } from '../dataset/DocumentStore.js'
import type { NewDocument, StoredDocument } from '../dataset/Documents.js'
import type { Lookups } from '../dataset/Lookups.js'
import { DocumentConflictError, NeuronRefusedError } from '../errors.js'
import { ANYWHERE } from '../library/definitions/functions.js'
import { functionPathProblem, splitFunctionPath } from '../library/code/functions.js'
import { isQueryValue } from '../library/code/ui.js'
import { checkJson, type Json, type JsonObject, type StoredNeuron } from '../neurons/format.js'
import { canonicalJson } from '../util/canonicalJson.js'
import { isMemberName } from '../neurons/names.js'
import { generateLocalId, idForm, isLocalId, listEntryId, singletonId } from '../neurons/ids.js'
import { deleteLocal, localDocument, writeLocal } from './localNeurons.js'
import { refusal, type Refusal } from '../neurons/refusals.js'
import { conditionHolds } from './conditions.js'
import type { NeuronInstance } from './instance.js'
import { Lists, type Place } from './lists.js'
import { Draft } from './parse.js'
import { bindQuery, bindQueryValue, definedAs, runQuery } from './queries.js'
import { parseTemplate } from './paths.js'
import { insertMark } from './mentions.js'
import { Budget, Reading, type NeuronThing, type Scope, type Thing } from './represent.js'
import { applyLayer, chainOf, type Field } from './resolve.js'
import { Writer } from './write.js'
import { mergeText } from '../parsing/markdown/merge.js'
import { joinSections, matchSections, splitSections } from '../parsing/markdown/sections.js'
import { AskFailed, type RunOptions } from './asking.js'

/**
 * Running functions (dataset.md §24): steps in order, each calling a function of the core or of authors, against a
 * staged copy that holds the run's writes. At its end every neuron is checked, and they are stored together or not
 * at all (DS-24.16); a run gives a report (DS-24.21).
 */

/** What a run gives (DS-24.21). */
export interface RunReport {
  readonly ok: boolean
  /** Its result: a neuron by its id, or a value. */
  readonly result: Json
  /** The text of the function's `@report`, when it ended well and has one. */
  readonly report: string | null
  /** The neurons it wrote, each once. */
  readonly written: readonly string[]
  /** When it did not end well: the step that failed and why. */
  readonly failed: { readonly step: string; readonly refusals: readonly Refusal[] } | null
  /** The steps with `@optional` that failed, and were skipped with what they wrote (DS-24.17). */
  readonly skipped: readonly { readonly step: string; readonly refusals: readonly Refusal[] }[]
  /** Neurons a later write superseded (DS-24.20): reported when a copy settles them, which this core does not yet. */
  readonly superseded: readonly string[]
  /** For a run with asynchronous steps: the parts that were written, by the neurons each wrote (DS-24.26). */
  readonly parts?: readonly (readonly string[])[]
}

/** The run budget and limits (DS-24.19). */
export const RUN_BUDGET = 10_000
export const MAX_CALL_DEPTH = 8
export const MAX_WRITTEN = 1_000
export const MAX_ITEMS = 1_000

/** What a function runs on, or a name gives in a step: a neuron, or a value, with the field it was read from. */
export type Bound = { readonly kind: 'neuron'; readonly id: string } | { readonly kind: 'value'; readonly value: Json; readonly type: string; readonly origin?: { readonly neuron: string; readonly field: string } }

/** Where a step's paths start (DS-24.9): what its function runs on, and the names it sees. */
interface Frame {
  readonly on: Bound
  readonly names: Map<string, Bound | null>
  /** The name of the function holding the step, for `@log` (DS-24.12). */
  readonly fn: string | undefined
  /** Values set from outside, as JSON: never templates. */
  readonly literal?: boolean
}

/** A value a step sets, with the frame it is evaluated in. */
interface Entry {
  readonly raw: Json
  readonly frame: Frame
}

/** What a name in `@functions` or a path's id is. */
type Callable =
  | { readonly kind: 'definition'; readonly id: string }
  | { readonly kind: 'step'; readonly step: JsonObject; readonly holder: string }
  | { readonly kind: 'inline'; readonly definition: JsonObject; readonly holder: string }

class Failed extends Error {
  constructor(
    readonly refusals: readonly Refusal[],
    readonly step: string,
  ) {
    super(`step ${step} failed`)
  }
}

class Returned extends Error {
  constructor(readonly value: Bound | null) {
    super('returned')
  }
}

const isObject = (value: unknown): value is JsonObject => value !== null && typeof value === 'object' && !Array.isArray(value)
/** Types whose values are never templates or conversions (DS-24.10). */
const PLAIN = ['core:source', 'core:condition', 'core:step-list', 'core:def-id']
/** The parameters a step sets for itself, which the caller reads (DS-24.2). */
const CONTROL = new Set(['@extends', '@if', '@of', '@each', '@result', '@optional'])

/** Runs one function, or one step, on a copy. */
export class Runner {
  private readonly copy: () => DocumentStore
  private staged: StagedStore
  private lookups: Lookups
  private writer: Writer
  private readonly baseLookups: () => Lookups
  private readonly clock: () => number
  private readonly options: RunOptions
  /** The parts written so far, before each asynchronous step (DS-24.25). */
  private readonly parts: string[][] = []
  private readonly runId = crypto.randomUUID()
  private runOn: string | undefined
  private readonly budget = new Budget(RUN_BUDGET)
  private readonly now: string
  private readonly stack: string[] = []
  /** How many functions with steps are running, one inside another (DS-24.19). */
  private depth = 0
  /** For an event: what fills the one input its step does not set (DS-23.24). */
  private fill: Bound | null | undefined
  private readonly skipped: { step: string; refusals: readonly Refusal[] }[] = []
  /** The `@report` of the outermost function, and the frame it is evaluated in at the end (DS-24.21). */
  private report: { template: string; frame: Frame } | undefined

  constructor(copy: () => DocumentStore, lookups: () => Lookups, clock: () => number = Date.now, options: RunOptions = {}) {
    this.copy = copy
    this.baseLookups = lookups
    this.clock = clock
    this.options = options
    this.staged = new StagedStore(copy())
    this.lookups = stagedLookups(lookups(), this.staged)
    this.writer = new Writer(() => this.staged, () => this.lookups, clock, { run: true })
    // a run reads the clock once (DS-24.18)
    this.now = new Date(clock()).toISOString()
  }

  /**
   * Runs a step on a neuron (DS-24.14): an author asks for a function by name with the inputs they give, or a person
   * does what an event says (DS-23.24). `names` are what its paths MAY start with besides its neuron.
   */
  async run(
    on: string | Bound,
    step: JsonObject,
    options: { readonly names?: ReadonlyMap<string, Bound | null>; readonly literal?: boolean; readonly fill?: Bound | null } = {},
  ): Promise<RunReport> {
    const label = typeof step['@extends'] === 'string' ? step['@extends'] : ''
    const bound: Bound = typeof on === 'string' ? { kind: 'neuron', id: on } : on
    const id = bound.kind === 'neuron' ? bound.id : bound.origin?.neuron
    this.runOn = id
    if (options.fill !== undefined) this.fill = options.fill
    try {
      // a step, its names and what an event fills are JSON with no forbidden key at any depth (DS-5.4, DS-5.5)
      const malformed = checkJson([step, options.fill ?? null, ...[...(options.names ?? new Map()).values()]] as unknown as Json)
      if (malformed.length > 0) throw new Failed(malformed.map((one) => ({ ...one, at: one.at.slice(1) })), label)
      const reading = await this.reading()
      const neuron = id === undefined ? undefined : await reading.neuron(id)
      // a function runs on a valid neuron stored in the copy, or on a field of one (DS-24.15)
      if (neuron === undefined) throw new Failed([refusal('nothing_there', 'DS-24.15', [], { id: id ?? null })], label)
      if (neuron.judged.state !== 'valid') throw new Failed([refusal('not_valid', 'DS-24.15', [], { id, state: neuron.judged.state })], label)
      const frame: Frame = { on: bound, names: new Map(options.names ?? []), fn: undefined, ...(options.literal === true ? { literal: true } : {}) }
      let result: Bound | null
      try {
        result = await this.step(step, frame, label)
      } catch (error) {
        if (!(error instanceof Returned)) throw error
        result = error.value
      }
      if (this.staged.written.length > MAX_WRITTEN) throw new Failed([refusal('too_long', 'DS-24.19', [], { limit: MAX_WRITTEN, of: 'neurons written' })], label)
      // every neuron it wrote, checked at its end (DS-24.16)
      const broken = await this.writer.checkRun()
      if (broken.length > 0) throw new Failed(broken, 'the end of the run')
      const last = await this.commit()
      const written = [...new Set([...this.parts.flat(), ...last])]
      const parts = this.parts.length === 0 ? {} : { parts: [...this.parts, last] }
      return { ok: true, result: jsonOf(result), report: await this.reported(), written, failed: null, skipped: this.skipped, superseded: [], ...parts }
    } catch (error) {
      // a failure does not undo the parts before it: the report says which were written (DS-24.26)
      const parts = this.parts.length === 0 ? {} : { parts: [...this.parts] }
      if (error instanceof Failed) return { ok: false, result: null, report: null, written: [...new Set(this.parts.flat())], failed: { step: error.step, refusals: error.refusals }, skipped: this.skipped, superseded: [], ...parts }
      throw error
    }
  }

  // ---- steps

  /** Runs a step (DS-24.6): its function on what its path reaches, once or for each item of `@of`, unless `@if` does not hold. */
  private async step(given: Json, frame: Frame, label: string, declared?: ReadonlyMap<string, Entry>): Promise<Bound | null> {
    this.count(label)
    // a definer value means its output, a step (DS-26.3)
    const defined = await definedAs(await this.reading(), given, 'core:step')
    if ('refusals' in defined) throw new Failed(defined.refusals, label)
    const raw = defined.value
    const step: JsonObject = typeof raw === 'string' ? { '@extends': raw } : isObject(raw) ? raw : {}
    const path = step['@extends']
    if (typeof path !== 'string') throw new Failed([refusal('not_valid', 'DS-24.6', [], { reason: 'a step is a function path, or an object with @extends' })], label)
    const problem = functionPathProblem(path)
    if (problem !== undefined) throw new Failed([refusal('not_valid', 'DS-24.8', [], { path, reason: problem })], label)
    // what the step sets, with the frame each value is read in; a declaration's own values come first (DS-24.5)
    const entries = new Map<string, Entry>()
    for (const [key, value] of Object.entries(step)) if (!CONTROL.has(key)) entries.set(key, { raw: value as Json, frame })
    for (const [key, entry] of declared ?? []) entries.set(key, entry)

    const once = async (names: Map<string, Bound | null>): Promise<Bound | null> => {
      const inner: Frame = { ...frame, names }
      if (step['@if'] !== undefined && step['@if'] !== null) {
        const holds = await this.holds(step['@if'] as Json, inner, label)
        if (!holds) return null
      }
      const withEach = new Map([...entries].map(([key, entry]) => [key, entry.frame === frame ? { raw: entry.raw, frame: inner } : entry]))
      return this.call(path, inner, withEach, label)
    }
    const optional = step['@optional'] === true
    const guarded = async (names: Map<string, Bound | null>): Promise<Bound | null> => {
      if (!optional) return once(names)
      const mark = this.staged.mark()
      const part = this.parts.length
      try {
        return await once(names)
      } catch (error) {
        if (!(error instanceof Failed)) throw error
        // skipped, with what it wrote in this part; a part already written stays (DS-24.17, DS-24.26)
        if (this.parts.length === part) this.staged.rollback(mark)
        this.skipped.push({ step: error.step, refusals: error.refusals })
        return null
      }
    }

    let result: Bound | null
    if (step['@of'] !== undefined && step['@of'] !== null) {
      const items = await this.items(step['@of'] as Json, frame, label)
      const name = typeof step['@each'] === 'string' ? step['@each'] : 'item'
      result = null
      for (const item of items) {
        this.count(label)
        // each item fails or is skipped by itself; the result is that of the last one (DS-24.17)
        result = await guarded(new Map([...frame.names, [name, item]]))
      }
    } else result = await guarded(frame.names)
    if (typeof step['@result'] === 'string') frame.names.set(step['@result'], result)
    return result
  }

  /** The items of `@of` (DS-24.2): of a list neuron, or of an inline list, at most 1,000 (DS-24.19). */
  private async items(source: Json, frame: Frame, label: string): Promise<Bound[]> {
    if (isQueryValue(source)) {
      // a query goes wherever a list does, bound where the step stands (DS-25.14)
      const at = await this.reading()
      const start = await this.start(at, frame)
      const bound = await this.guard(label, async () => bindQuery(at, source, start, await this.scope(at, frame), this.budget))
      if (!bound.ok) throw new Failed(bound.refusals, label)
      const found = await runQuery(at, this.lookups, bound.value, { offset: 0, limit: MAX_ITEMS + 1 })
      if (!found.ok) throw new Failed(found.refusals, label)
      if (found.value.ids.length > MAX_ITEMS) throw new Failed([refusal('too_long', 'DS-24.19', ['@of'], { limit: MAX_ITEMS })], label)
      return found.value.ids.map((id) => ({ kind: 'neuron', id }))
    }
    const path = typeof source === 'string' ? soleePath(source) : undefined
    if (path === undefined) throw new Failed([refusal('not_valid', 'DS-23.25', ['@of'], { type: 'core:source' })], label)
    const reading = await this.reading()
    const reached = await this.reach(reading, frame, path, label)
    if (reached === null) return []
    if (reached.kind === 'value') {
      if (!Array.isArray(reached.value)) throw new Failed([refusal('not_valid', 'DS-24.2', ['@of'], { reason: 'a list or an inline list' })], label)
      const type = typeof reached.declaration['@items_extend'] === 'string' ? (reached.declaration['@items_extend'] as string) : 'core:primitive'
      if (reached.value.length > MAX_ITEMS) throw new Failed([refusal('too_long', 'DS-24.19', ['@of'], { limit: MAX_ITEMS })], label)
      // DS-16.22: an item that is the id of a data or local neuron is that neuron, so a step may run on it
      const chain = chainOf(reading.snapshot, type)
      const ids = chain.ok && (chain.chain.includes('core:data-neuron-id') || chain.chain.includes('core:local-neuron-id'))
      return (reached.value as Json[]).map((value) => (ids && typeof value === 'string' ? { kind: 'neuron', id: value } : { kind: 'value', value, type }))
    }
    if (!Lists.isList(reached) || reading.lists === undefined) throw new Failed([refusal('not_valid', 'DS-24.2', ['@of'], { reason: 'a list or an inline list' })], label)
    const items: Bound[] = []
    let after: string | undefined
    while (true) {
      const page = await reading.lists.items(reached, after === undefined ? { limit: 100 } : { limit: 100, after })
      for (const item of page.items) items.push({ kind: 'neuron', id: item.id })
      if (items.length > MAX_ITEMS) throw new Failed([refusal('too_long', 'DS-24.19', ['@of'], { limit: MAX_ITEMS })], label)
      if (page.next === null) return items
      after = page.next
    }
  }

  /** Finds the function a path names on what it reaches (DS-24.8), and calls it. */
  private async call(path: string, frame: Frame, entries: ReadonlyMap<string, Entry>, label: string): Promise<Bound | null> {
    const { prefix, name, isId } = splitFunctionPath(path)
    let target: Bound = frame.on
    if (prefix !== '') {
      const reading = await this.reading()
      const reached = await this.reach(reading, frame, prefix, label)
      // a path that reaches nothing fails (DS-24.17)
      if (reached === null) throw new Failed([refusal('nothing_there', 'DS-24.17', [], { path })], label)
      target = boundOf(reached)
      // DS-16.22: one that ends at the id of a data or local neuron runs on that neuron, as a path that goes on does
      if (target.kind === 'value' && typeof target.value === 'string' && (idForm(target.value) === 'data' || isLocalId(target.value))) {
        const chain = chainOf(reading.snapshot, target.type)
        if (chain.ok && (chain.chain.includes('core:data-neuron-id') || chain.chain.includes('core:local-neuron-id'))) {
          if ((await reading.neuron(target.value)) === undefined) throw new Failed([refusal('nothing_there', 'DS-24.17', [], { path })], label)
          target = { kind: 'neuron', id: target.value }
        }
      }
    }
    const callable = await this.lookup(name, isId, target)
    if (callable === undefined) throw new Failed([refusal('unknown_function', 'DS-24.17', [], { path })], label)
    return this.invoke(callable, name, target, entries, label, frame.fn)
  }

  /** What a name means on what a step runs on (DS-24.8, DS-9.7): a function of its namespace, `@check` and `@return` anywhere. */
  private async lookup(name: string, isId: boolean, target: Bound): Promise<Callable | undefined> {
    const reading = await this.reading()
    if (isId) {
      await reading.stored(name)
      const chain = chainOf(reading.snapshot, name)
      return chain.ok && chain.chain.includes('core:function') ? { kind: 'definition', id: name } : undefined
    }
    const anywhere = ANYWHERE.get(name)
    if (anywhere !== undefined) return { kind: 'definition', id: anywhere }
    let declaration: Json | undefined
    let holder: string
    if (target.kind === 'neuron') {
      const thing = await reading.neuron(target.id)
      if (thing === undefined) return undefined
      holder = thing.id
      const base = reading.judge.resolve(thing.judged.extends)
      // a data neuron's own @functions apply to it alone (DS-24.5)
      const functions = thing.id.startsWith('data:') ? applyLayer(reading.snapshot, base, thing.stored, true).resolved.functions : base?.functions
      declaration = functions?.get(name)
    } else {
      holder = target.type
      declaration = reading.judge.resolve(target.type)?.functions.get(name)
    }
    if (declaration === undefined) return undefined
    if (Array.isArray(declaration)) return { kind: 'inline', definition: { '@steps': declaration }, holder }
    if (isObject(declaration) && Object.hasOwn(declaration, '@steps')) return { kind: 'inline', definition: declaration, holder }
    if (typeof declaration === 'string') return { kind: 'step', step: { '@extends': declaration }, holder }
    if (isObject(declaration) && typeof declaration['@extends'] === 'string') return { kind: 'step', step: declaration, holder }
    return undefined
  }

  /** Calls a function on what it runs on, with what the step sets. */
  private async invoke(callable: Callable, name: string, target: Bound, entries: ReadonlyMap<string, Entry>, label: string, callerFn: string | undefined): Promise<Bound | null> {
    // a function that reaches itself on the same neuron fails, and so does calling more than 8 deep (DS-13.7, DS-24.19)
    const key = `${callable.kind === 'definition' ? callable.id : `${callable.holder} ${name}`} on ${target.kind === 'neuron' ? target.id : `${target.origin?.neuron ?? ''}.${target.origin?.field ?? ''}`}`
    if (this.stack.includes(key)) throw new Failed([refusal('not_valid', 'DS-13.7', [], { reason: 'a function that reaches itself', function: name })], label)
    // a function with steps calls others; the core's, with code, call none (DS-24.19)
    const steps = callable.kind === 'inline' || (callable.kind === 'definition' && !CORE.has(callable.id))
    if (steps && this.depth >= MAX_CALL_DEPTH) throw new Failed([refusal('too_deep', 'DS-24.19', [], { limit: MAX_CALL_DEPTH })], label)
    this.stack.push(key)
    if (steps) this.depth += 1
    try {
      if (callable.kind === 'step') {
        // a declaration that is a step: the function has the inputs the step does not set (DS-24.5)
        // a core function's declaration is how it is found, not a function that runs it (DS-24.12)
        const own: Frame = { on: target, names: new Map(), fn: name.startsWith('@') ? callerFn : name }
        const caller = new Map([...entries].filter(([key]) => !Object.hasOwn(callable.step, key)))
        return await this.step(callable.step, own, `${label} › ${name}`, caller)
      }
      if (callable.kind === 'definition' && CORE.has(callable.id)) return await this.core(callable.id, target, entries, label, callerFn)
      return await this.custom(callable, name, target, entries, label)
    } finally {
      this.stack.pop()
      if (steps) this.depth -= 1
    }
  }

  /** A custom function (DS-24.3, DS-24.5): its inputs parsed, then its steps in order (DS-24.7). */
  private async custom(callable: Callable, name: string, target: Bound, entries: ReadonlyMap<string, Entry>, label: string): Promise<Bound | null> {
    const reading = await this.reading()
    // the definitions the function and what it runs on name, gathered into the reading
    await reading.stored(callable.kind === 'definition' ? callable.id : callable.holder)
    if (target.kind === 'neuron') await reading.neuron(target.id)
    const { fields, parameters, steps } = this.definitionOf(reading, callable)
    await this.runsOn(reading, String(parameters.get('@runs_on') ?? 'core:neuron'), target, label)
    const inputs = [...fields.values()].filter((field) => !field.name.startsWith('@'))
    // an event's function with exactly one input its step does not set: the item, or the thing the element shows (DS-23.24)
    const unset = inputs.filter((field) => !entries.has(field.name))
    const filled = new Map(entries)
    if (this.fill !== undefined && this.depth === 1 && unset.length === 1) filled.set((unset[0] as Field).name, { raw: jsonOf(this.fill), frame: { on: target, names: new Map(), fn: name, literal: true } })
    const names = new Map<string, Bound | null>()
    for (const field of inputs) names.set(field.name, await this.input(reading, field, filled.get(field.name), label))
    const frame: Frame = { on: target, names, fn: name }
    // the report is that of the function the run runs, the outermost one (DS-24.21)
    if (this.depth === 1 && typeof parameters.get('@report') === 'string') this.report = { template: parameters.get('@report') as string, frame }
    let result: Bound | null = null
    for (const [index, step] of steps.entries()) {
      try {
        result = await this.step(step, frame, `${name} › ${index + 1}`)
      } catch (error) {
        // @return ends the function that holds the step, well (DS-24.12)
        if (error instanceof Returned) return error.value
        throw error
      }
    }
    return result
  }

  /** A function's inputs, parameters and steps: in place, or of a custom function and its chain (DS-24.3). */
  private definitionOf(reading: Reading, callable: Callable): { fields: ReadonlyMap<string, Field>; parameters: ReadonlyMap<string, Json>; steps: readonly Json[] } {
    if (callable.kind === 'inline') {
      const base = reading.judge.resolve(typeof callable.definition['@extends'] === 'string' ? callable.definition['@extends'] : 'core:function')
      const own = { _id: 'def:00000000-0000-7000-8000-000000000000', '@fields': callable.definition['@fields'] ?? null } as unknown as StoredNeuron
      const fields = applyLayer(reading.snapshot, base, own, false).resolved.fields
      const parameters = new Map(Object.entries(callable.definition).filter(([key]) => key.startsWith('@')) as [string, Json][])
      return { fields, parameters, steps: (callable.definition['@steps'] as Json[] | undefined) ?? [] }
    }
    const id = (callable as { id: string }).id
    const chain = chainOf(reading.snapshot, id)
    const members = chain.ok ? chain.chain : [id]
    const parameters = new Map<string, Json>()
    let steps: readonly Json[] = []
    for (const member of [...members].reverse()) {
      const stored = reading.snapshot.storedForm(member)
      if (stored === undefined) continue
      for (const [key, value] of Object.entries(stored)) if (key.startsWith('@') && key !== '@fields' && key !== '@extends') parameters.set(key, value as Json)
      if (Array.isArray(stored['@steps'])) steps = stored['@steps'] as Json[]
    }
    return { fields: reading.judge.resolve(id)?.fields ?? new Map(), parameters, steps }
  }

  /** DS-24.17: what a function runs on implements its `@runs_on`. */
  private async runsOn(reading: Reading, runsOn: string, target: Bound, label: string): Promise<void> {
    let chain: readonly string[] = []
    if (target.kind === 'neuron') chain = (await reading.neuron(target.id))?.judged.chain ?? []
    else {
      const of = chainOf(reading.snapshot, target.type)
      chain = of.ok ? of.chain : []
    }
    if (runsOn === 'core:neuron' ? target.kind !== 'neuron' : !chain.includes(runsOn)) throw new Failed([refusal('not_valid', 'DS-24.17', [], { reason: 'what it runs on does not implement @runs_on', runs_on: runsOn })], label)
  }

  /**
   * An input or a parameter (DS-24.10): what the step sets, evaluated as DS-23.9 says and parsed into its declaration;
   * or its default; `null` when nullable; and otherwise the step fails.
   */
  private async input(reading: Reading, field: Field, entry: Entry | undefined, label: string): Promise<Bound | null> {
    if (entry === undefined || entry.raw === undefined) {
      if (field.kind === 'inline') {
        const configured = reading.judge.primitives.configure(field.declaration)
        if (configured.ok && configured.value.default !== undefined) return configured.value.default === null ? null : { kind: 'value', value: configured.value.default, type: field.type }
      }
      if (field.declaration['@nullable'] === true) return null
      throw new Failed([refusal('required', 'DS-24.10', [field.name], { field: field.name })], label)
    }
    const value = await this.evaluate(reading, entry, field, label)
    if (value === null) {
      if (field.declaration['@nullable'] === true) return null
      if (field.kind === 'inline') {
        const configured = reading.judge.primitives.configure(field.declaration)
        if (configured.ok && configured.value.default !== undefined && configured.value.default !== null) return { kind: 'value', value: configured.value.default, type: field.type }
      }
      throw new Failed([refusal('required', 'DS-24.10', [field.name], { field: field.name })], label)
    }
    if (field.kind === 'relation') {
      const id = value.kind === 'neuron' ? value.id : typeof value.value === 'string' ? value.value : undefined
      if (id === undefined) throw new Failed([refusal('wrong_form', 'DS-24.10', [field.name], { type: 'core:data-neuron-id' })], label)
      const neuron = await reading.neuron(id)
      if (neuron === undefined || (field.type !== 'core:neuron' && !neuron.judged.chain.includes(field.type))) throw new Failed([refusal('missing_target', 'DS-24.10', [field.name], { id })], label)
      return { kind: 'neuron', id }
    }
    if (value.kind === 'neuron') {
      // a neuron set where a value goes: its text, when the field takes text (DS-16.10)
      const text = await reading.text(await reading.neuron(value.id) ?? null)
      if (!text.ok) throw new Failed(text.refusals.map((one) => ({ ...one, at: [field.name, ...one.at] })), label)
      return this.parsed(reading, field, text.value, label)
    }
    return this.parsed(reading, field, value.value, label)
  }

  private async parsed(reading: Reading, field: Field, value: Json, label: string): Promise<Bound | null> {
    const parsed = await reading.parser.field(value, field)
    if (!parsed.ok) throw new Failed(parsed.refusals.map((one) => ({ ...one, at: [field.name, ...one.at] })), label)
    if (parsed.value instanceof Draft) throw new Failed([refusal('not_allowed', 'DS-19.20', [field.name], { rule: 'DS-19.20' })], label)
    return parsed.value === null ? null : { kind: 'value', value: parsed.value, type: field.type }
  }

  /**
   * A value a step sets (DS-24.10, DS-23.9): a string is a template, whose single `${path}` gives its result where the
   * type is no text; an object with `@extends` a conversion; any other JSON as it is. Sources, conditions, step lists and
   * ids are never templates.
   */
  private async evaluate(reading: Reading, entry: Entry, field: { readonly type: string; readonly name: string }, label: string): Promise<Bound | null> {
    const raw = entry.raw
    if (raw === null) return null
    const chain = chainOf(reading.snapshot, field.type)
    const types = chain.ok ? chain.chain : []
    // a neuron named at run time: exactly one ${path}, which gives the id of the neuron it reaches (DS-24.10)
    if (entry.frame.literal !== true && types.includes('core:neuron-id') && typeof raw === 'string') {
      const parts = parseTemplate(raw)
      const [sole] = parts.ok ? parts.value : []
      if (parts.ok && parts.value.length === 1 && sole?.kind === 'path') {
        const reached = await this.reach(reading, entry.frame, sole.path, label)
        if (reached === null) return null
        return { kind: 'value', value: reached.kind === 'neuron' ? reached.id : (reached.value as Json), type: field.type }
      }
    }
    if (entry.frame.literal === true || PLAIN.some((type) => types.includes(type))) return { kind: 'value', value: raw, type: field.type }
    if (typeof raw === 'string') {
      const parts = parseTemplate(raw)
      if (!parts.ok) throw new Failed([refusal('not_valid', 'DS-16.19', [field.name], { reason: parts.reason })], label)
      const [only] = parts.value
      if (parts.value.length === 1 && only?.kind === 'path' && !types.includes('core:string')) {
        const reached = await this.reach(reading, entry.frame, only.path, label)
        return reached === null ? null : boundOf(reached)
      }
      const start = await this.start(reading, entry.frame)
      const rendered = await this.guard(label, async () => reading.template(start, raw, this.budget, await this.scope(reading, entry.frame)))
      if (!rendered.ok) throw new Failed(rendered.refusals.map((one) => ({ ...one, at: [field.name, ...one.at] })), label)
      return rendered.value === null ? null : { kind: 'value', value: rendered.value, type: field.type }
    }
    if (isObject(raw) && typeof raw['@extends'] === 'string') {
      const start = await this.start(reading, entry.frame)
      const converted = await this.guard(label, async () => reading.conversion(start, raw, this.budget, await this.scope(reading, entry.frame)))
      if ('refusals' in converted) throw new Failed(converted.refusals.map((one) => ({ ...one, at: [field.name, ...one.at] })), label)
      if ('json' in converted) return converted.json === null ? null : { kind: 'value', value: converted.json, type: field.type }
      return converted.thing === null ? null : boundOf(converted.thing)
    }
    return { kind: 'value', value: raw, type: field.type }
  }

  /** A value dictionary (DS-24.12): each value evaluated by the field of the shape it goes to, a relation as an id. */
  private async dictionary(reading: Reading, entry: Entry | undefined, shape: ReadonlyMap<string, Field>, label: string): Promise<JsonObject> {
    if (entry === undefined || entry.raw === null) return {}
    if (!isObject(entry.raw)) throw new Failed([refusal('wrong_form', 'DS-24.12', ['@values'], { type: 'core:value-dictionary' })], label)
    const out: Record<string, Json> = {}
    for (const [name, raw] of Object.entries(entry.raw)) {
      const field = shape.get(name)
      const type = field?.type ?? 'core:primitive'
      const value = await this.evaluate(reading, { raw: raw as Json, frame: entry.frame }, { type: field?.kind === 'relation' ? 'core:neuron' : type, name }, label)
      if (value === null) out[name] = null
      else if (value.kind === 'neuron') out[name] = field === undefined || field.kind === 'relation' || name === '@parent' ? value.id : ((await reading.text(await reading.neuron(value.id) ?? null)) as { value: Json }).value ?? null
      else out[name] = value.value
    }
    return out
  }

  // ---- the core's functions (DS-24.12)

  private async core(id: string, target: Bound, entries: ReadonlyMap<string, Entry>, label: string, callerFn: string | undefined): Promise<Bound | null> {
    const reading = await this.reading()
    await reading.neuron(target.kind === 'neuron' ? target.id : (target.origin?.neuron ?? ''))
    const fields = new Map([...(reading.judge.resolve(id)?.fields ?? [])].filter(([, field]) => field.declaredBy !== 'core:neuron' && field.declaredBy !== 'core:function'))
    const runsOn = String(reading.snapshot.storedForm(id)?.['@runs_on'] ?? 'core:neuron')
    if (!['core:function-check', 'core:function-return', 'core:function-find', 'core:function-set-local', 'core:function-navigate', 'core:function-push-local', 'core:function-pop-local', 'core:function-remove-local'].includes(id)) await this.runsOn(reading, runsOn, target, label)
    const param = async (name: string): Promise<Bound | null> => this.input(reading, fields.get(name) as Field, entries.get(name), label)
    const string = async (name: string): Promise<string | null> => {
      const value = await param(name)
      return value === null ? null : value.kind === 'neuron' ? value.id : (value.value as string)
    }
    const neuronId = (bound: Bound): string => (bound.kind === 'neuron' ? bound.id : (bound.origin?.neuron as string))
    return this.writing(label, async () => {
      switch (id) {
        case 'core:function-set': {
          const neuron = await this.stored(neuronId(target), label)
          const values = await this.dictionary(reading, entries.get('@values'), await this.shape(reading, neuron._id), label)
          return ref(await this.writer.update(neuron._id, neuron._rev, values))
        }
        case 'core:function-create': {
          const definition = (await string('@definition')) as string
          const values = await this.dictionary(reading, entries.get('@values'), reading.judge.resolve(definition)?.fields ?? new Map(), label)
          const local = await param('@local')
          if (local?.kind === 'value' && local.value === true) return this.createLocal(reading, definition, values, label)
          return ref(await this.writer.create(definition, values))
        }
        case 'core:function-add-field': {
          // DS-24.30: its key the name in lower case words joined by _, its label the name as written; with no name, its
          // type (DS-14.8); a key the neuron or its chain declares already is refused
          const name = ((await string('@name')) ?? '').trim()
          // on a definition given, never on the neuron it runs on, and never required there: it has no value to give
          const into = await string('@definition')
          const neuron = await this.stored(into ?? neuronId(target), label)
          // any ready-made widget when it names no kind of one (DS-28.9)
          const holds = (await string('@target')) ?? 'core:widget-preset'
          const kinds: Record<string, JsonObject> = {
            text: { '@extends': 'core:string', '@max': 1000 },
            long_text: { '@extends': 'core:string', '@max': 10000, '@multiline': true },
            number: { '@extends': 'core:number' },
            yes_no: { '@extends': 'core:boolean' },
            date: { '@extends': 'core:date' },
            year_date: { '@extends': 'core:year-date' },
            location: { '@extends': 'core:location' },
            relation: { '@extends': holds },
            list: { '@extends': 'core:list', '@items_extend': holds },
          }
          const kindName = (await string('@kind')) ?? 'text'
          const kind = kinds[kindName] ?? kinds['text']!
          // with no name, keyed by its type, which the key gives: a list of what it holds as T[] (DS-14.8)
          const typed = name === ''
          const key = typed
            ? kindName === 'list'
              ? `${holds}[]`
              : String(kind['@extends'])
            : name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^(?=[0-9])/, 'f_')
          if (!typed && (key === '' || !isMemberName(key))) throw new Failed([refusal('not_valid', 'DS-24.30', ['@name'], { type: 'core:member-name', name })], label)
          const thing = await reading.neuron(neuron._id)
          if (thing?.judged.fields.has(key) === true) throw new Failed([refusal('not_valid', 'DS-24.30', ['@name'], { reason: typed ? 'a field of that type' : 'a field of that name', key })], label)
          // a required field has its value at once; a list is never required, it starts empty
          const required = into === null && kindName !== 'list' && (await param('@required'))?.kind === 'value' && ((await param('@required')) as { value: Json }).value === true
          const given = await param('@value')
          let value: Json = given === null ? null : given.kind === 'neuron' ? given.id : given.value
          if (required && kindName === 'yes_no' && value === null) value = false
          if (required && (value === null || value === '')) throw new Failed([refusal('required', 'DS-24.30', ['@value'], { field: key })], label)
          const own = isObject(neuron['@fields']) ? (neuron['@fields'] as JsonObject) : {}
          // keyed by its type, the key gives it: no @extends, nor what a list holds, beside it
          const { '@extends': _type, '@items_extend': _holds, ...settings } = kind
          const declaration: JsonObject = { ...(typed ? settings : kind), ...(required ? {} : { '@nullable': true }), ...(!typed && name !== key ? { '@label': name } : {}) }
          return ref(await this.writer.update(neuron._id, neuron._rev, { '@fields': { ...own, [key]: declaration }, ...(required ? { [key]: value } : {}) }))
        }
        case 'core:function-set-field-required':
        case 'core:function-remove-field': {
          // DS-24.35, DS-24.36: a field of the definition's own, never one of a definition it extends
          const definition = await this.stored((await string('@definition')) as string, label)
          const field = (await string('@field')) as string
          const own = isObject(definition['@fields']) ? (definition['@fields'] as JsonObject) : {}
          const declared = own[field]
          if (!isObject(declared)) throw new Failed([refusal('not_valid', 'DS-24.35', ['@field'], { reason: 'no field of its own', field })], label)
          if (id === 'core:function-remove-field') {
            const { [field]: _gone, ...rest } = own
            return ref(await this.writer.update(definition._id, definition._rev, { '@fields': rest }))
          }
          const bound = await param('@required')
          const required = bound?.kind === 'value' ? bound.value !== false : true
          const { '@nullable': _nullable, ...kept } = declared as JsonObject
          return ref(await this.writer.update(definition._id, definition._rev, { '@fields': { ...own, [field]: required ? kept : { ...kept, '@nullable': true } } }))
        }
        case 'core:function-consolidate': {
          // DS-24.34: the kinds it is, nearest first, of which `@off` are left out, their fields its own; its fields of its
          // own but those removed, which stay its own, are the new definition's, which extends the nearest kind kept
          const widget = await this.stored(neuronId(target), label)
          const thing = await reading.neuron(widget._id)
          const name = ((await string('@name')) ?? '').trim()
          if (name === '') throw new Failed([refusal('required', 'DS-24.34', ['@name'], { field: '@name' })], label)
          const listOf = async (key: string): Promise<string[]> => {
            const bound = await param(key)
            return bound?.kind === 'value' && Array.isArray(bound.value) ? (bound.value as Json[]).filter((one): one is string => typeof one === 'string') : []
          }
          const removed = new Set(await listOf('@removed'))
          const required = new Set(await listOf('@required'))
          const offBound = await param('@off')
          const extendsId = String(widget['@extends'] ?? 'core:widget-preset')
          const chain = chainOf(reading.snapshot, extendsId)
          const kinds = chain.ok ? chain.chain.filter((id) => !['core:neuron', 'core:widget', 'core:widget-preset'].includes(id)) : []
          const off = Math.min(offBound?.kind === 'value' && typeof offBound.value === 'number' ? offBound.value : 0, kinds.length)
          const dropped = new Set(kinds.slice(0, off))
          const parent = kinds[off] ?? 'core:widget-preset'
          const own = isObject(widget['@fields']) ? (widget['@fields'] as JsonObject) : {}
          const fields: Record<string, Json> = {}
          const stays: Record<string, Json> = {}
          for (const [key, field] of thing?.judged.fields ?? new Map()) {
            if (key.startsWith('@') || field.declaration['@local'] === true) continue
            const mine = field.declaredBy === widget._id
            if (!mine && !dropped.has(field.declaredBy)) continue
            const declaration = mine && isObject(own[key]) ? (own[key] as JsonObject) : field.declaration
            if (mine && removed.has(key)) {
              stays[key] = declaration
              continue
            }
            if (!required.has(key)) {
              fields[key] = declaration
              continue
            }
            // a required field is one it has a value for already (DS-24.30)
            const value = thing?.judged.values.get(key)?.value
            if (value === null || value === undefined || value === '') throw new Failed([refusal('required', 'DS-24.34', ['@required'], { field: key })], label)
            const { '@nullable': _nullable, ...rest } = declaration
            fields[key] = rest
          }
          const icon = await string('@icon')
          const made = await this.writer.create(parent, { '@name': name, '@fields': { ...(icon === null ? {} : { '@icon': { '@default': icon } }), ...fields } }, { as: 'definition' })
          const now = await this.stored(widget._id, label)
          await this.writer.update(now._id, now._rev, { '@extends': made.id, '@fields': stays })
          // the result is the definition made (DS-24.34)
          return { kind: 'neuron', id: made.id }
        }
        case 'core:function-add-item': {
          // DS-24.33: the list the field names, made the first time of what the field's list holds, then the item in it
          const neuron = await this.stored(neuronId(target), label)
          const field = (await string('@field')) as string
          const item = (await string('@item')) as string
          const declared = (await reading.neuron(neuron._id))?.judged.fields.get(field)
          const types = declared === undefined ? undefined : chainOf(reading.snapshot, declared.type)
          if (declared?.kind !== 'relation' || types === undefined || !types.ok || !types.chain.includes('core:list')) {
            throw new Failed([refusal('not_valid', 'DS-24.33', ['@field'], { reason: 'no field that names a list', field })], label)
          }
          let list = typeof neuron[field] === 'string' ? (neuron[field] as string) : undefined
          if (list === undefined) {
            const holds = declared.declaration['@items_extend']
            list = (await this.writer.create('core:list', typeof holds === 'string' ? { '@items_extend': holds } : {})).id
            const now = await this.stored(neuron._id, label)
            await this.writer.update(now._id, now._rev, { [field]: list })
          }
          return ref(await this.writer.create('core:list-entry', { '@parent': list, '@item': item }, { place: 'last' }))
        }
        case 'core:function-mention': {
          // DS-24.31: the mark put at its place in a neuron string of the neuron, which names a data neuron there is
          const neuron = await this.stored(neuronId(target), label)
          const field = (await string('@field')) as string
          const mentioned = (await string('@target')) as string
          const at = (await param('@at')) as { value: Json }
          const thing = await reading.neuron(neuron._id)
          const declared = thing?.judged.fields.get(field)
          const types = declared === undefined ? undefined : chainOf(reading.snapshot, declared.type)
          if (declared?.kind !== 'inline' || types === undefined || !types.ok || !types.chain.includes('core:neuron-string')) {
            throw new Failed([refusal('not_valid', 'DS-24.31', ['@field'], { type: 'core:neuron-string', field })], label)
          }
          const named = await reading.neuron(mentioned)
          if (named === undefined) throw new Failed([refusal('missing_target', 'DS-24.31', ['@target'], { id: mentioned })], label)
          // a field it reads is one the neuron has
          const reads = await string('@reads')
          if (reads !== null && !named.judged.fields.has(reads)) throw new Failed([refusal('not_valid', 'DS-24.31', ['@reads'], { reason: 'no field of that name', field: reads })], label)
          const now = thing?.judged.values.get(field)?.value
          const put = insertMark(typeof now === 'string' ? now : '', at.value as number, mentioned, reads)
          if (!put.ok) throw new Failed([refusal('not_valid', 'DS-24.31', ['@at'], { reason: put.reason })], label)
          return ref(await this.writer.update(neuron._id, neuron._rev, { [field]: put.value }))
        }
        case 'core:function-set-new': {
          // DS-24.32: a field that names a neuron, of a type the new one implements
          const neuron = await this.stored(neuronId(target), label)
          const field = (await string('@field')) as string
          const definition = (await string('@definition')) as string
          const declared = (await reading.neuron(neuron._id))?.judged.fields.get(field)
          const types = declared === undefined ? undefined : chainOf(reading.snapshot, declared.type)
          const names = declared !== undefined && types !== undefined && types.ok && (declared.kind === 'relation' || (declared.kind === 'inline' && types.chain.includes('core:data-neuron-id')))
          if (!names) throw new Failed([refusal('not_valid', 'DS-24.32', ['@field'], { reason: 'no field that names a neuron', field })], label)
          const made = chainOf(reading.snapshot, definition)
          if (declared.kind === 'relation' && (!made.ok || !made.chain.includes(declared.type))) {
            throw new Failed([refusal('not_valid', 'DS-24.32', ['@definition'], { reason: 'not of the type of the field', type: declared.type, definition })], label)
          }
          const values = await this.dictionary(reading, entries.get('@values'), reading.judge.resolve(definition)?.fields ?? new Map(), label)
          const created = await this.writer.create(definition, values)
          const now = await this.stored(neuron._id, label)
          await this.writer.update(now._id, now._rev, { [field]: created.id })
          return ref(created)
        }
        case 'core:function-delete': {
          // DS-29.12: a local neuron is forgotten at once, as a local write is (DS-29.6)
          if (isLocalId(neuronId(target))) {
            const locals = this.copy().locals
            if (locals !== undefined) await deleteLocal(locals, neuronId(target))
            return null
          }
          const neuron = await this.stored(neuronId(target), label)
          await this.writer.delete(neuron._id, neuron._rev)
          return null
        }
        case 'core:function-restore': {
          const neuron = await this.stored((await string('@id')) as string, label, true)
          return ref(await this.writer.restore(neuron._id, neuron._rev))
        }
        case 'core:function-log': {
          // without @event_type, the name of the function that runs it, or @log (DS-24.12)
          const eventType = (await string('@event_type')) ?? callerFn ?? '@log'
          return ref(await this.writer.log(neuronId(target), eventType, (await string('@message')) ?? ''))
        }
        case 'core:function-add': {
          const item = (await string('@item')) as string
          return ref(await this.writer.create('core:list-entry', { '@parent': neuronId(target), '@item': item }, { place: ((await string('@place')) ?? 'last') as Place }))
        }
        case 'core:function-add-new': {
          const list = neuronId(target)
          const definition = (await string('@definition')) ?? String((await reading.neuron(list))?.judged.values.get('@items_extend')?.value ?? 'core:neuron')
          const values = await this.dictionary(reading, entries.get('@values'), reading.judge.resolve(definition)?.fields ?? new Map(), label)
          const place = ((await string('@place')) ?? 'last') as Place
          if ((await param('@own'))?.kind === 'value' && ((await param('@own')) as { value: Json }).value === true) return ref(await this.writer.create(definition, { ...values, '@parent': list }, { place }))
          const made = await this.writer.create(definition, values)
          await this.writer.create('core:list-entry', { '@parent': list, '@item': made.id }, { place })
          return { kind: 'neuron', id: made.id }
        }
        case 'core:function-remove': {
          const list = neuronId(target)
          const item = (await string('@item')) as string
          const entry = await this.staged.get(listEntryId(list, item), false)
          if (entry !== undefined && (entry['@deleted_at'] ?? null) === null) await this.writer.delete(entry._id, entry._rev)
          else {
            const child = await this.staged.get(item, false)
            if (child === undefined || child['@parent'] !== list) throw new Failed([refusal('nothing_there', 'DS-22.10', [], { list, item })], label)
            await this.writer.update(child._id, child._rev, { '@parent': null })
          }
          return { kind: 'neuron', id: item }
        }
        case 'core:function-set-markdown': {
          // DS-30.12: the text split at its headings; each section matched to one it was, and only what changed written
          const list = neuronId(target)
          const thing = await reading.neuron(list)
          if (thing === undefined || reading.lists === undefined) throw new Failed([refusal('nothing_there', 'DS-30.12', [], { list })], label)
          const written = (await string('@text')) ?? ''
          const base = await string('@base')
          const ids: string[] = []
          const before: string[] = []
          let after_: string | undefined
          while (true) {
            const page = await reading.lists.items(thing, after_ === undefined ? { limit: 500 } : { limit: 500, after: after_ })
            for (const item of page.items) {
              // a section is the list's own: one it names by an entry is not one it keeps
              const stored = await this.staged.get(item.id, false)
              if (stored === undefined || stored['@parent'] !== list) continue
              ids.push(item.id)
              before.push(typeof stored['core:markdown'] === 'string' ? stored['core:markdown'] : '')
            }
            if (page.next === null) break
            after_ = page.next
          }
          // DS-30.14: written from a text that is not what is stored now, what changed since is merged in
          const text = base === null ? written : mergeText(base, written, joinSections(before))
          const sections = text === '' ? [] : splitSections(text)
          const matched = matchSections(before, sections)
          let previous: string | null = null
          let furthest = -1
          for (const [index, section] of sections.entries()) {
            const old = matched[index] ?? null
            const value = section === '' ? null : section
            if (old === null) {
              const made = await this.writer.create('core:markdown-section', { '@parent': list, 'core:markdown': value }, { place: previous === null ? 'first' : { after: previous } })
              previous = made.id
              continue
            }
            const id = ids[old]!
            if (before[old] !== section) {
              const stored = await this.stored(id, label)
              await this.writer.update(stored._id, stored._rev, { 'core:markdown': value })
            }
            // one that moved goes after the one before it now
            if (old < furthest) {
              const stored = await this.stored(id, label)
              await this.writer.move(stored._id, stored._rev, previous === null ? 'first' : { after: previous })
            }
            furthest = Math.max(furthest, old)
            previous = id
          }
          const kept = new Set(matched.filter((one): one is number => one !== null))
          for (const [index, id] of ids.entries()) {
            if (kept.has(index)) continue
            const stored = await this.stored(id, label)
            await this.writer.delete(stored._id, stored._rev)
          }
          return { kind: 'neuron', id: list }
        }
        case 'core:function-move': {
          const list = neuronId(target)
          const item = (await string('@item')) as string
          const placeOf = async (other: string): Promise<string> => ((await this.staged.get(other, false))?.['@parent'] === list ? other : listEntryId(list, other))
          const before = await string('@before')
          const after = await string('@after')
          const place: Place = before !== null ? { before: await placeOf(before) } : after !== null ? { after: await placeOf(after) } : (((await string('@place')) ?? 'last') as 'first' | 'last')
          const moving = await this.stored(await placeOf(item), label)
          await this.writer.move(moving._id, moving._rev, place)
          return { kind: 'neuron', id: item }
        }
        case 'core:function-increment':
        case 'core:function-decrement':
        case 'core:function-toggle': {
          // it runs on an inline field of a neuron (DS-24.13), from the value in the copy (DS-24.23)
          if (target.kind !== 'value' || target.origin === undefined) throw new Failed([refusal('not_valid', 'DS-24.13', [], { reason: 'a path that ends at an inline field of a neuron' })], label)
          const { neuron: holder, field } = target.origin
          const neuron = await this.stored(holder, label)
          const thing = await reading.neuron(holder)
          const current = thing?.judged.values.get(field)?.value ?? null
          let next: Json
          if (id === 'core:function-toggle') next = current !== true
          else {
            const by = ((await param('@by')) as { value: Json } | null)?.value ?? 1
            next = (typeof current === 'number' ? current : 0) + (id === 'core:function-increment' ? (by as number) : -(by as number))
          }
          const written = await this.writer.update(neuron._id, neuron._rev, { [field]: next })
          return { kind: 'value', value: written.stored[field] as Json, type: target.type, origin: target.origin }
        }
        case 'core:function-check': {
          const that = entries.get('@that')
          if (that === undefined) throw new Failed([refusal('required', 'DS-24.10', ['@that'], { field: '@that' })], label)
          if (!(await this.holds(that.raw, that.frame, label))) throw new Failed([refusal('check_failed', 'DS-24.12', [], { message: (await string('@message')) ?? '' })], label)
          return null
        }
        case 'core:function-return':
          throw new Returned(await param('@value'))
        case 'core:function-ask':
          return this.ask(reading, fields, entries, label)
        case 'core:function-set-local':
          return this.setLocal(reading, (await string('@neuron')) ?? '', entries.get('@values'), label)
        case 'core:function-push-local':
        case 'core:function-pop-local':
        case 'core:function-remove-local': {
          // DS-29.13: the list as it reads now, one item longer or shorter, written as @set_local writes
          const neuron = (await string('@neuron')) ?? ''
          const field = (await string('@field')) ?? ''
          const thing = await reading.neuron(neuron)
          const current = thing?.judged.values.get(field)?.value
          const list = Array.isArray(current) ? [...current] : []
          const push = id === 'core:function-push-local'
          const bound = id === 'core:function-pop-local' ? null : await param('@value')
          const value = bound === null ? null : bound.kind === 'neuron' ? bound.id : bound.value
          let taken: Json | undefined
          if (id === 'core:function-pop-local') taken = list.pop()
          else if (id === 'core:function-remove-local') {
            // the first item that is the value
            const at = list.findIndex((item) => canonicalJson(item as Json) === canonicalJson(value))
            taken = at === -1 ? undefined : list.splice(at, 1)[0]
          }
          if (push) list.push(value)
          else if (taken === undefined) return this.skipLocal(label, 'DS-29.13', { id: neuron, field, reason: id === 'core:function-pop-local' ? 'an empty list' : 'not in the list' })
          await this.setLocal(reading, neuron, { raw: { [field]: list }, frame: { on: target, names: new Map(), fn: callerFn, literal: true } }, label)
          if (push || taken === undefined) return null
          // what it took, a neuron when it is the id of one, so that a later step may run on it
          return isLocalId(taken) || (typeof taken === 'string' && idForm(taken) === 'data') ? { kind: 'neuron', id: taken as string } : { kind: 'value', value: taken as Json, type: 'core:primitive' }
        }
        case 'core:function-navigate': {
          // DS-29.7: what a router shows, and the UI it asks it for
          // with none given, the workspace the run was started in (DS-29.7, DS-29.14)
          const router = (await string('@router')) ?? this.options.workspace ?? ''
          // what the router hides as it shows something else (DS-29.7)
          const hides = (await reading.neuron(router))?.judged.values.get('@navigate_hides')?.value
          const reset: Record<string, Json> = Object.fromEntries((Array.isArray(hides) ? hides : []).filter((one): one is string => typeof one === 'string').map((one) => [one, true]))
          // DS-29.7: back to the crumb before the one it shows, the last still there, cutting the breadcrumb there; with
          // none, the start page
          const back = await param('@back')
          if (back?.kind === 'value' && back.value === true) {
            const shown = await reading.neuron(router)
            // as the router keeps it: one whose page is no longer there reads with none (DS-23.32)
            const crumbs = shown === undefined ? [] : this.keptCrumbs(shown, true)
            let raw: Record<string, Json> = { ...reset, 'core:data-neuron-id': null, '@query': null, 'core:ui-id': 'core:ui', 'core:breadcrumb': [] }
            for (let at = crumbs.length - 2; at >= 0; at -= 1) {
              const crumb = crumbs[at]!
              const kept = crumbs.slice(0, at + 1)
              if (typeof crumb.query === 'string') {
                raw = { ...raw, '@query': JSON.parse(crumb.query) as Json, 'core:breadcrumb': kept }
                break
              }
              if (typeof crumb.id === 'string' && (await reading.neuron(crumb.id)) !== undefined) {
                raw = { ...raw, 'core:data-neuron-id': crumb.id, 'core:breadcrumb': kept }
                break
              }
            }
            if (shown === undefined || !shown.judged.fields.has('core:breadcrumb')) delete raw['core:breadcrumb']
            return this.setLocal(reading, router, { raw, frame: { on: target, names: new Map(), fn: callerFn, literal: true } }, label)
          }
          // or a query, its values bound where the step stands, so the router reads it the same later (DS-29.7)
          const asked = entries.get('@query')
          if (asked !== undefined && asked.raw !== null && asked.raw !== undefined) {
            const start = await this.start(reading, asked.frame)
            const bound = await this.guard(label, async () => bindQueryValue(reading, asked.raw as Json, start, await this.scope(reading, asked.frame), this.budget))
            if (!bound.ok) throw new Failed(bound.refusals, label)
            const query = bound.value
            const raw: Record<string, Json> = { ...reset, 'core:data-neuron-id': null, '@query': query, 'core:ui-id': 'core:ui' }
            const rooted = await param('@root')
            const crumbs = await this.queryCrumbs(reading, router, query, rooted?.kind === 'value' && rooted.value === true)
            if (crumbs !== undefined) raw['core:breadcrumb'] = crumbs
            return this.setLocal(reading, router, { raw, frame: { on: target, names: new Map(), fn: callerFn, literal: true } }, label)
          }
          const neuron = await string('@neuron')
          const shown = neuron === null ? undefined : await reading.neuron(neuron)
          if (neuron !== null && shown === undefined) return this.skipLocal(label, 'DS-29.8', { id: neuron, reason: 'no such neuron' })
          const raw: Record<string, Json> = { ...reset, 'core:data-neuron-id': neuron, '@query': null, 'core:ui-id': (await string('@ui')) ?? 'core:ui' }
          const traced = await param('@trace')
          const rooted = await param('@root')
          const crumbs = await this.crumbs(reading, router, shown, traced?.kind === 'value' && traced.value === true, rooted?.kind === 'value' && rooted.value === true)
          if (crumbs !== undefined) raw['core:breadcrumb'] = crumbs
          return this.setLocal(reading, router, { raw, frame: { on: target, names: new Map(), fn: callerFn, literal: true } }, label)
        }
        case 'core:function-find': {
          // the first neuron the query gives, bound where the step stands (DS-25.15, DS-25.7)
          const query = entries.get('@query')
          if (query === undefined) throw new Failed([refusal('required', 'DS-24.10', ['@query'], { field: '@query' })], label)
          const at = await this.reading()
          const start = await this.start(at, query.frame)
          const bound = await this.guard(label, async () => bindQuery(at, query.raw, start, await this.scope(at, query.frame), this.budget))
          if (!bound.ok) throw new Failed(bound.refusals, label)
          const found = await runQuery(at, this.lookups, bound.value, { offset: 0, limit: 1 })
          if (!found.ok) throw new Failed(found.refusals, label)
          const first = found.value.ids[0]
          if (first === undefined) throw new Failed([refusal('nothing_there', 'DS-25.15', [], { reason: 'the query gives nothing' })], label)
          return { kind: 'neuron', id: first }
        }
        default:
          throw new Failed([refusal('unknown_function', 'DS-24.12', [], { id })], label)
      }
    })
  }

  // ---- asynchronous steps (DS-24.24 to DS-24.28)

  /**
   * `core:function-ask` (capabilities.md CP-2.1): the part before it is written (DS-24.25); its arguments are evaluated
   * here, a secret's value left for the node that performs it (CP-2.4); it waits at most `@timeout` (DS-24.27), kept
   * on this device meanwhile (DS-24.28); its result is the capability's, as a value.
   */
  private async ask(reading: Reading, fields: ReadonlyMap<string, Field>, entries: ReadonlyMap<string, Entry>, label: string): Promise<Bound | null> {
    const asker = this.options.ask
    const capability = (await this.input(reading, fields.get('@capability') as Field, entries.get('@capability'), label)) as { value: Json }
    const on = await this.input(reading, fields.get('@on') as Field, entries.get('@on'), label)
    const timeout = (await this.input(reading, fields.get('@timeout') as Field, entries.get('@timeout'), label)) as { value: Json }
    let node: string | null = null
    if (on !== null) {
      const target = await reading.neuron(on.kind === 'neuron' ? on.id : String((on as { value: Json }).value))
      node = typeof target?.stored['node_id'] === 'string' ? target.stored['node_id'] : null
      if (node === null) throw new Failed([refusal('nothing_there', 'CP-2.2', ['@on'], { reason: 'no such node' })], label)
    }
    const args = await this.askArguments(reading, entries.get('@args'), label)
    if (asker === undefined) throw new Failed([refusal('unavailable', 'CP-1.4', [], { capability: capability.value })], label)
    await this.endPart(label)
    const records = this.options.records
    await records?.waiting({ id: this.runId, neuron: this.runOn ?? '', step: label, started_at: new Date(this.clock()).toISOString() })
    try {
      const result = await asker({ capability: String(capability.value), on: node, args, timeoutMs: Number(timeout.value) * 1000, signal: this.options.signal })
      return { kind: 'value', value: result, type: 'core:primitive' }
    } catch (error) {
      if (error instanceof AskFailed) throw new Failed([error.refusal], label)
      throw error
    } finally {
      await records?.done(this.runId)
    }
  }

  /**
   * DS-29.6, DS-29.8: sets local values of a neuron at once, outside the run's writes. A neuron that is not there, a key
   * that is no local field of it, or a value that is not valid for one is left as it was and skipped, never failing.
   */
  private async setLocal(reading: Reading, id: string, entry: Entry | undefined, label: string): Promise<Bound | null> {
    const locals = this.copy().locals
    const neuron = await reading.neuron(id)
    if (neuron === undefined || locals === undefined) return this.skipLocal(label, 'DS-29.8', { id, reason: neuron === undefined ? 'no such neuron' : 'no local values here' })
    const values = await this.dictionary(reading, entry, neuron.judged.fields, label)
    // DS-29.12: a local neuron is local as a whole: each of its inline fields is written in its document
    const document = isLocalId(id) ? localDocument(locals, id) : undefined
    if (document !== undefined) {
      const next: Record<string, Json> = { ...(document as unknown as JsonObject) }
      for (const [name, value] of Object.entries(values)) {
        const field = neuron.judged.fields.get(name)
        if (field === undefined || field.kind !== 'inline' || field.declaredBy === 'core:neuron') {
          this.skipLocal(label, 'DS-29.8', { id, field: name, reason: 'no field of a local neuron' })
          continue
        }
        if (value === null) {
          delete next[name]
          continue
        }
        const parsed = await reading.parser.field(value, field)
        if (!parsed.ok) {
          this.skipped.push({ step: label, refusals: parsed.refusals.map((one) => ({ ...one, at: [name, ...one.at] })) })
          continue
        }
        next[name] = parsed.value as Json
      }
      await writeLocal(locals, next)
      return { kind: 'neuron', id }
    }
    for (const [name, value] of Object.entries(values)) {
      const field = neuron.judged.fields.get(name)
      if (field === undefined || field.kind !== 'inline' || field.declaration['@local'] !== true) {
        this.skipLocal(label, 'DS-29.8', { id, field: name, reason: 'no local field' })
        continue
      }
      // within the workspace the run was started in, but for the app's own and a device-wide one (DS-29.14)
      const scope = id === singletonId('core:app') || field.declaration['@device_wide'] === true ? undefined : this.options.workspace
      if (value === null) {
        await locals.set(id, name, null, scope)
        continue
      }
      const parsed = await reading.parser.field(value, field)
      if (!parsed.ok) {
        this.skipped.push({ step: label, refusals: parsed.refusals.map((one) => ({ ...one, at: [name, ...one.at] })) })
        continue
      }
      await locals.set(id, name, parsed.value as Json, scope)
    }
    return { kind: 'neuron', id }
  }

  /**
   * DS-29.10: the breadcrumb of a router once it shows a neuron: none for its default, cut after a neuron it holds
   * already, which is last again, or else with the neuron and what it is called added last, the oldest given way
   * past 64. Undefined for a router with no breadcrumb.
   */
  private async crumbs(reading: Reading, router: string, shown: NeuronThing | undefined, trace: boolean, root = false): Promise<Json[] | undefined> {
    const thing = await reading.neuron(router)
    if (thing === undefined || !thing.judged.fields.has('core:breadcrumb')) return undefined
    if (shown === undefined) return []
    const crumb = async (one: NeuronThing): Promise<Json> => ({ id: one.id, name: (await reading.label(one)).slice(0, 299) })
    // opened as a root, it starts the breadcrumb (DS-29.10)
    if (root) return [{ ...((await crumb(shown)) as JsonObject), root: 'true' }]
    const crumbs = this.keptCrumbs(thing)
    const at = crumbs.findIndex((one) => one.id === shown.id)
    if (at >= 0) return crumbs.slice(0, at + 1)
    if (!trace) return [...crumbs, await crumb(shown)].slice(-64)
    // DS-29.11: opened with no way there, its way down from what holds it, as far as what holds what tells it
    const way: Json[] = []
    for (const id of await this.trace(reading, shown.id)) {
      const one = await reading.neuron(id)
      if (one !== undefined) way.push(await crumb(one))
    }
    return way.slice(-64)
  }

  /** DS-29.10: the crumbs a router keeps, each of a neuron or of a query; as stored, even where its page is gone. */
  private keptCrumbs(router: NeuronThing, stored = false): JsonObject[] {
    const kept = stored ? (router.stored['core:breadcrumb'] as Json | undefined) : router.judged.values.get('core:breadcrumb')?.value
    return Array.isArray(kept) ? kept.filter((one): one is JsonObject => isObject(one) && (typeof one.id === 'string' || typeof one.query === 'string')) : []
  }

  /**
   * DS-29.10: a router's breadcrumb going to a query: cut after it when it holds that query, else the query added last,
   * as its JSON text, called by the name of the definition it reads and Table.
   */
  private async queryCrumbs(reading: Reading, router: string, query: JsonObject, root = false): Promise<Json[] | undefined> {
    const thing = await reading.neuron(router)
    if (thing === undefined || !thing.judged.fields.has('core:breadcrumb')) return undefined
    const text = canonicalJson(query)
    const crumbs = root ? [] : this.keptCrumbs(thing)
    const at = crumbs.findIndex((one) => one.query === text)
    if (at >= 0) return crumbs.slice(0, at + 1)
    // a definition of the library's is read as a neuron like the dataset's own (DS-25.26)
    if (typeof query['@from'] === 'string' && query['@from'].startsWith('core:')) reading.includeCoreDefinitions()
    const from = typeof query['@from'] === 'string' ? await reading.neuron(query['@from']) : undefined
    // the definition it reads, and Table: "Note Table"
    const name = from === undefined ? 'Table' : `${await reading.label(from)} Table`.slice(0, 299)
    // opened as a root, it starts the breadcrumb (DS-29.10)
    return [...crumbs, { query: text, name, ...(root ? { root: 'true' } : {}) }].slice(-64)
  }

  /**
   * DS-29.11: the neurons from the outermost that holds one down to it, the neuron last: up from the neuron, breadth
   * first, through what holds each, a relation to it or to a list it is an item of, to the first that nothing holds, so
   * the way is one of the shortest. The app and its favorites hold what they hold for the sidebar, never as a place,
   * so they are no way up. With none within 64 steps and 1,000 neurons, the neuron alone.
   */
  private async trace(reading: Reading, target: string): Promise<string[]> {
    const app = await reading.neuron(singletonId('core:app'))
    const favorites = app?.judged.values.get('core:widget-favorites')?.value
    const passed = new Set<string>([singletonId('core:app'), ...(typeof favorites === 'string' ? [favorites] : [])])
    const below = new Map<string, string | null>([[target, null]])
    let level = [target]
    for (let depth = 0; level.length > 0 && depth < 64 && below.size < 1000; depth += 1) {
      const next: string[] = []
      for (const id of level) {
        const ups = (await this.holdersOf(reading, id)).filter((up) => !passed.has(up))
        if (ups.length === 0 && id !== target) {
          const way: string[] = []
          for (let at: string | null = id; at !== null; at = below.get(at) ?? null) way.push(at)
          return way
        }
        for (const up of ups) {
          if (below.has(up)) continue
          below.set(up, id)
          next.push(up)
        }
      }
      level = next
    }
    return [target]
  }

  /** What holds a neuron (DS-15.8): a neuron with a relation to it, or to a list it is an item of (DS-22.16). */
  private async holdersOf(reading: Reading, id: string): Promise<string[]> {
    const held = [id, ...(reading.lists === undefined ? [] : await reading.lists.listsOf(id))]
    const found = new Set<string>()
    for (const one of held) {
      for (const row of await this.lookups.holders(one)) {
        if (!row.deleted && row.field !== '@item' && row.field !== '@parent' && row.holder !== id) found.add(row.holder)
      }
    }
    return [...found].sort()
  }

  /**
   * DS-29.12: a new local neuron of a definition whose fields, besides those of core:neuron, are all inline: its
   * values parsed into them, kept on this device at once, outside the writes of the run.
   */
  private async createLocal(reading: Reading, definition: string, values: JsonObject, label: string): Promise<Bound> {
    const locals = this.copy().locals
    const resolved = reading.judge.resolve(definition)
    if (locals === undefined || resolved === undefined) throw new Failed([refusal(locals === undefined ? 'not_allowed' : 'missing_definition', 'DS-29.12', ['@definition'], { id: definition })], label)
    const fields = [...resolved.fields.values()].filter((field) => field.declaredBy !== 'core:neuron')
    const relation = fields.find((field) => field.kind !== 'inline')
    if (relation !== undefined) throw new Failed([refusal('not_allowed', 'DS-29.12', ['@definition'], { id: definition, field: relation.name, reason: 'a local neuron holds inline values only' })], label)
    const document: Record<string, Json> = { _id: generateLocalId(this.clock()), '@extends': definition, '@created_at': this.now }
    for (const [name, value] of Object.entries(values)) {
      const field = resolved.fields.get(name)
      if (field === undefined || field.declaredBy === 'core:neuron') throw new Failed([refusal('unknown_key', 'DS-29.12', ['@values', name], { key: name })], label)
      if (value === null) continue
      const parsed = await reading.parser.field(value, field)
      if (!parsed.ok) throw new Failed(parsed.refusals.map((one) => ({ ...one, at: ['@values', name, ...one.at] })), label)
      document[name] = parsed.value as Json
    }
    await writeLocal(locals, document)
    return { kind: 'neuron', id: document._id as string }
  }

  private skipLocal(label: string, rule: string, values: Record<string, unknown>): null {
    this.skipped.push({ step: label, refusals: [refusal('nothing_there', rule, [], values)] })
    return null
  }

  /** `@args`: JSON whose strings are templates and whose `@extends` objects are conversions, evaluated where the step runs (CP-2.4). */
  private async askArguments(reading: Reading, entry: Entry | undefined, label: string): Promise<Json> {
    if (entry === undefined || entry.raw === null) return null
    const walk = async (raw: Json, at: string): Promise<Json> => {
      if (typeof raw === 'string' || (isObject(raw) && typeof raw['@extends'] === 'string')) {
        const value = await this.evaluate(reading, { raw, frame: entry.frame }, { type: typeof raw === 'string' ? 'core:string' : 'core:primitive', name: at }, label)
        if (value === null) return null
        if (value.kind === 'neuron') return value.id
        return value.value
      }
      if (Array.isArray(raw)) return Promise.all(raw.map((item, index) => walk(item, `${at}.${index}`)))
      if (isObject(raw)) return Object.fromEntries(await Promise.all(Object.entries(raw).map(async ([key, value]) => [key, await walk(value as Json, `${at}.${key}`)] as const)))
      return raw
    }
    reading.secretsInArguments = true
    try {
      return await walk(entry.raw, '@args')
    } finally {
      reading.secretsInArguments = false
    }
  }

  /** Writes the part so far (DS-24.25): checked and stored as a whole; the next part starts from the copy as it then is. */
  private async endPart(label: string): Promise<void> {
    if (this.staged.written.length > 0) {
      const broken = await this.writer.checkRun()
      if (broken.length > 0) throw new Failed(broken, label)
      this.parts.push(await this.commit())
    } else this.parts.push([])
    this.staged = new StagedStore(this.copy())
    this.lookups = stagedLookups(this.baseLookups(), this.staged)
    this.writer = new Writer(() => this.staged, () => this.lookups, this.clock, { run: true })
  }

  // ---- reading

  private async reading(): Promise<Reading> {
    const reading = await Reading.start(async (id) => this.staged.get(id, false), [], this.lookups, [], this.staged.locals)
    // the local values of the workspace it was started in (DS-29.14)
    reading.workspace = this.options.workspace
    return reading
  }

  private async start(reading: Reading, frame: Frame): Promise<Thing> {
    const thing = await this.thing(reading, frame.on)
    if (thing === null) throw new Failed([refusal('nothing_there', 'DS-24.15', [], {})], '')
    return thing
  }

  /** The names a step's paths MAY start with (DS-24.9): `@now`, its inputs, results and items, the last named first. */
  private async scope(reading: Reading, frame: Frame): Promise<Scope> {
    const scope = new Map<string, Thing | null>()
    scope.set('@now', { kind: 'value', value: this.now, type: 'core:timestamp', declaration: { '@extends': 'core:timestamp' } })
    for (const [name, bound] of frame.names) scope.set(name, bound === null ? null : await this.thing(reading, bound))
    return scope
  }

  private async thing(reading: Reading, bound: Bound): Promise<Thing | null> {
    if (bound.kind === 'neuron') {
      // a definition of the library, as a picker's row names it, is read as a neuron like the dataset's own (DS-25.26)
      if (bound.id.startsWith('core:')) reading.includeCoreDefinitions()
      return (await reading.neuron(bound.id)) ?? null
    }
    return bound.origin === undefined ? { kind: 'value', value: bound.value, type: bound.type, declaration: { '@extends': bound.type } } : { kind: 'value', value: bound.value, type: bound.type, declaration: { '@extends': bound.type }, origin: bound.origin }
  }

  private async reach(reading: Reading, frame: Frame, path: string, label: string): Promise<Thing | null> {
    const start = await this.start(reading, frame)
    const reached = await this.guard(label, async () => reading.reach(start, path, this.budget, await this.scope(reading, frame)))
    if (!reached.ok) throw new Failed(reached.refusals, label)
    return reached.value
  }

  private async holds(condition: Json, frame: Frame, label: string): Promise<boolean> {
    const reading = await this.reading()
    const result = await conditionHolds(condition, async (path) => {
      const start = await this.start(reading, frame)
      return this.guard(label, async () => reading.reach(start, path, this.budget, await this.scope(reading, frame)))
    })
    if ('refusals' in result) throw new Failed(result.refusals, label)
    return result.value
  }

  /** The shape a value dictionary for a neuron goes to: its definition's fields and its own (DS-8.10). */
  private async shape(reading: Reading, id: string): Promise<ReadonlyMap<string, Field>> {
    return (await reading.neuron(id))?.judged.fields ?? new Map()
  }

  private async stored(id: string, label: string, deleted = false): Promise<StoredDocument> {
    const stored = await this.staged.get(id, false)
    const isDeleted = stored !== undefined && (stored['@deleted_at'] ?? null) !== null
    if (stored === undefined || isDeleted !== deleted) throw new Failed([refusal('nothing_there', 'DS-24.17', [], { id })], label)
    return stored
  }

  // ---- budget, refusals and the end

  private count(label: string): void {
    this.budget.steps += 1
    if (this.budget.steps > this.budget.limit) throw new Failed([refusal('too_many_steps', 'DS-24.19', [], { limit: RUN_BUDGET })], label)
  }

  /** Runs what reads the copy within the run's budget, a step of DS-16.9 counting as one (DS-24.19). */
  private async guard<T>(label: string, run: () => Promise<T>): Promise<T> {
    try {
      return await run()
    } catch (error) {
      if (Reading.outOfBudget(error)) throw new Failed([refusal('too_many_steps', 'DS-24.19', [], { limit: RUN_BUDGET })], label)
      throw error
    }
  }

  /** A write a step makes: one the rules refuse fails the step (DS-24.17). */
  private async writing(label: string, run: () => Promise<Bound | null>): Promise<Bound | null> {
    try {
      return await run()
    } catch (error) {
      if (error instanceof NeuronRefusedError) throw new Failed(error.refusals, label)
      throw error
    }
  }

  /** Stores what the run wrote, all or nothing, the neurons it created first (DS-24.16). */
  private async commit(): Promise<string[]> {
    const written = [...this.staged.written].sort((a, b) => Number(this.staged.baseRev(a._id) !== null) - Number(this.staged.baseRev(b._id) !== null))
    if (written.length === 0) return []
    const documents = written.map((document) => {
      const { _rev: _staged, ...rest } = document
      const base = this.staged.baseRev(document._id)
      return (base === null ? rest : { ...rest, _rev: base }) as unknown as NewDocument
    })
    try {
      await this.copy().bulk(documents)
    } catch (error) {
      if (error instanceof DocumentConflictError) throw new Failed([refusal('behind', 'DS-18.18', [], { current: null })], 'the end of the run')
      // a write its author may not make fails the run, which writes nothing (DS-27.7, DS-24.16)
      if (error instanceof NeuronRefusedError) throw new Failed(error.refusals, 'the end of the run')
      throw error
    }
    return written.map((document) => document._id)
  }

  /** The text of `@report`, evaluated at the run's end on the copy as it then is (DS-24.21). */
  private async reported(): Promise<string | null> {
    if (this.report === undefined) return null
    const reading = await Reading.start(async (id) => this.copy().get(id, false), [], this.lookups, [], this.copy().locals)
    const start = await this.thing(reading, this.report.frame.on)
    if (start === null) return null
    const rendered = await reading.template(start, this.report.template, new Budget(), await this.scope(reading, this.report.frame))
    return rendered.ok ? rendered.value : null
  }
}

/** The core functions with code, by id (DS-24.12). */
const CORE = new Set([
  'core:function-add-field',
  'core:function-add-item',
  'core:function-consolidate',
  'core:function-set-field-required',
  'core:function-remove-field',
  'core:function-mention',
  'core:function-set-new',
  'core:function-set',
  'core:function-create',
  'core:function-delete',
  'core:function-restore',
  'core:function-log',
  'core:function-add',
  'core:function-add-new',
  'core:function-remove',
  'core:function-move',
  'core:function-set-markdown',
  'core:function-increment',
  'core:function-decrement',
  'core:function-toggle',
  'core:function-check',
  'core:function-return',
  'core:function-find',
  'core:function-ask',
  'core:function-set-local',
  'core:function-navigate',
  'core:function-push-local',
  'core:function-pop-local',
  'core:function-remove-local',
])

/** The path of a source: exactly one `${path}` (DS-23.25). */
function soleePath(text: string): string | undefined {
  const parts = parseTemplate(text)
  if (!parts.ok || parts.value.length !== 1) return undefined
  const [only] = parts.value
  return only?.kind === 'path' ? only.path : undefined
}

function boundOf(thing: Thing): Bound {
  if (thing.kind === 'neuron') return { kind: 'neuron', id: thing.id }
  return thing.origin === undefined ? { kind: 'value', value: thing.value, type: thing.type } : { kind: 'value', value: thing.value, type: thing.type, origin: thing.origin }
}

function jsonOf(bound: Bound | null): Json {
  if (bound === null) return null
  return bound.kind === 'neuron' ? bound.id : bound.value
}

function ref(instance: NeuronInstance): Bound {
  return { kind: 'neuron', id: instance.id }
}

