import type { StoredNeuron } from '../../neurons/format.js'

/** The core definitions of lists (DS-22.1, DS-22.18). Their behaviour arrives with phase 6. */
export const listDefinitions: readonly StoredNeuron[] = [
  {
    _id: 'core:list',
    '@name': 'List',
    '@fields': {
      '@items_extend': { '@extends': 'core:def-id', '@default': 'core:neuron' },
      '@max_items': { '@extends': 'core:integer', '@nullable': true, '@min': 0 },
    },
  },
  {
    _id: 'core:list-entry',
    '@name': 'List entry',
    '@fields': { '@item': 'core:neuron' },
  },
  {
    _id: 'core:log-list',
    '@extends': 'core:list',
    '@name': 'Log',
    // an override: a new default for an inherited field (DS-14.13)
    '@fields': { '@items_extend': { '@default': 'core:neuron-log' } },
  },
  {
    _id: 'core:neuron-log',
    '@name': 'Log entry',
    '@fields': {
      '@event_type': 'core:neuron-log-event',
      '@message': { '@extends': 'core:string', '@max': 299 },
    },
  },
]
