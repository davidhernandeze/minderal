import type { Json } from '../neurons/format.js'
import { refusal, type Refusal } from '../neurons/refusals.js'
import { conditionProblem } from '../library/code/ui.js'
import { canonicalJson } from '../util/canonicalJson.js'
import { searchForm } from '../util/search.js'
import { compareCodePoints } from '../util/unicode.js'
import type { Evaluated, Thing } from './represent.js'

/**
 * `core:condition` (DS-25.6), as `core:to-choice` reads it (DS-17.22). Queries read it too from phase 13,
 * with their indexes.
 */

type Holds = { readonly value: boolean } | { readonly refusals: readonly Refusal[] }

/** A path's result as a condition compares it: a neuron gives its id (DS-25.6). */
interface Operand {
  readonly value: Json
  readonly decimal: boolean
}

const isObject = (value: unknown): value is Record<string, Json> => value !== null && typeof value === 'object' && !Array.isArray(value)

function operandOf(thing: Thing | null): Operand {
  if (thing === null) return { value: null, decimal: false }
  if (thing.kind === 'neuron') return { value: thing.id, decimal: false }
  return { value: thing.value, decimal: thing.type === 'core:decimal' || thing.declaration['@extends'] === 'core:decimal' }
}

/** A number, or a decimal's text read as one; undefined for anything else. */
function numberOf(value: Json, decimal: boolean): number | undefined {
  if (typeof value === 'number') return value
  if (decimal && typeof value === 'string' && /^-?[0-9]+(\.[0-9]+)?$/.test(value)) return Number(value)
  return undefined
}

/** Values are equal when they are the same JSON value, and two numbers or decimals when they are the same number. */
function equal(result: Operand, wanted: Json): boolean {
  const left = numberOf(result.value, result.decimal)
  const right = numberOf(wanted, result.decimal)
  if (left !== undefined && right !== undefined) return left === right
  return canonicalJson(result.value) === canonicalJson(wanted)
}

/** Orders numbers and decimals as numbers, texts by code point; anything else, `null` included, never holds. */
function compare(result: Operand, wanted: Json): number | undefined {
  const left = numberOf(result.value, result.decimal)
  const right = numberOf(wanted, result.decimal)
  if (left !== undefined && right !== undefined) return left - right
  if (typeof result.value === 'string' && typeof wanted === 'string' && !result.decimal) return compareCodePoints(result.value, wanted)
  return undefined
}

function operator(name: string, result: Operand, wanted: Json): boolean {
  switch (name) {
    case '@is':
      return equal(result, wanted)
    case '@not':
      return !equal(result, wanted)
    case '@one_of':
      return Array.isArray(wanted) && wanted.some((one) => equal(result, one as Json))
    case '@under':
    case '@over':
    case '@at_least':
    case '@at_most': {
      if (result.value === null || wanted === null) return false
      const order = compare(result, wanted)
      if (order === undefined) return false
      return name === '@under' ? order < 0 : name === '@over' ? order > 0 : name === '@at_least' ? order >= 0 : order <= 0
    }
    case '@matches':
      return typeof result.value === 'string' && typeof wanted === 'string' && searchForm(result.value) === searchForm(wanted)
    case '@starts_with':
      return typeof result.value === 'string' && typeof wanted === 'string' && searchForm(result.value).startsWith(searchForm(wanted))
    case '@contains':
      if (typeof result.value === 'string') return typeof wanted === 'string' && searchForm(result.value).includes(searchForm(wanted))
      return Array.isArray(result.value) && result.value.some((item) => canonicalJson(item as Json) === canonicalJson(wanted))
    default:
      return false
  }
}

/** Whether a condition holds, each path evaluated by `reach` where the condition stands (DS-25.7). */
export async function conditionHolds(condition: Json, reach: (path: string) => Promise<Evaluated>): Promise<Holds> {
  const problem = conditionProblem(condition)
  if (problem !== undefined) return { refusals: [refusal('not_valid', 'DS-25.6', [], { type: 'core:condition', reason: problem })] }
  return holds(condition as Record<string, Json>, reach)
}

async function holds(condition: Record<string, Json>, reach: (path: string) => Promise<Evaluated>): Promise<Holds> {
  for (const [key, wanted] of Object.entries(condition)) {
    if (key === '@any' || key === '@none') {
      let any = false
      for (const inner of wanted as Json[]) {
        const result = await holds(inner as Record<string, Json>, reach)
        if ('refusals' in result) return result
        if (result.value) {
          any = true
          break
        }
      }
      if (any !== (key === '@any')) return { value: false }
      continue
    }
    const reached = await reach(key)
    if (!reached.ok) return { refusals: reached.refusals.map((one) => ({ ...one, at: [key, ...one.at] })) }
    const result = operandOf(reached.value)
    const operators: [string, Json][] = isObject(wanted) ? Object.entries(wanted) : [['@is', wanted]]
    for (const [name, operand] of operators) if (!operator(name, result, operand)) return { value: false }
  }
  return { value: true }
}
