import type { Json, StoredNeuron } from '../neurons/format.js'
import type { Refusal, RefusalCode } from '../neurons/refusals.js'

/** The parameter values a parser reads, and nothing else (DS-19.24). */
export type Args = Readonly<Record<string, Json>>

/**
 * What a `@self` parser gets (DS-19.24). It calls exactly one callback, exactly once, before it returns
 * (DS-19.25). `next` and `accept` without a value pass the input on; passing `null` is passing a value.
 */
export interface SelfPipe {
  readonly input: Json
  readonly args: Args
  next(value?: Json): void
  accept(value?: Json): void
  reject(code: RefusalCode, values?: Record<string, unknown>): void
  /**
   * Parses a value into another primitive, configured by its chain alone: how a list parses its items
   * (DS-21.23). Refusals come back relative to the item; the pipeline places them when the parser rejects
   * with `{ item, refusals }`.
   */
  parseInto(value: Json, type: string): { readonly ok: true; readonly value: Json } | { readonly ok: false; readonly refusals: readonly Refusal[] }
}

/**
 * What a conversion in a core primitive gets (DS-19.26): the field's default and whether it is nullable,
 * and no `accept`. `next(value, type)` names the type of its result, an entry of its `@returns`.
 */
export interface ConversionPipe {
  readonly input: Json
  readonly args: Args
  /** The field's default (DS-8.16), or undefined when it has none. */
  readonly default: Json | undefined
  readonly nullable: boolean
  next(value?: Json, type?: string): void
  reject(code: RefusalCode, values?: Record<string, unknown>): void
}

export interface ParserCode {
  /** A core name (DS-17.2), unique in its chain (DS-17.3). */
  readonly name: string
  /** The parameters it reads (DS-17.9). */
  readonly reads: readonly string[]
  /** The rule it implements, given with its refusals. */
  readonly rule: string
  run(pipe: SelfPipe): void
}

export interface ConversionCode {
  /** The key of `@from` it sits under: the id of the definition it reads (DS-17.6). */
  readonly key: string
  readonly reads: readonly string[]
  readonly rule: string
  /** What its result may become (DS-17.12), `["@self"]` when absent. */
  readonly returns?: readonly string[]
  run(pipe: ConversionPipe): void
}

/** What a representation written in code reads (DS-16.3): the neuron as stored, or the value. */
export interface RepresentationInput {
  readonly kind: 'neuron' | 'value'
  /** The value, or the neuron as it is stored. */
  readonly value: Json
  /** Looks a definition up in the copy at the moment of the reading. */
  definition(id: string): StoredNeuron | undefined
}

/** An entry of `@to` that a core definition writes in code (DS-16.3, DS-21.26). */
export interface RepresentationCode {
  readonly key: string
  readonly reads: readonly string[]
  give(input: RepresentationInput): Json
}

/** The code of a core definition (DS-6.1, DS-17.1): JSON form, size bound, parsers, conversions, representations. */
export interface PrimitiveCode {
  /** Entries of `@to` written in code; in stored form, objects with `@reads` (DS-16.3). */
  readonly representations?: readonly RepresentationCode[]
  /** Whether a value has this primitive's JSON form; the nearest in the chain applies (DS-19.28). */
  readonly form?: (value: Json) => boolean
  /** The size bound of its values (DS-14.3), checked on every result (DS-19.28). */
  readonly bound?: (value: Json) => Refusal | undefined
  /** Its own `@self` parsers, in order (DS-17.9, DS-19.22). */
  readonly parsers?: readonly ParserCode[]
  readonly conversions?: readonly ConversionCode[]
  /**
   * Checks the parameters of a declaration, once resolved, beyond each one being valid for its own
   * declaration (DS-17.4), such as `@min` not greater than `@max` (DS-21.3).
   */
  readonly checkArgs?: (args: Args, context: ArgsContext) => readonly Refusal[]
  /**
   * Parameters that read no default, so every declaration, or a primitive in its chain, sets them:
   * `@max_items` (DS-14.4, DS-21.23), whose type's chain would otherwise give it `0` (DS-8.16).
   */
  readonly required?: readonly string[]
}

export interface ArgsContext {
  /** The type of the declaration, and its chain from itself to `core:neuron`. */
  readonly type: string
  readonly chain: readonly string[]
  /** Whether a definition is a primitive: `missing` when it is not in the copy (DS-21.25). */
  primitive(id: string): 'yes' | 'no' | 'missing'
  /** Whether a definition in the copy implements another: has it in its chain. */
  implements(id: string, of: string): boolean
}
