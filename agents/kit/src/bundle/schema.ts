import type { JsonObject } from '@minderal/core'
import { isObject } from '../json.js'
import { OP_KINDS, type Bundle, type CompileError } from './types.js'

const placeSchema = {
  description: 'Where it goes among its siblings or in a list',
  oneOf: [
    { type: 'string', enum: ['first', 'last'] },
    { type: 'object', properties: { before: { type: 'string' } }, required: ['before'], additionalProperties: false },
    { type: 'object', properties: { after: { type: 'string' } }, required: ['after'], additionalProperties: false },
  ],
}
const id = { type: 'string', description: 'A neuron id, a core: id, or a $reference' }
const rev = { type: 'string', description: 'The revision this starts from; read when left out' }
const values = { type: 'object', description: 'Fields and core keys, as dataset.md specifies; $references allowed anywhere' }

/** The JSON Schema of a bundle, for tools and for constrained decoding. */
export const BUNDLE_SCHEMA: JsonObject = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  title: 'Minderal bundle',
  description: 'Operations on neurons, in order, with $references for ids the core gives (see docs/agents.md).',
  type: 'array',
  items: {
    oneOf: [
      { type: 'object', title: 'create', properties: { ref: { type: 'string', pattern: '^\\$[a-z][a-z0-9_]*$' }, create: id, as: { type: 'string', enum: ['data', 'definition'] }, values, place: placeSchema, in: id }, required: ['create'], additionalProperties: false },
      { type: 'object', title: 'update', properties: { update: id, rev, values, place: placeSchema }, required: ['update', 'values'], additionalProperties: false },
      { type: 'object', title: 'add', properties: { add: id, item: id, place: placeSchema }, required: ['add', 'item'], additionalProperties: false },
      { type: 'object', title: 'remove', properties: { remove: id, item: id }, required: ['remove', 'item'], additionalProperties: false },
      { type: 'object', title: 'move', properties: { move: id, rev, place: placeSchema }, required: ['move', 'place'], additionalProperties: false },
      { type: 'object', title: 'delete', properties: { delete: id, rev }, required: ['delete'], additionalProperties: false },
      { type: 'object', title: 'restore', properties: { restore: id, rev }, required: ['restore'], additionalProperties: false },
    ],
  },
} as unknown as JsonObject

const ALLOWED: Readonly<Record<string, readonly string[]>> = {
  create: ['ref', 'create', 'as', 'values', 'place', 'in'],
  update: ['update', 'rev', 'values', 'place'],
  add: ['add', 'item', 'place'],
  remove: ['remove', 'item'],
  move: ['move', 'rev', 'place'],
  delete: ['delete', 'rev'],
  restore: ['restore', 'rev'],
}
const REQUIRED_STRINGS: Readonly<Record<string, readonly string[]>> = {
  create: ['create'],
  update: ['update'],
  add: ['add', 'item'],
  remove: ['remove', 'item'],
  move: ['move'],
  delete: ['delete'],
  restore: ['restore'],
}

/** Checks the form of a bundle (not what the core thinks of it): every mistake, each with where it is. */
export function validateBundle(input: unknown): { bundle: Bundle; errors: CompileError[] } {
  const raw = isObject(input) && Array.isArray(input['ops']) ? input['ops'] : input
  if (!Array.isArray(raw)) return { bundle: [], errors: [{ at: [], message: 'A bundle is an array of operations (or { "ops": [...] })' }] }
  const errors: CompileError[] = []
  raw.forEach((op, index) => {
    if (!isObject(op)) {
      errors.push({ at: [index], message: 'An operation is an object' })
      return
    }
    const kinds = OP_KINDS.filter((kind) => Object.hasOwn(op, kind))
    if (kinds.length !== 1) {
      errors.push({ at: [index], message: kinds.length === 0 ? 'An operation names one of create, update, add, remove, move, delete, restore' : `An operation names one kind, not ${kinds.join(' and ')}` })
      return
    }
    const kind = kinds[0]!
    for (const key of Object.keys(op)) if (!ALLOWED[kind]!.includes(key)) errors.push({ at: [index, key], message: `${kind} takes ${ALLOWED[kind]!.join(', ')}; not ${key}` })
    for (const key of REQUIRED_STRINGS[kind]!) if (typeof op[key] !== 'string' || op[key] === '') errors.push({ at: [index, key], message: `${key} is an id or a $reference` })
    if ((kind === 'create' || kind === 'update') && op['values'] !== undefined && !isObject(op['values'])) errors.push({ at: [index, 'values'], message: 'values is an object' })
    if (kind === 'update' && !isObject(op['values'])) errors.push({ at: [index, 'values'], message: 'update needs values' })
    if (op['rev'] !== undefined && typeof op['rev'] !== 'string') errors.push({ at: [index, 'rev'], message: 'rev is a revision string' })
    if (op['as'] !== undefined && op['as'] !== 'data' && op['as'] !== 'definition') errors.push({ at: [index, 'as'], message: 'as is "data" or "definition"' })
    if (op['ref'] !== undefined && (typeof op['ref'] !== 'string' || !/^\$[a-z][a-z0-9_]*$/.test(op['ref']))) errors.push({ at: [index, 'ref'], message: 'ref is $ and a lowercase name: $book, $reading_list' })
    if (op['in'] !== undefined && typeof op['in'] !== 'string') errors.push({ at: [index, 'in'], message: 'in is a list id or a $reference' })
    if (op['place'] !== undefined && !validPlace(op['place'])) errors.push({ at: [index, 'place'], message: 'place is "first", "last", { "before": id } or { "after": id }' })
    if (kind === 'move' && op['place'] === undefined) errors.push({ at: [index, 'place'], message: 'move needs a place' })
  })
  return { bundle: raw as unknown as Bundle, errors }
}

function validPlace(place: unknown): boolean {
  if (place === 'first' || place === 'last') return true
  if (!isObject(place)) return false
  const keys = Object.keys(place)
  return keys.length === 1 && (keys[0] === 'before' || keys[0] === 'after') && typeof place[keys[0]!] === 'string'
}
