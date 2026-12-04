import { functionPathProblem, splitFunctionPath, stepPath } from '../library/code/functions.js'
import { ANYWHERE } from '../library/definitions/functions.js'
import type { Json, JsonObject } from '../neurons/format.js'
import { refusal, type PathStep, type Refusal } from '../neurons/refusals.js'
import { isDefinitionId } from '../neurons/types.js'
import { definedKey, parameterValues } from './definers.js'
import type { Judge } from './judge.js'
import { applyLayer, chainOf, type Field } from './resolve.js'

/**
 * DS-24.11: what a core checks when an author writes functions: each step's path, the parameters and inputs it sets,
 * each one the function declares and, when it is not a template, a path or a conversion, valid for it; and no
 * asynchronous step in a synchronous function. What a step reaches only when it runs is checked then.
 */

const isObject = (value: unknown): value is JsonObject => value !== null && typeof value === 'object' && !Array.isArray(value)
/** The parameters every step MAY set for itself (DS-24.2). */
const CONTROL = new Set(['@extends', '@if', '@of', '@each', '@result', '@optional'])

/** The functions a neuron's steps see with nothing before their name: its namespace, as its definition resolves it. */
type Namespace = ReadonlyMap<string, Json>

/** The problems of a neuron's own `@functions`, whose steps see `namespace`. */
export function functionsProblems(judge: Judge, functions: Json, namespace: Namespace): Refusal[] {
  if (!isObject(functions)) return []
  const problems: Refusal[] = []
  for (const [name, declaration] of Object.entries(functions)) {
    const at = ['@functions', name]
    // @steps holds 1 to 64 steps (DS-24.4)
    const steps = Array.isArray(declaration) ? declaration : isObject(declaration) && Array.isArray(declaration['@steps']) ? declaration['@steps'] : undefined
    if (steps !== undefined && (steps.length === 0 || steps.length > 64)) {
      problems.push(refusal(steps.length === 0 ? 'too_short' : 'too_long', 'DS-24.4', Array.isArray(declaration) ? at : [...at, '@steps'], { limit: steps.length === 0 ? 1 : 64 }))
      continue
    }
    if (Array.isArray(declaration)) problems.push(...stepsProblems(judge, declaration as Json[], [...at], namespace, false))
    else if (isObject(declaration) && Object.hasOwn(declaration, '@steps')) {
      const async = declaration['@extends'] === 'core:async-function'
      if (Array.isArray(declaration['@steps'])) problems.push(...stepsProblems(judge, declaration['@steps'] as Json[], [...at, '@steps'], namespace, async))
    } else problems.push(...stepProblems(judge, declaration as Json, at, namespace, false))
  }
  return problems
}

/** The problems of a custom function definition's own `@steps` (DS-24.3, DS-24.11). */
export function definitionStepsProblems(judge: Judge, document: JsonObject, chain: readonly string[]): Refusal[] {
  if (!Array.isArray(document['@steps'])) return []
  const runsOn = typeof document['@runs_on'] === 'string' ? document['@runs_on'] : 'core:neuron'
  const namespace = judge.resolve(runsOn)?.functions ?? new Map()
  return stepsProblems(judge, document['@steps'] as Json[], ['@steps'], namespace, chain.includes('core:async-function'))
}

/** The namespace of a neuron for its own functions: its definition's functions with its own, for a data neuron (DS-24.5). */
export function namespaceOf(judge: Judge, document: JsonObject): Namespace {
  const extended = typeof document['@extends'] === 'string' ? document['@extends'] : 'core:neuron'
  const id = typeof document['_id'] === 'string' ? document['_id'] : ''
  const base = judge.resolve(extended)
  // a definition's own functions run on its implementations; a data neuron's on itself (DS-24.5)
  if (!id.startsWith('data:')) {
    const own = isObject(document['@functions']) ? (document['@functions'] as JsonObject) : {}
    return new Map([...(base?.functions ?? []), ...Object.entries(own)]) as Namespace
  }
  return applyLayer(judge.snapshot, base, document as never, true).resolved.functions
}

function stepsProblems(judge: Judge, steps: readonly Json[], at: readonly PathStep[], namespace: Namespace, async: boolean): Refusal[] {
  return steps.flatMap((step, index) => stepProblems(judge, step, [...at, index], namespace, async))
}

function stepProblems(judge: Judge, step: Json, at: readonly PathStep[], namespace: Namespace, async: boolean): Refusal[] {
  const path = stepPath(step)
  if (path === undefined) return [refusal('not_valid', 'DS-24.6', [...at], { reason: 'a function path, or an object with @extends' })]
  // a definer value stands for a step (DS-26.3): it defines one, and its parameters hold
  if (isObject(step) && isDefinitionId(path)) {
    const chain = chainOf(judge.snapshot, path)
    if (!chain.ok) return []
    if (!chain.chain.includes('core:define')) return [refusal('not_valid', 'DS-24.8', [...at], { path, reason: 'a function is called with an empty call: name()' })]
    const context = { snapshot: judge.snapshot, resolve: (id: string) => judge.resolve(id), primitives: judge.primitives }
    if (typeof definedKey(context, path, 'core:step') !== 'string') return [refusal('not_valid', 'DS-26.3', [...at], { reason: 'it defines no step' })]
    const parameters = parameterValues(context, step, at)
    return 'refusals' in parameters ? parameters.refusals : []
  }
  const problem = functionPathProblem(path)
  if (problem !== undefined) return [refusal('not_valid', 'DS-24.8', [...at], { path, reason: problem })]
  const id = functionOf(judge, path, namespace)
  if (id === undefined) return []
  const chain = chainOf(judge.snapshot, id)
  if (!chain.ok) return []
  if (!chain.chain.includes('core:function')) return [refusal('not_valid', 'DS-24.8', [...at], { path, reason: 'not a function definition' })]
  const problems: Refusal[] = []
  // an asynchronous step only in an asynchronous function (DS-24.11, DS-24.24)
  if (chain.chain.includes('core:async-function') && !async) problems.push(refusal('not_allowed', 'DS-24.11', [...at], { rule: 'DS-24.11', reason: 'an asynchronous step in a synchronous function' }))
  if (!isObject(step)) return problems
  const fields = new Map([...(judge.resolve(id)?.fields ?? new Map<string, Field>())].filter(([, field]) => field.declaredBy !== 'core:neuron'))
  for (const [key, value] of Object.entries(step)) {
    if (CONTROL.has(key)) continue
    const field = fields.get(key)
    if (field === undefined) {
      problems.push(refusal('unknown_key', 'DS-24.11', [...at, key], { key, function: id }))
      continue
    }
    // a template, a path or a conversion is evaluated when it runs; any other value is valid for its declaration
    if (typeof value === 'string' || (isObject(value) && typeof value['@extends'] === 'string') || value === null || field.kind !== 'inline') continue
    if (field.type === 'core:value-dictionary') continue
    const checked = judge.primitives.check(value as Json, field.declaration)
    if (!checked.ok) problems.push(...checked.refusals.map((one) => ({ ...one, at: [...at, key, ...one.at] })))
  }
  return problems
}

/**
 * The function definition a step's path names, when it is known without running: an id, `@check` or `@return`, or a
 * name with nothing before it that the namespace declares as a step on a function definition.
 */
function functionOf(judge: Judge, path: string, namespace: Namespace): string | undefined {
  const { prefix, name, isId } = splitFunctionPath(path)
  if (isId) return name
  const anywhere = ANYWHERE.get(name)
  if (anywhere !== undefined) return anywhere
  if (prefix !== '') return undefined
  const declaration = namespace.get(name)
  const declared = typeof declaration === 'string' ? declaration : isObject(declaration) && typeof declaration['@extends'] === 'string' && !Object.hasOwn(declaration, '@steps') ? declaration['@extends'] : undefined
  if (declared === undefined) return undefined
  const inner = splitFunctionPath(declared)
  // a declaration that is a bare call of a function definition: its inputs are the function's (DS-24.5)
  return inner.isId && inner.prefix === '' && !isObject(declaration) ? inner.name : undefined
}
