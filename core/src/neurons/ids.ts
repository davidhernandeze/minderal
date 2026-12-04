import { uuidV5, uuidV7 } from './uuid.js'

/** `core:<key>` (DS-10.5): the id of a core definition, specified by `core:def-key`. */
export const CORE_ID = /^core:[a-z][a-z0-9]*(-[a-z0-9]+)*$/

/** `def:<uuid>` and `data:<uuid>` (DS-11.1), specified by `core:def-neuron-id` and `core:data-neuron-id`. */
export const DATASET_ID = /^(def|data):[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

/** The namespace of singleton ids (DS-11.4). */
export const SINGLETON_NAMESPACE = '48686262-c541-4e38-8e7b-77de822f6088'

/** The namespace of list entry and log list ids (DS-11.5). */
export const LIST_NAMESPACE = '3a95b794-bbc7-4f7c-b84f-a6f996cccb0c'

/** The id forms this library defines (DS-8.2). */
export type IdForm = 'core' | 'def' | 'data'

/** What an id says about its neuron (DS-8.1, DS-8.2). */
export type Role = 'definition' | 'data'

/**
 * The form of a well-formed id, or undefined: a malformed `def:` or `data:` id, or a form this library
 * does not define (DS-8.4).
 */
export function idForm(id: string): IdForm | undefined {
  if (CORE_ID.test(id)) return 'core'
  if (DATASET_ID.test(id)) return id.startsWith('def:') ? 'def' : 'data'
  return undefined
}

/** The role a well-formed id gives its neuron: core and custom definitions are definitions (DS-8.2). */
export function roleOf(id: string): Role | undefined {
  const form = idForm(id)
  if (form === undefined) return undefined
  return form === 'data' ? 'data' : 'definition'
}

/** An id that names one of this library's forms, `def:` or `data:`, and does not follow it (DS-8.4). */
export function isMalformed(id: string): boolean {
  if (id.startsWith('core:')) return !CORE_ID.test(id)
  if (id.startsWith('def:') || id.startsWith('data:')) return !DATASET_ID.test(id)
  return false
}

/** The id of a new neuron and the time it was created, from one reading of the clock (DS-20.2). */
export interface GeneratedId {
  readonly id: string
  /** `@created_at`, as `core:timestamp` writes it (DS-21.19). */
  readonly createdAt: string
}

/** A new `def:` or `data:` id: a UUIDv7 (DS-11.3), with the creation time it carries. */
export function generateId(prefix: 'def' | 'data', now: number = Date.now()): GeneratedId {
  return { id: `${prefix}:${uuidV7(now)}`, createdAt: new Date(now).toISOString() }
}

/** DS-29.12: `local:<uuid>`, a local neuron: kept by one device, never in the copy. */
export const LOCAL_ID = /^local:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

/** Whether an id names a local neuron (DS-29.12). */
export function isLocalId(id: unknown): id is string {
  return typeof id === 'string' && LOCAL_ID.test(id)
}

/** A new local neuron id: a UUIDv7 under `local:` (DS-29.12). */
export function generateLocalId(now: number = Date.now()): string {
  return `local:${uuidV7(now)}`
}

/** The id of a singleton neuron created while its definition is a singleton (DS-11.4, DS-2.7). */
export function singletonId(definitionId: string): string {
  return `data:${uuidV5(SINGLETON_NAMESPACE, definitionId)}`
}

/** The id of the entry that puts `item` in the list `parent` (DS-11.5, DS-22.4). */
export function listEntryId(parent: string, item: string): string {
  return `data:${uuidV5(LIST_NAMESPACE, `${parent} ${item}`)}`
}

/** The id of the log list of a neuron (DS-11.5, DS-22.17). */
export function logListId(neuron: string): string {
  return `data:${uuidV5(LIST_NAMESPACE, `${neuron} @logs`)}`
}

/**
 * The key of a row of a composed definition (DS-25.20, DS-25.21): its definition's id and the ids of its parts, one
 * after another, so rows sort by their parts. It is no neuron's id, and never stored.
 */
export function rowKey(composed: string, parts: readonly string[]): string {
  return [composed, ...parts].join('+')
}

/** A row key's composed definition and the ids of its parts, or undefined for any other text. */
export function parseRowKey(key: string): { readonly composed: string; readonly parts: readonly string[] } | undefined {
  const [composed, ...parts] = key.split('+')
  if (composed === undefined || !composed.startsWith('def:') || parts.length < 2 || parts.length > 4) return undefined
  if (!parts.every((part) => part.startsWith('data:'))) return undefined
  return { composed, parts }
}

/**
 * Whether an id is a storage or system document's, never a neuron's: `_design/`, `_local/` and the other storage ids,
 * and the system documents of cluster.md CL-1.5, `sys:…`.
 */
export function isSystemId(id: string): boolean {
  return id.startsWith('_') || id.startsWith('sys:')
}
