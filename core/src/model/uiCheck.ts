import { TAKES_CHILDREN } from '../library/definitions/ui.js'
import type { Json, JsonObject, StoredNeuron } from '../neurons/format.js'
import { idForm } from '../neurons/ids.js'
import { isMemberName } from '../neurons/names.js'
import { refusal, type PathStep, type Refusal } from '../neurons/refusals.js'
import type { Primitives } from '../parsing/primitives.js'
import { parseInputPath, parseMemberPath, parseTemplate } from './paths.js'
import { definedKey, parameterValues } from './definers.js'
import { chainOf, type Resolved } from './resolve.js'
import type { Snapshot } from './Snapshot.js'
import { uiAttributes, uiChainOf } from './ui.js'

/**
 * DS-23.11 on a local write: a neuron whose own `@to`, or the root of a custom UI, holds an attribute its
 * UI definition does not declare, a child of an element that takes none, or a literal that is not valid
 * for its attribute, is refused. Only definitions in the copy are checked; elsewhere the element leaves it
 * out and reports it when it is evaluated.
 */

const isObject = (value: unknown): value is JsonObject => value !== null && typeof value === 'object' && !Array.isArray(value)
const STRUCTURE = new Set(['@extends', '@children', '@fixed_children'])
/** The one parameter of `core:define-ui-responsive`, keyed by its type (DS-26.11). */
const DICTIONARY = 'core:area-threshold-dictionary'
const DEFINITION_KEYS = new Set(['_id', '_rev', '@extends', '@fields', '@to', '@functions', '@indexed_by', '@created_at', '@deleted_at', '@parent', '@position', '@logs', '@name', '@description', '@unique', '@from', '@children', '@fixed_children'])

/** The problems of a UI entry that stands under a key, a definer value included: what a write refuses (DS-23.11, DS-26.3). */
export function entryProblems(entry: JsonObject, key: string, at: readonly PathStep[], snapshot: Snapshot, primitives: Primitives, resolve?: (id: string) => Resolved | undefined): Refusal[] {
  const refusals: Refusal[] = []
  if (isDefiner(entry, snapshot)) checkDefiner(entry, key, at, snapshot, primitives, refusals, resolve)
  else {
    const extended = typeof entry['@extends'] === 'string' && uiChainOf(snapshot, entry['@extends']) !== undefined ? entry['@extends'] : key
    checkObject(entry, extended, at, snapshot, primitives, refusals)
  }
  return refusals
}

export function uiWriteRefusals(document: StoredNeuron, snapshot: Snapshot, primitives: Primitives, resolve?: (id: string) => Resolved | undefined): Refusal[] {
  const refusals: Refusal[] = []
  const own = document['@to']
  if (isObject(own)) {
    for (const [key, entry] of Object.entries(own)) {
      if (uiChainOf(snapshot, key) === undefined || !isObject(entry)) continue
      refusals.push(...entryProblems(entry, key, ['@to', key], snapshot, primitives, resolve))
    }
  }
  const extended = typeof document['@extends'] === 'string' ? document['@extends'] : undefined
  if (idForm(document._id) === 'def' && extended !== undefined && uiChainOf(snapshot, extended) !== undefined) {
    // the root of a custom UI sets attributes of its chain, and holds children in @children (DS-23.3)
    const root: Record<string, Json> = {}
    for (const [key, value] of Object.entries(document)) if (key.startsWith('@') && !DEFINITION_KEYS.has(key)) root[key] = value as Json
    if (uiChainOf(snapshot, extended)?.includes('core:ui-grid') === true) {
      // a custom grid's @children are grids, beside @fixed_children (DS-23.34, DS-23.47)
      for (const key of ['@children', '@fixed_children']) if (isObject(document[key])) root[key] = document[key] as Json
      checkObject(root, extended, [], snapshot, primitives, refusals)
    } else {
      if (isObject(document['@children'])) for (const [key, value] of Object.entries(document['@children'])) root[key] = value as Json
      checkObject(root, extended, [], snapshot, primitives, refusals, (key) => (key.startsWith('@') ? [key] : ['@children', key]))
    }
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
  if (uiChain.includes('core:ui-grid')) checkGrid(value, at, snapshot, primitives, refusals)
  const isGrid = uiChain.includes('core:ui-grid')
  // a tree takes the child its nodes take, and what an open node shows (DS-23.20, DS-23.23)
  const isTree = uiChain.includes('core:ui-tree')
  const isList = isTree || uiChain.includes('core:ui-grid-list') || uiChain.includes('core:ui-table')
  const takes = uiChain.some((id) => TAKES_CHILDREN.has(id))
  // a grid list's one child, keyed by a UI definition, is the entry of each item (DS-23.20)
  const gridList = uiChain.includes('core:ui-grid-list')
  const itemsUi = gridList
    ? Object.keys(value).find((key) => !key.startsWith('@') && uiChainOf(snapshot, key)?.includes('core:ui') === true)
    : typeof value['@items_ui'] === 'string' && !value['@items_ui'].includes('${') ? value['@items_ui'] : (declared.get('@items_ui')?.['@default'] as string | undefined)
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
    // a grid takes one content (DS-23.34); whether it holds more is an error in that grid when it is shown
    if (!isGrid && (isList ? key !== itemsUi && !(isTree && key === 'core:ui-expanded') : !takes)) {
      refusals.push(refusal('unknown_key', 'DS-23.11', path, { key, ui, reason: 'takes no such child' }))
      continue
    }
    if (!isObject(inner)) continue
    // a key that is a name, or the id of no UI definition, names its child, whose @extends says its UI (DS-23.7)
    const named = isMemberName(key) || uiChainOf(snapshot, key) === undefined
    if (named && isDefiner(inner, snapshot)) {
      checkDefiner(inner, 'core:ui', path, snapshot, primitives, refusals)
      continue
    }
    const childUi = named ? (typeof inner['@extends'] === 'string' ? inner['@extends'] : undefined) : key
    if (childUi !== undefined) checkObject(inner, childUi, path, snapshot, primitives, refusals)
  }
}

/** The parts of a grid (DS-23.34, DS-23.47): each child of `@children` and `@fixed_children` is a grid. */
function checkGrid(value: JsonObject, at: readonly PathStep[], snapshot: Snapshot, primitives: Primitives, refusals: Refusal[]): void {
  for (const key of ['@children', '@fixed_children']) {
    const children = value[key]
    if (!isObject(children)) continue
    for (const [name, child] of Object.entries(children)) {
      if (!isObject(child)) continue
      const extended = typeof child['@extends'] === 'string' ? child['@extends'] : 'core:ui-grid'
      // a child that is not a grid, a definer value included, is left out and reported when it is shown (DS-23.35)
      if (uiChainOf(snapshot, extended)?.includes('core:ui-grid') !== true) continue
      checkObject(child, extended, [...at, key, name], snapshot, primitives, refusals)
    }
  }
}

/** Whether a value is a definer value: an object whose `@extends` implements `core:define` (DS-26.3). */
function isDefiner(value: JsonObject, snapshot: Snapshot): boolean {
  if (typeof value['@extends'] !== 'string') return false
  const chain = chainOf(snapshot, value['@extends'])
  return chain.ok && chain.chain.includes('core:define')
}

/**
 * A value of `core:define-ui-responsive` (DS-26.11, DS-23.42): its one parameter, an area threshold dictionary
 * whose keys are thresholds and whose values are UI entries of the key where it stands, each checked as one.
 */
function checkDefiner(value: JsonObject, key: string, at: readonly PathStep[], snapshot: Snapshot, primitives: Primitives, refusals: Refusal[], resolve?: (id: string) => Resolved | undefined): void {
  const chain = chainOf(snapshot, value['@extends'] as string)
  if (!chain.ok) return
  if (!chain.chain.includes('core:define-ui-responsive')) {
    if (resolve === undefined) return
    // another definer: it defines the key where it stands, or one that implements it, and its parameters hold (DS-26.3)
    const context = { snapshot, resolve, primitives }
    const defined = definedKey(context, value['@extends'] as string, key)
    if (typeof defined !== 'string') {
      refusals.push(refusal('not_valid', 'DS-23.5', [...at], { definer: value['@extends'] as string, key, reason: 'it defines nothing that implements the key' }))
      return
    }
    const parameters = parameterValues(context, value, at)
    if ('refusals' in parameters) refusals.push(...parameters.refusals)
    return
  }
  for (const name of Object.keys(value)) {
    if (name !== '@extends' && name !== DICTIONARY) refusals.push(refusal('unknown_key', 'DS-26.3', [...at, name], { key: name, definer: value['@extends'] as string }))
  }
  if (!Object.hasOwn(value, DICTIONARY)) {
    const inherited = chain.chain.some((id) => {
      const fields = snapshot.storedForm(id)?.['@fields']
      const declaration = isObject(fields) ? fields[DICTIONARY] : undefined
      return isObject(declaration) && Object.hasOwn(declaration, '@default')
    })
    if (!inherited) refusals.push(refusal('required', 'DS-26.11', [...at, DICTIONARY], { field: DICTIONARY }))
    return
  }
  const dictionary = value[DICTIONARY] as Json
  const checked = primitives.check(dictionary, { '@extends': DICTIONARY })
  if (!checked.ok) {
    refusals.push(...checked.refusals.map((one) => ({ ...one, at: [...at, DICTIONARY, ...one.at] })))
    return
  }
  for (const [threshold, entry] of Object.entries(dictionary as JsonObject)) {
    const place = [...at, DICTIONARY, threshold]
    const keyChain = chainOf(snapshot, threshold)
    // a threshold not yet in the copy changes nothing; any other key is not a threshold (DS-23.42)
    if (keyChain.ok && !keyChain.chain.includes('core:area-threshold')) refusals.push(refusal('not_valid', 'DS-23.42', place, { reason: 'a key is a threshold', id: threshold }))
    if (typeof entry === 'string') {
      if (!parseMemberPath(entry).ok && !parseInputPath(entry).ok) refusals.push(refusal('not_valid', 'DS-23.6', place, { reason: 'a path whose last segment calls a UI definition' }))
      continue
    }
    if (!isObject(entry)) {
      refusals.push(refusal('not_valid', 'DS-23.42', place, { reason: 'a UI entry: an object or a path' }))
      continue
    }
    if (isDefiner(entry, snapshot)) {
      checkDefiner(entry, key, place, snapshot, primitives, refusals)
      continue
    }
    const extended = typeof entry['@extends'] === 'string' && uiChainOf(snapshot, entry['@extends']) !== undefined ? entry['@extends'] : key
    checkObject(entry, extended, place, snapshot, primitives, refusals)
  }
}

/** A value that is not a template, a path or a conversion, and is not valid for its attribute (DS-23.9, DS-23.11). */
function literalProblem(value: Json, declaration: JsonObject, snapshot: Snapshot, primitives: Primitives): readonly Refusal[] | undefined {
  const type = typeof declaration['@extends'] === 'string' ? declaration['@extends'] : 'core:primitive'
  const chain = chainOf(snapshot, type)
  const never = chain.ok && (chain.chain.includes('core:source') || chain.chain.includes('core:event') || chain.chain.includes('core:branches'))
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
