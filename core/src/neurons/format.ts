import { refusal, type PathStep, type Refusal } from './refusals.js'

export type Json = null | boolean | number | string | readonly Json[] | JsonObject
export interface JsonObject {
  readonly [key: string]: Json
}

/** A neuron in stored form (DS-5.1): a JSON object with its id under `_id` (DS-4.2). */
export interface StoredNeuron extends JsonObject {
  readonly _id: string
}

/** Keys no neuron holds at any depth (DS-5.5). */
export const FORBIDDEN_KEYS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype'])

/**
 * The `_` keys the storage manages (DS-5.7): those CouchDB and PouchDB define. Any other root key starting
 * with `_` is refused by the storage.
 */
export const STORAGE_KEYS: ReadonlySet<string> = new Set([
  '_id',
  '_rev',
  '_deleted',
  '_attachments',
  '_conflicts',
  '_deleted_conflicts',
  '_revisions',
  '_revs_info',
  '_local_seq',
])

/** The most bytes a stored neuron takes, serialized as UTF-8 (DS-5.6). */
export const MAX_NEURON_BYTES = 5_000_000

/** Who a root key belongs to, by its first character (DS-5.7). */
export type KeyOwner = 'storage' | 'core' | 'author'

export function keyOwner(key: string): KeyOwner {
  if (key.startsWith('_')) return 'storage'
  if (key.startsWith('@')) return 'core'
  return 'author'
}

const LONE_SURROGATE = /[\uD800-\uDFFF]/u

/**
 * The JSON rules beneath every neuron (DS-5.4, DS-5.5): plain JSON values only, well-formed strings,
 * integers within ±(2⁵³−1), and no forbidden key at any depth. Walks iteratively, so no value is too deep
 * to check.
 */
export function checkJson(value: unknown, rootPath: readonly PathStep[] = []): Refusal[] {
  const refusals: Refusal[] = []
  const seen = new Set<object>()
  // a frame points at its parent, so a deep value costs no copying of paths; one is built only to refuse
  const stack: Frame[] = [{ value, parent: undefined, step: undefined }]
  const at = (frame: Frame, key?: string): PathStep[] => {
    const steps: PathStep[] = key === undefined ? [] : [key]
    for (let current: Frame | undefined = frame; current?.step !== undefined; current = current.parent) steps.push(current.step)
    return [...rootPath, ...steps.reverse()]
  }
  while (stack.length > 0) {
    const frame = stack.pop() as Frame
    const current = frame.value
    if (current === null || typeof current === 'boolean') continue
    if (typeof current === 'string') {
      if (LONE_SURROGATE.test(current)) refusals.push(refusal('wrong_form', 'DS-5.4', at(frame), { reason: 'string_not_well_formed' }))
      continue
    }
    if (typeof current === 'number') {
      if (!Number.isFinite(current)) refusals.push(refusal('wrong_form', 'DS-5.4', at(frame), { reason: 'not_a_json_number' }))
      else if (Number.isInteger(current) && !Number.isSafeInteger(current)) {
        refusals.push(refusal('out_of_range', 'DS-5.4', at(frame), { min: -Number.MAX_SAFE_INTEGER, max: Number.MAX_SAFE_INTEGER }))
      }
      continue
    }
    if (typeof current !== 'object') {
      refusals.push(refusal('wrong_form', 'DS-5.4', at(frame), { reason: 'not_json' }))
      continue
    }
    if (seen.has(current)) {
      refusals.push(refusal('wrong_form', 'DS-5.4', at(frame), { reason: 'cycle' }))
      continue
    }
    seen.add(current)
    if (Array.isArray(current)) {
      for (let index = current.length - 1; index >= 0; index -= 1) stack.push({ value: current[index], parent: frame, step: index })
      continue
    }
    const prototype: unknown = Object.getPrototypeOf(current)
    if (prototype !== Object.prototype && prototype !== null) {
      refusals.push(refusal('wrong_form', 'DS-5.4', at(frame), { reason: 'not_json' }))
      continue
    }
    const keys = Object.keys(current)
    for (let index = keys.length - 1; index >= 0; index -= 1) {
      const key = keys[index] as string
      if (FORBIDDEN_KEYS.has(key)) {
        refusals.push(refusal('not_allowed', 'DS-5.5', at(frame, key), { rule: 'DS-5.5' }))
        continue
      }
      if (LONE_SURROGATE.test(key)) refusals.push(refusal('wrong_form', 'DS-5.4', at(frame, key), { reason: 'string_not_well_formed' }))
      stack.push({ value: (current as Record<string, unknown>)[key], parent: frame, step: key })
    }
  }
  return refusals
}

interface Frame {
  readonly value: unknown
  readonly parent: Frame | undefined
  readonly step: PathStep | undefined
}

/** The size of a JSON value serialized as UTF-8. */
export function jsonBytes(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).length
}

/**
 * The format of a stored neuron (§5): a JSON object (DS-5.4, DS-5.5) with a string `_id` (DS-4.2), no
 * `_` key the storage does not define (DS-5.7), and at most 5,000,000 bytes (DS-5.6).
 */
export function checkStoredNeuron(value: unknown): Refusal[] {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return [refusal('wrong_form', 'DS-5.4', [], { reason: 'not_an_object' })]
  }
  const refusals = checkJson(value)
  const record = value as Record<string, unknown>
  if (!Object.hasOwn(record, '_id')) refusals.push(refusal('required', 'DS-4.2', ['_id'], { field: '_id' }))
  else if (typeof record._id !== 'string') refusals.push(refusal('wrong_form', 'DS-4.2', ['_id'], { type: 'core:neuron-id' }))
  for (const key of Object.keys(record)) {
    // a forbidden key is refused by DS-5.5 already
    if (keyOwner(key) === 'storage' && !STORAGE_KEYS.has(key) && !FORBIDDEN_KEYS.has(key)) refusals.push(refusal('not_allowed', 'DS-5.7', [key], { rule: 'DS-5.7' }))
  }
  if (refusals.length === 0) {
    const bytes = jsonBytes(value)
    if (bytes > MAX_NEURON_BYTES) refusals.push(refusal('too_long', 'DS-5.6', [], { limit: MAX_NEURON_BYTES, bytes }))
  }
  return refusals
}
