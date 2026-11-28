import type { Json, JsonObject } from '../neurons/format.js'
import { refusal, type PathStep, type Refusal } from '../neurons/refusals.js'
import type { Primitives } from '../parsing/primitives.js'
import { canonicalJson } from '../util/canonicalJson.js'
import { compareCodePoints } from '../util/unicode.js'
import { chainOf, type Field, type Resolved } from './resolve.js'
import type { Snapshot } from './Snapshot.js'

/**
 * Definers (dataset.md §26): a definition made from a few parameters. A definer value means its output, where it stands
 * (DS-26.4): its output template with `${@params.<name>}` replaced, or what a core definer's code gives.
 * `core:define-responsive-ui`, which reads the space where it stands, is evaluated by the elements (`ui.ts`).
 */

/** How many definer values MAY be inside one another (DS-26.5). */
export const MAX_DEFINERS = 8

/** What reading definers needs: the copy's definitions, resolved, and how values are parsed. */
export interface DefinerContext {
  readonly snapshot: Snapshot
  resolve(id: string): Resolved | undefined
  readonly primitives: Primitives
}

const isObject = (value: unknown): value is JsonObject => value !== null && typeof value === 'object' && !Array.isArray(value)
const PARAM = /\$\{@params\.([a-z][a-z0-9_]*)\}/g
const SOLE_PARAM = /^\$\{@params\.([a-z][a-z0-9_]*)\}$/

/** Whether a value is a definer value: an object whose `@extends` implements `core:define` (DS-26.3). */
export function isDefinerValue(snapshot: Snapshot, value: unknown): value is JsonObject {
  if (!isObject(value) || typeof value['@extends'] !== 'string') return false
  const chain = chainOf(snapshot, value['@extends'])
  return chain.ok && chain.chain.includes('core:define')
}

/** Whether a definer reads the space where it stands (DS-26.11): its output holds for one space only. */
export function readsSpace(snapshot: Snapshot, definer: string): boolean {
  const chain = chainOf(snapshot, definer)
  return chain.ok && chain.chain.includes('core:define-responsive-ui')
}

/**
 * The key of a definer's `@to` that a value of `wanted` is read from (DS-26.3): `wanted` itself, or the one key that
 * implements it. None, or several and not `wanted`, is an error.
 */
export function definedKey(context: DefinerContext, definer: string, wanted: string): string | Refusal {
  const keys = [...templatesOf(context, definer).keys()]
  if (keys.includes(wanted)) return wanted
  const implementing = keys.filter((key) => {
    const chain = chainOf(context.snapshot, key)
    return chain.ok && chain.chain.includes(wanted)
  })
  if (implementing.length === 1) return implementing[0] as string
  return refusal('not_valid', 'DS-26.3', [], { definer, wanted, reason: implementing.length === 0 ? 'it defines nothing that implements it' : 'it defines several that implement it' })
}

/**
 * What a definer defines (DS-26.2): the keys of the `@to` of its chain down to `core:define`, the nearest winning, each
 * with its output template. What `core:neuron` gives every neuron is not defined by a definer.
 */
export function templatesOf(context: DefinerContext, definer: string): Map<string, Json> {
  const chain = chainOf(context.snapshot, definer)
  const members = chain.ok ? chain.chain.slice(0, chain.chain.indexOf('core:define') + 1) : []
  const templates = new Map<string, Json>()
  for (const id of members) {
    const to = context.snapshot.storedForm(id)?.['@to']
    if (!isObject(to)) continue
    for (const [key, template] of Object.entries(to)) if (!templates.has(key)) templates.set(key, template as Json)
  }
  return templates
}

/** The parameters of a definer: its fields from `core:define` down, with their defaults (DS-26.1, DS-26.9). */
export function parametersOf(context: DefinerContext, definer: string): Map<string, Field> {
  return new Map([...(context.resolve(definer)?.fields ?? new Map<string, Field>())].filter(([, field]) => field.declaredBy !== 'core:neuron'))
}

/**
 * The parameter values of a definer value (DS-26.3, DS-26.4): each it sets, parsed into its declaration, or its
 * default. A parameter it does not declare, a value refused, or a required one unset, is a refusal.
 */
export function parameterValues(context: DefinerContext, value: JsonObject, at: readonly PathStep[] = []): { values: Map<string, Json> } | { refusals: Refusal[] } {
  const definer = value['@extends'] as string
  const parameters = parametersOf(context, definer)
  const refusals: Refusal[] = []
  const values = new Map<string, Json>()
  for (const [name, given] of Object.entries(value)) {
    if (name === '@extends') continue
    const parameter = parameters.get(name)
    if (parameter === undefined) {
      refusals.push(refusal('unknown_key', 'DS-26.3', [...at, name], { key: name, definer }))
      continue
    }
    if (parameter.kind !== 'inline') {
      values.set(name, given as Json)
      continue
    }
    const parsed = context.primitives.parse(given as Json, parameter.declaration)
    if (parsed.ok) values.set(name, parsed.value)
    else refusals.push(...parsed.refusals.map((one) => ({ ...one, at: [...at, name, ...one.at] })))
  }
  for (const [name, parameter] of parameters) {
    if (values.has(name) || Object.hasOwn(value, name)) continue
    const configured = parameter.kind === 'inline' ? context.primitives.configure(parameter.declaration) : undefined
    if (configured?.ok === true && configured.value.default !== undefined) values.set(name, configured.value.default)
    else if (parameter.declaration['@nullable'] === true) values.set(name, null)
    else refusals.push(refusal('required', 'DS-14.15', [...at, name], { field: name }))
  }
  return refusals.length > 0 ? { refusals } : { values }
}

/**
 * The output of a definer value for a value of `wanted` (DS-26.4, DS-26.5), its `@extends` the definition it defines:
 * again and again while the output is itself a definer value, at most 8 deep, and never one that reaches itself.
 * A value of `core:define-responsive-ui` is given back as it is: it reads the space where it stands.
 */
export function output(context: DefinerContext, value: JsonObject, wanted: string, at: readonly PathStep[] = []): { output: Json } | { refusals: Refusal[] } {
  let current: Json = value
  const seen: string[] = []
  for (let depth = 0; isDefinerValue(context.snapshot, current); depth += 1) {
    if (depth >= MAX_DEFINERS) return { refusals: [refusal('too_deep', 'DS-26.5', [...at], { limit: MAX_DEFINERS })] }
    const definer = (current as JsonObject)['@extends'] as string
    if (seen.includes(definer)) return { refusals: [refusal('not_valid', 'DS-13.7', [...at], { reason: 'a definer that reaches itself', definer })] }
    seen.push(definer)
    // a definer that reads the space where it stands is given back: only what shows it evaluates it (DS-26.11)
    if (readsSpace(context.snapshot, definer)) return { output: current }
    const key = definedKey(context, definer, wanted)
    if (typeof key !== 'string') return { refusals: [{ ...key, at: [...at] }] }
    const parameters = parameterValues(context, current as JsonObject, at)
    if ('refusals' in parameters) return parameters
    const code = CODE.get(nearestCode(context, definer) ?? '')
    // code is given the attributes the value sets (DS-26.10); a template reads defaults too (DS-26.4)
    const set = new Map([...parameters.values].filter(([name]) => Object.hasOwn(current as JsonObject, name)))
    const given = code !== undefined ? code(set) : substitute(templatesOf(context, definer).get(key) ?? null, parameters.values)
    current = isObject(given) && !isDefinerValue(context.snapshot, given) && !Object.hasOwn(given, '@extends') ? { '@extends': key, ...(given as JsonObject) } : given
  }
  return { output: current }
}

/** The nearest core definer of a definer's chain that gives its output from code. */
function nearestCode(context: DefinerContext, definer: string): string | undefined {
  const chain = chainOf(context.snapshot, definer)
  if (!chain.ok) return undefined
  // a custom definer with a @to of its own gives that template, not its parent's code (DS-26.9)
  for (const id of chain.chain) {
    if (CODE.has(id)) return id
    if (isObject(context.snapshot.storedForm(id)?.['@to'])) return undefined
  }
  return undefined
}

/**
 * An output template with its parameters (DS-26.4): a string that is exactly one `${@params.<name>}` gives the value,
 * whatever its JSON form; a longer one holds its text. Every other part is kept as written.
 */
function substitute(template: Json, parameters: ReadonlyMap<string, Json>): Json {
  if (typeof template === 'string') {
    const sole = SOLE_PARAM.exec(template)
    if (sole !== null) return parameters.get(sole[1] as string) ?? null
    return template.replace(PARAM, (_, name: string) => textOf(parameters.get(name) ?? null))
  }
  if (Array.isArray(template)) return template.map((one) => substitute(one as Json, parameters))
  if (isObject(template)) return Object.fromEntries(Object.entries(template).map(([key, one]) => [key, substitute(one as Json, parameters)]))
  return template
}

function textOf(value: Json): string {
  if (value === null) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return canonicalJson(value)
}

/**
 * DS-26.10: a grid with `@x_slots` 2 and `@y_slots` 2 that holds the cells in `@children`, each with `@x_size` 1,
 * `@y_size` 1 and `@order` 0 to 3 in the order of DS-23.8, and the attributes it was given.
 */
function twoByTwo(parameters: ReadonlyMap<string, Json>): Json {
  const cells = parameters.get('@cells')
  const out: Record<string, Json> = { '@extends': 'core:ui-grid', '@x_slots': 2, '@y_slots': 2 }
  for (const [name, value] of parameters) if (name !== '@cells' && value !== null) out[name] = value
  const children: Record<string, Json> = {}
  if (isObject(cells)) {
    const ordered = Object.entries(cells).sort(([a, one], [b, other]) => orderOf(one as Json) - orderOf(other as Json) || compareCodePoints(a, b))
    for (const [index, [name, cell]] of ordered.entries()) {
      const { '@order': _order, ...rest } = isObject(cell) ? cell : {}
      children[name] = { ...(index > 0 ? { '@order': index } : {}), '@x_size': 1, '@y_size': 1, ...rest }
    }
  }
  out['@children'] = children
  return out
}

function orderOf(value: Json): number {
  return isObject(value) && typeof value['@order'] === 'number' ? value['@order'] : 0
}

/** The core definers that give their output from code (DS-26.2), besides the responsive one. */
const CODE: ReadonlyMap<string, (parameters: ReadonlyMap<string, Json>) => Json> = new Map([['core:define-two-by-two-grid', twoByTwo]])
