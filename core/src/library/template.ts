import { generateId, listEntryId, singletonId } from '../neurons/ids.js'
import { positionBetween } from '../model/positions.js'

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
 * widgets an empty list neuron holds (DS-28.6); and its favorites, which hold the home (DS-28.8). Panes, tabs and
 * workspaces are local neurons, which each device makes (DS-29.16). No themes.
 */
export function recommendedTemplate(now: number = Date.now()): { readonly _id: string; readonly [key: string]: unknown }[] {
  const created = new Date(now).toISOString()
  const home = generateId('data', now)
  const items = generateId('data', now)
  const favorites = generateId('data', now)
  const kept = generateId('data', now)
  return [
    { _id: items.id, '@extends': 'core:list', '@created_at': created, '@items_extend': 'core:widget' },
    { _id: home.id, '@extends': 'core:widget-folder', '@created_at': created, '@name': 'mind.', '@icon': 'brain', 'core:list': items.id },
    { _id: kept.id, '@extends': 'core:list', '@created_at': created },
    // positioned, as an entry added to a list is (DS-22.6), so a favorite added later comes after the home
    { _id: listEntryId(kept.id, home.id), '@extends': 'core:list-entry', '@created_at': created, '@parent': kept.id, '@item': home.id, '@position': positionBetween(null, null) as string },
    { _id: favorites.id, '@extends': 'core:widget-favorites', '@created_at': created, 'core:list': kept.id },
    { _id: APP_NEURON_ID, '@extends': 'core:app', '@created_at': created, 'core:neuron': home.id, 'core:widget-favorites': favorites.id },
  ]
}

