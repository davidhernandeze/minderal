import { conditionProblem } from '../library/code/ui.js'
import type { Json, JsonObject } from '../neurons/format.js'
import { idForm } from '../neurons/ids.js'
import { refusal, type PathStep, type Refusal } from '../neurons/refusals.js'
import type { Primitives } from '../parsing/primitives.js'
import { parseInputPath, parseMemberPath, parseTemplate } from './paths.js'
import { chainOf, type Field, type Missing, type Resolved } from './resolve.js'
import type { Snapshot } from './Snapshot.js'

/**
 * Conversions of `@from` and entries of `@self` (DS-17.6–17.30): the forms an author writes them in, what makes
 * one invalid, and what makes one unusable (DS-17.24). Running them is `model/parse.ts`.
 */

const isObject = (value: unknown): value is JsonObject => value !== null && typeof value === 'object' && !Array.isArray(value)

/** What the checks read: the copy's definitions, resolved, and how a value is judged against a declaration. */
export interface ConversionContext {
  readonly snapshot: Snapshot
  resolve(id: string): Resolved | undefined
  readonly primitives: Primitives
}

/** A conversion of `@from` written in code, as a core primitive's stored form shows it: `@reads`, no `@extends` (DS-17.9). */
export function isCodeEntry(entry: Json): boolean {
  return isObject(entry) && Object.hasOwn(entry, '@reads') && !Object.hasOwn(entry, '@extends')
}

/**
 * A conversion in the object form of DS-17.11: a string is `core:parse-value` with the string as `@value`, an array
 * is `core:parse-unchanged` with the array as `@returns`, and `{}` is `core:parse-fields`. Undefined for any other
 * form, and for one written in code.
 */
export function normalizeConversion(entry: Json): JsonObject | undefined {
  if (typeof entry === 'string') return { '@extends': 'core:parse-value', '@value': entry }
  if (Array.isArray(entry)) return { '@extends': 'core:parse-unchanged', '@returns': entry }
  if (!isObject(entry) || isCodeEntry(entry)) return undefined
  if (Object.keys(entry).length === 0) return { '@extends': 'core:parse-fields' }
  return typeof entry['@extends'] === 'string' ? entry : undefined
}

/** What a conversion's result may become (DS-17.12): its `@returns`, or `["@self"]`. */
export function returnsOf(entry: JsonObject): readonly string[] {
  const returns = entry['@returns']
  return Array.isArray(returns) && returns.length > 0 ? (returns as string[]) : ['@self']
}

/** Parameters whose values are syntaxes a kind reads, checked here rather than by their declared type (DS-5.8). */
const SYNTAX = new Set(['@cases', '@else', '@values', '@map', '@if', '@then'])

/**
 * The problems of a conversion as written (DS-17.11, DS-17.12, DS-17.15–17.23): its kind is a conversion kind, it
 * holds only the kind's parameters, each valid. `inTo` is true for an entry of `@to`, which holds no `@returns`
 * and no switch (DS-16.2). Each refusal is placed under `at`.
 */
export function conversionProblems(context: ConversionContext, entry: JsonObject, at: readonly PathStep[], inTo: boolean, missing: Missing[]): Refusal[] {
  const problems: Refusal[] = []
  const kind = entry['@extends']
  if (typeof kind !== 'string') return [refusal('required', 'DS-17.11', [...at, '@extends'], { field: '@extends' })]
  const kindChain = chainOf(context.snapshot, kind)
  if (!kindChain.ok) {
    if (kindChain.missing.length > 0) missing.push(...kindChain.missing)
    else problems.push(refusal('not_valid', 'DS-17.11', [...at, '@extends'], { id: kind }))
    return problems
  }
  if (!kindChain.chain.includes('core:conversion')) return [refusal('not_valid', 'DS-17.10', [...at, '@extends'], { id: kind, reason: 'not a conversion kind' })]
  if (inTo && (kind === 'core:parse-switch' || Object.hasOwn(entry, '@returns'))) return [refusal('not_valid', 'DS-16.2', at, { reason: 'not a conversion that @to holds' })]
  // only the fields the kind's chain declares from core:inline down are parameters (DS-8.14)
  const parameters = new Map([...(context.resolve(kind)?.fields ?? new Map<string, Field>())].filter(([, field]) => field.declaredBy !== 'core:neuron'))
  for (const [name, value] of Object.entries(entry)) {
    if (name === '@extends') continue
    const parameter = parameters.get(name)
    if (parameter === undefined) {
      problems.push(refusal('unknown_key', 'DS-17.11', [...at, name], { key: name }))
      continue
    }
    const place = [...at, name]
    if (SYNTAX.has(name)) {
      problems.push(...syntaxProblems(context, kind, name, value as Json, place, missing))
      continue
    }
    const checked = context.primitives.check(value, parameter.declaration)
    if (!checked.ok) problems.push(...checked.refusals.map((one) => ({ ...one, at: [...place, ...one.at] })))
  }
  for (const [name, parameter] of parameters) {
    if (Object.hasOwn(entry, name)) continue
    const configured = context.primitives.configure(parameter.declaration)
    if (configured.ok && configured.value.default === undefined) problems.push(refusal('required', 'DS-14.15', [...at, name], { field: name }))
  }
  if (Array.isArray(entry['@returns'])) problems.push(...returnsProblems(entry['@returns'] as Json[], [...at, '@returns']))
  if (kind === 'core:parse-value' && typeof entry['@value'] === 'string' && !parseInputPath(entry['@value']).ok) {
    problems.push(refusal('not_valid', 'DS-17.23', [...at, '@value'], { type: 'input path' }))
  }
  return problems
}

/** DS-17.12: a non-empty array without duplicates of `@self`, ids, and `core:null` only as the last entry. */
function returnsProblems(returns: readonly Json[], at: readonly PathStep[]): Refusal[] {
  if (returns.length === 0) return [refusal('too_short', 'DS-17.12', at, { limit: 1 })]
  const seen = new Set<string>()
  for (const [index, entry] of returns.entries()) {
    if (typeof entry !== 'string' || (entry !== '@self' && idForm(entry) !== 'core' && idForm(entry) !== 'def')) return [refusal('not_valid', 'DS-17.12', [...at, index], { reason: '@self or an id' })]
    if (seen.has(entry)) return [refusal('not_valid', 'DS-17.12', [...at, index], { reason: 'a repeated entry' })]
    if (entry === 'core:null' && index !== returns.length - 1) return [refusal('not_valid', 'DS-17.12', [...at, index], { reason: 'core:null is the last entry' })]
    seen.add(entry)
  }
  return []
}

const isInputPath = (value: Json): boolean => typeof value === 'string' && parseInputPath(value).ok

/** The syntaxes kinds read: cases, values, maps and the entries of `core:parse-when`. */
function syntaxProblems(context: ConversionContext, kind: string, name: string, value: Json, at: readonly PathStep[], missing: Missing[]): Refusal[] {
  const bad = (reason: string, place: readonly PathStep[] = at): Refusal[] => [refusal('not_valid', ruleOf(kind), place, { reason })]
  switch (name) {
    case '@cases': {
      if (!Array.isArray(value) || value.length === 0) return bad('a non-empty array of cases')
      if (value.length > 64) return [refusal('too_long', ruleOf(kind), at, { limit: 64 })]
      for (const [index, one] of value.entries()) {
        const place = [...at, index]
        if (!isObject(one)) return bad('a case is an object', place)
        if (kind === 'core:parse-switch') {
          // DS-17.21: @then, an entry of @returns other than core:null, and @has, @if or both
          const extra = Object.keys(one).find((key) => key !== '@then' && key !== '@has' && key !== '@if')
          if (extra !== undefined) return [refusal('unknown_key', 'DS-17.21', [...place, extra], { key: extra })]
          if (typeof one['@then'] !== 'string' || one['@then'] === 'core:null') return bad('@then names an entry of @returns other than core:null', [...place, '@then'])
          if (!Object.hasOwn(one, '@has') && !Object.hasOwn(one, '@if')) return bad('a case holds @has, @if or both', place)
          if (Object.hasOwn(one, '@has') && (!Array.isArray(one['@has']) || one['@has'].length === 0 || !one['@has'].every(isInputPath))) return bad('@has is a non-empty array of input paths', [...place, '@has'])
          if (Object.hasOwn(one, '@if')) {
            const problem = conditionProblem(one['@if'] as Json)
            if (problem !== undefined) return [refusal('not_valid', 'DS-25.6', [...place, '@if'], { type: 'core:condition', reason: problem })]
          }
          continue
        }
        // DS-17.22: @if, a condition, and @then, a value or a conversion
        const extra = Object.keys(one).find((key) => key !== '@then' && key !== '@if')
        if (extra !== undefined) return [refusal('unknown_key', 'DS-17.22', [...place, extra], { key: extra })]
        if (!Object.hasOwn(one, '@if') || !Object.hasOwn(one, '@then')) return bad('a case holds @if and @then', place)
        const problem = conditionProblem(one['@if'] as Json)
        if (problem !== undefined) return [refusal('not_valid', 'DS-25.6', [...place, '@if'], { type: 'core:condition', reason: problem })]
        const inner = choiceValueProblems(context, one['@then'] as Json, [...place, '@then'], missing)
        if (inner.length > 0) return inner
      }
      return []
    }
    case '@else':
      return choiceValueProblems(context, value, at, missing)
    case '@values': {
      if (!Array.isArray(value) || value.length === 0) return bad('a non-empty array of @equals and @then')
      for (const [index, one] of value.entries()) {
        if (!isObject(one) || !Object.hasOwn(one, '@equals') || !Object.hasOwn(one, '@then') || Object.keys(one).length !== 2) return bad('an object with @equals and @then', [...at, index])
      }
      return []
    }
    case '@map': {
      if (!isObject(value) || Object.keys(value).length === 0) return bad('a non-empty object of field names')
      for (const [field, one] of Object.entries(value)) {
        const place = [...at, field]
        if (field.startsWith('@')) return [refusal('not_allowed', 'DS-14.4', place, { key: field, rule: 'DS-14.4' })]
        if (typeof one === 'string') {
          if (!parseInputPath(one).ok && !parseMemberPath(one).ok) return [refusal('not_valid', 'DS-17.18', place, { type: 'input path' })]
          continue
        }
        // a template in object form, without @returns (DS-17.18)
        if (!isObject(one) || one['@extends'] !== 'core:to-string-template' || typeof one['@expression'] !== 'string' || Object.keys(one).length !== 2) {
          return bad('a path, or a core:to-string-template without @returns', place)
        }
        if (!parseTemplate(one['@expression']).ok) return [refusal('not_valid', 'DS-16.19', [...place, '@expression'], { type: 'core:string-template' })]
      }
      return []
    }
    case '@if':
    case '@then':
      // core:parse-when: checked against the shape of the definition that holds it (neuronParserProblems)
      return isObject(value) && Object.keys(value).length > 0 ? [] : bad(`${name} is a non-empty object of field names`)
    default:
      return []
  }
}

/** A `@then` or `@else` of `core:to-choice`: a JSON value, or a conversion without `@returns` that is not a switch (DS-17.22). */
function choiceValueProblems(context: ConversionContext, value: Json, at: readonly PathStep[], missing: Missing[]): Refusal[] {
  if (!isObject(value) || typeof value['@extends'] !== 'string') return []
  if (value['@extends'] === 'core:parse-switch' || Object.hasOwn(value, '@returns')) return [refusal('not_valid', 'DS-17.22', at, { reason: 'a conversion without @returns that is not a switch' })]
  return conversionProblems(context, value, at, true, missing)
}

function ruleOf(kind: string): string {
  switch (kind) {
    case 'core:parse-switch':
      return 'DS-17.21'
    case 'core:to-choice':
      return 'DS-17.22'
    case 'core:parse-values':
      return 'DS-17.20'
    case 'core:parse-map':
      return 'DS-17.18'
    case 'core:parse-when':
      return 'DS-17.30'
    default:
      return 'DS-17.11'
  }
}

/**
 * The problems of the `@from` a definition holds (DS-17.6, DS-17.7, DS-17.11, DS-17.26, DS-17.30). `shape` is the
 * shape of the definition itself, for its neuron parsers. A key whose definition is missing changes no state.
 */
export function fromProblems(context: ConversionContext, document: JsonObject, chain: readonly string[], shape: ReadonlyMap<string, Field>, missing: Missing[]): Refusal[] {
  const from = document['@from']
  if (from === undefined || from === null) return []
  if (!isObject(from)) return [refusal('wrong_form', 'DS-17.6', ['@from'], { type: 'object' })]
  const primitive = chain.includes('core:primitive')
  const inline = chain.includes('core:inline')
  // a custom definition that is inline holds @from only when it is a primitive (DS-17.7)
  if (inline && !primitive) return [refusal('not_allowed', 'DS-17.7', ['@from'], { rule: 'DS-17.7' })]
  const problems: Refusal[] = []
  for (const [key, entry] of Object.entries(from)) {
    const at = ['@from', key]
    if (key === '@self') {
      if (primitive) {
        problems.push(refusal('not_allowed', 'DS-17.7', at, { rule: 'DS-17.7' }))
        continue
      }
      if (!Array.isArray(entry)) {
        problems.push(refusal('wrong_form', 'DS-17.26', at, { type: 'array' }))
        continue
      }
      for (const [index, one] of entry.entries()) problems.push(...neuronParserProblems(context, one as Json, [...at, index], shape, missing))
      continue
    }
    // a key names a primitive or a definition that is not inline (DS-17.6); one that is missing changes nothing
    const keyChain = chainOf(context.snapshot, key)
    if (keyChain.ok && keyChain.chain.includes('core:inline') && !keyChain.chain.includes('core:primitive')) {
      problems.push(refusal('not_valid', 'DS-17.6', at, { reason: 'a key names a primitive or a definition that is not inline', id: key }))
      continue
    }
    const normalized = normalizeConversion(entry as Json)
    if (normalized === undefined) {
      problems.push(refusal('not_valid', 'DS-17.11', at, { reason: 'a conversion is an object with @extends, a string, an array or {}' }))
      continue
    }
    // a definer value in @from is always copied: one stored there makes the definition invalid (DS-26.8)
    const kindChain = chainOf(context.snapshot, normalized['@extends'] as string)
    if (kindChain.ok && kindChain.chain.includes('core:define')) {
      problems.push(refusal('not_allowed', 'DS-26.8', at, { rule: 'DS-26.8' }))
      continue
    }
    problems.push(...conversionProblems(context, normalized, at, false, missing))
  }
  return problems
}

/**
 * An entry of `@self` in a definition that is not inline (DS-17.26, DS-17.30): a neuron parser kind with its
 * parameters, whose fields are in the shape, the fields of `@then` inline, the values of `@if` valid for their fields,
 * and each parameter of `@then` one of its field's primitive's chain, valid for its declaration.
 */
export function neuronParserProblems(context: ConversionContext, entry: Json, at: readonly PathStep[], shape: ReadonlyMap<string, Field>, missing: Missing[]): Refusal[] {
  if (!isObject(entry) || typeof entry['@extends'] !== 'string') return [refusal('not_valid', 'DS-17.26', at, { reason: 'an object with @extends' })]
  const kind = entry['@extends']
  const kindChain = chainOf(context.snapshot, kind)
  if (!kindChain.ok) {
    if (kindChain.missing.length > 0) missing.push(...kindChain.missing)
    return kindChain.missing.length > 0 ? [] : [refusal('not_valid', 'DS-17.26', [...at, '@extends'], { id: kind })]
  }
  if (!kindChain.chain.includes('core:neuron-parser')) return [refusal('not_valid', 'DS-17.25', [...at, '@extends'], { id: kind, reason: 'not a neuron parser kind' })]
  const extra = Object.keys(entry).find((key) => key !== '@extends' && key !== '@if' && key !== '@then')
  if (extra !== undefined) return [refusal('unknown_key', 'DS-17.26', [...at, extra], { key: extra })]
  const condition = entry['@if']
  const then = entry['@then']
  if (!isObject(condition) || Object.keys(condition).length === 0) return [refusal('not_valid', 'DS-17.30', [...at, '@if'], { reason: 'a non-empty object of field names' })]
  if (!isObject(then) || Object.keys(then).length === 0) return [refusal('not_valid', 'DS-17.30', [...at, '@then'], { reason: 'a non-empty object of field names' })]
  for (const [name, value] of Object.entries(condition)) {
    const field = shape.get(name)
    if (field === undefined) return [refusal('not_valid', 'DS-17.30', [...at, '@if', name], { reason: 'a field of the shape', key: name })]
    if (field.kind === 'inline') {
      const checked = context.primitives.check(value, field.declaration)
      if (!checked.ok) return checked.refusals.map((one) => ({ ...one, at: [...at, '@if', name, ...one.at] }))
    } else if (field.kind === 'relation' && !(value === null || (typeof value === 'string' && idForm(value) === 'data'))) {
      return [refusal('not_valid', 'DS-17.30', [...at, '@if', name], { type: 'core:data-neuron-id' })]
    }
  }
  for (const [name, parameters] of Object.entries(then)) {
    const field = shape.get(name)
    if (field === undefined || field.kind !== 'inline') return [refusal('not_valid', 'DS-17.30', [...at, '@then', name], { reason: 'an inline field of the shape', key: name })]
    if (!isObject(parameters)) return [refusal('wrong_form', 'DS-17.30', [...at, '@then', name], { type: 'object' })]
    const configured = context.primitives.configure({ ...field.declaration, ...parameters })
    if (!configured.ok) return configured.refusals.map((one) => ({ ...one, at: [...at, '@then', name, ...one.at] }))
  }
  return []
}

/** The keys of the conversions a definition reads, its own and inherited (DS-17.8). */
export function conversionKeys(context: ConversionContext, id: string): ReadonlySet<string> {
  return new Set(context.resolve(id)?.conversions.keys() ?? [])
}

/** Kinds that give an object of fields (DS-17.24). */
const GIVES_FIELDS = new Set(['core:parse-fields', 'core:parse-into-field', 'core:parse-map'])

/** Whether an entry of `@returns` is inline: `@self` is the definition parsed into; `core:null` is neither. */
function entryInline(context: ConversionContext, into: string, entry: string): boolean | undefined {
  if (entry === 'core:null') return undefined
  const chain = chainOf(context.snapshot, entry === '@self' ? into : entry)
  return chain.ok ? chain.chain.includes('core:inline') : undefined
}

/**
 * Why a conversion is unusable when parsing into `into` (DS-17.24), or undefined when it is usable: it names a field
 * no shape it gives or reads has, its kind cannot read its key or gives fields only inline entries could take, it
 * returns a definition with no key to re-enter through or its own key, a switch names a type not in `@returns`, or it
 * has `@null_when` and `into` reads no `core:null`.
 */
export function unusable(context: ConversionContext, into: string, key: string, entry: JsonObject): string | undefined {
  const kind = entry['@extends'] as string
  const returns = returnsOf(entry)
  const keys = conversionKeys(context, into)
  for (const one of returns) {
    if (one === '@self') continue
    if (one === key) return `it returns its own key ${key}`
    if (!keys.has(one)) return `it returns ${one}, which has no key to re-enter through`
  }
  const nullWhen = entry['@null_when']
  if (Array.isArray(nullWhen) && nullWhen.length > 0 && !keys.has('core:null')) return '@null_when without a core:null key'
  if (kind === 'core:parse-switch' && Array.isArray(entry['@cases'])) {
    for (const one of entry['@cases'] as Json[]) if (isObject(one) && typeof one['@then'] === 'string' && !returns.includes(one['@then'])) return `a case names ${one['@then']}, which is not in @returns`
  }
  const keyChain = chainOf(context.snapshot, key)
  const keyInline = keyChain.ok ? keyChain.chain.includes('core:inline') : undefined
  if (kind === 'core:parse-fields' && keyInline === true) return 'core:parse-fields reads a neuron or a draft, never a value'
  if (GIVES_FIELDS.has(kind)) {
    const inline = returns.map((one) => entryInline(context, into, one)).filter((one): one is boolean => one !== undefined)
    if (inline.length > 0 && inline.every((one) => one)) return `${kind} gives fields, and every entry of @returns is inline`
  }
  // the fields it names: in the shape of every entry of @returns that is not inline
  const named = kind === 'core:parse-into-field' && typeof entry['@field'] === 'string' ? [entry['@field']] : kind === 'core:parse-map' && isObject(entry['@map']) ? Object.keys(entry['@map']) : []
  for (const one of returns) {
    if (entryInline(context, into, one) !== false) continue
    const shape = context.resolve(one === '@self' ? into : one)?.fields
    if (shape === undefined) continue
    for (const name of named) if (!shape.has(name)) return `it names ${name}, which ${one === '@self' ? into : one} has not`
  }
  // the fields it reads: in the shape of the definition its key names, when that is not inline
  if (keyInline === false) {
    const shape = context.resolve(key)?.fields
    if (shape !== undefined) {
      for (const path of readPaths(entry)) {
        const first = firstName(path)
        if (first !== undefined && !shape.has(first)) return `it reads ${first}, which ${key} has not`
      }
    }
  }
  return undefined
}

/** The paths a conversion reads from its input. */
export function readPaths(entry: JsonObject): string[] {
  const paths: string[] = []
  if (typeof entry['@value'] === 'string') paths.push(entry['@value'])
  if (isObject(entry['@map'])) {
    for (const one of Object.values(entry['@map'])) {
      if (typeof one === 'string') paths.push(one)
      else if (isObject(one) && typeof one['@expression'] === 'string') paths.push(...templatePaths(one['@expression']))
    }
  }
  if (typeof entry['@expression'] === 'string') paths.push(...templatePaths(entry['@expression']))
  return paths
}

export function templatePaths(expression: string): string[] {
  const parts = parseTemplate(expression)
  return parts.ok ? parts.value.flatMap((part) => (part.kind === 'path' ? [part.path] : [])) : []
}

/** The field a path starts with, when it starts with a name; undefined for `@`, an id or a core name. */
export function firstName(path: string): string | undefined {
  const parsed = parseMemberPath(path)
  if (!parsed.ok || parsed.value.length === 0) return undefined
  const first = parsed.value[0]
  return first !== undefined && first.kind === 'name' && !first.name.startsWith('@') ? first.name : undefined
}
