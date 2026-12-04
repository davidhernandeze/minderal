import { checkJson, type Json, type JsonObject, type StoredNeuron } from '../neurons/format.js'
import { refusal, type PathStep, type Refusal } from '../neurons/refusals.js'
import { canonicalJson } from '../util/canonicalJson.js'
import { compareCodePoints } from '../util/unicode.js'
import type { ArgsContext, ConversionCode, ParserCode, PrimitiveCode } from './code.js'
import { callOnce, OutOfSteps, type Outcome } from './pipe.js'

/** Where definitions and their code come from: the library and the copy. */
export interface DefinitionSource {
  storedForm(id: string): StoredNeuron | undefined
  code(id: string): PrimitiveCode | undefined
}

/** A field declaration (DS-14.8): a type's id, or an object of declaration keys and parameters. */
export type Declaration = string | JsonObject

export type Result<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly refusals: readonly Refusal[] }

/** A declaration of a primitive, resolved: its type, chain, parameter values, nullability and default. */
export interface Configured {
  readonly type: string
  /** From the type to `core:neuron` (DS-8.6). */
  readonly chain: readonly string[]
  /** From `core:primitive` to the type: the order its `@self` parsers run in (DS-19.22). */
  readonly pipeline: readonly string[]
  readonly args: ReadonlyMap<string, Json>
  readonly nullable: boolean
  /** The field's default (DS-8.16), or undefined when it has none and is required (DS-14.15). */
  readonly default: Json | undefined
}

/** Keys of a declaration that are not parameters (DS-14.8). */
const DECLARATION_KEYS = new Set(['@extends', '@nullable', '@default', '@label', '@was'])

/** The step budget of parsing an input (DS-19.17). */
export const PARSE_BUDGET = 100_000

interface Context {
  steps: number
}

/** What a pipeline gives: a value, `null`, which goes to `core:null` (DS-19.24), or refusals. */
export type Piped = { readonly kind: 'ok'; readonly value: Json } | { readonly kind: 'null' } | { readonly kind: 'refused'; readonly refusals: Refusal[] }

const ok = <T>(value: T): Result<T> => ({ ok: true, value })
const refused = (...refusals: Refusal[]): Result<never> => ({ ok: false, refusals })
const at = (prefix: readonly PathStep[], refusals: readonly Refusal[]): Refusal[] =>
  refusals.map((one) => ({ ...one, at: [...prefix, ...one.at] }))

/**
 * Parsing into primitives (§19 for primitives, DS-14.10–14.12): configuring a declaration, running its
 * pipeline, converting an input through the keys of `@from`, and judging a stored value.
 */
export class Primitives {
  private readonly source: DefinitionSource
  private readonly configured: Map<string, Result<Configured>>
  private readonly resolving: Set<string>

  constructor(source: DefinitionSource) {
    this.source = source
    this.configured = new Map()
    this.resolving = new Set()
  }

  /** Parses an input into a declaration (DS-14.10): the value a write would store, or the refusals. */
  parse(input: unknown, declaration: Declaration): Result<Json> {
    const configured = this.configure(declaration)
    if (!configured.ok) return configured
    const context: Context = { steps: 0 }
    try {
      const result = this.parseConfigured(input === undefined ? null : input, configured.value, context)
      if (!result.ok) return result
      if (result.value === null && !configured.value.nullable) return refused(refusal('required', 'DS-14.12', [], { field: null }))
      return result
    } catch (error) {
      if (error instanceof OutOfSteps) return refused(refusal('too_many_steps', 'DS-19.17', [], { limit: PARSE_BUDGET }))
      throw error
    }
  }

  /**
   * Judges a stored value (DS-14.11, DS-14.12): valid when it is `null` in a nullable field, or has the
   * JSON form of its primitive and the pipeline returns it unchanged. No conversion runs.
   */
  check(value: unknown, declaration: Declaration): Result<Json> {
    const configured = this.configure(declaration)
    if (!configured.ok) return configured
    return this.checkConfigured(value, configured.value)
  }

  /** Resolves a declaration (DS-14.8, DS-19.23), and checks it (DS-14.9, DS-17.4). */
  configure(declaration: Declaration): Result<Configured> {
    const key = typeof declaration === 'string' ? declaration : canonicalJson(declaration)
    const cached = this.configured.get(key)
    if (cached !== undefined) return cached
    if (this.resolving.has(key)) return refused(refusal('integrity', 'DS-13.7', [], { reason: 'declaration_reaches_itself' }))
    this.resolving.add(key)
    try {
      const result = this.resolve(typeof declaration === 'string' ? { '@extends': declaration } : declaration)
      this.configured.set(key, result)
      return result
    } finally {
      this.resolving.delete(key)
    }
  }

  /** The extends chain of a definition, from itself to `core:neuron`, or the id that is missing. */
  chain(id: string): Result<string[]> {
    const chain: string[] = []
    let current = id
    while (true) {
      const stored = this.source.storedForm(current)
      if (stored === undefined) return refused(refusal('missing_definition', 'DS-3.9', [], { id: current }))
      chain.push(current)
      if (current === 'core:neuron') return ok(chain)
      const next = typeof stored['@extends'] === 'string' ? stored['@extends'] : 'core:neuron'
      if (chain.includes(next)) return refused(refusal('not_valid', 'DS-8.20', [], { reason: 'loop', id: next }))
      current = next
    }
  }

  private resolve(declaration: JsonObject): Result<Configured> {
    const type = declaration['@extends']
    if (typeof type !== 'string') return refused(refusal('required', 'DS-14.8', ['@extends'], { field: '@extends' }))
    const chain = this.chain(type)
    if (!chain.ok) return chain
    const index = chain.value.indexOf('core:primitive')
    if (index === -1) return refused(refusal('not_valid', 'DS-14.2', ['@extends'], { type: 'core:primitive', id: type }))
    const pipeline = chain.value.slice(0, index + 1).reverse()

    // the parameters of the chain, each from the primitive that declares it (DS-8.14)
    const parameters = new Map<string, Json>()
    for (const id of pipeline) {
      const fields = this.source.storedForm(id)?.['@fields']
      if (fields !== null && typeof fields === 'object' && !Array.isArray(fields)) {
        for (const [name, parameter] of Object.entries(fields as JsonObject)) parameters.set(name, parameter)
      }
    }

    const refusals: Refusal[] = []
    for (const key of Object.keys(declaration)) {
      if (!DECLARATION_KEYS.has(key) && !parameters.has(key)) refusals.push(refusal('unknown_key', 'DS-14.9', [key], { key }))
    }
    const nullable = declaration['@nullable'] === true
    if (Object.hasOwn(declaration, '@nullable') && typeof declaration['@nullable'] !== 'boolean') {
      refusals.push(refusal('wrong_form', 'DS-14.8', ['@nullable'], { type: 'core:boolean' }))
    }

    // DS-19.23: what the declaration sets, else the nearest primitive in the chain that sets it at its root,
    // else the parameter's own default
    const required = new Set(pipeline.flatMap((id) => this.source.code(id)?.required ?? []))
    const args = new Map<string, Json>()
    for (const [name, parameter] of parameters) {
      if (Object.hasOwn(declaration, name)) {
        const value = declaration[name] as Json
        const valid = this.check(value, parameter as Declaration)
        if (!valid.ok) refusals.push(...at([name], valid.refusals))
        args.set(name, value)
        continue
      }
      const setter = chain.value.slice(0, index + 1).find((id) => Object.hasOwn(this.source.storedForm(id) ?? {}, name))
      if (setter !== undefined) {
        args.set(name, (this.source.storedForm(setter) as StoredNeuron)[name] as Json)
        continue
      }
      const own = required.has(name) ? undefined : this.parameterDefault(parameter)
      if (own === undefined) refusals.push(refusal('required', 'DS-14.15', [name], { field: name }))
      else args.set(name, own)
    }
    if (refusals.length > 0) return refused(...refusals)

    const context: ArgsContext = {
      type,
      chain: chain.value,
      primitive: (id) => {
        const of = this.chain(id)
        if (!of.ok) return 'missing'
        return of.value.includes('core:primitive') ? 'yes' : 'no'
      },
      implements: (id, of) => {
        const chain = this.chain(id)
        return chain.ok && chain.value.includes(of)
      },
    }
    const argsObject = Object.fromEntries(args) as Record<string, Json>
    for (const id of pipeline) refusals.push(...(this.source.code(id)?.checkArgs?.(argsObject, context) ?? []))
    if (refusals.length > 0) return refused(...refusals)

    const withoutDefault: Configured = { type, chain: chain.value, pipeline, args, nullable, default: undefined }
    // DS-8.16: the declaration's @default, then null when nullable, then the nearest @default of the type's
    // chain when it is valid for the field
    let fallback: Json | undefined
    if (Object.hasOwn(declaration, '@default')) {
      const given = declaration['@default'] as Json
      // DS-29.9: a local field's default MAY be exactly one ${field} of the same neuron, read where local values are
      if (declaration['@local'] === true && typeof given === 'string' && /^\$\{[^${}.()]+\}$/.test(given)) fallback = nullable ? null : undefined
      else {
        const valid = this.checkConfigured(given, withoutDefault)
        if (!valid.ok) return refused(...at(['@default'], valid.refusals))
        fallback = given
      }
    } else if (nullable) {
      fallback = null
    } else {
      const setter = chain.value.slice(0, index + 1).find((id) => Object.hasOwn(this.source.storedForm(id) ?? {}, '@default'))
      if (setter !== undefined) {
        const candidate = (this.source.storedForm(setter) as StoredNeuron)['@default'] as Json
        if (this.checkConfigured(candidate, withoutDefault).ok) fallback = candidate
      }
    }
    return ok({ ...withoutDefault, default: fallback })
  }

  /**
   * The default of a parameter that nothing sets (DS-8.14, DS-8.16): its declaration's `@default`, `null`
   * when nullable, or the nearest `@default` of its type's chain. Read without configuring the parameter,
   * whose own parameters may be declared with the same type.
   */
  private parameterDefault(parameter: Json): Json | undefined {
    const declaration: JsonObject | undefined =
      typeof parameter === 'string' ? { '@extends': parameter } : parameter !== null && typeof parameter === 'object' && !Array.isArray(parameter) ? (parameter as JsonObject) : undefined
    if (declaration === undefined) return undefined
    if (Object.hasOwn(declaration, '@default')) return declaration['@default'] as Json
    if (declaration['@nullable'] === true) return null
    const type = declaration['@extends']
    if (typeof type !== 'string') return undefined
    const chain = this.chain(type)
    if (!chain.ok) return undefined
    const setter = chain.value.find((id) => Object.hasOwn(this.source.storedForm(id) ?? {}, '@default'))
    return setter === undefined ? undefined : ((this.source.storedForm(setter) as StoredNeuron)['@default'] as Json)
  }

  private checkConfigured(value: unknown, configured: Configured): Result<Json> {
    if (value === undefined || value === null) {
      return configured.nullable ? ok(null) : refused(refusal('required', 'DS-14.12', [], { field: null }))
    }
    if (checkJson(value).length > 0 || !this.form(configured)(value as Json)) return refused(refusal('wrong_form', 'DS-14.11', [], { type: configured.type }))
    const context: Context = { steps: 0 }
    try {
      const piped = this.runPipeline(value as Json, configured, context)
      if (piped.kind === 'refused') return refused(...piped.refusals)
      if (piped.kind === 'null' || canonicalJson(piped.value) !== canonicalJson(value as Json)) {
        return refused(refusal('not_valid', 'DS-14.11', [], { type: configured.type, reason: 'changed_by_pipeline', becomes: piped.kind === 'null' ? null : piped.value }))
      }
      return ok(value as Json)
    } catch (error) {
      if (error instanceof OutOfSteps) return refused(refusal('too_many_steps', 'DS-19.17', [], { limit: PARSE_BUDGET }))
      throw error
    }
  }

  /** DS-19.5 for a primitive: its own form when the pipeline accepts it, else a key that matches directly. */
  private parseConfigured(input: unknown, configured: Configured, context: Context): Result<Json> {
    const broken = checkJson(input)
    // DS-19.3: an input is a JSON value that follows DS-5.4 to DS-5.6
    if (broken.length > 0) return refused(...broken)
    const value = input as Json
    const keysRun = new Set<string>()
    let pipelineRefusals: Refusal[] | undefined
    if (value !== null && this.form(configured)(value)) {
      const piped = this.runPipeline(value, configured, context)
      if (piped.kind === 'ok') return ok(piped.value)
      if (piped.kind === 'null') return this.toNull(configured, keysRun, context)
      pipelineRefusals = piped.refusals
    }
    const matches = this.matchingKeys(value, configured, context)
    if (matches.length === 0) {
      return refused(...(pipelineRefusals ?? [refusal('no_conversion', 'DS-19.5', [], { form: formOf(value), type: configured.type })]))
    }
    const [key, matched] = this.select(matches)
    return this.convert(key, matched, configured, keysRun, context)
  }

  /** Runs a declaration's pipeline on a value of its JSON form (DS-19.22), as parsing into it does. */
  pipeline(value: Json, configured: Configured): Piped {
    return this.runPipeline(value, configured, { steps: 0 })
  }

  /** Whether a value has the JSON form of a declaration's primitive (DS-19.28). */
  hasForm(value: Json, configured: Configured): boolean {
    return value !== null && checkJson(value).length === 0 && this.form(configured)(value)
  }

  /**
   * DS-19.7 for a key that names a primitive: the input as the key's pipeline, configured by its chain alone, gives
   * it, or refusals; `missing_definition` among them when the key's definition is not in the copy (DS-19.21).
   */
  matches(key: string, value: Json): Result<Json> {
    return this.matchKey(key, value, { steps: 0 })
  }

  /** The keys of a primitive's `@from` in code, its own and inherited, the nearest one winning (DS-17.8). */
  codeConversions(configured: Configured): Map<string, ConversionCode> {
    return this.conversions(configured)
  }

  /** The keys of a primitive's `@from` in code, its own and inherited, the nearest one winning (DS-17.8). */
  private conversions(configured: Configured): Map<string, ConversionCode> {
    const keys = new Map<string, ConversionCode>()
    for (const id of configured.pipeline) for (const conversion of this.source.code(id)?.conversions ?? []) keys.set(conversion.key, conversion)
    return keys
  }

  /** DS-19.7: keys that match the input directly, each with the input as its pipeline gives it. */
  private matchingKeys(value: Json, configured: Configured, context: Context): [string, Json][] {
    const matches: [string, Json][] = []
    for (const key of this.conversions(configured).keys()) {
      const matched = this.matchKey(key, value, context)
      if (matched.ok) matches.push([key, matched.value])
    }
    return matches
  }

  private matchKey(key: string, value: Json, context: Context): Result<Json> {
    if (key === 'core:primitive') return ok(value)
    if (key === 'core:inline-list') return Array.isArray(value) ? ok(value) : refused()
    if (key === 'core:inline-dictionary') return value !== null && typeof value === 'object' && !Array.isArray(value) ? ok(value) : refused()
    const configured = this.configure(key)
    if (!configured.ok) return configured
    if (value === null) return configured.value.type === 'core:null' ? ok(null) : refused()
    if (!this.form(configured.value)(value)) return refused()
    const piped = this.runPipeline(value, configured.value, context)
    return piped.kind === 'ok' ? ok(piped.value) : refused()
  }

  /**
   * DS-19.8: the key whose definition implements every other matching key, or else the first by id among
   * those that no other matching key's definition implements.
   */
  private select(matches: [string, Json][]): [string, Json] {
    const implementsKey = (a: string, b: string): boolean => {
      const chain = this.chain(a)
      return chain.ok && chain.value.includes(b)
    }
    const all = matches.find(([key]) => matches.every(([other]) => implementsKey(key, other)))
    if (all !== undefined) return all
    const candidates = matches.filter(([key]) => !matches.some(([other]) => other !== key && implementsKey(other, key)))
    candidates.sort(([a], [b]) => compareCodePoints(a, b))
    return candidates[0] as [string, Json]
  }

  /** Runs the conversion under a key, and takes the next step from the type of its result (DS-19.11, DS-19.12). */
  private convert(key: string, input: Json, configured: Configured, keysRun: Set<string>, context: Context): Result<Json> {
    if (keysRun.has(key)) return refused(refusal('integrity', 'DS-19.15', [], { definition: configured.type, key }))
    const conversion = this.conversions(configured).get(key)
    if (conversion === undefined) return refused(refusal('integrity', 'DS-19.12', [], { definition: configured.type, key }))
    keysRun.add(key)
    this.step(context)
    const args = this.argsFor(conversion.reads, configured)
    const outcome = callOnce(input, ({ next, reject }) =>
      conversion.run({ input, args, default: configured.default, nullable: configured.nullable, next, reject }),
    )
    if (outcome.kind === 'misbehaved') return refused(refusal('not_valid', 'DS-19.25', [], { conversion: key, reason: outcome.reason }))
    if (outcome.kind === 'reject') return refused(refusal(outcome.code, conversion.rule, [], { ...outcome.values, conversion: key }))
    if (outcome.kind === 'accept') return refused(refusal('not_valid', 'DS-19.26', [], { conversion: key, reason: 'accept' }))

    const result = outcome.value
    const returns = conversion.returns ?? ['@self']
    // a null given by the core:null conversion fits "@self", and is the result (DS-19.13)
    if (result === null) return key === 'core:null' ? ok(null) : this.toNull(configured, keysRun, context)
    if (checkJson(result).length > 0) return refused(refusal('wrong_form', 'DS-19.28', [], { conversion: key }))
    const type = outcome.type ?? returns.find((entry) => this.fits(entry, result, configured, context))
    if (type === undefined || !returns.includes(type)) {
      return refused(refusal('integrity', 'DS-19.14', [], { definition: configured.type, key, reason: 'fits_no_entry' }))
    }
    if (type === 'core:null') return this.toNull(configured, keysRun, context)
    if (type === '@self') {
      const piped = this.runPipeline(result, configured, context)
      if (piped.kind === 'ok') return ok(piped.value)
      if (piped.kind === 'null') return this.toNull(configured, keysRun, context)
      return refused(...piped.refusals)
    }
    // a returned definition: re-enter through its key, never the conversion's own (DS-19.12)
    if (type === key || !this.conversions(configured).has(type)) {
      return refused(refusal('integrity', 'DS-19.12', [], { definition: configured.type, key, returns: type }))
    }
    const matched = this.matchKey(type, result, context)
    if (matched.ok) return this.convert(type, matched.value, configured, keysRun, context)
    const into = this.configure(type)
    if (!into.ok) return into
    const parsed = this.parseConfigured(result, into.value, context)
    if (!parsed.ok) return parsed
    return this.convert(type, parsed.value, configured, keysRun, context)
  }

  /** DS-19.13: a null given anywhere goes to the conversion under `core:null`, which runs once. */
  private toNull(configured: Configured, keysRun: Set<string>, context: Context): Result<Json> {
    if (keysRun.has('core:null') || !this.conversions(configured).has('core:null')) {
      return refused(refusal('integrity', 'DS-19.13', [], { definition: configured.type, key: 'core:null' }))
    }
    return this.convert('core:null', null, configured, keysRun, context)
  }

  /** DS-19.11: whether a result fits an entry of `@returns`. Testing runs no conversion. */
  private fits(entry: string, value: Json, configured: Configured, context: Context): boolean {
    if (entry === 'core:null') return true
    if (entry === '@self') return this.form(configured)(value)
    return this.matchKey(entry, value, context).ok
  }

  /** DS-19.22: the `@self` parsers of every primitive in the chain, from `core:primitive` to the type. */
  private runPipeline(input: Json, configured: Configured, context: Context): Piped {
    const form = this.form(configured)
    let value = input
    for (const id of configured.pipeline) {
      for (const parser of this.source.code(id)?.parsers ?? []) {
        this.step(context)
        const outcome = this.runParser(parser, value, configured, context)
        if (outcome.kind === 'misbehaved') {
          return { kind: 'refused', refusals: [refusal('not_valid', 'DS-19.25', [], { parser: parser.name, reason: outcome.reason })] }
        }
        if (outcome.kind === 'reject') {
          const { refusals: inner, item, ...values } = outcome.values as { refusals?: Refusal[]; item?: PathStep }
          if (inner !== undefined && item !== undefined) return { kind: 'refused', refusals: at([item], inner) }
          const place: PathStep[] = item === undefined ? [] : [item]
          return { kind: 'refused', refusals: [refusal(outcome.code, parser.rule, place, { ...values, parser: parser.name, type: configured.type })] }
        }
        // DS-19.24: null breaks the chain, and goes to core:null
        if (outcome.value === null) return { kind: 'null' }
        // DS-19.28: every value a parser passes on has the JSON form of the primitive
        if (checkJson(outcome.value).length > 0 || !form(outcome.value)) {
          return { kind: 'refused', refusals: [refusal('wrong_form', 'DS-19.28', [], { parser: parser.name, type: configured.type })] }
        }
        value = outcome.value
        if (outcome.kind === 'accept') return this.bounded(value, configured)
      }
    }
    return this.bounded(value, configured)
  }

  private runParser(parser: ParserCode, input: Json, configured: Configured, context: Context): Outcome {
    const args = this.argsFor(parser.reads, configured)
    return callOnce(input, ({ next, accept, reject }) =>
      parser.run({
        input,
        args,
        next: (value?: Json) => next(value),
        accept,
        reject,
        parseInto: (item, type) => {
          this.step(context)
          const into = this.configure(type)
          if (!into.ok) return into
          return this.parseConfigured(item, into.value, context)
        },
      }),
    )
  }

  /**
   * DS-19.28: a result fits its size bound, that of the nearest primitive in the chain that defines its
   * JSON form. A text is bounded by its `@max` instead, so `core:primitive`'s bound does not reach it.
   */
  private bounded(value: Json, configured: Configured): Piped {
    for (const id of configured.chain) {
      const code = this.source.code(id)
      if (code?.form === undefined) continue
      const broken = code.bound?.(value)
      return broken === undefined ? { kind: 'ok', value } : { kind: 'refused', refusals: [broken] }
    }
    return { kind: 'ok', value }
  }

  /** The JSON form of a primitive: the nearest one its chain's code gives. */
  private form(configured: Configured): (value: Json) => boolean {
    for (const id of configured.chain) {
      const form = this.source.code(id)?.form
      if (form !== undefined) return form
    }
    return () => false
  }

  private argsFor(reads: readonly string[], configured: Configured): Record<string, Json> {
    const args = Object.create(null) as Record<string, Json>
    for (const name of reads) args[name] = configured.args.get(name) ?? null
    return args
  }

  private step(context: Context): void {
    context.steps += 1
    if (context.steps > PARSE_BUDGET) throw new OutOfSteps()
  }
}

function formOf(value: Json): string {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  return typeof value === 'object' ? 'object' : typeof value
}
