import type { JsonObject, StoredNeuron } from '../../neurons/format.js'

/**
 * Queries (§25): `core:query` and its two kinds, the order of a query, `@find`, `core:live-list`, `core:to-total` and
 * composed definitions. Running them is `model/queries.ts`.
 */

const nullable = (type: string, settings: JsonObject = {}): JsonObject => ({ '@extends': type, '@nullable': true, ...settings })

export const queryDefinitions: readonly StoredNeuron[] = [
  { _id: 'core:order-list', '@extends': 'core:primitive' },
  // DS-25.27: the definitions of a neuron's chain, which conditions read to find what implements one
  { _id: 'core:representation-keys', '@extends': 'core:inline-list', '@items_extend': 'core:def-id', '@max_items': 1000, '@description': 'The keys of @to a neuron has through its chain.' },
  { _id: 'core:chain', '@extends': 'core:inline-list', '@items_extend': 'core:def-id', '@max_items': 64, '@description': 'The definitions of a chain, from the nearest to core:neuron.' },
  // DS-28.14: the kinds a widget is, its chain but the widget and the ready-made widget, which every one is
  { _id: 'core:kinds', '@extends': 'core:inline-list', '@items_extend': 'core:def-id', '@max_items': 64, '@description': 'The kinds of a chain, from the nearest, but core:neuron, core:widget and core:widget-preset.' },
  {
    // DS-25.1, DS-25.2; each kind declares its @from
    _id: 'core:query',
    '@extends': 'core:inline',
    '@fields': {
      '@where': nullable('core:condition'),
      '@order_by': nullable('core:order-list'),
      '@limit': nullable('core:integer', { '@min': 1, '@max': 10000 }),
      '@offset': { '@extends': 'core:integer', '@min': 0, '@max': 100000, '@default': 0 },
    },
  },
  { _id: 'core:query-list', '@extends': 'core:query', '@fields': { '@from': 'core:source' } },
  { _id: 'core:query-table', '@extends': 'core:query', '@fields': { '@from': 'core:def-id' } },
  // DS-25.29: the neurons of a definition, the newest first, its @from set where it is used: "all notes"
  { _id: 'core:query-of-kind', '@extends': 'core:query-table', '@description': 'Every neuron of a definition, the newest first.', '@order_by': [{ '@path': '@created_at', '@descending': true }] },
  // DS-25.15: the first neuron, or row, a query gives
  { _id: 'core:function-find', '@extends': 'core:function', '@fields': { '@query': 'core:source' } },
  // DS-25.16: a list whose items are the result of its query
  { _id: 'core:live-list', '@extends': 'core:list', '@fields': { '@query': 'core:source' } },
  {
    // DS-25.17
    _id: 'core:to-total',
    '@extends': 'core:conversion',
    '@fields': {
      '@of': 'core:source',
      '@path': 'core:member-path',
      '@operation': { '@extends': 'core:string', '@options': ['sum', 'min', 'max', 'average'] },
    },
  },
  {
    // DS-25.19: a definition whose rows are neurons of several definitions that relate
    _id: 'core:composed',
    '@fields': { '@parts': nullable('core:part-list') },
  },
  { _id: 'core:part-list', '@extends': 'core:primitive' },
]
