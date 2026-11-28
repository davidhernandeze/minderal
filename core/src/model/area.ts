import type { Json, JsonObject } from '../neurons/format.js'
import { byCodePoint } from '../library/Library.js'
import { chainOf } from './resolve.js'
import type { Snapshot } from './Snapshot.js'

/**
 * Area thresholds (dataset.md DS-23.38–23.42): the bounds of a space that a UI is for, and the best fit among
 * those a space fits. Pure functions over the copy's definitions.
 */

/** The bounds of a threshold in rem, each null when it sets none. The greatest bounds are exclusive (DS-23.41). */
export interface Bounds {
  readonly min_width: number | null
  readonly max_width: number | null
  readonly min_height: number | null
  readonly max_height: number | null
}

/** A space in rem, each length null for no limit (DS-23.40). */
export interface SpaceValue {
  readonly width: number | null
  readonly height: number | null
}

export const BOUNDS = ['@min_width', '@max_width', '@min_height', '@max_height'] as const

const isObject = (value: unknown): value is JsonObject => value !== null && typeof value === 'object' && !Array.isArray(value)

/** Whether a definition is a threshold: one that implements `core:area-threshold` (DS-23.38). */
export function isThreshold(snapshot: Snapshot, id: string): boolean {
  const chain = chainOf(snapshot, id)
  return chain.ok && chain.chain.includes('core:area-threshold')
}

/** The bounds of a threshold: each the nearest value its chain sets at a root (DS-23.38). */
export function boundsOf(snapshot: Snapshot, id: string): Bounds {
  const chain = chainOf(snapshot, id)
  const found: Record<string, number | null> = {}
  for (const bound of BOUNDS) {
    found[bound] = null
    for (const member of chain.ok ? chain.chain : [id]) {
      const stored = snapshot.storedForm(member)
      if (stored === undefined || !Object.hasOwn(stored, bound)) continue
      const value = stored[bound]
      found[bound] = typeof value === 'number' ? value : null
      break
    }
  }
  return { min_width: found['@min_width'] ?? null, max_width: found['@max_width'] ?? null, min_height: found['@min_height'] ?? null, max_height: found['@max_height'] ?? null }
}

/** A length meets a least bound when it is at least it, or has no limit; a greatest bound when it is below it (DS-23.41). */
function meets(length: number | null, min: number | null, max: number | null): boolean {
  if (min !== null && length !== null && length < min) return false
  if (max !== null && (length === null || length >= max)) return false
  return true
}

/** Whether a space fits a threshold's bounds (DS-23.41). */
export function fits(bounds: Bounds, space: SpaceValue): boolean {
  return meets(space.width, bounds.min_width, bounds.max_width) && meets(space.height, bounds.min_height, bounds.max_height)
}

const setCount = (bounds: Bounds): number => Object.values(bounds).filter((bound) => bound !== null).length
const demand = (bounds: Bounds): number => (bounds.min_width ?? 0) + (bounds.min_height ?? 0)

/**
 * The best fit among keyed thresholds (DS-23.41): of those the space fits, the one that asks for the most, the
 * greatest sum of least bounds; then the one that sets more bounds; then the first key by code point.
 */
export function bestFit(keys: readonly { readonly key: string; readonly bounds: Bounds }[], space: SpaceValue): string | undefined {
  const fitting = keys.filter((one) => fits(one.bounds, space))
  fitting.sort((a, b) => demand(b.bounds) - demand(a.bounds) || setCount(b.bounds) - setCount(a.bounds) || byCodePoint(a.key, b.key))
  return fitting[0]?.key
}

/**
 * The range of one length, around its value, in which no bound of the given thresholds is crossed: from the
 * greatest bound at or below it to the least bound above it, each null when there is none. Within it, every key
 * fits as it does at the value, so the best fit stays the same (DS-23.41, core-ui.md UI-4.1).
 */
export function steadyRange(bounds: readonly Bounds[], axis: 'width' | 'height', value: number): { readonly low: number | null; readonly high: number | null } {
  let low: number | null = null
  let high: number | null = null
  for (const one of bounds) {
    for (const bound of axis === 'width' ? [one.min_width, one.max_width] : [one.min_height, one.max_height]) {
      if (bound === null) continue
      if (bound <= value) low = low === null ? bound : Math.max(low, bound)
      else high = high === null ? bound : Math.min(high, bound)
    }
  }
  return { low, high }
}

/** The entries of an area threshold dictionary, keyed by threshold, with their bounds (DS-23.42). */
export function dictionaryKeys(snapshot: Snapshot, dictionary: Json): { key: string; bounds: Bounds; value: Json }[] {
  if (!isObject(dictionary)) return []
  return Object.entries(dictionary)
    .filter(([key]) => isThreshold(snapshot, key))
    .map(([key, value]) => ({ key, bounds: boundsOf(snapshot, key), value: value as Json }))
}
