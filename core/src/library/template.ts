import { generateId, singletonId } from '../neurons/ids.js'

/**
 * Where a core that creates a dataset without holding a copy keeps the template until it can write it
 * through the first node holding the data (DS-1.12). Local: never replicated.
 */
export const PENDING_TEMPLATE_ID = '_local/minderal-pending-template'

/** The id of the app neuron, derived from `core:app` like any singleton (DS-1.10, DS-11.4). */
export const APP_NEURON_ID = singletonId('core:app')

/**
 * The recommended template (DS-1.13): what the core library writes when a dataset is created, and at no
 * other time (DS-1.12). It changes freely between library versions; existing datasets keep what they got.
 * It is the app neuron and its home, where every workspace of a device starts (DS-23.31): a widget list, whose
 * widgets an empty list neuron holds (DS-28.6). Panes, tabs and workspaces are local neurons, which each device makes
 * (DS-29.16). No themes.
 */
export function recommendedTemplate(now: number = Date.now()): { readonly _id: string; readonly [key: string]: unknown }[] {
  const created = new Date(now).toISOString()
  const home = generateId('data', now)
  const items = generateId('data', now)
  return [
    { _id: items.id, '@extends': 'core:list', '@created_at': created, '@items_extend': 'core:widget' },
    { _id: home.id, '@extends': 'core:widget-list', '@created_at': created, '@name': '', '@icon': 'brain', 'core:list': items.id },
    { _id: APP_NEURON_ID, '@extends': 'core:app', '@created_at': created, 'core:neuron': home.id },
  ]
}

