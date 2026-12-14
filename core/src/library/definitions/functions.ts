import type { JsonObject, StoredNeuron } from '../../neurons/format.js'

/**
 * Functions (§24): `core:function` and its parameters (DS-24.1, DS-24.2), the types of steps (DS-24.4), and the
 * core's functions (DS-24.12), whose code is in `model/functions.ts`. The definitions they run on declare them in
 * `@functions` (`functionDeclarations`); `@check` and `@return` run on anything.
 */

const nullable = (type: string, settings: JsonObject = {}): JsonObject => ({ '@extends': type, '@nullable': true, ...settings })
const message = (): JsonObject => ({ '@extends': 'core:string', '@max': 299 })
const place = (settings: JsonObject = {}): JsonObject => ({ '@extends': 'core:string', '@options': ['first', 'last'], '@default': 'last', ...settings })
const values = (): JsonObject => ({ '@extends': 'core:value-dictionary', '@default': {} })

export const functionDefinitions: readonly StoredNeuron[] = [
  // the types of DS-24.4
  { _id: 'core:step', '@extends': 'core:primitive' },
  { _id: 'core:step-list', '@extends': 'core:inline-list', '@items_extend': 'core:step', '@max_items': 64 },
  { _id: 'core:value-dictionary', '@extends': 'core:primitive' },

  {
    // DS-24.1, DS-24.2
    _id: 'core:function',
    '@extends': 'core:inline',
    '@fields': {
      '@runs_on': { '@extends': 'core:def-id', '@default': 'core:neuron' },
      '@steps': nullable('core:step-list'),
      '@if': nullable('core:condition'),
      '@of': nullable('core:source'),
      '@each': nullable('core:member-name'),
      '@result': nullable('core:member-name'),
      '@optional': { '@extends': 'core:boolean', '@default': false },
      '@report': nullable('core:string', { '@max': 299 }),
    },
  },
  {
    // DS-24.24, DS-24.27
    _id: 'core:async-function',
    '@extends': 'core:function',
    '@fields': { '@timeout': { '@extends': 'core:integer', '@min': 1, '@max': 3600, '@default': 60 } },
  },

  {
    // capabilities.md CP-2.1: asks a node for a capability; its result is the capability's, read as a value
    _id: 'core:function-ask',
    '@extends': 'core:async-function',
    '@fields': { '@capability': 'core:capability-id', '@on': nullable('core:node'), '@args': nullable('core:primitive') },
  },

  // DS-24.12: the core's functions, each with its own parameters
  { _id: 'core:function-set', '@extends': 'core:function', '@fields': { '@values': values() } },
  // DS-29.12: with @local, a local neuron of this device
  { _id: 'core:function-create', '@extends': 'core:function', '@fields': { '@definition': 'core:def-id', '@values': values(), '@local': { '@extends': 'core:boolean', '@default': false } } },
  { _id: 'core:function-delete', '@extends': 'core:function' },
  { _id: 'core:function-restore', '@extends': 'core:function', '@fields': { '@id': 'core:data-neuron-id' } },
  { _id: 'core:function-log', '@extends': 'core:function', '@fields': { '@event_type': nullable('core:neuron-log-event'), '@message': message() } },
  { _id: 'core:function-add', '@extends': 'core:function', '@runs_on': 'core:list', '@fields': { '@item': 'core:neuron', '@place': place() } },
  {
    _id: 'core:function-add-new',
    '@extends': 'core:function',
    '@runs_on': 'core:list',
    '@fields': { '@definition': nullable('core:def-id'), '@values': values(), '@own': { '@extends': 'core:boolean', '@default': false }, '@place': place() },
  },
  { _id: 'core:function-remove', '@extends': 'core:function', '@runs_on': 'core:list', '@fields': { '@item': 'core:neuron' } },
  {
    _id: 'core:function-move',
    '@extends': 'core:function',
    '@runs_on': 'core:list',
    '@fields': { '@item': 'core:neuron', '@place': place({ '@nullable': true, '@default': null }), '@before': nullable('core:neuron'), '@after': nullable('core:neuron') },
  },
  { _id: 'core:function-increment', '@extends': 'core:function', '@runs_on': 'core:number', '@fields': { '@by': { '@extends': 'core:number', '@default': 1 } } },
  { _id: 'core:function-decrement', '@extends': 'core:function', '@runs_on': 'core:number', '@fields': { '@by': { '@extends': 'core:number', '@default': 1 } } },
  { _id: 'core:function-toggle', '@extends': 'core:function', '@runs_on': 'core:boolean' },
  { _id: 'core:function-check', '@extends': 'core:function', '@fields': { '@that': 'core:condition', '@message': message() } },
  { _id: 'core:function-return', '@extends': 'core:function', '@fields': { '@value': nullable('core:primitive') } },
  // DS-29.6, DS-29.7: local values, written at once on this device
  { _id: 'core:function-set-local', '@extends': 'core:function', '@fields': { '@neuron': 'core:neuron-id', '@values': values() } },
  // DS-29.13: an item added last to, or taken last from, an inline list of local values or of a local neuron
  { _id: 'core:function-push-local', '@extends': 'core:function', '@fields': { '@neuron': 'core:neuron-id', '@field': 'core:string', '@value': nullable('core:primitive') } },
  { _id: 'core:function-pop-local', '@extends': 'core:function', '@fields': { '@neuron': 'core:neuron-id', '@field': 'core:string' } },
  // DS-24.30: a field of its own added to a data neuron, of one of a few kinds, named as a person writes it
  {
    _id: 'core:function-add-field',
    '@extends': 'core:function',
    '@fields': {
      // DS-24.30: none for a field keyed by its type
      '@name': { '@extends': 'core:string', '@max': 100, '@nullable': true },
      '@kind': { '@extends': 'core:field-kind', '@default': 'text' },
      // DS-24.30: what a relation names, or a list holds; null for any ready-made widget
      '@target': nullable('core:def-id'),
      '@required': { '@extends': 'core:boolean', '@default': false },
      '@value': nullable('core:primitive'),
      // DS-24.30: a definition of the dataset to add it to instead, as a preset editor does (DS-28.16)
      '@definition': nullable('core:def-neuron-id'),
    },
  },
  // DS-24.35: whether a field a definition of the dataset declares must be given
  {
    _id: 'core:function-set-field-required',
    '@extends': 'core:function',
    '@fields': { '@definition': 'core:def-neuron-id', '@field': 'core:member-name', '@required': { '@extends': 'core:boolean', '@default': true } },
  },
  // DS-24.36: a field a definition of the dataset declares, taken away
  { _id: 'core:function-remove-field', '@extends': 'core:function', '@fields': { '@definition': 'core:def-neuron-id', '@field': 'core:member-name' } },
  {
    // DS-24.34: a widget made a neuron of a new definition of the dataset, which its fields of its own make
    _id: 'core:function-consolidate',
    '@extends': 'core:function',
    '@runs_on': 'core:widget-preset',
    '@fields': {
      '@name': { '@extends': 'core:string', '@max': 299 },
      '@icon': nullable('core:icon'),
      '@off': { '@extends': 'core:integer', '@min': 0, '@max': 64, '@default': 0 },
      '@removed': { '@extends': 'core:inline-list', '@items_extend': 'core:string', '@max_items': 256, '@default': [] },
      '@required': { '@extends': 'core:inline-list', '@items_extend': 'core:string', '@max_items': 256, '@default': [] },
    },
  },
  {
    // DS-24.33: a neuron added to the list a field names, the list made the first time
    _id: 'core:function-add-item',
    '@extends': 'core:function',
    '@fields': { '@field': { '@extends': 'core:string', '@max': 300 }, '@item': 'core:data-neuron-id' },
  },
  // DS-24.31: a mark of a data neuron put in a neuron string of the neuron, where a person places it
  {
    _id: 'core:function-mention',
    '@extends': 'core:function',
    '@fields': {
      '@field': 'core:member-name',
      '@target': 'core:data-neuron-id',
      '@at': { '@extends': 'core:integer', '@min': 0, '@max': 100000 },
      // the field of @target the mark reads, or its name
      '@reads': nullable('core:member-name'),
    },
  },
  // DS-30.12: a markdown text written to the sections of a list, only what changed
  { _id: 'core:function-set-markdown', '@extends': 'core:function', '@runs_on': 'core:list', '@fields': { '@text': nullable('core:markdown'), '@base': nullable('core:markdown') } },
  {
    // DS-24.32: a new neuron of a definition, which a field of the neuron then names
    _id: 'core:function-set-new',
    '@extends': 'core:function',
    '@fields': { '@field': 'core:member-name', '@definition': 'core:def-id', '@values': values() },
  },
  { _id: 'core:function-remove-local', '@extends': 'core:function', '@fields': { '@neuron': 'core:neuron-id', '@field': 'core:string', '@value': nullable('core:primitive') } },
  {
    _id: 'core:function-navigate',
    '@extends': 'core:function',
    '@fields': { '@router': nullable('core:neuron-id'), '@neuron': { '@extends': 'core:data-neuron-id', '@nullable': true }, '@query': nullable('core:source'), '@ui': { '@extends': 'core:ui-id', '@default': 'core:ui' }, '@trace': { '@extends': 'core:boolean', '@default': false }, '@root': { '@extends': 'core:boolean', '@default': false }, '@back': { '@extends': 'core:boolean', '@default': false } },
  },
]

/** The core functions each definition declares in `@functions`, under their names (DS-24.12, DS-24.22). */
export const functionDeclarations: ReadonlyMap<string, JsonObject> = new Map<string, JsonObject>([
  ['core:neuron', { '@add_field': 'core:function-add-field()', '@set': 'core:function-set()', '@create': 'core:function-create()', '@delete': 'core:function-delete()', '@restore': 'core:function-restore()', '@log': 'core:function-log()', '@mention': 'core:function-mention()', '@set_new': 'core:function-set-new()', '@add_item': 'core:function-add-item()', '@consolidate': 'core:function-consolidate()', '@set_field_required': 'core:function-set-field-required()', '@remove_field': 'core:function-remove-field()' }],
  ['core:list', { '@add': 'core:function-add()', '@add_new': 'core:function-add-new()', '@remove': 'core:function-remove()', '@move': 'core:function-move()', '@set_markdown': 'core:function-set-markdown()' }],
  ['core:number', { '@increment': 'core:function-increment()', '@decrement': 'core:function-decrement()' }],
  ['core:boolean', { '@toggle': 'core:function-toggle()' }],
])

/** The core functions every function path MAY name, on anything (DS-24.12). */
export const ANYWHERE: ReadonlyMap<string, string> = new Map([
  ['@check', 'core:function-check'],
  ['@return', 'core:function-return'],
  // DS-25.15
  ['@find', 'core:function-find'],
  // DS-29.6, DS-29.7
  ['@set_local', 'core:function-set-local'],
  ['@navigate', 'core:function-navigate'],
  // DS-29.13
  ['@push_local', 'core:function-push-local'],
  ['@pop_local', 'core:function-pop-local'],
  ['@remove_local', 'core:function-remove-local'],
])
