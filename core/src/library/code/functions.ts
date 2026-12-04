import type { Json } from '../../neurons/format.js'
import { isCoreName, isMemberName } from '../../neurons/names.js'
import { refusal } from '../../neurons/refusals.js'
import type { PrimitiveCode } from '../../parsing/code.js'
import { parseMemberPath } from '../../model/paths.js'
import { isDefinitionId } from '../../neurons/types.js'
import { depth, isPlainObject, isString, parser, utf8Bytes } from './helpers.js'

/** The deepest and longest a step or a value dictionary may be, as a primitive's value (DS-21.5). */
const MAX_DEPTH = 8
const MAX_BYTES = 100_000

const bounded = (value: Json) => {
  if (depth(value) > MAX_DEPTH) return refusal('too_deep', 'DS-21.5', [], { limit: MAX_DEPTH })
  if (utf8Bytes(value) > MAX_BYTES) return refusal('too_long', 'DS-21.5', [], { limit: MAX_BYTES })
  return undefined
}

/**
 * Why a text is no function path (DS-24.8): a member path whose last segment is the name of a function or the id of a
 * function definition, with an empty call, and no call before it.
 */
export function functionPathProblem(path: string): string | undefined {
  const parsed = parseMemberPath(path)
  if (!parsed.ok) return parsed.reason
  const last = parsed.value.at(-1)
  if (last === undefined) return 'a path that names a function'
  if (last.call === undefined || last.call.length > 0) return 'a function is called with an empty call: name()'
  if (last.indexes.length > 0) return 'a function path ends with its call'
  if (last.kind === 'id' && !isDefinitionId(last.name)) return 'the id of a function definition'
  return undefined
}

/** A function path's parts (DS-24.8): the path before the function, its name or id, and which. */
export function splitFunctionPath(path: string): { prefix: string; name: string; isId: boolean } {
  const parsed = parseMemberPath(path)
  const last = parsed.ok ? parsed.value.at(-1) : undefined
  const text = `${last?.name ?? ''}()`
  const prefix = path.length > text.length ? path.slice(0, path.length - text.length - 1) : ''
  return { prefix, name: last?.name ?? '', isId: last?.kind === 'id' }
}

/** The path of a step (DS-24.6): the string itself, or its `@extends`. */
export function stepPath(step: Json): string | undefined {
  if (isString(step)) return step
  if (isPlainObject(step) && isString(step['@extends'] as Json)) return step['@extends'] as string
  return undefined
}

/** DS-24.6: a function path as a string, or an object with `@extends`, a function path, and the values it sets. */
const stepCode: PrimitiveCode = {
  form: (value) => isString(value) || isPlainObject(value),
  bound: bounded,
  parsers: [
    parser('@step', [], 'DS-24.6', ({ input, next, reject }) => {
      const path = stepPath(input)
      if (path === undefined) return reject('not_valid', { type: 'core:step', reason: 'a function path, or an object with @extends' })
      // an object whose @extends is a definition's id is a definer value, whose output is the step (DS-26.3)
      if (isPlainObject(input) && isDefinitionId(path)) return next()
      const problem = functionPathProblem(path)
      if (problem !== undefined) return reject('not_valid', { type: 'core:step', reason: problem, path })
      next()
    }),
  ],
}

/** DS-24.4: an array of 1 to 64 steps. */
const stepListCode: PrimitiveCode = {
  parsers: [parser('@steps', [], 'DS-24.4', ({ input, next, reject }) => ((input as readonly Json[]).length === 0 ? reject('too_short', { limit: 1 }) : next()))],
}

/** DS-24.4, DS-24.12: an object from field names, or ids that key fields, to values; `@parent` too. */
const valueDictionaryCode: PrimitiveCode = {
  form: isPlainObject,
  bound: bounded,
  parsers: [
    parser('@value_dictionary', [], 'DS-24.4', ({ input, next, reject }) => {
      const key = Object.keys(input as object).find((name) => !(isMemberName(name) || isDefinitionId(name) || (isCoreName(name) && name === '@parent')))
      if (key !== undefined) return reject('not_valid', { type: 'core:value-dictionary', key })
      next()
    }),
  ],
}

export const functionCode: ReadonlyMap<string, PrimitiveCode> = new Map([
  ['core:step', stepCode],
  ['core:step-list', stepListCode],
  ['core:value-dictionary', valueDictionaryCode],
])
