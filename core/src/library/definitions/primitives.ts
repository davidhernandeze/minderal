import type { JsonObject, StoredNeuron } from '../../neurons/format.js'

/**
 * The core primitives (§21, DS-20.9–20.11, DS-20.16, DS-22.18, DS-24.4) with their parameters and the
 * values they set. Their parsers, conversions and `@to` entries are code, and arrive with phase 2 and
 * phase 5. Keys of `@fields` here are parameters (DS-8.14); keys at the root set inherited parameters and
 * `@default` (DS-14.6).
 */

const nullable = (type: string, settings: JsonObject = {}): JsonObject => ({ '@extends': type, '@nullable': true, ...settings })

export const primitiveDefinitions: readonly StoredNeuron[] = [
  {
    _id: 'core:primitive',
    '@extends': 'core:inline',
    '@name': 'Primitive',
    '@fields': { '@use_default_on_null': { '@extends': 'core:boolean', '@default': false } },
  },
  { _id: 'core:null', '@extends': 'core:primitive', '@name': 'Null' },

  // Text (DS-21.6–21.14)
  {
    _id: 'core:string',
    '@extends': 'core:primitive',
    '@name': 'Text',
    '@default': '',
    '@fields': {
      '@multiline': { '@extends': 'core:boolean', '@default': false },
      // provisional @max_items and item type: see the workshop questions in docs/implementation.md
      '@remove_any_other_special_characters': nullable('core:inline-list', { '@items_extend': 'core:string', '@max_items': 1000 }),
      '@trim': { '@extends': 'core:boolean', '@default': false },
      '@slice': nullable('core:integer', { '@min': 0 }),
      '@max': { '@extends': 'core:integer', '@default': 1000, '@min': 0, '@max': 100000 },
      '@min': nullable('core:integer', { '@min': 0 }),
      '@options': nullable('core:inline-list', { '@items_extend': 'core:string', '@max_items': 1000 }),
    },
  },
  { _id: 'core:email', '@extends': 'core:string', '@name': 'Email', '@trim': true, '@max': 254 },
  { _id: 'core:url', '@extends': 'core:string', '@name': 'URL', '@trim': true, '@max': 2000 },
  { _id: 'core:uppercase', '@extends': 'core:string', '@name': 'Uppercase', '@multiline': true, '@max': 100000 },
  { _id: 'core:lowercase', '@extends': 'core:string', '@name': 'Lowercase', '@multiline': true, '@max': 100000 },
  { _id: 'core:json', '@extends': 'core:string', '@name': 'JSON', '@multiline': true, '@max': 100000 },
  { _id: 'core:base64', '@extends': 'core:string', '@name': 'Base64', '@multiline': true, '@max': 100000 },
  { _id: 'core:time', '@extends': 'core:string', '@name': 'Time' },
  { _id: 'core:color', '@extends': 'core:string', '@name': 'Color', '@trim': true, '@default': '#808080' },
  { _id: 'core:theme-color', '@extends': 'core:string', '@name': 'Theme color' },

  // Booleans and numbers (DS-21.15–21.18, DS-21.22)
  { _id: 'core:boolean', '@extends': 'core:primitive', '@name': 'Boolean', '@default': false },
  {
    _id: 'core:number',
    '@extends': 'core:primitive',
    '@name': 'Number',
    '@default': 0,
    '@fields': { '@min': nullable('core:number'), '@max': nullable('core:number') },
  },
  { _id: 'core:integer', '@extends': 'core:number', '@name': 'Integer' },
  { _id: 'core:small-int', '@extends': 'core:integer', '@name': 'Small integer', '@min': -32768, '@max': 32767 },
  { _id: 'core:year', '@extends': 'core:integer', '@name': 'Year', '@min': 1, '@max': 9999 },
  { _id: 'core:month', '@extends': 'core:integer', '@name': 'Month', '@min': 1, '@max': 12 },
  { _id: 'core:day', '@extends': 'core:integer', '@name': 'Day', '@min': 1, '@max': 31 },
  { _id: 'core:count', '@extends': 'core:integer', '@name': 'Count', '@min': 0 },
  {
    _id: 'core:decimal',
    '@extends': 'core:primitive',
    '@name': 'Decimal',
    '@default': '0',
    '@fields': {
      '@decimals': nullable('core:integer', { '@min': 0, '@max': 20 }),
      '@min': nullable('core:decimal'),
      '@max': nullable('core:decimal'),
    },
  },

  // Time (DS-21.19–21.21)
  {
    _id: 'core:timestamp',
    '@extends': 'core:primitive',
    '@name': 'Timestamp',
    '@fields': { '@min': nullable('core:timestamp'), '@max': nullable('core:timestamp') },
  },
  {
    _id: 'core:date',
    '@extends': 'core:primitive',
    '@name': 'Date',
    '@fields': { '@min': nullable('core:date'), '@max': nullable('core:date') },
  },

  // Lists and dictionaries (DS-14.4, DS-21.23–21.24): `@max_items` has no default, so every use sets it
  {
    _id: 'core:inline-list',
    '@extends': 'core:primitive',
    '@name': 'Inline list',
    '@default': [],
    '@fields': {
      '@max_items': { '@extends': 'core:integer', '@min': 0, '@max': 1000 },
      '@items_extend': { '@extends': 'core:def-id', '@default': 'core:primitive' },
    },
  },
  {
    _id: 'core:inline-dictionary',
    '@extends': 'core:primitive',
    '@name': 'Inline dictionary',
    '@default': {},
    '@fields': {
      '@max_items': { '@extends': 'core:integer', '@min': 0, '@max': 1000 },
      '@values_extend': { '@extends': 'core:def-id', '@default': 'core:primitive' },
    },
  },

  // Ids, names and positions (DS-20.6, DS-20.9, DS-20.16)
  { _id: 'core:neuron-id', '@extends': 'core:string', '@name': 'Neuron id' },
  { _id: 'core:def-id', '@extends': 'core:neuron-id', '@name': 'Definition id' },
  { _id: 'core:def-key', '@extends': 'core:def-id', '@name': 'Core definition id' },
  { _id: 'core:def-neuron-id', '@extends': 'core:def-id', '@name': 'Custom definition id' },
  { _id: 'core:data-neuron-id', '@extends': 'core:neuron-id', '@name': 'Data neuron id' },
  { _id: 'core:def-name', '@extends': 'core:string', '@name': 'Definition name', '@max': 100 },
  { _id: 'core:position', '@extends': 'core:string', '@name': 'Position', '@min': 1, '@max': 256 },
  { _id: 'core:neuron-log-event', '@extends': 'core:string', '@name': 'Log event' },

  // Declarations and member paths (DS-20.10, DS-20.11, DS-21.4, DS-24.4)
  { _id: 'core:field-declaration', '@extends': 'core:primitive', '@name': 'Field declaration' },
  { _id: 'core:representation-declaration', '@extends': 'core:primitive', '@name': 'Representation declaration' },
  { _id: 'core:from-declaration', '@extends': 'core:primitive', '@name': 'From declaration' },
  { _id: 'core:function-declaration', '@extends': 'core:primitive', '@name': 'Function declaration' },
  {
    _id: 'core:field-dictionary',
    '@extends': 'core:inline-dictionary',
    '@name': 'Field declarations',
    '@values_extend': 'core:field-declaration',
    '@max_items': 256,
  },
  {
    _id: 'core:representation-dictionary',
    '@extends': 'core:inline-dictionary',
    '@name': 'Representations',
    '@values_extend': 'core:representation-declaration',
    '@max_items': 64,
  },
  {
    _id: 'core:from-dictionary',
    '@extends': 'core:inline-dictionary',
    '@name': 'Conversions',
    '@values_extend': 'core:from-declaration',
    '@max_items': 64,
  },
  {
    _id: 'core:function-dictionary',
    '@extends': 'core:inline-dictionary',
    '@name': 'Functions',
    '@values_extend': 'core:function-declaration',
    '@max_items': 256,
  },
  { _id: 'core:member-path', '@extends': 'core:string', '@name': 'Member path' },
  {
    _id: 'core:member-path-list',
    '@extends': 'core:inline-list',
    '@name': 'Member paths',
    '@items_extend': 'core:member-path',
    '@max_items': 32,
  },
]
