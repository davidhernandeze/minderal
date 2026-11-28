import type { Element } from '@minderal/core'

/**
 * The UI definitions this core UI draws (core-ui.md UI-1.3). An element of another one is drawn as the
 * nearest of these in its chain, with the attributes that one declares; with none, as the generic element.
 */
export const SUPPORTED = [
  'core:ui-app',
  'core:ui-grid',
  'core:ui-content',
  'core:ui-form',
  'core:ui-list',
  'core:ui-table',
  'core:ui-tree',
  'core:ui-tree-row',
  'core:ui-expanded',
  'core:ui-table-row',
  'core:ui-row-options',
  'core:ui-row-fluid',
  'core:ui-row',
  'core:ui-text-input',
  'core:ui-checkbox',
  'core:ui-input',
  'core:ui-danger-button',
  'core:ui-button',
  'core:ui-flag',
  'core:ui-icon',
  'core:ui-text',
] as const

export type Supported = (typeof SUPPORTED)[number]

/** The nearest UI definition in an element's chain that this core UI draws, or undefined for none. */
export function drawnAs(element: Element): Supported | undefined {
  return element.chain.find((id): id is Supported => (SUPPORTED as readonly string[]).includes(id))
}

/** The severities a core UI shows, each as the theme variable of its name (dataset.md DS-23.26). */
export function severityClass(value: unknown): string {
  return typeof value === 'string' && ['neutral', 'info', 'success', 'warning', 'danger'].includes(value) ? `severity-${value}` : 'severity-neutral'
}
