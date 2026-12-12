import { checkJson, type Json } from '../../neurons/format.js'
import { refusal, type Refusal } from '../../neurons/refusals.js'
import type { Args, PrimitiveCode } from '../../parsing/code.js'
import { trim } from '../../util/unicode.js'
import { locationOf, parseLocation } from '../../parsing/location.js'
import { conversion, depth, isNumber, isPlainObject, isString, notAllowed, parser, utf8Bytes } from './helpers.js'

/** The most bytes and levels of a value of `core:primitive` itself (DS-21.5). */
export const PRIMITIVE_MAX_BYTES = 100_000
export const MAX_DEPTH = 4

function hasCoreKey(value: Json): boolean {
  const stack: Json[] = [value]
  while (stack.length > 0) {
    const current = stack.pop() as Json
    if (current === null || typeof current !== 'object') continue
    if (!Array.isArray(current) && Object.keys(current).some((key) => key.startsWith('@'))) return true
    for (const child of Object.values(current)) stack.push(child as Json)
  }
  return false
}

const primitiveCode: PrimitiveCode = {
  form: (value) => value !== null && checkJson(value).length === 0,
  bound: (value) => {
    if (depth(value) > MAX_DEPTH) return refusal('too_deep', 'DS-21.5', [], { limit: MAX_DEPTH })
    if (hasCoreKey(value)) return refusal('not_allowed', 'DS-5.8', [], { rule: 'DS-5.8' })
    const bytes = utf8Bytes(value)
    if (bytes > PRIMITIVE_MAX_BYTES) return refusal('too_long', 'DS-21.5', [], { limit: PRIMITIVE_MAX_BYTES })
    return undefined
  },
  conversions: [
    // DS-19.26: `null` reads as the field's default when @use_default_on_null is true, and as null otherwise
    conversion('core:null', ['@use_default_on_null'], 'DS-19.26', ({ args, default: fallback, next }) =>
      next(args['@use_default_on_null'] === true && fallback !== undefined ? fallback : null),
    ),
  ],
}

const nullCode: PrimitiveCode = { form: (value) => value === null }

const booleanCode: PrimitiveCode = {
  form: (value) => typeof value === 'boolean',
  conversions: [
    // DS-21.15: 0 is false, and any other JSON value is true, an empty text, list or object included
    conversion('core:primitive', [], 'DS-21.15', ({ input, next }) => next(!(typeof input === 'number' && input === 0))),
    conversion('core:null', ['@use_default_on_null'], 'DS-21.15', ({ args, default: fallback, nullable, next }) => {
      if (args['@use_default_on_null'] === true && fallback !== undefined) next(fallback)
      else next(nullable ? null : false)
    }),
  ],
}

const SAFE = Number.MAX_SAFE_INTEGER
/** A number as RFC 8259 writes it (DS-21.17). */
const JSON_NUMBER = /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?$/

function checkBounds(rule: string, compare: (a: Json, b: Json) => number) {
  return (args: Args): Refusal[] => {
    const min = args['@min']
    const max = args['@max']
    return min !== null && max !== null && min !== undefined && max !== undefined && compare(min, max) > 0 ? [notAllowed(rule, '@min')] : []
  }
}

function rangeParsers(rule: string, compare: (a: Json, b: Json) => number) {
  return [
    parser('@min', ['@min'], rule, ({ input, args, next, reject }) => {
      const min = args['@min']
      if (min !== null && min !== undefined && compare(input, min) < 0) reject('out_of_range', { min, max: args['@max'] ?? null })
      else next()
    }),
    parser('@max', ['@max'], rule, ({ input, args, next, reject }) => {
      const max = args['@max']
      if (max !== null && max !== undefined && compare(input, max) > 0) reject('out_of_range', { min: args['@min'] ?? null, max })
      else next()
    }),
  ]
}

const compareNumbers = (a: Json, b: Json): number => (a as number) - (b as number)

const numberCode: PrimitiveCode = {
  form: isNumber,
  parsers: [
    parser('@number', [], 'DS-21.16', ({ input, next, reject }) => {
      const value = input as number
      if (value < -SAFE || value > SAFE) reject('out_of_range', { min: -SAFE, max: SAFE })
      else next(Object.is(value, -0) ? 0 : value)
    }),
    ...rangeParsers('DS-21.16', compareNumbers),
  ],
  conversions: [
    conversion('core:string', [], 'DS-21.17', ({ input, next, reject }) => {
      const text = trim(input as string)
      if (!JSON_NUMBER.test(text)) return reject('not_valid', { type: 'core:number' })
      const value = Number(text)
      if (!Number.isFinite(value)) return reject('out_of_range', { min: -SAFE, max: SAFE })
      next(value)
    }),
  ],
  checkArgs: checkBounds('DS-21.3', compareNumbers),
}

const integerCode: PrimitiveCode = {
  parsers: [parser('@integer', [], 'DS-21.16', ({ input, next, reject }) => (Number.isInteger(input) ? next() : reject('not_valid', { type: 'core:integer' })))],
}

// decimals (DS-21.18)

const DECIMAL = /^(-?)([0-9]+)(?:\.([0-9]+))?$/
export const MAX_DECIMAL_DIGITS = 40

/** The one spelling of a decimal: no leading zeros but the one before the point, no zeros ending the fraction, no `-0`. */
export function canonicalDecimal(text: string): string | undefined {
  const match = DECIMAL.exec(trim(text))
  if (match === null) return undefined
  const whole = (match[2] as string).replace(/^0+(?=[0-9])/, '')
  const fraction = (match[3] ?? '').replace(/0+$/, '')
  const magnitude = fraction === '' ? whole : `${whole}.${fraction}`
  return match[1] === '-' && magnitude !== '0' ? `-${magnitude}` : magnitude
}

/** Compares two canonical decimals as numbers. */
export function compareDecimals(a: string, b: string): number {
  const negativeA = a.startsWith('-')
  const negativeB = b.startsWith('-')
  if (negativeA !== negativeB) return negativeA ? -1 : 1
  const sign = negativeA ? -1 : 1
  const [wholeA = '', fractionA = ''] = (negativeA ? a.slice(1) : a).split('.')
  const [wholeB = '', fractionB = ''] = (negativeB ? b.slice(1) : b).split('.')
  if (wholeA.length !== wholeB.length) return sign * (wholeA.length - wholeB.length)
  if (wholeA !== wholeB) return sign * (wholeA < wholeB ? -1 : 1)
  const width = Math.max(fractionA.length, fractionB.length)
  const paddedA = fractionA.padEnd(width, '0')
  const paddedB = fractionB.padEnd(width, '0')
  return paddedA === paddedB ? 0 : sign * (paddedA < paddedB ? -1 : 1)
}

/** A number's text with any exponent written out, as `core:decimal` reads `core:number` (DS-21.18). */
export function expandNumber(value: number): string {
  const text = String(value)
  const match = /^(-?)([0-9])(?:\.([0-9]+))?e([+-][0-9]+)$/.exec(text)
  if (match === null) return text
  const [, sign = '', first = '', rest = '', exponentText = '0'] = match
  const digits = first + rest
  const exponent = Number(exponentText)
  const point = 1 + exponent
  if (point <= 0) return `${sign}0.${'0'.repeat(-point)}${digits}`
  if (point >= digits.length) return `${sign}${digits}${'0'.repeat(point - digits.length)}`
  return `${sign}${digits.slice(0, point)}.${digits.slice(point)}`
}

const decimalDigits = (text: string): number => text.replace(/[^0-9]/g, '').length
const fractionDigits = (text: string): number => (text.split('.')[1] ?? '').length

const decimalCode: PrimitiveCode = {
  form: isString,
  parsers: [
    parser('@decimal', [], 'DS-21.18', ({ input, next, reject }) => {
      const canonical = canonicalDecimal(input as string)
      if (canonical === undefined) return reject('not_valid', { type: 'core:decimal' })
      if (decimalDigits(canonical) > MAX_DECIMAL_DIGITS) return reject('too_long', { limit: MAX_DECIMAL_DIGITS })
      next(canonical)
    }),
    parser('@decimals', ['@decimals'], 'DS-21.18', ({ input, args, next, reject }) => {
      const decimals = args['@decimals']
      if (typeof decimals === 'number' && fractionDigits(input as string) > decimals) reject('too_long', { limit: decimals })
      else next()
    }),
    ...rangeParsers('DS-21.18', (a, b) => compareDecimals(a as string, b as string)),
  ],
  conversions: [conversion('core:number', [], 'DS-21.18', ({ input, next }) => next(expandNumber(input as number)))],
  checkArgs: checkBounds('DS-21.3', (a, b) => compareDecimals(a as string, b as string)),
}

// a place on Earth (DS-21.28)

const locationCode: PrimitiveCode = {
  form: isPlainObject,
  parsers: [
    // two numbers in degrees, in range, rounded to 6 decimals, latitude first; nothing more
    parser('@location', [], 'DS-21.28', ({ input, next, reject }) => {
      const value = input as Readonly<Record<string, Json>>
      const keys = Object.keys(value)
      if (keys.length !== 2 || typeof value['lat'] !== 'number' || typeof value['lng'] !== 'number') return reject('not_valid', { type: 'core:location' })
      const location = locationOf(value['lat'], value['lng'])
      if (!location.ok) return reject('not_valid', { type: 'core:location', reason: location.reason })
      next({ lat: location.value.lat, lng: location.value.lng })
    }),
  ],
  // what a person writes or pastes: two numbers, degrees, minutes and seconds, or a Google Maps link
  conversions: [
    conversion('core:string', [], 'DS-21.28', ({ input, next, reject }) => {
      const parsed = parseLocation(input as string)
      if (parsed.ok) next({ lat: parsed.value.lat, lng: parsed.value.lng })
      else reject('not_valid', { type: 'core:location', reason: parsed.reason })
    }),
  ],
}

export const valueCode: ReadonlyMap<string, PrimitiveCode> = new Map([
  ['core:primitive', primitiveCode],
  ['core:null', nullCode],
  ['core:boolean', booleanCode],
  ['core:number', numberCode],
  ['core:integer', integerCode],
  ['core:decimal', decimalCode],
  ['core:location', locationCode],
])

export { checkBounds, rangeParsers }
