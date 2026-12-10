import type { Element, HoldsFor, Size } from '@minderal/core'

/**
 * Sizes as a core UI measures them (core-ui.md §5): every length in rem, the base size being the root font
 * size, which follows the browser's default text size unless a person sets another (UI-5.1, UI-5.2).
 */

/** The base size: 1 rem in CSS px. */
export function baseSize(): number {
  const size = Number.parseFloat(getComputedStyle(document.documentElement).fontSize)
  return Number.isFinite(size) && size > 0 ? size : 16
}

/** A container measured in rem, its length divided by the base size (UI-5.4). */
export function measure(node: HTMLElement, base: number): Size {
  return { width: round(node.clientWidth / base), height: round(node.clientHeight / base) }
}

/** Sizes that choose the same layout: a hundredth of a rem apart at most. */
export function sameSize(one: Size, other: Size): boolean {
  return Math.abs(one.width - other.width) < 0.01 && Math.abs(one.height - other.height) < 0.01
}

/**
 * The size of the window given at start, in logical px, from `?window=WIDTHxHEIGHT` in the address (UI-5.6).
 * The core UI then draws as for that size, whatever the device.
 */
export function windowSetting(search: string): { width: number; height: number } | undefined {
  const value = new URLSearchParams(search).get('window')
  const match = value === null ? null : /^(\d{2,5})x(\d{2,5})$/.exec(value)
  if (match === null) return undefined
  return { width: Number(match[1]), height: Number(match[2]) }
}

/**
 * Whether a size is within the range a part holds for (core-ui.md UI-4.1, UI-5.7): the least bounds included, the
 * greatest excluded. A part with no range holds for no other size than its own.
 */
export function within(size: Size, holds: HoldsFor | undefined): boolean {
  if (holds === undefined) return false
  const meets = (length: number, min: number | null, max: number | null): boolean => (min === null || length >= min) && (max === null || length < max)
  return meets(size.width, holds.min_width, holds.max_width) && meets(size.height, holds.min_height, holds.max_height)
}

/**
 * Whether a part was asked for at an address that leads to nothing now (dataset.md DS-23.30): what held it changed since
 * it was drawn, as when a person switches tabs, and what holds it is being drawn again, without it. Not an error to
 * show: what is shown stays until then (core-ui.md UI-4.4).
 */
export function isGone(element: Element | null | undefined): boolean {
  return element !== null && element !== undefined && element.ui === null && (element.error ?? []).some((one) => one.rule === 'DS-23.30' && one.values['reason'] === 'nothing at that address')
}

/** Whether a part was left out because no area threshold fits its space (dataset.md DS-26.11). */
export function doesNotFit(element: Element): boolean {
  return element.ui === null && (element.error ?? []).some((one) => one.values['reason'] === 'does_not_fit')
}

function round(value: number): number {
  return Math.round(value * 100) / 100
}
