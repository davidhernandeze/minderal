import { FORBIDDEN_KEYS, type Json } from '../../neurons/format.js'
import { refusal, type Refusal } from '../../neurons/refusals.js'
import type { Args, ArgsContext, PrimitiveCode, SelfPipe } from '../../parsing/code.js'
import { canonicalJson } from '../../util/canonicalJson.js'
import { length } from '../../util/unicode.js'
import { depth, isPlainObject, parser, utf8Bytes } from './helpers.js'
import { MAX_DEPTH } from './values.js'

/** The most bytes of an inline list or dictionary (DS-21.24). */
export const COLLECTION_MAX_BYTES = 1_000_000

function bound(rule: string) {
  return (value: Json): Refusal | undefined => {
    if (depth(value) > MAX_DEPTH) return refusal('too_deep', rule, [], { limit: MAX_DEPTH })
    if (utf8Bytes(value) > COLLECTION_MAX_BYTES) return refusal('too_long', rule, [], { limit: COLLECTION_MAX_BYTES })
    return undefined
  }
}

/**
 * A key of an inline dictionary does not start with `@` (DS-14.4). Checked with the bound, which the
 * dictionaries of DS-20.10 replace with their own key rules: their keys are names, ids and `@self`.
 */
function dictionaryBound(value: Json): Refusal | undefined {
  const key = Object.keys(value as object).find((name) => name.startsWith('@'))
  if (key !== undefined) return refusal('not_allowed', 'DS-14.4', [key], { key, rule: 'DS-14.4' })
  return bound('DS-21.24')(value)
}

function checkItemType(parameter: '@items_extend' | '@values_extend') {
  return (args: Args, context: ArgsContext): Refusal[] => {
    const type = args[parameter]
    if (typeof type !== 'string') return []
    const primitive = context.primitive(type)
    if (primitive === 'missing') return [refusal('missing_definition', 'DS-21.25', [parameter], { id: type })]
    if (primitive === 'no') return [refusal('not_valid', 'DS-14.4', [parameter], { type: 'core:primitive' })]
    return []
  }
}

const maxItems = (rule: string) =>
  parser('@max_items', ['@max_items'], rule, ({ input, args, next, reject }) => {
    const max = args['@max_items'] as number
    const count = Array.isArray(input) ? input.length : Object.keys(input as object).length
    if (count > max) reject('too_long', { limit: max })
    else next()
  })

/** Values that MAY be `null`: an entry of `@to` that removes the UI entry its chain gives (DS-23.5). */
const NULLABLE_VALUES: ReadonlySet<string> = new Set(['core:representation-declaration'])

/** Parses each item into its type; one that is refused, or becomes `null`, refuses the whole value (DS-21.23). */
function parseItems(pipe: SelfPipe, type: string, entries: readonly (readonly [string | number, Json])[]): Map<string | number, Json> | undefined {
  const parsed = new Map<string | number, Json>()
  for (const [at, item] of entries) {
    if (item === null && NULLABLE_VALUES.has(type)) {
      parsed.set(at, null)
      continue
    }
    const result = pipe.parseInto(item, type)
    if (!result.ok) {
      const first = result.refusals[0]
      pipe.reject(first?.code ?? 'not_valid', { item: at, refusals: result.refusals })
      return undefined
    }
    if (result.value === null) {
      pipe.reject('wrong_form', { item: at, type })
      return undefined
    }
    parsed.set(at, result.value)
  }
  return parsed
}

const listCode: PrimitiveCode = {
  form: (value) => Array.isArray(value),
  bound: bound('DS-21.24'),
  parsers: [
    maxItems('DS-21.23'),
    parser('@items', ['@items_extend'], 'DS-21.23', (pipe) => {
      const items = pipe.input as readonly Json[]
      const parsed = parseItems(pipe, pipe.args['@items_extend'] as string, items.map((item, index) => [index, item] as const))
      if (parsed !== undefined) pipe.next([...parsed.values()])
    }),
  ],
  checkArgs: checkItemType('@items_extend'),
  required: ['@max_items'],
}

const dictionaryCode: PrimitiveCode = {
  form: isPlainObject,
  bound: dictionaryBound,
  parsers: [
    maxItems('DS-21.23'),
    parser('@keys', ['@keys_extend'], 'DS-21.23', ({ input, args, next, reject, parseInto }) => {
      const type = args['@keys_extend'] as string
      for (const key of Object.keys(input as object)) {
        if (FORBIDDEN_KEYS.has(key)) return reject('not_allowed', { key, rule: 'DS-5.5' })
        const characters = length(key)
        if (characters < 1) return reject('too_short', { key, limit: 1 })
        if (characters > 128) return reject('too_long', { key, limit: 128 })
        if (type === 'core:string') continue
        // each key is a value of @keys_extend as it is written: one that parsing refuses or changes is refused
        const parsed = parseInto(key, type)
        if (!parsed.ok) return reject(parsed.refusals[0]?.code ?? 'not_valid', { key, refusals: parsed.refusals })
        if (parsed.value !== key) return reject('not_valid', { key, type, reason: 'a key that parsing changes' })
      }
      next()
    }),
    parser('@values', ['@values_extend'], 'DS-21.23', (pipe) => {
      const record = pipe.input as Readonly<Record<string, Json>>
      const parsed = parseItems(pipe, pipe.args['@values_extend'] as string, Object.entries(record))
      if (parsed === undefined) return
      const result = Object.create(null) as Record<string, Json>
      for (const [key, value] of parsed) result[key as string] = value
      pipe.next(result)
    }),
  ],
  checkArgs: (args, context) => {
    const refusals = checkItemType('@values_extend')(args, context)
    const key = args['@keys_extend']
    // keys are text in JSON, so their type implements core:string (DS-21.23)
    if (typeof key === 'string' && key !== 'core:string') {
      const primitive = context.primitive(key)
      if (primitive === 'missing') refusals.push(refusal('missing_definition', 'DS-21.25', ['@keys_extend'], { id: key }))
      else if (!context.implements(key, 'core:string')) refusals.push(refusal('not_valid', 'DS-21.23', ['@keys_extend'], { type: 'core:string', reason: 'a key is text' }))
    }
    return refusals
  },
  required: ['@max_items'],
}

const memberPathListCode: PrimitiveCode = {
  parsers: [
    parser('@unique_items', [], 'DS-20.11', ({ input, next, reject }) => {
      const seen = new Set<string>()
      for (const item of input as readonly Json[]) {
        const key = canonicalJson(item)
        if (seen.has(key)) return reject('not_valid', { type: 'core:member-path-list', repeated: item })
        seen.add(key)
      }
      next()
    }),
  ],
}

export const collectionCode: ReadonlyMap<string, PrimitiveCode> = new Map([
  ['core:inline-list', listCode],
  ['core:inline-dictionary', dictionaryCode],
  ['core:member-path-list', memberPathListCode],
])
