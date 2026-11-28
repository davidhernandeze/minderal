import type { Json } from '../../neurons/format.js'
import { isCoreName, isMemberName } from '../../neurons/names.js'
import { functionPathProblem, stepPath } from './functions.js'
import { refusal } from '../../neurons/refusals.js'
import type { PrimitiveCode, RepresentationCode } from '../../parsing/code.js'
import { parseInputPath, parseMemberPath, parseTemplate } from '../../model/paths.js'
import { isNumber, isPlainObject, isString, parser } from './helpers.js'

/**
 * The code of the primitives that UI attributes use (DS-23.25), of `core:condition` (DS-25.6), and the
 * icon a boolean is shown as (DS-23.27).
 */

/** A source: exactly one `${path}` and nothing around it (DS-23.25). Queries come with phase 13. */
export function sourcePath(value: Json): string | undefined {
  if (typeof value !== 'string') return undefined
  const parts = parseTemplate(value)
  if (!parts.ok || parts.value.length !== 1) return undefined
  const [part] = parts.value
  return part?.kind === 'path' ? part.path : undefined
}

const sourceCode: PrimitiveCode = {
  form: isString,
  // as long as a template may be (DS-16.9)
  bound: (value) => ((value as string).length > 100_000 ? refusal('too_long', 'DS-14.3', [], { limit: 100_000 }) : undefined),
  parsers: [parser('@source', [], 'DS-23.25', ({ input, next, reject }) => (sourcePath(input) === undefined ? reject('not_valid', { type: 'core:source', reason: 'exactly one ${path}' }) : next()))],
}

/**
 * An event (DS-23.24): `{ "@open": source }`, or a step (DS-24.6), whose function path is checked as it is written.
 */
const eventCode: PrimitiveCode = {
  form: (value) => isString(value) || isPlainObject(value),
  parsers: [
    parser('@event', [], 'DS-23.24', ({ input, next, reject }) => {
      if (isPlainObject(input) && Object.hasOwn(input, '@open')) {
        if (Object.keys(input).length !== 1 || sourcePath(input['@open'] as Json) === undefined) return reject('not_valid', { type: 'core:event', reason: '@open takes one source' })
        return next()
      }
      // a step (DS-24.6): its function path is checked here, what it sets when it runs
      const path = stepPath(input)
      const problem = path === undefined ? 'a step or @open' : functionPathProblem(path)
      if (problem !== undefined) return reject('not_valid', { type: 'core:event', reason: problem })
      next()
    }),
  ],
  bound: () => undefined,
}

const memberNameCode: PrimitiveCode = {
  parsers: [parser('@member_name', [], 'DS-12.1', ({ input, next, reject }) => (isMemberName(input as string) ? next() : reject('not_valid', { type: 'core:member-name' })))],
}

const ICON = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/

const iconCode: PrimitiveCode = {
  parsers: [parser('@icon', [], 'DS-23.25', ({ input, next, reject }) => (ICON.test(input as string) ? next() : reject('not_valid', { type: 'core:icon' })))],
}

const sizeCode: PrimitiveCode = {
  parsers: [
    parser('@size', [], 'DS-23.25', ({ input, next, reject }) => (isNumber(input) && Number.isInteger(input * 4) ? next() : reject('not_valid', { type: 'core:size', reason: 'a multiple of 0.25' }))),
  ],
}

const OPERATORS = new Set(['@is', '@not', '@one_of', '@under', '@over', '@at_least', '@at_most', '@matches', '@starts_with', '@contains'])

const isPath = (key: string): boolean => parseMemberPath(key).ok || parseInputPath(key).ok

/** Why a value is not a condition (DS-25.6), or undefined when it is one. */
export function conditionProblem(value: Json): string | undefined {
  if (!isPlainObject(value)) return 'a condition is an object'
  const entries = Object.entries(value)
  if (entries.length === 0) return 'an empty object is not a condition'
  for (const [key, wanted] of entries) {
    if (key === '@any' || key === '@none') {
      if (!Array.isArray(wanted) || wanted.length === 0) return `${key} holds a non-empty array of conditions`
      for (const inner of wanted) {
        const problem = conditionProblem(inner as Json)
        if (problem !== undefined) return problem
      }
      continue
    }
    if (!isPath(key) && !(isCoreName(key) && !OPERATORS.has(key))) return `${key} is not a path`
    if (!isPlainObject(wanted)) continue
    const operators = Object.entries(wanted)
    if (operators.length === 0) return 'an empty object is not a condition'
    for (const [operator, operand] of operators) {
      if (!OPERATORS.has(operator)) return `${operator} is not an operator`
      if (operator === '@one_of' && !Array.isArray(operand)) return '@one_of holds an array'
    }
  }
  return undefined
}

const conditionCode: PrimitiveCode = {
  form: isPlainObject,
  parsers: [
    parser('@condition', [], 'DS-25.6', ({ input, next, reject }) => {
      const problem = conditionProblem(input)
      if (problem === undefined) next()
      else reject('not_valid', { type: 'core:condition', reason: problem })
    }),
  ],
  bound: () => undefined,
}

/** At most this many keys in an area threshold dictionary (DS-23.42). */
export const MAX_THRESHOLDS = 32

/**
 * An area threshold dictionary (DS-23.42): an object of 1 to 32 keys, each a `core:` or `def:` id. Whether each
 * key is a threshold, and each value a UI entry, is checked where it stands, against the copy's definitions.
 */
const areaDictionaryCode: PrimitiveCode = {
  form: isPlainObject,
  bound: (value) => {
    const keys = Object.keys(value as Record<string, unknown>)
    if (keys.length === 0 || keys.length > MAX_THRESHOLDS) return refusal('not_valid', 'DS-23.42', [], { reason: `1 to ${MAX_THRESHOLDS} thresholds`, limit: MAX_THRESHOLDS })
    const notId = keys.find((key) => !/^(core|def):/.test(key))
    return notId === undefined ? undefined : refusal('not_valid', 'DS-23.42', [notId], { reason: 'a key is a threshold' })
  },
}

export const uiCode: ReadonlyMap<string, PrimitiveCode> = new Map([
  ['core:area-threshold-dictionary', areaDictionaryCode],
  ['core:source', sourceCode],
  ['core:event', eventCode],
  ['core:member-name', memberNameCode],
  ['core:icon', iconCode],
  ['core:size', sizeCode],
  ['core:condition', conditionCode],
])

/** A boolean shows `check` when it is `true` and `times` otherwise, read as its text (DS-23.27). */
export const booleanIcon: RepresentationCode = {
  key: 'core:ui-icon',
  reads: [],
  give: (input) => ({ '@icon': input.value === true ? 'check' : 'times', '@text': '${@.core:string()}' }),
}
