import type { Json } from '../../neurons/format.js'
import { isCoreName, isMemberName } from '../../neurons/names.js'
import { DATASET_ID, isLocalId } from '../../neurons/ids.js'
import { functionPathProblem, stepPath } from './functions.js'
import { refusal } from '../../neurons/refusals.js'
import type { PrimitiveCode, RepresentationCode } from '../../parsing/code.js'
import { parseInputPath, parseMemberPath, parseTemplate } from '../../model/paths.js'
import { isNumber, isPlainObject, isString, parser } from './helpers.js'

/**
 * The code of the primitives that UI attributes use (DS-23.25), of `core:condition` (DS-25.6), and the
 * icon a boolean is shown as (DS-23.27).
 */

/** A source: exactly one `${path}` and nothing around it (DS-23.25), or a query (DS-25.14), whose `sourcePath` is undefined. */
export function sourcePath(value: Json): string | undefined {
  if (typeof value !== 'string') return undefined
  const parts = parseTemplate(value)
  if (!parts.ok || parts.value.length !== 1) return undefined
  const [part] = parts.value
  return part?.kind === 'path' ? part.path : undefined
}

/** Whether a value is a query as a source holds one: an object with `@extends` (DS-25.1, DS-25.14). */
export function isQueryValue(value: Json): boolean {
  return isPlainObject(value) && typeof value['@extends'] === 'string'
}

const sourceCode: PrimitiveCode = {
  form: (value) => isString(value) || isPlainObject(value),
  // as long as a template may be (DS-16.9); a query nests as deep as it needs
  bound: (value) => (typeof value === 'string' && value.length > 100_000 ? refusal('too_long', 'DS-14.3', [], { limit: 100_000 }) : undefined),
  parsers: [
    parser('@source', [], 'DS-23.25', ({ input, next, reject }) => {
      if (isQueryValue(input)) return next()
      // DS-23.25: a neuron named by its id, stored or local, as it is
      if (typeof input === 'string' && ((input.startsWith('data:') && DATASET_ID.test(input)) || isLocalId(input))) return next()
      return sourcePath(input) === undefined ? reject('not_valid', { type: 'core:source', reason: 'exactly one ${path}, a query, or the id of a data or local neuron' }) : next()
    }),
  ],
}

/** DS-23.23: which nodes a node holds: a source, or `{ "@inverse": name }`, a relation's name or `@parent`. */
const branchesCode: PrimitiveCode = {
  form: (value) => isString(value) || isPlainObject(value),
  bound: (value) => (typeof value === 'string' && value.length > 100_000 ? refusal('too_long', 'DS-14.3', [], { limit: 100_000 }) : undefined),
  parsers: [
    parser('@branches', [], 'DS-23.23', ({ input, next, reject }) => {
      if (isPlainObject(input) && Object.hasOwn(input, '@inverse')) {
        const name = input['@inverse']
        if (Object.keys(input).length !== 1 || typeof name !== 'string' || (name !== '@parent' && !isMemberName(name))) return reject('not_valid', { type: 'core:branches', reason: '@inverse takes the name of a relation, or @parent' })
        return next()
      }
      if (isQueryValue(input)) return next()
      return sourcePath(input) === undefined ? reject('not_valid', { type: 'core:branches', reason: 'a source, or { "@inverse": name }' }) : next()
    }),
  ],
}

/**
 * DS-25.19: 2 to 4 parts, each with `@name`, a member name no other part has, and `@from`. What each `@from` names is
 * checked against the copy where the composed definition is judged.
 */
const partListCode: PrimitiveCode = {
  form: (value) => Array.isArray(value),
  bound: (value) => (JSON.stringify(value).length > 10_000 ? refusal('too_long', 'DS-14.3', [], { limit: 10_000 }) : undefined),
  parsers: [
    parser('@parts', [], 'DS-25.19', ({ input, next, reject }) => {
      const parts = input as readonly Json[]
      if (parts.length < 2 || parts.length > 4) return reject(parts.length < 2 ? 'too_short' : 'too_long', { limit: parts.length < 2 ? 2 : 4 })
      const names = new Set<string>()
      for (const part of parts) {
        if (!isPlainObject(part) || typeof part['@name'] !== 'string' || !isMemberName(part['@name']) || typeof part['@from'] !== 'string' || Object.keys(part).some((key) => key !== '@name' && key !== '@from')) {
          return reject('not_valid', { type: 'core:part-list', reason: 'each part has @name, a member name, and @from' })
        }
        if (names.has(part['@name'])) return reject('not_valid', { type: 'core:part-list', reason: 'two parts with one name', name: part['@name'] })
        names.add(part['@name'])
      }
      next()
    }),
  ],
}

/** DS-26.10: one to four cells, each a grid by its name (DS-23.35), checked as such where the output stands. */
const cellDictionaryCode: PrimitiveCode = {
  form: isPlainObject,
  bound: (value) => (JSON.stringify(value).length > 100_000 ? refusal('too_long', 'DS-14.3', [], { limit: 100_000 }) : undefined),
  parsers: [
    parser('@cells', [], 'DS-26.10', ({ input, next, reject }) => {
      const cells = Object.entries(input as Record<string, Json>)
      if (cells.length < 1 || cells.length > 4) return reject(cells.length < 1 ? 'too_short' : 'too_long', { limit: cells.length < 1 ? 1 : 4 })
      const bad = cells.find(([name, cell]) => !isMemberName(name) || !isPlainObject(cell))
      if (bad !== undefined) return reject('not_valid', { type: 'core:cell-dictionary', key: bad[0], reason: 'a name and a grid' })
      next()
    }),
  ],
}

/**
 * DS-26.12, DS-26.19: an element of a UI, an entry or a string entry (DS-23.5), checked as such where the output of
 * the definer that takes it stands; and a list of up to 64 of them.
 */
const elementCode: PrimitiveCode = {
  form: (value) => isPlainObject(value) || typeof value === 'string',
  bound: (value) => (JSON.stringify(value).length > 100_000 ? refusal('too_long', 'DS-14.3', [], { limit: 100_000 }) : undefined),
}

const elementListCode: PrimitiveCode = {
  form: (value) => Array.isArray(value) && value.every((one) => isPlainObject(one) || typeof one === 'string'),
  bound: (value) => {
    if ((value as readonly Json[]).length > 64) return refusal('too_long', 'DS-26.12', [], { limit: 64 })
    return JSON.stringify(value).length > 100_000 ? refusal('too_long', 'DS-14.3', [], { limit: 100_000 }) : undefined
  },
}

/** DS-25.8: 1 to 8 entries, each a member path, or an object with `@path` and `@descending`. */
const orderListCode: PrimitiveCode = {
  form: (value) => Array.isArray(value),
  bound: (value) => (JSON.stringify(value).length > 10_000 ? refusal('too_long', 'DS-14.3', [], { limit: 10_000 }) : undefined),
  parsers: [
    parser('@order_list', [], 'DS-25.8', ({ input, next, reject }) => {
      const entries = input as readonly Json[]
      if (entries.length < 1 || entries.length > 8) return reject(entries.length < 1 ? 'too_short' : 'too_long', { limit: entries.length < 1 ? 1 : 8 })
      for (const entry of entries) {
        if (typeof entry === 'string') continue
        if (!isPlainObject(entry) || typeof entry['@path'] !== 'string' || (entry['@descending'] !== undefined && typeof entry['@descending'] !== 'boolean') || Object.keys(entry).some((key) => key !== '@path' && key !== '@descending')) {
          return reject('not_valid', { type: 'core:order-list', reason: 'a path, or @path and @descending' })
        }
      }
      next()
    }),
  ],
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
  ['core:order-list', orderListCode],
  ['core:cell-dictionary', cellDictionaryCode],
  ['core:element', elementCode],
  ['core:element-list', elementListCode],
  ['core:part-list', partListCode],
  ['core:event', eventCode],
  ['core:branches', branchesCode],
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
