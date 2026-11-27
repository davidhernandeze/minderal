import { singletonId } from '../neurons/ids.js'

/**
 * Where a core that creates a dataset without holding a copy keeps the template until it can write it
 * through the first node holding the data (a decided gap of docs/implementation.md). Local: never replicated.
 */
export const PENDING_TEMPLATE_ID = '_local/minderal-pending-template'

/** The id of the app neuron, derived from `core:app` like any singleton (DS-1.10, DS-11.4). */
export const APP_NEURON_ID = singletonId('core:app')

/**
 * The recommended template (DS-1.13): what the core library writes when a dataset is created, and at no
 * other time (DS-1.12). It changes freely between library versions; existing datasets keep what they got.
 * For now it is the app neuron alone, with no home, menu or themes.
 */
export function recommendedTemplate(now: number = Date.now()): { readonly _id: string; readonly [key: string]: unknown }[] {
  return [{ _id: APP_NEURON_ID, '@extends': 'core:app', '@created_at': new Date(now).toISOString() }]
}
