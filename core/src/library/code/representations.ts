import type { Json, StoredNeuron } from '../../neurons/format.js'
import type { RepresentationCode, RepresentationInput } from '../../parsing/code.js'
import { canonicalJson } from '../../util/canonicalJson.js'
import { locationText, locationUrl, type Location } from '../../parsing/location.js'
import { booleanIcon } from './ui.js'

/**
 * The keys of `@to` that core definitions give in code (DS-16.3, DS-16.11, DS-16.12, DS-21.26). The count of a `core:list` is read from the system records, so a reading gives it
 * (DS-22.15); what this code gives stands for it in stored form.
 */

const entry = (key: string, give: (input: RepresentationInput) => Json): RepresentationCode => ({ key, reads: [], give })
const stored = (input: RepresentationInput): StoredNeuron => input.value as StoredNeuron
/** A place as `core:location` stores it, and none for an empty field (DS-21.28). */
const isLocation = (value: Json): value is Json & Location => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const place = value as Readonly<Record<string, Json>>
  return typeof place['lat'] === 'number' && typeof place['lng'] === 'number'
}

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

/** DS-25.27: the definitions of a neuron's chain, from the one it extends, or for a definition from itself. */
function chainOf(input: RepresentationInput): string[] {
  const own = stored(input)
  const chain: string[] = []
  let current: string | undefined = own._id.startsWith('data:') || own._id.startsWith('local:') ? (typeof own['@extends'] === 'string' ? own['@extends'] : 'core:neuron') : own._id
  while (current !== undefined && !chain.includes(current) && chain.length < 64) {
    chain.push(current)
    if (current === 'core:neuron') break
    const found: Json | undefined = (current === own._id ? own : input.definition(current))?.['@extends'] as Json | undefined
    current = typeof found === 'string' ? found : 'core:neuron'
  }
  return chain
}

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
      // DS-25.27: the definitions of its chain, from the one it extends, or for a definition from itself
      entry('core:chain', (input) => chainOf(input)),
      // DS-28.14: what kinds it is, from the nearest, but what every widget is
      entry('core:kinds', (input) => chainOf(input).filter((id) => id !== stored(input)._id && !['core:neuron', 'core:widget', 'core:widget-preset'].includes(id))),
      // DS-25.28: the keys of @to its chain gives, its own first for a data neuron, each once, by code point
      entry('core:representation-keys', (input) => {
        const own = stored(input)
        const keys = new Set<string>()
        const add = (to: Json | undefined): void => {
          if (to !== null && typeof to === 'object' && !Array.isArray(to)) for (const key of Object.keys(to)) keys.add(key)
        }
        if (own._id.startsWith('data:') || own._id.startsWith('local:')) add(own['@to'] as Json | undefined)
        for (const id of chainOf(input)) add((id === own._id ? own : input.definition(id))?.['@to'] as Json | undefined)
        return [...keys].sort()
      }),
      entry('core:def-id', (input) => (typeof stored(input)['@extends'] === 'string' ? stored(input)['@extends'] : 'core:neuron') as string),
      // DS-23.58: its icon: a data neuron's own `@icon`, else the nearest `@icon` default of its chain, what a
      // definition's data neurons have by default; or null
      entry('core:icon', (input) => {
        const own = stored(input)
        if (!own._id.startsWith('core:') && !own._id.startsWith('def:') && typeof own['@icon'] === 'string') return own['@icon']
        for (const id of chainOf(input)) {
          const fields = (id === own._id ? own : input.definition(id))?.['@fields']
          const icon = fields !== null && typeof fields === 'object' && !Array.isArray(fields) ? (fields as Record<string, Json>)['@icon'] : undefined
          const value = icon !== null && typeof icon === 'object' && !Array.isArray(icon) ? (icon as Record<string, Json>)['@default'] : undefined
          if (typeof value === 'string') return value
        }
        return null
      }),
      // DS-16.11: the @name of the nearest definition in its chain that has one
      entry('core:def-name', (input) => {
        const seen = new Set<string>()
        let current: string | undefined = typeof stored(input)['@extends'] === 'string' ? (stored(input)['@extends'] as string) : 'core:neuron'
        while (current !== undefined && !seen.has(current) && seen.size < 64) {
          seen.add(current)
          const definition = input.definition(current)
          const name = definition?.['@name']
          if (typeof name === 'string' && name !== '') return name
          if (current === 'core:neuron') break
          current = typeof definition?.['@extends'] === 'string' ? (definition['@extends'] as string) : 'core:neuron'
        }
        return null
      }),
    ],
  ],
  // DS-28.1: a widget's @name, or else its id
  ['core:widget', [entry('core:string', (input) => (typeof stored(input)['@name'] === 'string' && stored(input)['@name'] !== '' ? (stored(input)['@name'] as string) : stored(input)._id))]],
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
  // DS-21.28: a place opens in Google Maps, and reads as its two numbers
  ['core:location', [entry('core:url', (input) => (isLocation(input.value) ? locationUrl(input.value) : null)), entry('core:string', (input) => (isLocation(input.value) ? locationText(input.value) : null))]],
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
      entry('core:year-date', (input) => (input.value as string).slice(5, 10)),
    ],
  ],
  // DS-21.29: a day of every year, its month and its day
  [
    'core:year-date',
    [
      entry('core:month', (input) => Number((input.value as string).slice(0, 2))),
      entry('core:day', (input) => Number((input.value as string).slice(3, 5))),
    ],
  ],
  ['core:inline-list', [entry('core:count', (input) => (input.value as readonly Json[]).length), entry('core:empty', (input) => (input.value as readonly Json[]).length === 0)]],
  ['core:list', [entry('core:count', () => null)]],
  // DS-29.10: one crumb alone says what the title says, unless it is a root
  [
    'core:breadcrumb',
    [
      entry('core:breadcrumb-quiet', (input) => {
        const crumbs = input.value as readonly Readonly<Record<string, Json>>[]
        return crumbs.length === 0 || (crumbs.length === 1 && crumbs[0]?.['root'] !== 'true')
      }),
    ],
  ],
  ['core:boolean', [booleanIcon, entry('core:not', (input) => input.value !== true)]],
  // DS-28.16: whether a neuron, a definition above all, is the library's, which is never written
  ['core:neuron-id', [entry('core:library', (input) => (input.value as string).startsWith('core:'))]],
  // DS-24.30: whether a field of the kind names what it holds, a relation or a list, and whether it may be required
  ['core:field-kind', [entry('core:field-takes-target', (input) => input.value === 'relation' || input.value === 'list'), entry('core:field-takes-value', (input) => input.value !== 'list')]],
])
