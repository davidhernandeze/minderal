import type { JsonObject, StoredNeuron } from '../../neurons/format.js'

/**
 * The core primitives (§21, DS-20.9–20.11, DS-20.16, DS-22.18, DS-24.4) with their parameters and the
 * values they set. Their parsers, conversions and `@to` entries are code. Keys of `@fields` here are parameters (DS-8.14); keys at the root set inherited parameters and
 * `@default` (DS-14.6).
 */

const nullable = (type: string, settings: JsonObject = {}): JsonObject => ({ '@extends': type, '@nullable': true, ...settings })

export const primitiveDefinitions: readonly StoredNeuron[] = [
  {
    _id: 'core:primitive',
    '@extends': 'core:inline',
    // DS-29.1: a local field keeps its value on each device, never in the neuron; DS-29.14: one in every workspace, if device-wide
    '@fields': {
      '@use_default_on_null': { '@extends': 'core:boolean', '@default': false },
      '@local': { '@extends': 'core:boolean', '@default': false },
      '@device_wide': { '@extends': 'core:boolean', '@default': false },
    },
  },
  { _id: 'core:null', '@extends': 'core:primitive' },

  // Text (DS-21.6–21.14)
  {
    _id: 'core:string',
    '@extends': 'core:primitive',
    // no default of its own: an optional text says so with @nullable or its own @default (DS-21.1)
    '@fields': {
      '@multiline': { '@extends': 'core:boolean', '@default': false },
      // one-character strings, up to 1,000 of them (DS-21.6)
      '@remove_any_other_special_characters': nullable('core:inline-list', { '@items_extend': 'core:string', '@max_items': 1000 }),
      '@trim': { '@extends': 'core:boolean', '@default': false },
      '@slice': nullable('core:integer', { '@min': 0 }),
      // DS-21.6: null for no limit but the size of the neuron (DS-5.6)
      '@max': { '@extends': 'core:integer', '@default': 1000, '@min': 0, '@max': 100000, '@nullable': true },
      '@min': nullable('core:integer', { '@min': 0 }),
      '@options': nullable('core:inline-list', { '@items_extend': 'core:string', '@max_items': 1000 }),
    },
  },
  { _id: 'core:email', '@extends': 'core:string', '@trim': true, '@max': 254 },
  { _id: 'core:url', '@extends': 'core:string', '@trim': true, '@max': 2000 },
  { _id: 'core:uppercase', '@extends': 'core:string', '@multiline': true, '@max': 100000 },
  { _id: 'core:lowercase', '@extends': 'core:string', '@multiline': true, '@max': 100000 },
  { _id: 'core:json', '@extends': 'core:string', '@multiline': true, '@max': 100000 },
  { _id: 'core:base64', '@extends': 'core:string', '@multiline': true, '@max': 100000 },
  { _id: 'core:time', '@extends': 'core:string' },
  // DS-21.27: text that names data neurons by marks, which a core UI shows as links
  { _id: 'core:neuron-string', '@extends': 'core:string', '@multiline': true, '@max': 100000 },
  // DS-30.10: a neuron string read as markdown (§30), with no limit but the size of the neuron (DS-21.6)
  { _id: 'core:markdown', '@extends': 'core:neuron-string', '@max': null },
  { _id: 'core:color', '@extends': 'core:string', '@trim': true, '@default': '#808080' },
  { _id: 'core:theme-color', '@extends': 'core:string' },
  // DS-21.28: a place on Earth, in degrees: { "lat": …, "lng": … }
  { _id: 'core:location', '@extends': 'core:primitive', '@description': 'A place on Earth, its latitude and longitude in degrees.' },

  // Booleans and numbers (DS-21.15–21.18, DS-21.22)
  { _id: 'core:boolean', '@extends': 'core:primitive', '@default': false },
  {
    _id: 'core:number',
    '@extends': 'core:primitive',
    '@fields': { '@min': nullable('core:number'), '@max': nullable('core:number') },
  },
  { _id: 'core:integer', '@extends': 'core:number' },
  { _id: 'core:small-int', '@extends': 'core:integer', '@min': -32768, '@max': 32767 },
  { _id: 'core:year', '@extends': 'core:integer', '@min': 1, '@max': 9999 },
  { _id: 'core:month', '@extends': 'core:integer', '@min': 1, '@max': 12 },
  { _id: 'core:day', '@extends': 'core:integer', '@min': 1, '@max': 31 },
  { _id: 'core:count', '@extends': 'core:integer', '@min': 0 },
  // DS-16.12: whether a list holds nothing
  { _id: 'core:empty', '@extends': 'core:boolean' },
  { _id: 'core:not', '@extends': 'core:boolean' },
  // DS-24.30: what a field a person adds is: a value of a kind, a relation to a neuron, or a list of them
  { _id: 'core:field-kind', '@extends': 'core:string', '@max': 20, '@options': ['text', 'long_text', 'number', 'yes_no', 'date', 'year_date', 'location', 'relation', 'list'] },
  { _id: 'core:field-takes-target', '@extends': 'core:boolean' },
  { _id: 'core:library', '@extends': 'core:boolean' },
  { _id: 'core:field-takes-value', '@extends': 'core:boolean' },
  {
    _id: 'core:decimal',
    '@extends': 'core:primitive',
    '@fields': {
      '@decimals': nullable('core:integer', { '@min': 0, '@max': 20 }),
      '@min': nullable('core:decimal'),
      '@max': nullable('core:decimal'),
    },
  },

  // Time (DS-21.19–21.21, DS-21.29)
  {
    _id: 'core:timestamp',
    '@extends': 'core:primitive',
    '@fields': { '@min': nullable('core:timestamp'), '@max': nullable('core:timestamp') },
  },
  {
    _id: 'core:date',
    '@extends': 'core:primitive',
    '@fields': { '@min': nullable('core:date'), '@max': nullable('core:date') },
  },
  // DS-21.29: a day of every year, a month and a day with no year, as a birthday
  {
    _id: 'core:year-date',
    '@extends': 'core:primitive',
    '@fields': { '@min': nullable('core:year-date'), '@max': nullable('core:year-date') },
  },

  // Lists and dictionaries (DS-14.4, DS-21.23–21.24): `@max_items` has no default, so every use sets it
  {
    _id: 'core:inline-list',
    '@extends': 'core:primitive',
    '@default': [],
    '@fields': {
      '@max_items': { '@extends': 'core:integer', '@min': 0, '@max': 1000 },
      '@items_extend': { '@extends': 'core:def-id', '@default': 'core:primitive' },
    },
  },
  {
    _id: 'core:inline-dictionary',
    '@extends': 'core:primitive',
    '@default': {},
    '@fields': {
      '@max_items': { '@extends': 'core:integer', '@min': 0, '@max': 1000 },
      '@values_extend': { '@extends': 'core:def-id', '@default': 'core:primitive' },
      // the primitive each key is parsed into, which implements core:string (DS-21.23)
      '@keys_extend': { '@extends': 'core:def-id', '@default': 'core:string' },
    },
  },

  // Ids, names and positions (DS-20.6, DS-20.9, DS-20.16)
  { _id: 'core:neuron-id', '@extends': 'core:string' },
  { _id: 'core:def-id', '@extends': 'core:neuron-id' },
  { _id: 'core:def-key', '@extends': 'core:def-id' },
  { _id: 'core:def-neuron-id', '@extends': 'core:def-id' },
  { _id: 'core:data-neuron-id', '@extends': 'core:neuron-id' },
  // DS-29.12: a local neuron, kept by one device; a router of the app is one
  { _id: 'core:local-neuron-id', '@extends': 'core:neuron-id' },
  { _id: 'core:workspace-id', '@extends': 'core:local-neuron-id' },
  { _id: 'core:tab-id', '@extends': 'core:local-neuron-id' },
  { _id: 'core:pane-id', '@extends': 'core:local-neuron-id' },
  { _id: 'core:def-name', '@extends': 'core:string', '@max': 100 },
  { _id: 'core:position', '@extends': 'core:string', '@min': 1, '@max': 256 },
  { _id: 'core:neuron-log-event', '@extends': 'core:string' },
  // DS-29.10: a step of a breadcrumb, the neuron and what it was called then, and as a crumb shows, its icon; a
  // breadcrumb, at most 64 of them
  { _id: 'core:crumb', '@extends': 'core:inline-dictionary', '@values_extend': 'core:string', '@max_items': 3 },
  { _id: 'core:breadcrumb', '@extends': 'core:inline-list', '@items_extend': 'core:crumb', '@max_items': 64 },
  // DS-29.10: whether a breadcrumb says no more than the title below it: nothing, or one neuron alone, not a root
  { _id: 'core:breadcrumb-quiet', '@extends': 'core:boolean' },

  // Declarations and member paths (DS-20.10, DS-20.11, DS-21.4, DS-24.4)
  { _id: 'core:field-declaration', '@extends': 'core:primitive' },
  { _id: 'core:representation-declaration', '@extends': 'core:primitive' },
  { _id: 'core:from-declaration', '@extends': 'core:primitive' },
  { _id: 'core:function-declaration', '@extends': 'core:primitive' },
  {
    _id: 'core:field-dictionary',
    '@extends': 'core:inline-dictionary',
    '@values_extend': 'core:field-declaration',
    '@max_items': 256,
  },
  {
    _id: 'core:representation-dictionary',
    '@extends': 'core:inline-dictionary',
    '@values_extend': 'core:representation-declaration',
    '@max_items': 64,
  },
  {
    _id: 'core:from-dictionary',
    '@extends': 'core:inline-dictionary',
    '@values_extend': 'core:from-declaration',
    '@max_items': 64,
  },
  {
    _id: 'core:function-dictionary',
    '@extends': 'core:inline-dictionary',
    '@values_extend': 'core:function-declaration',
    '@max_items': 256,
  },
  { _id: 'core:member-path', '@extends': 'core:string' },
  {
    _id: 'core:member-path-list',
    '@extends': 'core:inline-list',
    '@items_extend': 'core:member-path',
    '@max_items': 32,
  },
]
