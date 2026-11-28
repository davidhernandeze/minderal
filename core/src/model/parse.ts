import { checkJson, type Json, type JsonObject } from '../neurons/format.js'
import { generateId, idForm } from '../neurons/ids.js'
import { refusal, type PathStep, type Refusal, type RefusalCode } from '../neurons/refusals.js'
import type { ConversionCode } from '../parsing/code.js'
import { callOnce } from '../parsing/pipe.js'
import type { Configured, Declaration } from '../parsing/primitives.js'
import { canonicalJson } from '../util/canonicalJson.js'
import { compareCodePoints } from '../util/unicode.js'
import { conditionHolds } from './conditions.js'
import { normalizeConversion, returnsOf, unusable, type ConversionContext } from './conversions.js'
import { Budget, Reading, type NeuronThing, type Raw, type Thing } from './represent.js'
import { chainOf, type Field } from './resolve.js'

/**
 * Parsing (§19): an input made into a definition's own form, through as many conversions as its keys declare
 * (DS-17.6–17.24), then its `@self` (DS-19.18, DS-19.30). Parsing never writes (DS-19.2): a value that is not
 * inline is a draft, the content of a neuron with no id (DS-19.1).
 */

/** The content of a neuron that parsing gives, with no id or revision (DS-19.1). A relation holds an id, `null` or a draft. */
export class Draft {
  constructor(
    readonly definition: string,
    readonly fields: Readonly<Record<string, Parsed>>,
    /** Core-reserved keys the input held that a data neuron may hold (DS-19.4), kept as they are. */
    readonly core: Readonly<Record<string, Json>> = {},
  ) {}

  /** Its own form: its keys and fields, each draft in a relation as its own form, nested. */
  ownForm(): JsonObject {
    const form: Record<string, Json> = { ...this.core }
    for (const [name, value] of Object.entries(this.fields)) form[name] = value instanceof Draft ? value.ownForm() : value
    return form
  }

  /** Whether a relation in it holds a draft, which only saving creates (DS-19.20). */
  holdsDrafts(): boolean {
    return Object.values(this.fields).some((value) => value instanceof Draft)
  }
}

/** A parsed value: JSON for a primitive, a draft for a definition that is not inline. */
export type Parsed = Json | Draft

/** What parsing gives: the result and the keys it went through (DS-19.33), or every refusal of the stage that refused. */
export type ParseOutcome =
  | { readonly ok: true; readonly value: Parsed; readonly passed: readonly string[]; readonly throughNull: boolean }
  | { readonly ok: false; readonly refusals: readonly Refusal[]; readonly passed: readonly string[] }

export interface ParseRequest {
  /** The kind of the input (DS-19.1, DS-19.9): a key of the definition's `@from`, or a definition whose `@to` has it. */
  readonly kind?: string
  /** The instance of the neuron an update parses for (DS-19.1, DS-19.10, DS-19.30). */
  readonly update?: NeuronThing
  /** The shape to parse into, when it is not the definition's: a data neuron's own `@fields` (DS-8.10, DS-19.4). */
  readonly shape?: ReadonlyMap<string, Field>
  /** For a primitive, the declaration that configures it, in place of its chain alone (DS-14.10). */
  readonly declaration?: JsonObject
  /**
   * Whether drafts MAY lack required fields, as the theoretical neurons of an instance being edited may until it is
   * saved (DS-18.8, DS-18.10), which checks them.
   */
  readonly partial?: boolean
}

/** The step budget of parsing an input (DS-19.17). */
export const PARSE_BUDGET = 100_000
/** The most definitions that are not primitives one parsing goes into, one inside another (DS-19.16). */
export const MAX_PARSE_DEPTH = 8

/** Keys of a declaration that are neither parameters nor target conditions (DS-14.8, DS-15.2). */
const DECLARATION_KEYS = new Set(['@extends', '@nullable', '@default', '@label', '@was'])
/** Keys only the core sets, which parsing leaves out (DS-20.3). */
const CORE_SET = new Set(['@created_at', '@deleted_at', '@position', '@logs'])

type Input = { readonly kind: 'json'; readonly value: Json } | { readonly kind: 'neuron'; readonly thing: NeuronThing } | { readonly kind: 'draft'; readonly draft: Draft }

type Conversion = { readonly kind: 'code'; readonly code: ConversionCode } | { readonly kind: 'stored'; readonly entry: JsonObject } | { readonly kind: 'malformed' }

interface Target {
  readonly id: string
  readonly primitive: boolean
  /** A primitive's declaration, resolved. */
  readonly configured?: Configured
  /** The shape of a definition that is not inline. */
  readonly shape?: ReadonlyMap<string, Field>
  readonly conversions: ReadonlyMap<string, Conversion>
  readonly update?: NeuronThing
}

/** One way from an input to a result: the keys run, in order, and whether `core:null` was among them (DS-19.15, DS-14.21). */
interface Pass {
  readonly keysRun: Set<string>
  readonly passed: string[]
}

type Step = { readonly ok: true; readonly value: Parsed } | { readonly ok: false; readonly refusals: readonly Refusal[] }

/** What a conversion kind gives: a result with its type when the kind names one, nothing (DS-17.13), or refusals. */
type Given = { readonly result: Input; readonly type?: string } | { readonly nothing: true } | { readonly refusals: readonly Refusal[] }

const isObject = (value: unknown): value is JsonObject => value !== null && typeof value === 'object' && !Array.isArray(value)
const ok = (value: Parsed): Step => ({ ok: true, value })
const refused = (...refusals: Refusal[]): Step => ({ ok: false, refusals })
const json = (value: Json): Input => ({ kind: 'json', value })
const placed = (prefix: readonly PathStep[], refusals: readonly Refusal[]): Refusal[] => refusals.map((one) => ({ ...one, at: [...prefix, ...one.at] }))

class TooDeep extends Error {}

/** Parses inputs into definitions of one reading of the copy. */
export class Parser {
  private readonly reading: Reading
  /** The drafts made into theoretical neurons, by their provisional keys, so a path that reaches one gives it back. */
  private readonly theoretical = new Map<string, Draft>()
  /** Whether the parsing under way leaves required fields to saving (ParseRequest.partial). */
  private partial = false

  constructor(reading: Reading) {
    this.reading = reading
  }

  private get context(): ConversionContext {
    return { snapshot: this.reading.snapshot, resolve: (id) => this.reading.judge.resolve(id), primitives: this.reading.judge.primitives }
  }

  /**
   * Parses an input into a definition (DS-19.1): a JSON value, a neuron or a draft. It never writes. A primitive is
   * configured by `request.declaration`, or else by its chain alone.
   */
  async parse(input: unknown, definition: string, request: ParseRequest = {}): Promise<ParseOutcome> {
    const budget = new Budget(PARSE_BUDGET)
    const passed: string[] = []
    const partial = this.partial
    this.partial = request.partial === true
    try {
      const target = this.target(definition, request)
      if ('refusals' in target) return { ok: false, refusals: target.refusals, passed }
      const given = this.inputOf(input)
      if ('refusals' in given) return { ok: false, refusals: given.refusals, passed }
      const pass: Pass = { keysRun: new Set(), passed }
      const result = await this.into(given, target, pass, [], 0, budget, request.kind)
      if (!result.ok) return { ok: false, refusals: result.refusals, passed }
      return { ok: true, value: result.value, passed, throughNull: passed.includes('core:null') }
    } catch (error) {
      if (error instanceof TooDeep) return { ok: false, refusals: [refusal('too_deep', 'DS-19.16', [], { limit: MAX_PARSE_DEPTH })], passed }
      if (Reading.outOfBudget(error)) return { ok: false, refusals: [refusal('too_many_steps', 'DS-19.17', [], { limit: PARSE_BUDGET })], passed }
      throw error
    } finally {
      this.partial = partial
    }
  }

  /** Parses a value into a field (DS-19.10): an inline one into its primitive, configured by its declaration; a relation as DS-19.19 says. */
  async field(value: unknown, field: Field, options: { readonly partial?: boolean } = {}): Promise<ParseOutcome> {
    const budget = new Budget(PARSE_BUDGET)
    const passed: string[] = []
    const partial = this.partial
    this.partial = options.partial === true
    try {
      const given = this.inputOf(value)
      if ('refusals' in given) return { ok: false, refusals: given.refusals, passed }
      const result = await this.fieldValue(given, field, 0, budget, passed)
      if (!result.ok) return { ok: false, refusals: result.refusals, passed }
      return { ok: true, value: result.value, passed, throughNull: passed.includes('core:null') }
    } catch (error) {
      if (error instanceof TooDeep) return { ok: false, refusals: [refusal('too_deep', 'DS-19.16', [], { limit: MAX_PARSE_DEPTH })], passed }
      if (Reading.outOfBudget(error)) return { ok: false, refusals: [refusal('too_many_steps', 'DS-19.17', [], { limit: PARSE_BUDGET })], passed }
      throw error
    } finally {
      this.partial = partial
    }
  }

  /**
   * The neuron parsers of a definition on the field values of a write in its own form (DS-19.30–19.32), with the
   * values of the neuron an update writes for the fields it does not set: the values as they leave, or refusals.
   */
  neuronParsersOn(definition: string, shape: ReadonlyMap<string, Field>, fields: Readonly<Record<string, Json>>, update?: NeuronThing): { readonly fields: Record<string, Json> } | { readonly refusals: readonly Refusal[] } {
    const target: Target = update === undefined ? { id: definition, primitive: false, shape, conversions: new Map() } : { id: definition, primitive: false, shape, conversions: new Map(), update }
    const run = this.neuronParsers(target, shape, fields)
    if ('refusals' in run) return run
    return { fields: Object.fromEntries(Object.entries(run.fields).map(([name, value]) => [name, value instanceof Draft ? value.ownForm() : value])) }
  }

  /**
   * A draft as a neuron of the reading, at a provisional key, so paths, text and elements read it as if it were stored
   * (DS-18.7). Each draft it holds in a relation becomes one too.
   */
  materialize(draft: Draft, key?: string): NeuronThing {
    const id = key ?? provisionalKey()
    const document: Record<string, Json> = { _id: id, _rev: '', '@extends': draft.definition, ...draft.core }
    for (const [name, value] of Object.entries(draft.fields)) document[name] = value instanceof Draft ? this.materialize(value).id : value
    this.theoretical.set(id, draft)
    return this.reading.add(document)
  }

  /** The draft a provisional key stands for, if it is one this parser made. */
  draftOf(id: string): Draft | undefined {
    return this.theoretical.get(id)
  }

  // ---- targets and inputs

  private target(definition: string, request: ParseRequest = {}): Target | { refusals: readonly Refusal[] } {
    const chain = chainOf(this.reading.snapshot, definition)
    if (!chain.ok) return { refusals: chain.missing.length > 0 ? chain.missing.map((one) => refusal('missing_definition', 'DS-19.21', [], { id: one.id })) : chain.broken }
    const primitive = chain.chain.includes('core:primitive')
    if (primitive) {
      const configured = this.reading.judge.primitives.configure((request.declaration ?? definition) as Declaration)
      if (!configured.ok) return { refusals: configured.refusals }
      return { id: definition, primitive, configured: configured.value, conversions: this.primitiveConversions(configured.value) }
    }
    if (chain.chain.includes('core:inline')) return { refusals: [refusal('not_valid', 'DS-19.1', [], { id: definition, reason: 'a primitive, or a definition that is not inline' })] }
    const resolved = this.reading.judge.resolve(definition)
    if (resolved === undefined) return { refusals: [refusal('missing_definition', 'DS-19.21', [], { id: definition })] }
    const conversions = new Map<string, Conversion>()
    for (const [key, entry] of resolved.conversions) {
      const normalized = normalizeConversion(entry)
      conversions.set(key, normalized === undefined ? { kind: 'malformed' } : { kind: 'stored', entry: normalized })
    }
    const shape = request.shape ?? request.update?.judged.fields ?? resolved.fields
    return request.update === undefined ? { id: definition, primitive, shape, conversions } : { id: definition, primitive, shape, conversions, update: request.update }
  }

  /** A primitive's conversions: those in code, and those its custom primitives declare, the nearest winning (DS-17.8). */
  private primitiveConversions(configured: Configured): Map<string, Conversion> {
    const conversions = new Map<string, Conversion>()
    const code = this.reading.judge.primitives.codeConversions(configured)
    for (const id of configured.pipeline) {
      for (const conversion of this.reading.snapshot.code(id)?.conversions ?? []) if (code.get(conversion.key) === conversion) conversions.set(conversion.key, { kind: 'code', code: conversion })
      if (idForm(id) !== 'def') continue
      const from = this.reading.snapshot.storedForm(id)?.['@from']
      if (!isObject(from)) continue
      for (const [key, entry] of Object.entries(from)) {
        if (key === '@self') continue
        const normalized = normalizeConversion(entry as Json)
        conversions.set(key, normalized === undefined ? { kind: 'malformed' } : { kind: 'stored', entry: normalized })
      }
    }
    return conversions
  }

  private inputOf(input: unknown): Input | { refusals: readonly Refusal[] } {
    if (input instanceof Draft) return { kind: 'draft', draft: input }
    if (isNeuronThing(input)) {
      // an instance that is not valid is refused (DS-19.3)
      if (input.judged.state !== 'valid') return { refusals: [refusal('not_valid', 'DS-19.3', [], { id: input.id, reason: 'an instance that is not valid' })] }
      return { kind: 'neuron', thing: input }
    }
    const value = input === undefined ? null : input
    const broken = checkJson(value)
    if (broken.length > 0) return { refusals: broken }
    return json(value as Json)
  }

  // ---- DS-19.5

  private async into(input: Input, target: Target, pass: Pass, lineage: readonly string[], depth: number, budget: Budget, kind?: string): Promise<Step> {
    this.reading.count(budget)
    const deeper = target.primitive ? depth : depth + 1
    if (deeper > MAX_PARSE_DEPTH) throw new TooDeep()
    // a definition already being parsed into for the same input (DS-19.15)
    if (lineage.includes(target.id)) return refused(integrity(target.id, target.id, 'DS-19.15', 'parsed into again for the same input'))
    const along = [...lineage, target.id]

    // 1. a kind is named (DS-19.9)
    if (kind !== undefined) return this.named(input, kind, target, pass, along, deeper, budget)

    // 2. the definition's own form (DS-19.10)
    let pipelineRefusals: readonly Refusal[] | undefined
    if (input.kind === 'json') {
      if (target.primitive) {
        const configured = target.configured as Configured
        if (this.reading.judge.primitives.hasForm(input.value, configured)) {
          const piped = this.reading.judge.primitives.pipeline(input.value, configured)
          if (piped.kind === 'ok') return ok(piped.value)
          if (piped.kind === 'null') return this.toNull(target, pass, along, deeper, budget)
          pipelineRefusals = piped.refusals
        }
      } else if (this.hasOwnForm(input.value, target)) return this.self(input.value as JsonObject, target, pass, along, deeper, budget)
    }

    // 3. a neuron or a draft (DS-19.6)
    if (input.kind !== 'json') return this.fromNeuron(input, target, pass, along, deeper, budget)

    // 4. a key that matches the input directly (DS-19.7, DS-19.8)
    const matches: [string, Input][] = []
    for (const key of target.conversions.keys()) {
      const matched = this.matchKey(key, input)
      if (matched === 'missing') return refused(refusal('missing_definition', 'DS-19.21', [], { id: key }))
      if (matched !== undefined) matches.push([key, matched])
    }
    if (matches.length > 0) {
      const [key, matched] = this.select(matches)
      return this.convert(key, matched, target, pass, along, deeper, budget)
    }

    // 5. refused: for the pipeline's reasons when it ran, for the keys that are no field of an object, or for its form
    if (pipelineRefusals !== undefined) return refused(...pipelineRefusals)
    if (!target.primitive && isObject(input.value)) {
      const unknown = Object.keys(input.value).filter((key) => !this.ownKey(key, target))
      if (unknown.length > 0) return refused(...unknown.map((key) => refusal('unknown_key', 'DS-19.4', [key], { key })))
    }
    return refused(refusal('no_conversion', 'DS-19.5', [], { form: formOf(input), type: target.id }))
  }

  /** DS-19.4: a JSON object whose every key is a field of the shape, or a core-reserved key a data neuron may hold. */
  private hasOwnForm(value: Json, target: Target): boolean {
    return isObject(value) && Object.keys(value).every((key) => this.ownKey(key, target))
  }

  private ownKey(key: string, target: Target): boolean {
    if (key === '@extends') return false
    return target.shape?.has(key) === true
  }

  /** DS-19.9: the input becomes one of the kind, and the key under it reads it; without one, the kind's `@to` converts it. */
  private async named(input: Input, kind: string, target: Target, pass: Pass, lineage: readonly string[], depth: number, budget: Budget): Promise<Step> {
    if (target.conversions.has(kind)) {
      const asKind = await this.asResultOf(kind, input, target, pass, lineage, depth, budget)
      if (!asKind.ok) return asKind
      return this.convert(kind, asKind.input, target, pass, lineage, depth, budget)
    }
    const kindChain = chainOf(this.reading.snapshot, kind)
    if (!kindChain.ok) return refused(refusal('missing_definition', 'DS-19.21', [], { id: kind }))
    if (kindChain.chain.includes('core:inline')) return refused(refusal('no_conversion', 'DS-19.9', [], { kind, type: target.id }))
    // a definition that is not inline: the input becomes one of it, and its @to converts it (DS-19.6)
    const parsed = await this.into(input, this.targetOrThrow(kind), { keysRun: new Set(), passed: pass.passed }, lineage, depth, budget)
    if (!parsed.ok) return parsed
    if (!(parsed.value instanceof Draft)) return refused(refusal('no_conversion', 'DS-19.9', [], { kind, type: target.id }))
    return this.byTo({ kind: 'draft', draft: parsed.value }, target, pass, lineage, depth, budget, true)
  }

  /** DS-19.6: along the input's chain, the first key of `@from` for that definition, or entry of `@to` for this one. */
  private async fromNeuron(input: Input, target: Target, pass: Pass, lineage: readonly string[], depth: number, budget: Budget): Promise<Step> {
    let members: readonly string[] = []
    if (input.kind === 'neuron') members = input.thing.judged.chain
    else if (input.kind === 'draft') {
      const chain = chainOf(this.reading.snapshot, input.draft.definition)
      members = chain.ok ? chain.chain : []
    }
    for (const [index, member] of members.entries()) {
      if (target.conversions.has(member)) return this.convert(member, input, target, pass, lineage, depth, budget)
      // at one definition, @from comes first; the input's own @to is read with its first definition
      const own = index === 0 && input.kind === 'neuron' ? input.thing.stored['@to'] : undefined
      const entries = this.reading.snapshot.storedForm(member)?.['@to']
      if ((isObject(own) && Object.hasOwn(own, target.id)) || (isObject(entries) && Object.hasOwn(entries, target.id))) return this.byTo(input, target, pass, lineage, depth, budget, false)
    }
    return refused(refusal('no_conversion', 'DS-19.6', [], { form: 'neuron', type: target.id }))
  }

  /**
   * An input converted by the `@to` entry for the definition parsed into (DS-19.6, DS-16.13), configured by the
   * declaration being parsed into. A neuron that implements it gives its id in a relation and its fields elsewhere.
   */
  private async byTo(input: Input, target: Target, pass: Pass, lineage: readonly string[], depth: number, budget: Budget, named: boolean): Promise<Step> {
    const thing = this.thingOf(input)
    const raw = await this.reading.raw(thing, target.id, budget)
    if ('refusals' in raw) return refused(...raw.refusals)
    const result = this.fromRaw(raw)
    if (result.kind === 'json' && result.value === null) return this.toNull(target, pass, lineage, depth, budget)
    if (result.kind !== 'json' && this.implementsTarget(result, target.id)) return this.self(this.fieldsOf(result, target), target, pass, lineage, depth, budget)
    if (target.primitive && result.kind !== 'json') return refused(refusal('no_conversion', named ? 'DS-19.9' : 'DS-19.6', [], { form: 'neuron', type: target.id }))
    // what it gives becomes an input of the definition, parsed by its own form only
    if (result.kind === 'json' && target.primitive) {
      const configured = target.configured as Configured
      if (!this.reading.judge.primitives.hasForm(result.value, configured)) return refused(refusal('wrong_form', 'DS-16.13', [], { type: target.id }))
      const piped = this.reading.judge.primitives.pipeline(result.value, configured)
      if (piped.kind === 'ok') return ok(piped.value)
      if (piped.kind === 'null') return this.toNull(target, pass, lineage, depth, budget)
      return refused(...piped.refusals)
    }
    if (result.kind === 'json' && this.hasOwnForm(result.value, target)) return this.self(result.value as JsonObject, target, pass, lineage, depth, budget)
    return refused(refusal('no_conversion', named ? 'DS-19.9' : 'DS-19.6', [], { form: formOf(result), type: target.id }))
  }

  // ---- DS-19.7, DS-19.8

  /** DS-19.7: what a key reads of an input that matches it directly, undefined when it does not, `missing` when its definition is not in the copy. */
  private matchKey(key: string, input: Input): Input | undefined | 'missing' {
    if (key === 'core:primitive') return input.kind === 'json' ? input : undefined
    if (key === 'core:inline-list') return input.kind === 'json' && Array.isArray(input.value) ? input : undefined
    if (key === 'core:inline-dictionary') return input.kind === 'json' && isObject(input.value) ? input : undefined
    const chain = chainOf(this.reading.snapshot, key)
    if (!chain.ok) return chain.missing.length > 0 ? 'missing' : undefined
    if (chain.chain.includes('core:primitive')) {
      if (input.kind !== 'json') return undefined
      if (key === 'core:null') return input.value === null ? input : undefined
      if (input.value === null) return undefined
      // a custom primitive with conversions of its own matches by its pipeline alone: matching never converts
      const matched = this.reading.judge.primitives.matches(key, input.value)
      if (matched.ok) return json(matched.value)
      return matched.refusals.some((one) => one.code === 'missing_definition') ? 'missing' : undefined
    }
    if (input.kind === 'json') return undefined
    return key === 'core:neuron' || this.implementsTarget(input, key) ? input : undefined
  }

  /** DS-19.8: the key whose definition implements every other, or else the first by id of those no other implements. */
  private select(matches: readonly [string, Input][]): [string, Input] {
    const implementsKey = (a: string, b: string): boolean => {
      const chain = chainOf(this.reading.snapshot, a)
      return chain.ok && chain.chain.includes(b)
    }
    const all = matches.find(([key]) => matches.every(([other]) => implementsKey(key, other)))
    if (all !== undefined) return all
    const candidates = matches.filter(([key]) => !matches.some(([other]) => other !== key && implementsKey(other, key)))
    return [...candidates].sort(([a], [b]) => compareCodePoints(a, b))[0] as [string, Input]
  }

  // ---- conversions (DS-19.11–19.15)

  private async convert(key: string, input: Input, target: Target, pass: Pass, lineage: readonly string[], depth: number, budget: Budget): Promise<Step> {
    if (pass.keysRun.has(key)) return refused(integrity(target.id, key, 'DS-19.15', 'a key runs once'))
    const conversion = target.conversions.get(key)
    if (conversion === undefined) return refused(integrity(target.id, key, 'DS-19.12', 'no key to re-enter through'))
    pass.keysRun.add(key)
    pass.passed.push(key)
    this.reading.count(budget)

    let given: Given
    let returns: readonly string[]
    if (conversion.kind === 'malformed') return refused(integrity(target.id, key, 'DS-17.24', 'a conversion that is not written as DS-17.11 says'))
    if (conversion.kind === 'code') {
      returns = conversion.code.returns ?? ['@self']
      given = await this.runCode(conversion.code, input, target, budget)
    } else {
      const entry = conversion.entry
      const reason = unusable(this.context, target.id, key, entry)
      if (reason !== undefined) return refused(integrity(target.id, key, 'DS-17.24', reason))
      returns = returnsOf(entry)
      const nullWhen = entry['@null_when']
      const inputJson = input.kind === 'json' ? input.value : undefined
      if (inputJson !== undefined && Array.isArray(nullWhen) && nullWhen.some((one) => canonicalJson(one as Json) === canonicalJson(inputJson))) given = { result: json(null) }
      else given = await this.runKind(entry, input, budget, { into: target.id, returns, key })
      // nothing to give: null when core:null is in @returns, a refusal otherwise (DS-17.13)
      if ('nothing' in given) {
        if (!returns.includes('core:null')) return refused(refusal('not_valid', 'DS-17.13', [], { conversion: key, definition: target.id, reason: 'nothing to give' }))
        given = { result: json(null) }
      }
    }
    if ('refusals' in given) return refused(...given.refusals.map((one) => ({ ...one, values: { ...one.values, conversion: key } })))
    if ('nothing' in given) return refused(refusal('not_valid', 'DS-17.13', [], { conversion: key, reason: 'nothing to give' }))
    const result = given.result

    // null goes to core:null; the core:null conversion's own null fits @self, and is the result (DS-19.13)
    if (result.kind === 'json' && result.value === null) {
      if (key !== 'core:null') return this.toNull(target, pass, lineage, depth, budget)
      if (returns.includes('@self')) return ok(null)
      return refused(integrity(target.id, key, 'DS-19.13', 'the null of core:null fits no entry'))
    }
    if (result.kind === 'json' && checkJson(result.value).length > 0) return refused(refusal('wrong_form', 'DS-19.28', [], { conversion: key }))
    const type = given.type ?? (await this.firstFitting(returns, result, target))
    if (type === undefined || !returns.includes(type)) return refused(integrity(target.id, key, 'DS-19.14', 'a result that fits no entry of @returns'))
    if (type === 'core:null') return this.toNull(target, pass, lineage, depth, budget)
    if (type === '@self') {
      if (result.kind !== 'json') return this.self(this.fieldsOf(result, target), target, pass, lineage, depth, budget)
      if (target.primitive) {
        const piped = this.reading.judge.primitives.pipeline(result.value, target.configured as Configured)
        if (piped.kind === 'ok') return ok(piped.value)
        if (piped.kind === 'null') return this.toNull(target, pass, lineage, depth, budget)
        return refused(...piped.refusals)
      }
      if (!isObject(result.value)) return refused(integrity(target.id, key, 'DS-19.14', 'a result that is not the definition\'s own form'))
      return this.self(result.value, target, pass, lineage, depth, budget)
    }
    // a returned definition: re-enter through its key, never the conversion's own (DS-19.12)
    if (type === key || !target.conversions.has(type)) return refused(integrity(target.id, key, 'DS-19.12', `no key for ${type}`))
    const asResult = await this.asResultOf(type, result, target, pass, lineage, depth, budget)
    if (!asResult.ok) return asResult
    return this.convert(type, asResult.input, target, pass, lineage, depth, budget)
  }

  /**
   * DS-19.12: a result of type R, taken as it is when it matches R as a key does, and otherwise parsed into R,
   * configured by its chain alone, with R's own conversions and `@self`.
   */
  private async asResultOf(type: string, result: Input, target: Target, pass: Pass, lineage: readonly string[], depth: number, budget: Budget): Promise<{ ok: true; input: Input } | { ok: false; refusals: readonly Refusal[] }> {
    const matched = this.matchKey(type, result)
    if (matched === 'missing') return { ok: false, refusals: [refusal('missing_definition', 'DS-19.21', [], { id: type })] }
    if (matched !== undefined) return { ok: true, input: matched }
    const into = this.target(type)
    if ('refusals' in into) return { ok: false, refusals: into.refusals }
    const parsed = await this.into(result, into, { keysRun: new Set(), passed: pass.passed }, lineage, depth, budget)
    if (!parsed.ok) return parsed
    const value = parsed.value
    if (value === null) return { ok: false, refusals: [integrity(target.id, type, 'DS-19.13', 'parsing into a returned definition gave null')] }
    return { ok: true, input: value instanceof Draft ? { kind: 'draft', draft: value } : json(value) }
  }

  /** DS-19.13: a null given anywhere goes to the conversion under `core:null`, which runs once. */
  private async toNull(target: Target, pass: Pass, lineage: readonly string[], depth: number, budget: Budget): Promise<Step> {
    if (pass.keysRun.has('core:null') || !target.conversions.has('core:null')) return refused(integrity(target.id, 'core:null', 'DS-19.13', pass.keysRun.has('core:null') ? 'core:null has already run' : 'no core:null key'))
    return this.convert('core:null', json(null), target, pass, lineage, depth, budget)
  }

  /** DS-19.11: the first entry of `@returns` a result fits. Testing runs no conversion. */
  private async firstFitting(returns: readonly string[], result: Input, target: Target): Promise<string | undefined> {
    for (const entry of returns) if (this.fits(entry, result, target)) return entry
    return undefined
  }

  private fits(entry: string, result: Input, target: Target): boolean {
    if (entry === 'core:null') return true
    if (entry === '@self') {
      if (result.kind !== 'json') return this.implementsTarget(result, target.id)
      return target.primitive ? this.reading.judge.primitives.hasForm(result.value, target.configured as Configured) : this.hasOwnForm(result.value, target)
    }
    const matched = this.matchKey(entry, result)
    if (matched !== undefined && matched !== 'missing') return true
    if (entry === 'core:primitive' || entry === 'core:inline-list' || entry === 'core:inline-dictionary' || entry === 'core:neuron') return false
    const into = this.target(entry)
    if ('refusals' in into) return false
    if (result.kind === 'json') {
      if (into.primitive) {
        const configured = into.configured as Configured
        if (this.reading.judge.primitives.hasForm(result.value, configured) && this.reading.judge.primitives.pipeline(result.value, configured).kind === 'ok') return true
      } else if (this.hasOwnForm(result.value, into)) return true
    }
    // or a key of R matches it directly
    for (const key of into.conversions.keys()) {
      const one = this.matchKey(key, result)
      if (one !== undefined && one !== 'missing') return true
    }
    return false
  }

  // ---- running a conversion

  /** A conversion in code (DS-19.26): its pipe, with the field's default and nullability. It reads a neuron as its text. */
  private async runCode(code: ConversionCode, input: Input, target: Target, budget: Budget): Promise<Given> {
    let value: Json
    if (input.kind === 'json') value = input.value
    else {
      const text = await this.reading.text(this.thingOf(input), budget)
      if (!text.ok) return { refusals: text.refusals }
      value = text.value
    }
    const configured = target.configured
    const args = Object.create(null) as Record<string, Json>
    for (const name of code.reads) args[name] = configured?.args.get(name) ?? null
    const outcome = callOnce(value, ({ next, reject }) => code.run({ input: value, args, default: configured?.default, nullable: configured?.nullable ?? false, next, reject }))
    if (outcome.kind === 'misbehaved') return { refusals: [refusal('not_valid', 'DS-19.25', [], { conversion: code.key, reason: outcome.reason })] }
    if (outcome.kind === 'reject') return { refusals: [refusal(outcome.code, code.rule, [], { ...outcome.values })] }
    if (outcome.kind === 'accept') return { refusals: [refusal('not_valid', 'DS-19.26', [], { conversion: code.key, reason: 'accept' })] }
    return outcome.type === undefined ? { result: json(outcome.value) } : { result: json(outcome.value), type: outcome.type }
  }

  /**
   * A kind of DS-17.14–17.21 in an entry of `@to` (DS-17.10), on a neuron or a value; `key` is the definition the entry
   * converts to, whose shape `core:parse-fields` gives. A kind with nothing to give is the evaluation's error.
   */
  async kindOn(entry: JsonObject, thing: Thing, budget: Budget, key: string | undefined): Promise<Raw | { readonly refusals: readonly Refusal[] }> {
    const draft = thing.kind === 'neuron' ? this.draftOf(thing.id) : undefined
    const input: Input = thing.kind === 'value' ? json(thing.value) : draft !== undefined ? { kind: 'draft', draft } : { kind: 'neuron', thing }
    const given = await this.runKind(entry, input, budget, { into: key ?? 'core:neuron', returns: ['@self'] })
    if ('refusals' in given) return { refusals: given.refusals }
    if ('nothing' in given) return { refusals: [refusal('not_valid', 'DS-17.13', [], { kind: entry['@extends'] as string, reason: 'nothing to give' })] }
    const result = given.result
    if (result.kind === 'json') return { json: result.value }
    if (result.kind === 'neuron') return { thing: result.thing }
    return { thing: this.materialize(result.draft) }
  }

  /**
   * Runs a conversion kind on an input (DS-17.14–17.23). `into` and `returns` say what the result may become, for
   * `core:parse-fields`. In `@to`, `returns` is the key's definition alone.
   */
  private async runKind(entry: JsonObject, input: Input, budget: Budget, where: { readonly into: string; readonly returns: readonly string[]; readonly key?: string }): Promise<Given> {
    const kind = entry['@extends']
    this.reading.count(budget)
    switch (kind) {
      case 'core:parse-unchanged':
        return { result: input }
      case 'core:parse-into-field':
        return { result: json({ [entry['@field'] as string]: this.jsonOf(input) }) }
      case 'core:parse-fields':
        return this.parseFields(input, where)
      case 'core:parse-map': {
        const thing = this.thingOf(input)
        const out: Record<string, Json> = {}
        for (const [name, spec] of Object.entries(entry['@map'] as JsonObject)) {
          if (typeof spec === 'string') {
            const reached = await this.reading.reach(thing, spec, budget)
            if (!reached.ok) return { refusals: reached.refusals }
            out[name] = reached.value === null ? null : reached.value.kind === 'neuron' ? (this.draftOf(reached.value.id) !== undefined ? (this.draftOf(reached.value.id) as Draft).ownForm() : reached.value.id) : reached.value.value
          } else {
            const rendered = await this.reading.template(thing, (spec as JsonObject)['@expression'] as string, budget)
            if (!rendered.ok) return { refusals: rendered.refusals }
            out[name] = rendered.value
          }
        }
        return { result: json(out) }
      }
      case 'core:parse-value': {
        const reached = await this.reading.reach(this.thingOf(input), entry['@value'] as string, budget)
        if (!reached.ok) return { refusals: reached.refusals }
        return { result: reached.value === null ? json(null) : this.inputFromThing(reached.value) }
      }
      case 'core:parse-values': {
        const value = this.jsonOf(input)
        for (const one of entry['@values'] as JsonObject[]) {
          this.reading.count(budget)
          if (canonicalJson(one['@equals'] as Json) === canonicalJson(value)) return { result: json(one['@then'] as Json) }
        }
        return { nothing: true }
      }
      case 'core:parse-switch': {
        const thing = this.thingOf(input)
        for (const one of entry['@cases'] as JsonObject[]) {
          this.reading.count(budget)
          let holds = true
          if (Array.isArray(one['@has'])) {
            for (const path of one['@has'] as string[]) {
              const reached = await this.reading.reach(thing, path, budget)
              if (!reached.ok || reached.value === null) {
                holds = false
                break
              }
            }
          }
          if (holds && Object.hasOwn(one, '@if')) {
            const result = await conditionHolds(one['@if'] as Json, async (path) => this.reading.reach(thing, path, budget))
            if ('refusals' in result) return { refusals: result.refusals }
            holds = result.value
          }
          if (holds) return { result: input, type: one['@then'] as string }
        }
        return { nothing: true }
      }
      case 'core:to-string-template': {
        const rendered = await this.reading.template(this.thingOf(input), entry['@expression'] as string, budget)
        if (!rendered.ok) return { refusals: rendered.refusals }
        return { result: json(rendered.value) }
      }
      case 'core:to-choice': {
        const thing = this.thingOf(input)
        let chosen: Json = Object.hasOwn(entry, '@else') ? (entry['@else'] as Json) : null
        for (const one of entry['@cases'] as JsonObject[]) {
          this.reading.count(budget)
          const result = await conditionHolds(one['@if'] as Json, async (path) => this.reading.reach(thing, path, budget))
          if ('refusals' in result) return { refusals: result.refusals }
          if (result.value) {
            chosen = one['@then'] as Json
            break
          }
        }
        if (isObject(chosen) && typeof chosen['@extends'] === 'string') return this.runKind(chosen, input, budget, where)
        return { result: json(chosen) }
      }
      default:
        return { refusals: [refusal('not_valid', 'DS-17.10', [], { kind: typeof kind === 'string' ? kind : null, reason: 'a conversion kind this library does not evaluate' })] }
    }
  }

  /**
   * DS-17.17: from a neuron or a draft, every author field whose name is in both its shape and the shape of the entry
   * of `@returns` being tried, each with the value it reads; a relation's value is its id. The first entry it fits is its type.
   */
  private parseFields(input: Input, where: { readonly into: string; readonly returns: readonly string[] }): Given {
    if (input.kind === 'json') return { refusals: [refusal('no_conversion', 'DS-17.17', [], { form: formOf(input), reason: 'core:parse-fields reads a neuron or a draft' })] }
    const values = this.valuesOf(input)
    for (const entry of where.returns) {
      if (entry === 'core:null') continue
      const id = entry === '@self' ? where.into : entry
      const shape = this.reading.judge.resolve(id)?.fields
      if (shape === undefined) continue
      const out: Record<string, Json> = {}
      for (const [name, value] of values) if (!name.startsWith('@') && shape.has(name)) out[name] = value
      return { result: json(out), type: entry }
    }
    return { nothing: true }
  }

  // ---- DS-19.10

  /** A result that goes to `@self` in a definition that is not inline: each field value parsed, then the neuron parsers. */
  private async self(object: JsonObject, target: Target, pass: Pass, lineage: readonly string[], depth: number, budget: Budget): Promise<Step> {
    if (target.primitive) return refused(integrity(target.id, '@self', 'DS-19.10', 'an object for a primitive'))
    const shape = target.shape as ReadonlyMap<string, Field>
    const fields: Record<string, Parsed> = {}
    const core: Record<string, Json> = {}
    const refusals: Refusal[] = []
    for (const [name, value] of Object.entries(object)) {
      if (name.startsWith('@')) {
        // core-reserved keys a data neuron may hold are kept as they are; those only the core sets are left out (DS-20.3)
        if (!CORE_SET.has(name) && shape.has(name)) core[name] = value as Json
        continue
      }
      const field = shape.get(name)
      if (field === undefined) {
        refusals.push(refusal('unknown_key', 'DS-19.4', [name], { key: name }))
        continue
      }
      // each field value is an input of its own, whose keys are its own report's (DS-19.15, DS-19.33)
      const parsed = await this.fieldValue(json(value as Json), field, depth, budget, [])
      if (parsed.ok) fields[name] = parsed.value
      else refusals.push(...placed([name], parsed.refusals))
    }
    if (refusals.length > 0) return refused(...refusals)
    // a required relation the input does not set, and the neuron being updated does not hold, is parsed as null (DS-19.10)
    for (const field of this.partial ? [] : shape.values()) {
      if (field.kind !== 'relation' || field.name.startsWith('@') || Object.hasOwn(fields, field.name) || field.declaration['@nullable'] === true) continue
      if (target.update !== undefined && target.update.judged.values.get(field.name)?.value !== null && target.update.judged.values.has(field.name)) continue
      const parsed = await this.fieldValue(json(null), field, depth, budget, [])
      if (parsed.ok) fields[field.name] = parsed.value
      else refusals.push(...placed([field.name], parsed.refusals))
    }
    if (refusals.length > 0) return refused(...refusals)
    const run = this.neuronParsers(target, shape, fields)
    if ('refusals' in run) return refused(...run.refusals)
    // every required field is set (DS-14.15)
    for (const field of this.partial ? [] : shape.values()) {
      if (field.name.startsWith('@') || field.kind !== 'inline' || Object.hasOwn(run.fields, field.name)) continue
      if (target.update?.judged.values.has(field.name) === true) continue
      const configured = this.reading.judge.primitives.configure(field.declaration)
      if (configured.ok && configured.value.default === undefined) refusals.push(refusal('required', 'DS-14.15', [field.name], { field: field.name }))
    }
    if (refusals.length > 0) return refused(...refusals)
    return ok(new Draft(target.id, run.fields, core))
  }

  /** A field value (DS-19.10, DS-19.19): its own input, so it starts a new way through the keys (DS-19.15). */
  private async fieldValue(input: Input, field: Field, depth: number, budget: Budget, passed: string[]): Promise<Step> {
    if (field.kind === 'inline') {
      const target = this.target(field.type, { declaration: field.declaration })
      if ('refusals' in target) return refused(...target.refusals)
      const result = await this.into(input, target, { keysRun: new Set(), passed }, [], depth, budget)
      if (result.ok && result.value === null && field.declaration['@nullable'] !== true) return refused(refusal('required', 'DS-14.12', [], { field: field.name }))
      return result
    }
    if (field.kind === 'unknown') return refused(refusal('missing_definition', 'DS-19.21', [], { id: field.type }))
    if (field.kind !== 'relation') return refused(integrity(field.declaredBy, field.name, 'DS-14.2', 'a field that is neither inline nor a relation'))
    const nullable = field.declaration['@nullable'] === true
    // DS-19.19: a data: id is itself; an instance of the target, its id; null where nullable
    if (input.kind === 'json' && typeof input.value === 'string' && idForm(input.value) === 'data') return ok(input.value)
    if (input.kind === 'neuron' && this.implementsTarget(input, field.type)) return ok(input.thing.id)
    if (input.kind === 'json' && input.value === null && nullable) return ok(null)
    // anything else is a draft of the target, read by its core:null key when it is null
    const target = this.target(field.type)
    if ('refusals' in target) return refused(...target.refusals)
    const result = await this.into(input, target, { keysRun: new Set(), passed }, [], depth, budget)
    if (!result.ok) return result
    if (result.value === null) return nullable ? ok(null) : refused(refusal('required', 'DS-15.5', [], { field: field.name }))
    if (!(result.value instanceof Draft)) return refused(integrity(field.type, field.name, 'DS-19.19', 'a relation reads a draft'))
    // the draft takes the relation's target conditions for the fields its input does not set (DS-15.2)
    const conditions = Object.entries(field.declaration).filter(([name]) => !DECLARATION_KEYS.has(name) && !Object.hasOwn((result.value as Draft).fields, name))
    if (conditions.length === 0) return result
    return ok(new Draft(result.value.definition, { ...result.value.fields, ...Object.fromEntries(conditions) }, result.value.core))
  }

  /**
   * The neuron parsers (DS-19.30–19.32): from the base of the chain to the definition, each `core:parse-when` whose
   * `@if` holds runs the fields of its `@then` through their pipelines with its parameters. A second pass that
   * would change a value or refuse refuses the input.
   */
  private neuronParsers(target: Target, shape: ReadonlyMap<string, Field>, given: Readonly<Record<string, Parsed>>): { fields: Record<string, Parsed> } | { refusals: Refusal[] } {
    const entries = this.reading.judge.resolve(target.id)?.neuronParsers ?? []
    if (entries.length === 0) return { fields: { ...given } }
    const first = this.runNeuronParsers(entries, shape, given, target.update)
    if ('refusals' in first) return first
    const second = this.runNeuronParsers(entries, shape, first.fields, target.update)
    if ('refusals' in second) return { refusals: second.refusals.map((one) => ({ ...one, values: { ...one.values, pass: 2 } })) }
    if (canonicalJson(toJson(second.fields)) !== canonicalJson(toJson(first.fields))) return { refusals: [refusal('not_valid', 'DS-19.32', [], { reason: 'a second pass changes a value' })] }
    return first
  }

  private runNeuronParsers(entries: readonly Json[], shape: ReadonlyMap<string, Field>, given: Readonly<Record<string, Parsed>>, update: NeuronThing | undefined): { fields: Record<string, Parsed> } | { refusals: Refusal[] } {
    const fields: Record<string, Parsed> = { ...given }
    // a field the input does not hold reads the neuron's value on an update, its default on a create (DS-19.30, DS-17.28)
    const read = (name: string): Parsed | undefined => {
      if (Object.hasOwn(fields, name)) return fields[name]
      const held = update?.judged.values.get(name)
      if (held !== undefined) return held.value
      const field = shape.get(name)
      if (field?.kind !== 'inline') return null
      const configured = this.reading.judge.primitives.configure(field.declaration)
      return configured.ok ? configured.value.default : undefined
    }
    for (const [index, entry] of entries.entries()) {
      if (!isObject(entry) || entry['@extends'] !== 'core:parse-when' || !isObject(entry['@if']) || !isObject(entry['@then'])) continue
      const holds = Object.entries(entry['@if']).every(([name, wanted]) => {
        const value = read(name)
        return !(value instanceof Draft) && value !== undefined && canonicalJson(value) === canonicalJson(wanted as Json)
      })
      if (!holds) continue
      for (const [name, parameters] of Object.entries(entry['@then'])) {
        const field = shape.get(name)
        const value = read(name)
        if (field?.kind !== 'inline' || !isObject(parameters) || value === undefined || value instanceof Draft || value === null) continue
        const configured = this.reading.judge.primitives.configure({ ...field.declaration, ...parameters })
        if (!configured.ok) return { refusals: placed([name], configured.refusals) }
        const piped = this.reading.judge.primitives.pipeline(value, configured.value)
        if (piped.kind === 'refused') return { refusals: piped.refusals.map((one) => ({ ...one, at: [name, ...one.at], values: { ...one.values, parser: 'core:parse-when', entry: index } })) }
        fields[name] = piped.kind === 'ok' ? piped.value : null
      }
    }
    return { fields }
  }

  // ---- inputs as things and JSON

  private thingOf(input: Input): Thing {
    if (input.kind === 'neuron') return input.thing
    if (input.kind === 'draft') return this.materialize(input.draft)
    return { kind: 'value', value: input.value, type: 'core:primitive', declaration: { '@extends': 'core:primitive' } }
  }

  private inputFromThing(thing: Thing): Input {
    if (thing.kind === 'value') return json(thing.value)
    const draft = this.draftOf(thing.id)
    return draft === undefined ? { kind: 'neuron', thing } : { kind: 'draft', draft }
  }

  private fromRaw(raw: Raw): Input {
    if ('json' in raw) return json(raw.json)
    return raw.thing === null ? json(null) : this.inputFromThing(raw.thing)
  }

  /** An input as JSON: a neuron by its id, a draft by its own form. */
  private jsonOf(input: Input): Json {
    if (input.kind === 'json') return input.value
    if (input.kind === 'neuron') return input.thing.id
    return input.draft.ownForm()
  }

  /** The author fields a neuron or a draft reads, a relation by its id. */
  private valuesOf(input: Input): Map<string, Json> {
    const values = new Map<string, Json>()
    if (input.kind === 'neuron') {
      for (const [name, read] of input.thing.judged.values) values.set(name, read.value)
    } else if (input.kind === 'draft') {
      for (const [name, value] of Object.entries(input.draft.fields)) values.set(name, value instanceof Draft ? value.ownForm() : value)
    }
    return values
  }

  /** The fields of a neuron or a draft that implements the target, as its own form (DS-19.6). */
  private fieldsOf(input: Input, target: Target): JsonObject {
    const out: Record<string, Json> = {}
    for (const [name, value] of this.valuesOf(input)) if (!name.startsWith('@') && target.shape?.has(name) === true) out[name] = value
    return out
  }

  private implementsTarget(input: Input, definition: string): boolean {
    if (definition === 'core:neuron') return input.kind !== 'json'
    if (input.kind === 'neuron') return input.thing.judged.chain.includes(definition)
    if (input.kind === 'draft') {
      const chain = chainOf(this.reading.snapshot, input.draft.definition)
      return chain.ok && chain.chain.includes(definition)
    }
    return false
  }

  private targetOrThrow(id: string): Target {
    const target = this.target(id)
    if ('refusals' in target) throw new Error(`no target ${id}`)
    return target
  }
}

/** Whether a value is a neuron of a reading. */
export function isNeuronThing(value: unknown): value is NeuronThing {
  return isObject(value) && (value as { kind?: unknown }).kind === 'neuron' && typeof (value as { id?: unknown }).id === 'string' && isObject((value as { judged?: unknown }).judged as Json)
}

function integrity(definition: string, key: string, rule: string, reason: string): Refusal {
  return refusal('integrity' as RefusalCode, rule, [], { definition, key, reason })
}

function formOf(input: Input): string {
  if (input.kind !== 'json') return input.kind
  const value = input.value
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  return typeof value === 'object' ? 'object' : typeof value
}

function toJson(fields: Readonly<Record<string, Parsed>>): Json {
  return Object.fromEntries(Object.entries(fields).map(([name, value]) => [name, value instanceof Draft ? value.ownForm() : value]))
}

/** A key that stands for a theoretical neuron while it is read: a `data:` id no neuron has (DS-18.7). */
function provisionalKey(): string {
  return generateId('data').id
}
