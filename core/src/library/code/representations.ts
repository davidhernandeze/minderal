import type { Json, StoredNeuron } from '../../neurons/format.js'
import type { RepresentationCode, RepresentationInput } from '../../parsing/code.js'
import { canonicalJson } from '../../util/canonicalJson.js'
import { booleanIcon } from './ui.js'

/**
 * The keys of `@to` that core definitions give in code (DS-16.3, DS-16.11, DS-16.12, DS-21.26). UI keys
 * come with phase 7. The count of a `core:list` is read from the system records, so a reading gives it
 * (DS-22.15); what this code gives stands for it in stored form.
 */

const entry = (key: string, give: (input: RepresentationInput) => Json): RepresentationCode => ({ key, reads: [], give })
const stored = (input: RepresentationInput): StoredNeuron => input.value as StoredNeuron

/** The text of a primitive value (DS-16.12): a string as it is, a number as ECMAScript writes it, a list joined by `, `. */
export function primitiveText(value: Json): string | null {
  if (value === null) return null
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (Array.isArray(value)) return value.map((item) => primitiveText(item as Json) ?? '').join(', ')
  return canonicalJson(value)
}

function base64(text: string): string {
  let binary = ''
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte)
  return btoa(binary)
}

/** The parts of the composed definition a row extends, in order (DS-25.19). */
function partNames(input: RepresentationInput): string[] {
  const composed = stored(input)['@extends']
  const parts = typeof composed === 'string' ? input.definition(composed)?.['@parts'] : undefined
  return Array.isArray(parts) ? parts.flatMap((part) => (part !== null && typeof part === 'object' && !Array.isArray(part) && typeof part['@name'] === 'string' ? [part['@name']] : [])) : []
}

/**
 * capabilities.md CP-5.2, CP-2.4: where a secret's value goes in a capability's arguments. Only the node that performs
 * the capability, offering secrets@1, puts the value in its place; nowhere else does `core:secret-value` give anything.
 */
export function secretMarker(secret: string): string {
  return `\u0000minderal-secret:${secret}\u0000`
}

export const SECRET_MARKER = /\u0000minderal-secret:([^\u0000]+)\u0000/g

export const representationCode: ReadonlyMap<string, readonly RepresentationCode[]> = new Map([
  ['core:secret', [entry('core:secret-value', (input) => secretMarker(String(stored(input)._id)))]],
  [
    'core:composed',
    [
      // DS-25.21: the texts of its parts, in order, joined by ` · `; a reading evaluates the template this gives
      entry('core:string', (input) => partNames(input).map((name) => `\${${name}}`).join(' · ')),
      // DS-23.27: a child for each part, named as it, with the @order of its place in @parts
      entry('core:ui-table-row', (input) => Object.fromEntries(partNames(input).map((name, order) => [name, { '@extends': 'core:ui-text', '@text': `\${${name}}`, '@order': order }]))),
    ],
  ],
  [
    'core:neuron',
    [
      entry('core:string', (input) => stored(input)._id),
      entry('core:neuron-id', (input) => stored(input)._id),
      entry('core:def-id', (input) => (typeof stored(input)['@extends'] === 'string' ? stored(input)['@extends'] : 'core:neuron') as string),
      entry('core:def-name', (input) => {
        const extended = typeof stored(input)['@extends'] === 'string' ? (stored(input)['@extends'] as string) : 'core:neuron'
        const name = input.definition(extended)?.['@name']
        return typeof name === 'string' ? name : null
      }),
    ],
  ],
  [
    'core:def',
    [
      entry('core:string', (input) => (typeof stored(input)['@name'] === 'string' ? (stored(input)['@name'] as string) : stored(input)._id)),
      entry('core:def-name', (input) => (typeof stored(input)['@name'] === 'string' ? (stored(input)['@name'] as string) : null)),
    ],
  ],
  [
    'core:primitive',
    [entry('core:string', (input) => primitiveText(input.value)), entry('core:json', (input) => canonicalJson(input.value))],
  ],
  [
    'core:string',
    [
      entry('core:uppercase', (input) => (input.value as string).toUpperCase()),
      entry('core:lowercase', (input) => (input.value as string).toLowerCase()),
      entry('core:base64', (input) => base64(input.value as string)),
    ],
  ],
  ['core:email', [entry('core:url', (input) => `mailto:${input.value as string}`)]],
  [
    'core:timestamp',
    [
      entry('core:year', (input) => Number((input.value as string).slice(0, 4))),
      entry('core:month', (input) => Number((input.value as string).slice(5, 7))),
      entry('core:day', (input) => Number((input.value as string).slice(8, 10))),
      entry('core:date', (input) => (input.value as string).slice(0, 10)),
      entry('core:time', (input) => (input.value as string).slice(11, 19)),
    ],
  ],
  [
    'core:date',
    [
      entry('core:year', (input) => Number((input.value as string).slice(0, 4))),
      entry('core:month', (input) => Number((input.value as string).slice(5, 7))),
      entry('core:day', (input) => Number((input.value as string).slice(8, 10))),
    ],
  ],
  ['core:inline-list', [entry('core:count', (input) => (input.value as readonly Json[]).length)]],
  ['core:list', [entry('core:count', () => null)]],
  ['core:boolean', [booleanIcon]],
])
