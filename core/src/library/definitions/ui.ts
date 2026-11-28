import type { JsonObject, StoredNeuron } from '../../neurons/format.js'

/**
 * The core's UI definitions and the primitives of their attributes (DS-23.25, DS-23.26). Attributes are
 * the parameters of a UI definition (DS-23.1, DS-8.14), declared in `@fields`; what nothing sets reads
 * the `@default` its declaration gives, or `null` when nullable, and is otherwise required (DS-23.10,
 * DS-23.13, gap 11).
 */

const nullable = (type: string, settings: JsonObject = {}): JsonObject => ({ '@extends': type, '@nullable': true, ...settings })
/** Every `@text` is multiline, up to 100,000 characters, and has no default: an element's text is required (DS-23.26). */
const text: JsonObject = { '@extends': 'core:string', '@multiline': true, '@max': 100000 }
const severity: JsonObject = { '@extends': 'core:severity', '@default': 'neutral' }

const flag = (): JsonObject => ({ '@extends': 'core:boolean', '@default': false })
const slots = (min: number, fallback: number): JsonObject => ({ '@extends': 'core:integer', '@min': min, '@max': 12, '@default': fallback })

export const uiPrimitiveDefinitions: readonly StoredNeuron[] = [
  { _id: 'core:source', '@extends': 'core:primitive' },
  { _id: 'core:event', '@extends': 'core:primitive' },
  // DS-23.23: null, a source, or { "@inverse": name }
  { _id: 'core:branches', '@extends': 'core:primitive' },
  { _id: 'core:member-name', '@extends': 'core:string' },
  { _id: 'core:ui-id', '@extends': 'core:def-id' },
  { _id: 'core:icon', '@extends': 'core:string', '@max': 64 },
  { _id: 'core:size', '@extends': 'core:number', '@min': 0, '@max': 256 },
  {
    _id: 'core:severity',
    '@extends': 'core:string',
    '@options': ['neutral', 'info', 'success', 'warning', 'danger'],
    '@default': 'neutral',
  },
  // DS-25.6, brought forward for core:to-choice (DS-17.22)
  { _id: 'core:condition', '@extends': 'core:primitive' },
]

export const uiDefinitions: readonly StoredNeuron[] = [
  {
    _id: 'core:ui',
    '@extends': 'core:inline',
    '@description': 'The context for anywhere.',
    '@fields': {
      '@of': nullable('core:source'),
      '@order': { '@extends': 'core:number', '@default': 0 },
      '@hidden': { '@extends': 'core:boolean', '@default': false },
      '@color': nullable('core:theme-color'),
      '@background': nullable('core:theme-color'),
    },
  },
  { _id: 'core:ui-row', '@extends': 'core:ui', '@description': 'Children side by side.', '@fields': { '@click': nullable('core:event') } },
  { _id: 'core:ui-row-fluid', '@extends': 'core:ui-row', '@description': 'A row that continues on another line.' },
  { _id: 'core:ui-tree-row', '@extends': 'core:ui-row', '@description': 'A node of a tree.' },
  { _id: 'core:ui-row-options', '@extends': 'core:ui', '@description': 'What a person can do with a row.' },
  { _id: 'core:ui-expanded', '@extends': 'core:ui', '@description': 'The inside of an open node.' },
  { _id: 'core:ui-text', '@extends': 'core:ui', '@description': 'Text.', '@fields': { '@text': text } },
  {
    _id: 'core:ui-icon',
    '@extends': 'core:ui',
    '@description': "A picture from the core UI's own set.",
    '@fields': { '@icon': 'core:icon', '@text': text },
  },
  { _id: 'core:ui-flag', '@extends': 'core:ui', '@description': 'A short mark.', '@fields': { '@text': text, '@severity': severity } },
  {
    _id: 'core:ui-button',
    '@extends': 'core:ui',
    '@description': 'A button.',
    '@fields': { '@text': text, '@click': 'core:event', '@severity': severity, '@disabled': { '@extends': 'core:boolean', '@default': false } },
  },
  { _id: 'core:ui-danger-button', '@extends': 'core:ui-button', '@description': 'A button that warns.', '@severity': 'danger' },
  {
    _id: 'core:ui-input',
    '@extends': 'core:ui',
    '@description': 'The context for editing.',
    '@fields': { '@value': nullable('core:primitive'), '@disabled': { '@extends': 'core:boolean', '@default': false } },
  },
  { _id: 'core:ui-text-input', '@extends': 'core:ui-input', '@description': 'A box to write in.' },
  { _id: 'core:ui-checkbox', '@extends': 'core:ui-input', '@description': 'A box to check.' },
  { _id: 'core:ui-form', '@extends': 'core:ui', '@description': 'The fields of a neuron, to edit.' },
  { _id: 'core:ui-table-row', '@extends': 'core:ui-row', '@description': 'A row of a table.' },
  {
    _id: 'core:ui-list',
    '@extends': 'core:ui',
    '@description': 'The items of a list.',
    '@fields': { '@each': nullable('core:member-name'), '@items_ui': { '@extends': 'core:ui-id', '@default': 'core:ui-row' } },
  },
  {
    _id: 'core:ui-table',
    '@extends': 'core:ui',
    '@description': 'The items of a list or a query, in columns.',
    '@fields': {
      '@each': nullable('core:member-name'),
      '@items_ui': { '@extends': 'core:ui-id', '@default': 'core:ui-table-row' },
      '@headers': nullable('core:inline-dictionary', { '@values_extend': 'core:string', '@max_items': 64 }),
      '@page_size': { '@extends': 'core:integer', '@min': 1, '@max': 1000, '@default': 50 },
    },
  },
  {
    _id: 'core:ui-tree',
    '@extends': 'core:ui',
    '@description': 'Nodes that open.',
    '@fields': {
      '@each': nullable('core:member-name'),
      '@items_ui': { '@extends': 'core:ui-id', '@default': 'core:ui-tree-row' },
      '@branches': nullable('core:branches'),
    },
  },
  { _id: 'core:ui-app', '@extends': 'core:ui', '@description': 'The frame of an app.' },
  {
    _id: 'core:ui-grid',
    '@extends': 'core:ui',
    '@description': 'A layout of grids, or one element.',
    // DS-23.36: the first group is read by the grid itself, the second only by the grid that holds it
    '@fields': {
      '@x_slots': slots(0, 1),
      '@y_slots': slots(0, 1),
      '@gap': { '@extends': 'core:size', '@max': 4, '@default': 1 },
      '@invert_x_direction': flag(),
      '@invert_y_direction': flag(),
      '@scroll_x': flag(),
      '@scroll_y': flag(),
      '@x_fixed_slots': slots(1, 12),
      '@y_fixed_slots': slots(1, 12),
      '@x_size': slots(0, 0),
      '@y_size': slots(0, 0),
      '@width': nullable('core:size'),
      '@height': nullable('core:size'),
      '@x': { '@extends': 'core:integer', '@min': 0, '@max': 11, '@default': 0 },
      '@y': { '@extends': 'core:integer', '@min': 0, '@max': 11, '@default': 0 },
    },
  },
  {
    _id: 'core:ui-content',
    '@extends': 'core:ui',
    '@description': 'What is open on this device.',
    '@fields': { '@ui': { '@extends': 'core:ui-id', '@default': 'core:ui' } },
  },
]

/**
 * Area thresholds (DS-23.38, DS-23.39): the bounds of a space, in rem, that a UI is for. A threshold is no UI
 * definition, and nothing converts to it. The core's thresholds are widths only, the usual breakpoints.
 */
const bound = (): JsonObject => nullable('core:size')
export const areaDefinitions: readonly StoredNeuron[] = [
  {
    _id: 'core:area-threshold',
    '@extends': 'core:inline',
    '@description': 'The bounds of a space, in rem, that a UI is for. Any space fits it.',
    '@fields': { '@min_width': bound(), '@max_width': bound(), '@min_height': bound(), '@max_height': bound() },
  },
  { _id: 'core:area-threshold-sm', '@extends': 'core:area-threshold', '@description': 'At least 320 px wide at a base size of 16.', '@min_width': 20 },
  { _id: 'core:area-threshold-md', '@extends': 'core:area-threshold', '@description': 'At least 600 px wide at a base size of 16.', '@min_width': 37.5 },
  { _id: 'core:area-threshold-lg', '@extends': 'core:area-threshold', '@description': 'At least 1,024 px wide at a base size of 16.', '@min_width': 64 },
  // DS-23.42: UI entries keyed by thresholds, whose code chooses the best fit
  { _id: 'core:area-threshold-dictionary', '@extends': 'core:primitive', '@description': 'UI entries keyed by area thresholds.' },
]

/**
 * Definers (DS-26.1), brought forward from phase 14 for the one the space-aware UI needs (DS-26.11). Its output is
 * given by code, from its one parameter, keyed by its type (DS-14.8), and the space where it stands.
 */
export const definerDefinitions: readonly StoredNeuron[] = [
  { _id: 'core:define', '@extends': 'core:inline', '@description': 'Makes a definition from a few parameters.' },
  // DS-26.10: the attributes of a grid besides its slots, and its cells; its output is code
  { _id: 'core:cell-dictionary', '@extends': 'core:primitive', '@description': 'One to four grids, by name.' },
  {
    _id: 'core:define-two-by-two-grid',
    '@extends': 'core:define',
    '@description': 'A grid of two by two cells.',
    '@fields': {
      '@gap': { '@extends': 'core:size', '@max': 4, '@default': 1 },
      '@invert_x_direction': flag(),
      '@invert_y_direction': flag(),
      '@scroll_x': flag(),
      '@scroll_y': flag(),
      '@x_fixed_slots': slots(1, 12),
      '@y_fixed_slots': slots(1, 12),
      '@x_size': slots(0, 0),
      '@y_size': slots(0, 0),
      '@width': nullable('core:size'),
      '@height': nullable('core:size'),
      '@x': { '@extends': 'core:integer', '@min': 0, '@max': 11, '@default': 0 },
      '@y': { '@extends': 'core:integer', '@min': 0, '@max': 11, '@default': 0 },
      '@cells': 'core:cell-dictionary',
    },
    '@to': { 'core:ui-grid': { '@reads': ['@cells'] } },
  },
  {
    _id: 'core:define-responsive-ui',
    '@extends': 'core:define',
    '@description': 'The UI entry of the area threshold that fits the space best.',
    '@fields': { 'core:area-threshold-dictionary': {} },
    '@to': { 'core:ui': { '@reads': ['core:area-threshold-dictionary'] } },
  },
]

/** The UI definitions whose elements hold children (DS-23.26); a list and a table take only their items' child (DS-23.20). */
export const TAKES_CHILDREN: ReadonlySet<string> = new Set(['core:ui-row', 'core:ui-row-options', 'core:ui-expanded', 'core:ui-form', 'core:ui-app'])

/** The entries of `@to` that core definitions hold as data (DS-23.27). The boolean's icon is code. */
export const uiEntries: ReadonlyMap<string, JsonObject> = new Map<string, JsonObject>([
  [
    'core:primitive',
    {
      'core:ui': '@.core:ui-text()',
      'core:ui-text': { '@text': '${@.core:string()}' },
      'core:ui-table-row': {},
      'core:ui-input': '@.core:ui-text-input()',
      'core:ui-text-input': { '@value': '${@}' },
    },
  ],
  [
    'core:neuron',
    {
      'core:ui': 'core:ui-form()',
      'core:ui-form': {},
      'core:ui-row': { 'core:ui-text': { '@text': '${core:string()}' } },
      // any neuron reduces to a button that opens it (DS-23.27, core-ui.md UI-4.10)
      'core:ui-button': { '@text': '${core:string()}', '@click': { '@open': '${@}' } },
      'core:ui-table-row': {},
      'core:ui-tree': {},
      // the row, and a child id (DS-23.27)
      'core:ui-tree-row': { 'core:ui-text': { '@text': '${core:string()}' }, id: { '@extends': 'core:ui-text', '@text': '${core:neuron-id()}' } },
    },
  ],
  ['core:inline-list', { 'core:ui-list': {}, 'core:ui-table': {} }],
  // a query goes wherever a list does (DS-25.14)
  ['core:query', { 'core:ui-list': {}, 'core:ui-table': {} }],
  ['core:boolean', { 'core:ui': '@.core:ui-icon()', 'core:ui-input': '@.core:ui-checkbox()', 'core:ui-checkbox': { '@value': '${@}' } }],
  ['core:list', { 'core:ui': 'core:ui-list()', 'core:ui-list': {}, 'core:ui-table': {} }],
  [
    'core:app',
    {
      'core:ui': 'core:ui-app()',
      // DS-23.31
      'core:ui-app': {
        header: { '@extends': 'core:ui-row', 'core:ui-text': { '@text': '${core:string()}' } },
        menu: { '@extends': 'core:ui-list', '@order': 1, '@of': '${@menu}', '@each': 'entry', 'core:ui-row': { '@click': { '@open': '${entry}' } } },
        content: { '@extends': 'core:ui-content', '@order': 2, '@of': '${@home}' },
      },
    },
  ],
])
