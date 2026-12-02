import type { StoredNeuron } from '../../neurons/format.js'

/** The core definitions of lists (DS-22.1, DS-22.18). Their behaviour arrives with phase 6. */
export const listDefinitions: readonly StoredNeuron[] = [
  {
    _id: 'core:list',
    '@fields': {
      '@items_extend': { '@extends': 'core:def-id', '@default': 'core:neuron' },
      '@max_items': { '@extends': 'core:integer', '@nullable': true, '@min': 0 },
    },
    // DS-22.13: null reads as an empty list, so a neuron that requires one gets its own when it is saved
    '@from': { 'core:null': { '@extends': 'core:parse-values', '@values': [{ '@equals': null, '@then': {} }] } },
  },
  {
    _id: 'core:list-entry',
    '@fields': { '@item': 'core:neuron' },
  },
  {
    _id: 'core:log-list',
    '@extends': 'core:list',
    // an override: a new default for an inherited field (DS-14.13)
    '@fields': { '@items_extend': { '@default': 'core:neuron-log' } },
  },
  {
    _id: 'core:neuron-log',
    '@fields': {
      '@event_type': 'core:neuron-log-event',
      '@message': { '@extends': 'core:string', '@max': 299 },
      // DS-27.9
      '@triggered_by': { '@extends': 'core:user', '@nullable': true },
    },
  },
]
