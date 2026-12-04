import type { Json, JsonObject, StoredNeuron } from '../neurons/format.js'
import type { PrimitiveCode } from '../parsing/code.js'
import { Primitives, type Configured, type Declaration, type DefinitionSource, type Result } from '../parsing/primitives.js'
import { libraryCode } from './code/index.js'
import { appDefinitions } from './definitions/app.js'
import { baseDefinitions } from './definitions/base.js'
import { identityDefinitions, identityPrimitives } from './definitions/identity.js'
import { widgetDefinitions } from './definitions/widgets.js'
import { conversionDefinitions } from './definitions/conversions.js'
import { functionDeclarations, functionDefinitions } from './definitions/functions.js'
import { queryDefinitions } from './definitions/queries.js'
import { listDefinitions } from './definitions/lists.js'
import { primitiveDefinitions } from './definitions/primitives.js'
import { areaDefinitions, definerDefinitions, uiDefinitions, uiEntries, uiPrimitiveDefinitions } from './definitions/ui.js'

/**
 * The core library: the core definitions of this version, in code form (DS-5.1, DS-10.1). Within one
 * version they all exist and never change (DS-10.2), so their stored forms are frozen once and shared.
 */
export class Library implements DefinitionSource {
  private readonly definitions: ReadonlyMap<string, StoredNeuron>
  private readonly codes: ReadonlyMap<string, PrimitiveCode>
  private primitives: Primitives | undefined

  constructor(definitions: readonly StoredNeuron[], codes: ReadonlyMap<string, PrimitiveCode> = new Map()) {
    const map = new Map<string, StoredNeuron>()
    for (const definition of definitions) {
      if (map.has(definition._id)) throw new Error(`Core definition ${definition._id} is defined twice`)
      const code = codes.get(definition._id)
      map.set(definition._id, deepFreeze(withCode(structuredClone(definition), code)))
    }
    for (const id of codes.keys()) if (!map.has(id)) throw new Error(`Code for ${id}, which is not a core definition`)
    this.definitions = map
    this.codes = codes
  }

  /** The code of a core definition (DS-6.1): parsers, conversions, its JSON form and size bound. */
  code(id: string): PrimitiveCode | undefined {
    return this.codes.get(id)
  }

  /**
   * Parses an input into a declaration of a core primitive (§19, DS-14.10): what a write would store, or
   * every refusal. Never writes. Declarations of custom primitives come with the copy.
   */
  parse(input: unknown, declaration: Declaration): Result<Json> {
    return this.parsing().parse(input, declaration)
  }

  /** Judges a stored value against a declaration (DS-14.11, DS-14.12). No conversion runs. */
  check(value: unknown, declaration: Declaration): Result<Json> {
    return this.parsing().check(value, declaration)
  }

  /** Resolves a declaration of a core primitive: its chain, parameter values and default (DS-19.23, DS-8.16). */
  configure(declaration: Declaration): Result<Configured> {
    return this.parsing().configure(declaration)
  }

  private parsing(): Primitives {
    this.primitives ??= new Primitives(this)
    return this.primitives
  }

  /** Every core definition id, compared by code point. */
  ids(): string[] {
    return [...this.definitions.keys()].sort(byCodePoint)
  }

  has(id: string): boolean {
    return this.definitions.has(id)
  }

  /** A core definition's data in stored form, everything but its code (DS-5.3). */
  storedForm(id: string): StoredNeuron | undefined {
    return this.definitions.get(id)
  }

  /** The id a definition extends: its `@extends`, or `core:neuron` without one (DS-8.5, DS-10.8). */
  extendsOf(id: string): string | undefined {
    const definition = this.definitions.get(id)
    if (definition === undefined) return undefined
    if (id === 'core:neuron') return id
    const target = definition['@extends']
    return typeof target === 'string' ? target : 'core:neuron'
  }

  /** The extends chain of a core definition, from itself to `core:neuron` (DS-8.6, DS-10.9). */
  chain(id: string): string[] {
    const chain: string[] = []
    let current: string | undefined = id
    while (current !== undefined && !chain.includes(current)) {
      chain.push(current)
      if (current === 'core:neuron') break
      current = this.extendsOf(current)
    }
    return chain
  }
}

export function byCodePoint(a: string, b: string): number {
  // UTF-16 order differs from code point order only above U+FFFF; compare code points to be exact
  const left = [...a]
  const right = [...b]
  for (let index = 0; index < Math.min(left.length, right.length); index += 1) {
    const difference = (left[index]?.codePointAt(0) ?? 0) - (right[index]?.codePointAt(0) ?? 0)
    if (difference !== 0) return difference
  }
  return left.length - right.length
}

/**
 * A core definition's stored form shows its code as DS-17.9 says: `@self` lists each parser with the
 * parameters it reads, and each conversion is an object with `@reads` and, unless it is `["@self"]`,
 * `@returns`. The code itself is left out (DS-5.3).
 */
function withCode(definition: StoredNeuron, code: PrimitiveCode | undefined): StoredNeuron {
  if (code === undefined) return definition
  let result = definition
  if ((code.representations?.length ?? 0) > 0) {
    // DS-16.3: an entry of @to written in code is, in stored form, an object with @reads
    const to: Record<string, Json> = { ...((definition['@to'] as JsonObject | undefined) ?? {}) }
    for (const representation of code.representations ?? []) to[representation.key] = { '@reads': [...representation.reads] }
    result = { ...result, '@to': to as JsonObject }
  }
  if ((code.parsers?.length ?? 0) === 0 && (code.conversions?.length ?? 0) === 0) return result
  const from: Record<string, Json> = {}
  if ((code.parsers?.length ?? 0) > 0) {
    from['@self'] = (code.parsers ?? []).map((parser) => ({ '@parser': parser.name, '@reads': [...parser.reads] }))
  }
  for (const conversion of code.conversions ?? []) {
    const entry: Record<string, Json> = { '@reads': [...conversion.reads] }
    if (conversion.returns !== undefined && !(conversion.returns.length === 1 && conversion.returns[0] === '@self')) entry['@returns'] = [...conversion.returns]
    from[conversion.key] = entry
  }
  return { ...result, '@from': from as JsonObject }
}

function deepFreeze<T extends Json>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const child of Object.values(value)) deepFreeze(child as Json)
    Object.freeze(value)
  }
  return value
}

/** This version's core library. */
/** Gives core definitions the UI entries of their `@to` (DS-23.27), kept apart so each file holds one subject. */
function withUiEntries(definitions: readonly StoredNeuron[]): StoredNeuron[] {
  return definitions.map((definition) => {
    const entries = uiEntries.get(definition._id)
    if (entries === undefined) return definition
    return { ...definition, '@to': { ...((definition['@to'] as JsonObject | undefined) ?? {}), ...entries } }
  })
}

/** Gives the definitions that core functions run on those functions in `@functions` (DS-24.12). */
function withFunctions(definitions: readonly StoredNeuron[]): StoredNeuron[] {
  return definitions.map((definition) => {
    const declared = functionDeclarations.get(definition._id)
    if (declared === undefined) return definition
    return { ...definition, '@functions': { ...((definition['@functions'] as JsonObject | undefined) ?? {}), ...declared } }
  })
}

export const library = new Library(
  withFunctions(
    withUiEntries([
      ...baseDefinitions,
      ...primitiveDefinitions,
      ...identityPrimitives,
      ...listDefinitions,
      ...appDefinitions,
      ...conversionDefinitions,
      ...functionDefinitions,
      ...queryDefinitions,
      ...uiPrimitiveDefinitions,
      ...uiDefinitions,
      ...areaDefinitions,
      ...definerDefinitions,
      ...identityDefinitions,
      ...widgetDefinitions,
    ]),
  ),
  libraryCode,
)
