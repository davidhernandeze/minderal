import { TAKES_CHILDREN } from '../library/definitions/ui.js'
import type { Json, JsonObject, StoredNeuron } from '../neurons/format.js'
import { idForm } from '../neurons/ids.js'
import { isMemberName } from '../neurons/names.js'
import { refusal, type PathStep, type Refusal } from '../neurons/refusals.js'
import type { Primitives } from '../parsing/primitives.js'
import { parseTemplate } from './paths.js'
import { chainOf } from './resolve.js'
import type { Snapshot } from './Snapshot.js'
import { uiAttributes, uiChainOf } from './ui.js'

/**
 * DS-23.11 on a local write: a neuron whose own `@to`, or the root of a custom UI, holds an attribute its
 * UI definition does not declare, a child of an element that takes none, or a literal that is not valid
 * for its attribute, is refused. Only definitions in the copy are checked; elsewhere the element leaves it
 * out and reports it when it is evaluated.
 */

const isObject = (value: unknown): value is JsonObject => value !== null && typeof value === 'object' && !Array.isArray(value)
const STRUCTURE = new Set(['@extends', '@children', '@fixed_children', '@to'])
const DEFINITION_KEYS = new Set(['_id', '_rev', '@extends', '@fields', '@to', '@functions', '@indexed_by', '@created_at', '@deleted_at', '@parent', '@position', '@logs', '@name', '@description', '@unique', '@from', '@children', '@fixed_children'])

export function uiWriteRefusals(document: StoredNeuron, snapshot: Snapshot, primitives: Primitives): Refusal[] {
  const refusals: Refusal[] = []
  const own = document['@to']
  if (isObject(own)) {
    for (const [key, entry] of Object.entries(own)) {
      if (uiChainOf(snapshot, key) === undefined || !isObject(entry)) continue
      const extended = typeof entry['@extends'] === 'string' && uiChainOf(snapshot, entry['@extends']) !== undefined ? entry['@extends'] : key
      checkObject(entry, extended, ['@to', key], snapshot, primitives, refusals)
    }
  }
  const extended = typeof document['@extends'] === 'string' ? document['@extends'] : undefined
  if (idForm(document._id) === 'def' && extended !== undefined && uiChainOf(snapshot, extended) !== undefined) {
    // the root of a custom UI sets attributes of its chain, and holds children in @children (DS-23.3)
    const root: Record<string, Json> = {}
    for (const [key, value] of Object.entries(document)) if (key.startsWith('@') && !DEFINITION_KEYS.has(key)) root[key] = value as Json
    if (isObject(document['@children'])) for (const [key, value] of Object.entries(document['@children'])) root[key] = value as Json
    checkObject(root, extended, [], snapshot, primitives, refusals, (key) => (key.startsWith('@') ? [key] : ['@children', key]))
  }
  return refusals
}

function checkObject(
  value: JsonObject,
  ui: string,
  at: readonly PathStep[],
  snapshot: Snapshot,
  primitives: Primitives,
  refusals: Refusal[],
  where: (key: string) => PathStep[] = (key) => [key],
): void {
  const uiChain = uiChainOf(snapshot, ui)
  if (uiChain === undefined) return
  const declared = uiAttributes(snapshot, uiChain)
  const isList = uiChain.includes('core:ui-list') || uiChain.includes('core:ui-table')
  const takes = uiChain.some((id) => TAKES_CHILDREN.has(id))
  const itemsUi = typeof value['@items_ui'] === 'string' && !value['@items_ui'].includes('${') ? value['@items_ui'] : (declared.get('@items_ui')?.['@default'] as string | undefined)
  for (const [key, inner] of Object.entries(value)) {
    const path = [...at, ...where(key)]
    if (key.startsWith('@')) {
      if (STRUCTURE.has(key)) continue
      const declaration = declared.get(key)
      if (declaration === undefined) {
        refusals.push(refusal('unknown_key', 'DS-23.11', path, { key, ui }))
        continue
      }
      const problem = literalProblem(inner as Json, declaration, snapshot, primitives)
      if (problem !== undefined) refusals.push(...problem.map((one) => ({ ...one, at: [...path, ...one.at] })))
      continue
    }
    if (isList ? key !== itemsUi : !takes) {
      refusals.push(refusal('unknown_key', 'DS-23.11', path, { key, ui, reason: 'takes no such child' }))
      continue
    }
    if (!isObject(inner)) continue
    const childUi = isMemberName(key) ? (typeof inner['@extends'] === 'string' ? inner['@extends'] : undefined) : key
    if (childUi !== undefined) checkObject(inner, childUi, path, snapshot, primitives, refusals)
  }
}

/** A value that is not a template, a path or a conversion, and is not valid for its attribute (DS-23.9, DS-23.11). */
function literalProblem(value: Json, declaration: JsonObject, snapshot: Snapshot, primitives: Primitives): readonly Refusal[] | undefined {
  const type = typeof declaration['@extends'] === 'string' ? declaration['@extends'] : 'core:primitive'
  const chain = chainOf(snapshot, type)
  const never = chain.ok && (chain.chain.includes('core:source') || chain.chain.includes('core:event'))
  if (!never) {
    if (typeof value === 'string') {
      const parts = parseTemplate(value)
      if (!parts.ok) return [refusal('not_valid', 'DS-16.19', [], { type: 'core:string-template', reason: parts.reason })]
      if (parts.value.some((part) => part.kind === 'path')) return undefined
    }
    if (isObject(value) && typeof value['@extends'] === 'string') return undefined
  }
  if (value === null) return undefined
  const checked = primitives.parse(value, declaration)
  return checked.ok ? undefined : checked.refusals
}
