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

export const representationCode: ReadonlyMap<string, readonly RepresentationCode[]> = new Map([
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
