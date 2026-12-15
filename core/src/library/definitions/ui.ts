import type { JsonObject, StoredNeuron } from '../../neurons/format.js'

/**
 * The core's UI definitions and the primitives of their attributes (DS-23.25, DS-23.26). Attributes are
 * the parameters of a UI definition (DS-23.1, DS-8.14), declared in `@fields`; what nothing sets reads
 * the `@default` its declaration gives, or `null` when nullable, and is otherwise required (DS-23.10,
 * DS-23.13).
 */

/** The core UI's own pictures (DS-23.58). */
/** DS-23.58: the emojis, the icons of widgets, each in its category, which an icon selector searches by (DS-23.67). */
/** DS-28.7: the kinds of field a person adds, each a button of the field editor. */
export const FIELD_KINDS: readonly (readonly [string, string])[] = [
  ['text', 'Text'],
  ['long_text', 'Long text'],
  ['number', 'Number'],
  ['yes_no', 'Yes / no'],
  ['date', 'Date'],
  ['year_date', 'Day and month'],
  ['location', 'Location'],
  ['relation', 'Relation to'],
  ['list', 'List'],
]

/** A small label above what it names, as a form's fields have (DS-26.21). */
export const smallLabel = (text: string): JsonObject => ({ 'core:ui-text': { '@text': text, '@font_size': 0.75, '@font_weight': 'bold' } })

/**
 * DS-28.7: the field editor, a modal over the workspace, of the local fields of the neuron whose UI holds it: the name
 * of the field, in focus; its kind; for a relation or a list, the ready-made kind it names, or anything; where it has
 * them, whether it is required, and then its value; Cancel and Add, which run `close` and `add` of that neuron.
 */
export function fieldEditor(
  locals: { readonly hidden: string; readonly name: string; readonly kind: string; readonly target: string; readonly invalid: string; readonly required?: string; readonly value?: string },
  events: { readonly close: string; readonly add: string },
): JsonObject {
  const { required, value } = locals
  return {
    '@x': 0,
    '@y': 0,
    '@x_size': 0,
    '@y_size': 0,
    '@hidden': `\${${locals.hidden}}`,
    'core:ui-modal': {
      '@title': 'New field',
      '@close': { '@extends': events.close },
      // its name, the modal's title, open to write in (DS-23.63)
      name: {
        '@extends': 'core:ui-title-input',
        '@neuron': '${core:neuron-id()}',
        '@field': locals.name,
        '@placeholder': 'Field name',
        '@open': `\${${locals.hidden}.core:not()}`,
        '@invalid': `\${${locals.invalid}}`,
        '@enter': { '@extends': events.add },
      },
      body: {
        '@extends': 'core:ui-grid',
        '@order': 1,
        '@x_slots': 1,
        '@y_slots': 0,
        '@gap': 1,
        '@children': {
          kind: {
            '@order': 1,
            'core:ui-choice': { '@value': `\${${locals.kind}}`, '@options': FIELD_KINDS.map(([kind]) => kind), '@labels': FIELD_KINDS.map(([, label]) => label), '@buttons': true },
          },
          // DS-28.7: what a relation names, or a list holds: a ready-made kind (DS-28.9), or anything
          target: {
            '@order': 2,
            '@hidden': `\${${locals.kind}.core:field-takes-target().core:not()}`,
            '@x_slots': 1,
            '@y_slots': 0,
            '@gap': 0.5,
            '@children': {
              label: smallLabel('Of'),
              kinds: { '@order': 1, 'core:ui-choice': { '@value': `\${${locals.target}}`, '@kinds_of': 'core:widget-preset', '@placeholder': 'Anything', '@buttons': true } },
            },
          },
          ...(required === undefined || value === undefined
            ? {}
            : {
                required: {
                  '@order': 3,
                  '@hidden': `\${${locals.kind}.core:field-takes-value().core:not()}`,
                  'core:ui-checkbox': { '@value': `\${${required}}`, '@placeholder': 'Required' },
                },
                // DS-28.7: a required field has its value from the start
                value: {
                  '@order': 4,
                  '@hidden': `\${${required}.core:not()}`,
                  '@x_slots': 1,
                  '@y_slots': 0,
                  '@gap': 0.5,
                  '@children': {
                    label: smallLabel('Value'),
                    input: {
                      '@order': 1,
                      'core:ui-value-input': {
                        '@value': `\${${value}}`,
                        '@kind': `\${${locals.kind}}`,
                        '@neuron': '${core:neuron-id()}',
                        '@field': value,
                        '@implements': `\${${locals.target}}`,
                        '@invalid': `\${${locals.invalid}}`,
                        '@placeholder': 'Its value',
                      },
                    },
                  },
                },
              }),
          actions: {
            '@order': 5,
            'core:ui-flex': {
              '@align': 'end',
              cancel: { '@extends': 'core:ui-button', '@text': 'Cancel', '@click': { '@extends': events.close } },
              add: { '@extends': 'core:ui-button', '@order': 1, '@severity': 'info', '@text': 'Add', '@click': { '@extends': events.add } },
            },
          },
        },
      },
    },
  }
}

export const EMOJI_ICONS: readonly (readonly [string, string])[] = [
  ['widget', 'widgets'],
  ['note', 'widgets'],
  ['task', 'widgets'],
  ['checklist', 'widgets'],
  ['list', 'widgets'],
  ['folder', 'widgets'],
  ['brain', 'widgets'],
  ['star', 'widgets'],
  ['cat', 'animals'],
  ['bird', 'animals'],
  ['laptop', 'technology'],
  ['phone', 'technology'],
  ['cluster', 'technology'],
  ['house', 'buildings'],
  ['office', 'buildings'],
  ['person', 'people'],
  ['people', 'people'],
  ['child', 'people'],
  ['elder', 'people'],
  ['student', 'people'],
  ['worker', 'people'],
  ['family', 'people'],
  ['dog', 'animals'],
  ['fish', 'animals'],
  ['rabbit', 'animals'],
  ['turtle', 'animals'],
  ['butterfly', 'animals'],
  ['heart', 'reactions'],
  ['thumbs-up', 'reactions'],
  ['smile', 'reactions'],
  ['sad', 'reactions'],
  ['fire', 'reactions'],
  ['briefcase', 'office'],
  ['calendar', 'office'],
  ['pencil', 'office'],
  ['paperclip', 'office'],
  ['chart', 'office'],
  ['tree', 'nature'],
  ['flower', 'nature'],
  ['leaf', 'nature'],
  ['mountain', 'nature'],
  ['wave', 'nature'],
]

export const ICONS = ['check', 'times', 'plus', 'minus', 'menu', ...EMOJI_ICONS.map(([name]) => name), 'zoom-in', 'zoom-out', 'sun', 'moon', 'tab', 'pane', 'cloud', 'favorite', 'edit', 'trash'] as const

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
  // DS-23.58: the pictures of the core UI's own set
  { _id: 'core:icon', '@extends': 'core:string', '@max': 64, '@options': [...ICONS] },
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
      // DS-23.26: in a row, it takes the width the others leave, as a name before buttons of their own width
      '@grow': { '@extends': 'core:boolean', '@default': false },
      '@color': nullable('core:theme-color'),
      '@background': nullable('core:theme-color'),
    },
  },
  { _id: 'core:ui-grid-row', '@extends': 'core:ui', '@description': 'Children side by side.', '@fields': { '@click': nullable('core:event') } },
  { _id: 'core:ui-row-fluid', '@extends': 'core:ui-grid-row', '@description': 'A row that continues on another line.' },
  // DS-23.72: its children one after another, each as wide as it needs up to @item_max_width, on as many lines as the
  // space it is given takes, or one that grows across; a core UI lays them out (core-ui.md UI-6.7)
  {
    _id: 'core:ui-flex',
    '@extends': 'core:ui',
    '@description': 'Its children one after another, wrapping or not, as a core UI lays them out in the space it is given.',
    '@fields': {
      '@item_max_width': nullable('core:size', { '@max': 64 }),
      '@wrap': { '@extends': 'core:boolean', '@default': true },
      '@gap': { '@extends': 'core:size', '@max': 4, '@default': 0.5 },
      '@align': { '@extends': 'core:string', '@options': ['start', 'center', 'end'], '@default': 'start' },
    },
  },
  { _id: 'core:ui-tree-row', '@extends': 'core:ui-grid-row', '@description': 'A node of a tree.' },
  { _id: 'core:ui-row-options', '@extends': 'core:ui', '@description': 'What a person can do with a row.' },
  { _id: 'core:ui-expanded', '@extends': 'core:ui', '@description': 'The inside of an open node.' },
  {
    _id: 'core:ui-text',
    '@extends': 'core:ui',
    '@description': 'Text.',
    // DS-23.56: its size in rem, and its weight
    '@fields': {
      '@text': text,
      '@font_size': { '@extends': 'core:size', '@min': 0.5, '@max': 4, '@default': 1 },
      '@font_weight': { '@extends': 'core:string', '@options': ['normal', 'medium', 'bold'], '@default': 'normal' },
      // DS-23.56: what a core UI shows on hover, as text alone
      '@tooltip': nullable('core:string', { '@max': 1000 }),
    },
  },
  {
    _id: 'core:ui-title',
    '@extends': 'core:ui-text',
    '@description': 'A title: text, larger and bold.',
    '@font_size': 1.25,
    '@font_weight': 'bold',
  },
  {
    _id: 'core:ui-title-input',
    '@extends': 'core:ui-title',
    '@description': 'A title that a person clicks to edit: a field of a neuron, or a stand-in text while it is empty.',
    '@text': '',
    // DS-23.57: the core reads the field into @text; @placeholder shows while it is empty, by default the name of its definition
    '@fields': {
      '@neuron': nullable('core:neuron-id'),
      '@field': { '@extends': 'core:string', '@max': 100, '@default': '@name' },
      '@placeholder': nullable('core:string'),
      // shown as it is, never edited
      '@disabled': { '@extends': 'core:boolean', '@default': false },
      // DS-23.57: open to write in as soon as it shows, as a name that is being given
      // DS-23.57: a field that must be given and was not, marked while it is empty
      '@invalid': { '@extends': 'core:boolean', '@default': false },
      '@open': { '@extends': 'core:boolean', '@default': false },
      // DS-23.57: what pressing Enter in it runs, once what was written is saved
      '@enter': nullable('core:event'),
    },
  },
  {
    _id: 'core:ui-icon',
    '@extends': 'core:ui',
    '@description': "A picture from the core UI's own set.",
    // DS-23.58: with no icon, nothing shows; what a click on it runs, if anything
    '@fields': { '@icon': nullable('core:icon'), '@text': text, '@click': nullable('core:event') },
  },
  {
    // DS-23.67: the emojis to choose one from, over its workspace as a modal, searched by name and category; choosing one runs
    // @selected with it as `icon`, and the close button @close
    _id: 'core:ui-icon-selector',
    '@extends': 'core:ui',
    '@description': 'The icons to choose one from, over its workspace, with a search.',
    '@fields': { '@title': nullable('core:string'), '@selected': nullable('core:event'), '@close': nullable('core:event'), '@icons': nullable('core:primitive') },
  },
  {
    _id: 'core:ui-breadcrumb',
    '@extends': 'core:ui',
    '@description': 'Where a router has been: its default first, then each neuron this device went through, each to go back to.',
    // DS-29.10: the core reads @crumbs from the router; it shows only from two crumbs on. Its least width is all its
    // crumbs, each cut to @crumb_max_width in rem: it never squeezes them, and what holds it scrolls across instead
    '@fields': {
      '@router': nullable('core:neuron-id'),
      '@crumbs': nullable('core:breadcrumb'),
      '@crumb_max_width': { '@extends': 'core:size', '@min': 1, '@max': 32, '@default': 10 },
    },
  },
  {
    // DS-29.15: the tabs of a pane: each the name of what its workspace shows, the one shown marked; the core sets @tabs
    _id: 'core:ui-tabs',
    '@extends': 'core:ui',
    '@description': 'The tabs of a pane, to show one, close one or open another.',
    '@fields': { '@pane': nullable('core:neuron-id'), '@tabs': nullable('core:primitive'), '@tab_max_width': { '@extends': 'core:size', '@min': 1, '@max': 32, '@default': 10 } },
  },
  {
    // DS-23.63: a modal: what it holds over the whole workspace it stands in, with its title and a way to close it
    _id: 'core:ui-modal',
    '@extends': 'core:ui',
    '@description': 'What it holds, over the whole workspace, until a person closes it.',
    '@fields': { '@title': nullable('core:string'), '@close': nullable('core:event') },
  },
  { _id: 'core:ui-flag', '@extends': 'core:ui', '@description': 'A short mark.', '@fields': { '@text': text, '@severity': severity } },
  {
    _id: 'core:ui-button',
    '@extends': 'core:ui',
    '@description': 'A button.',
    // its icon, one of the core UI's own (DS-23.58), stands before its text
    '@fields': { '@icon': nullable('core:icon'), '@text': text, '@click': 'core:event', '@severity': severity, '@disabled': { '@extends': 'core:boolean', '@default': false } },
  },
  { _id: 'core:ui-danger-button', '@extends': 'core:ui-button', '@description': 'A button that warns.', '@severity': 'danger' },
  // DS-23.71: a button that is its text alone, in the accent color, with no border nor background: a widget's options
  { _id: 'core:ui-text-button', '@extends': 'core:ui-button', '@description': 'A button that is its text alone, as the options of a widget.' },
  {
    // DS-23.66: a button that is its icon, with no border, drawn as a UI icon in the theme's icon colors: a short text
    // before it, such as +, what it is read as, and whether it is on, which draws it highlighted; with no icon, its text
    _id: 'core:ui-icon-button',
    '@extends': 'core:ui-button',
    '@description': 'A button that is its icon, with no border; on or off.',
    '@fields': {
      '@text': { '@extends': 'core:string', '@max': 100, '@default': '' },
      '@label': nullable('core:string', { '@max': 100 }),
      '@on': flag(),
    },
  },
  // core-ui.md UI-5.2: a button that makes the base size of this device a step larger, or smaller
  {
    _id: 'core:ui-zoom',
    '@extends': 'core:ui',
    '@description': 'Makes everything larger or smaller on this device.',
    '@fields': { '@direction': { '@extends': 'core:string', '@options': ['in', 'out'], '@default': 'in' } },
  },
  // core-ui.md UI-2.2: a button that switches this device between light and dark
  { _id: 'core:ui-theme-switch', '@extends': 'core:ui', '@description': 'Switches this device between light and dark.' },
  // core-ui.md UI-7.1: the cloud and a switch, on while the dataset is in a cluster; the core UI starts one when it is off
  { _id: 'core:ui-cluster-switch', '@extends': 'core:ui', '@description': 'Whether this dataset is in a cluster, and the way to start one.' },
  { _id: 'core:ui-storage', '@extends': 'core:ui', '@description': 'What this device keeps, and whether the browser may clear it.' },
  { _id: 'core:ui-install', '@extends': 'core:ui', '@description': 'The way to install the app, where the browser can and it is not installed yet.' },
  // core-ui.md UI-7.2: whether a node is online, since when, and whether it publishes, as the orchestrator tells over the
  // channel; none of it is in the dataset
  {
    _id: 'core:ui-node-status',
    '@extends': 'core:ui',
    '@description': 'Whether a node of the cluster is online, and whether it publishes.',
    '@fields': { '@node': nullable('core:data-neuron-id') },
  },
  // DS-23.68: one value read: a field of a neuron, its name with none, or how many neurons a definition has
  {
    _id: 'core:ui-readonly',
    '@extends': 'core:ui',
    '@description': 'One value of the dataset, read, never edited.',
    // what it is, shown small above it
    '@fields': { '@label': nullable('core:string', { '@max': 200 }), '@neuron': nullable('core:data-neuron-id'), '@field': nullable('core:string', { '@max': 100 }), '@count_of': nullable('core:def-id'), '@value': nullable('core:primitive') },
  },
  // DS-23.79: the title of a query's result: "Table", the name of the definition it reads, and how many it gives
  {
    _id: 'core:ui-query-title',
    '@extends': 'core:ui-title',
    '@description': 'The title of what a table query gives: its definition and how many.',
    // a title whose text the core sets
    '@fields': { '@query': 'core:source', '@text': nullable('core:string', { '@max': 1000 }) },
  },
  // DS-23.69: neurons as a graph around a center, each a node linked to it; with @presence, each node's status as the
  // channel tells it (core-ui.md UI-7.2)
  {
    _id: 'core:ui-graph',
    '@extends': 'core:ui',
    '@description': 'Neurons as a graph around a center.',
    '@fields': { '@center': nullable('core:data-neuron-id'), '@nodes_of': nullable('core:def-id'), '@presence': { '@extends': 'core:boolean', '@default': false }, '@graph': nullable('core:primitive') },
  },
  // core-ui.md UI-7.3: an invitation made through the orchestrator's API, the password of this node's user asked each time
  {
    _id: 'core:ui-invite',
    '@extends': 'core:ui',
    '@description': 'Makes an invitation through the orchestrator, asking for the password of the user who owns this node.',
    '@fields': { '@target': { '@extends': 'core:string', '@options': ['device', 'user', 'admin', 'dataset', 'node'], '@default': 'user' }, '@text': nullable('core:string', { '@max': 100 }) },
  },
  {
    _id: 'core:ui-input',
    '@extends': 'core:ui',
    '@description': 'The context for editing.',
    // DS-23.61: what an empty one shows in place of its value, never written: as a checkbox's name beside it
    // DS-23.61: @bare, drawn as its value alone, no box around it, still edited in place
    '@fields': { '@value': nullable('core:primitive'), '@disabled': { '@extends': 'core:boolean', '@default': false }, '@placeholder': nullable('core:string'), '@bare': { '@extends': 'core:boolean', '@default': false } },
  },
  { _id: 'core:ui-text-input', '@extends': 'core:ui-input', '@description': 'A box to write in.' },
  // DS-23.61: a number to write in, and a date to choose
  { _id: 'core:ui-number-input', '@extends': 'core:ui-input', '@description': 'A number to write in.' },
  { _id: 'core:ui-date-input', '@extends': 'core:ui-input', '@description': 'A date to choose.' },
  // DS-23.61: a month and a day of it, with no year (DS-21.29)
  { _id: 'core:ui-year-date-input', '@extends': 'core:ui-input', '@description': 'A day of the year to choose: a month and a day.' },
  // DS-21.28: a place to write or paste, and a link that opens it
  { _id: 'core:ui-location', '@extends': 'core:ui-input', '@description': 'A place on Earth to write or paste, which opens in a map.', '@fields': { '@href': nullable('core:url') } },
  {
    // DS-23.61: one of the options of its field
    _id: 'core:ui-choice',
    '@extends': 'core:ui-input',
    '@description': 'One of a few options, to choose.',
    // DS-23.61: its options, what each reads as, the ready-made kinds of a definition as options, and as buttons
    '@fields': {
      '@options': nullable('core:primitive'),
      '@labels': nullable('core:primitive'),
      '@icons': nullable('core:primitive'),
      '@kinds_of': nullable('core:def-id'),
      '@buttons': { '@extends': 'core:boolean', '@default': false },
    },
  },
  {
    // DS-23.76: whether a neuron is among the app's favorites, a button that adds it or takes it out, which the core
    // sets
    _id: 'core:ui-favorite',
    '@extends': 'core:ui',
    '@description': 'Whether a neuron is a favorite, and a button that adds it or takes it out.',
    '@fields': {
      '@neuron': nullable('core:neuron-id'),
      '@icon': { '@extends': 'core:icon', '@default': 'favorite' },
      '@text': { '@extends': 'core:string', '@max': 100, '@default': '' },
      '@on': nullable('core:primitive'),
      '@label': nullable('core:primitive'),
      '@click': nullable('core:primitive'),
      '@disabled': nullable('core:primitive'),
    },
  },
  {
    // DS-23.74: the kinds a neuron is, each a small chip of its icon and name, which the core sets
    _id: 'core:ui-chips',
    '@extends': 'core:ui',
    '@description': 'The kinds a neuron is, each a chip.',
    // DS-23.74: the kinds of a neuron, or with `@definitions` those definitions
    '@fields': { '@neuron': nullable('core:neuron-id'), '@definitions': nullable('core:primitive'), '@chips': nullable('core:primitive') },
  },
  {
    // DS-23.75: a widget becoming a definition of its own: its parents, each on or off, and its fields by definition,
    // which the core sets, with the steps that change them
    _id: 'core:ui-consolidation',
    '@extends': 'core:ui',
    '@description': 'The definition a widget is consolidated as: its parents, and its fields by definition.',
    '@fields': { '@neuron': nullable('core:neuron-id'), '@parents': nullable('core:primitive'), '@groups': nullable('core:primitive') },
  },
  {
    // DS-23.77: a preset's fields by definition, which the core sets, with the steps that change its own
    _id: 'core:ui-definition-fields',
    '@extends': 'core:ui',
    '@description': 'The fields a definition gives its neurons, by the definition that declares each.',
    '@fields': { '@definition': nullable('core:def-id'), '@parents': nullable('core:primitive'), '@groups': nullable('core:primitive') },
  },
  {
    // DS-23.73: the value of a field of a kind, to give: an input of that kind, or a neuron to pick of a definition
    _id: 'core:ui-value-input',
    '@extends': 'core:ui-input',
    '@description': 'A value of a kind of field, to give.',
    '@fields': {
      '@kind': { '@extends': 'core:field-kind', '@default': 'text' },
      '@neuron': nullable('core:neuron-id'),
      // a field of the neuron, its own or a local one, as a title input's (DS-23.57)
      '@field': nullable('core:string', { '@max': 100 }),
      '@implements': nullable('core:def-id'),
      '@invalid': { '@extends': 'core:boolean', '@default': false },
      '@target': nullable('core:primitive'),
      '@create': nullable('core:primitive'),
    },
  },
  {
    // DS-23.60: text of many lines, with no box around it, filling where it stands; what is shown while it is empty
    _id: 'core:ui-text-area',
    '@extends': 'core:ui-input',
    '@description': 'Text of many lines to write in, filling where it stands, with no box around it.',
  },
  {
    // DS-23.62: the neuron a field of a neuron names, and a searchable list of those of a definition to choose one; the
    // core sets @target, and the list to choose from is its one child
    _id: 'core:ui-neuron-picker',
    '@extends': 'core:ui',
    '@description': 'The neuron a field names, and those it may name, to choose one.',
    '@fields': {
      '@neuron': nullable('core:neuron-id'),
      // the key of the field, one keyed by its type too, such as def:…[] (DS-14.8)
      '@field': { '@extends': 'core:string', '@max': 300 },
      '@implements': { '@extends': 'core:def-id', '@default': 'core:neuron' },
      '@placeholder': nullable('core:string'),
      '@target': nullable('core:primitive'),
      // DS-23.62: a definition a neuron of which a name alone makes, offered as Create; and whether a choice is added
      // to the list the field names rather than set
      '@create': nullable('core:primitive'),
      '@adds': { '@extends': 'core:boolean', '@default': false },
      // DS-23.62: a small button that opens its choices, in place of a box as wide as it is
      '@compact': { '@extends': 'core:boolean', '@default': false },
    },
  },
  {
    // DS-23.65: a neuron string to write in, each mark a link; the core sets @parts and @mention, and the list of the
    // neurons a mark may name is its one child
    _id: 'core:ui-neuron-text',
    '@extends': 'core:ui-input',
    '@description': 'Text that names neurons, each a link, to write in.',
    '@fields': { '@parts': nullable('core:primitive'), '@mention': nullable('core:primitive'), '@neuron_fields': nullable('core:primitive') },
  },
  {
    // DS-23.78: a markdown text to write in (§30), drawn as it reads; a neuron text, so the core sets its marks and the
    // neurons a mark may name as it does for one (DS-23.65)
    _id: 'core:ui-markdown',
    '@extends': 'core:ui-neuron-text',
    '@description': 'A markdown text to write in, drawn as it reads.',
    // DS-23.78: how it is shown on this device, which the core reads from the widget it edits (DS-30.11), and the
    // events that change it: line numbers on or off, the size a step smaller or larger, a line folded or opened
    '@fields': {
      // DS-30.13: a text kept in sections, the list that holds them, and the event that saves it, given `text`
      '@sections': nullable('core:data-neuron-id'),
      '@save': nullable('core:event'),
      '@fold_key': nullable('core:string', { '@max': 300 }),
      '@line_numbers': flag(),
      '@size': { '@extends': 'core:number', '@min': 0.75, '@max': 2, '@default': 1 },
      '@folds': nullable('core:primitive'),
      '@toggle_line_numbers': nullable('core:primitive'),
      '@smaller': nullable('core:primitive'),
      '@larger': nullable('core:primitive'),
      '@fold': nullable('core:primitive'),
      '@unfold': nullable('core:primitive'),
    },
  },
  { _id: 'core:ui-checkbox', '@extends': 'core:ui-input', '@description': 'A box to check.' },
  { _id: 'core:ui-form', '@extends': 'core:ui', '@description': 'The fields of a neuron, to edit.' },
  { _id: 'core:ui-table-row', '@extends': 'core:ui-grid-row', '@description': 'A row of a table.' },
  // DS-23.32: what a router shows with nothing open, the app's
  { _id: 'core:ui-start', '@extends': 'core:ui-grid', '@description': 'Where a workspace starts, with nothing open yet.' },
  {
    _id: 'core:ui-grid-list',
    '@extends': 'core:ui',
    '@description': 'The items of a list, each drawn by the entry it holds, which reads that item.',
    // DS-23.20: its one child, keyed by its kind, is the entry of each item; DS-23.52: @search shows a box whose text the query of @of reads
    // DS-23.20: @dense, its items close together, little room around each
    '@fields': { '@each': nullable('core:member-name'), '@search': flag(), '@dense': flag() },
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
      '@search': flag(),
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
      '@search': flag(),
    },
  },
  {
    _id: 'core:ui-grid',
    '@extends': 'core:ui',
    '@description': 'A layout of grids, or one element.',
    // DS-23.36: the first group is read by the grid itself, the second only by the grid that holds it
    '@fields': {
      '@x_slots': slots(0, 1),
      '@y_slots': slots(0, 1),
      '@gap': { '@extends': 'core:size', '@max': 4, '@default': 1 },
      // DS-23.54: the theme's standard padding inside its edges: none, across, down, or both
      '@padding': { '@extends': 'core:string', '@options': ['none', 'x', 'y', 'both'], '@default': 'none' },
      // DS-23.64: never wider than this, in rem, centered across where it stands
      '@max_width': nullable('core:size'),
      // DS-23.70: across, its children one after another while their widths fit; else one under another, each as wide as it
      '@fold': flag(),
      // DS-23.70: folded, its children behind a chevron that opens and closes them, closed at first
      '@fold_toggle': flag(),
      // DS-23.55: where its children and its content stand in their cells, across and down
      '@align_x': { '@extends': 'core:string', '@options': ['start', 'center', 'end', 'stretch'], '@default': 'stretch' },
      '@align_y': { '@extends': 'core:string', '@options': ['start', 'center', 'end', 'stretch'], '@default': 'stretch' },
      '@invert_x_direction': flag(),
      '@invert_y_direction': flag(),
      '@scroll_x': flag(),
      '@scroll_y': flag(),
      // DS-23.46: it scrolls as it does, with no scrollbar shown
      '@scrollbar_hidden': flag(),
      // DS-23.59: a person may drag the lines between its columns and lines; how far is UI state
      '@resizable': flag(),
      '@x_fixed_slots': slots(1, 12),
      '@y_fixed_slots': slots(1, 12),
      '@x_size': slots(0, 1),
      '@y_size': slots(0, 1),
      '@width': nullable('core:size'),
      // DS-23.70: the width it takes in a grid that folds, when the children do not fit at their widths
      '@fold_width': nullable('core:size'),
      '@height': nullable('core:size'),
      '@x': { '@extends': 'core:integer', '@min': 0, '@max': 11, '@default': 0 },
      '@y': { '@extends': 'core:integer', '@min': 0, '@max': 11, '@default': 0 },
    },
  },
  {
    _id: 'core:ui-router',
    '@extends': 'core:ui',
    '@description': 'The neuron open on this device, or else the one it is given.',
    // DS-23.32: the neuron it shows when none is open, by an attribute keyed by its type
    '@fields': { '@ui': { '@extends': 'core:ui-id', '@default': 'core:ui' }, 'core:data-neuron-id': { '@nullable': true } },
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
 * The core definers (§26). Each gives its output from code (DS-26.2): the responsive one from its one parameter, keyed
 * by its type (DS-14.8), and the space where it stands (DS-26.11); the others from their parameters, and a reading one
 * from what it reads where it stands (DS-26.18).
 */
export const definerDefinitions: readonly StoredNeuron[] = [
  { _id: 'core:define', '@extends': 'core:inline', '@description': 'Makes a definition from a few parameters.' },
  // DS-26.10: the attributes of a grid besides its slots, and its cells; its output is code
  { _id: 'core:cell-dictionary', '@extends': 'core:primitive', '@description': 'One to four grids, by name.' },
  {
    _id: 'core:define-ui-grid-two-by-two',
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
      '@x_size': slots(0, 1),
      '@y_size': slots(0, 1),
      '@width': nullable('core:size'),
      '@height': nullable('core:size'),
      '@x': { '@extends': 'core:integer', '@min': 0, '@max': 11, '@default': 0 },
      '@y': { '@extends': 'core:integer', '@min': 0, '@max': 11, '@default': 0 },
      '@cells': 'core:cell-dictionary',
    },
    '@to': { 'core:ui-grid': { '@reads': ['@cells'] } },
  },
  {
    _id: 'core:define-ui-responsive',
    '@extends': 'core:define',
    '@description': 'The UI entry of the area threshold that fits the space best.',
    '@fields': { 'core:area-threshold-dictionary': {} },
    '@to': { 'core:ui': { '@reads': ['core:area-threshold-dictionary'] } },
  },
  // DS-26.12: reusable layouts; their outputs are code (model/definers.ts)
  { _id: 'core:element', '@extends': 'core:primitive', '@description': 'An element of a UI, checked where it is shown.' },
  { _id: 'core:element-list', '@extends': 'core:primitive', '@description': 'Elements of a UI, in order: up to 64.' },
  {
    _id: 'core:define-ui-grid-stack',
    '@extends': 'core:define',
    '@description': 'Its items one after another along an axis.',
    '@fields': {
      '@items': { '@extends': 'core:element-list', '@default': [] },
      '@direction': { '@extends': 'core:string', '@options': ['x', 'y'], '@default': 'x' },
      '@gap': { '@extends': 'core:size', '@max': 4, '@default': 1 },
      '@align': { '@extends': 'core:string', '@options': ['start', 'end'], '@default': 'start' },
      // DS-26.12: across, each item this wide, the stack folding one under another when they do not fit (DS-23.70)
      '@item_width': nullable('core:size', { '@max': 64 }),
    },
    '@to': { 'core:ui-grid': { '@reads': ['@items'] } },
  },
  {
    // DS-26.22: any neuron laid out as a widget is: its icon and title, its options, its content and aside
    _id: 'core:define-ui-view',
    '@extends': 'core:define',
    '@description': 'A neuron laid out as a widget is: its icon and title on top, its options, its content below.',
    '@fields': {
      '@icon': nullable('core:string', { '@max': 200 }),
      '@title': nullable('core:string', { '@max': 1000 }),
      '@actions': { '@extends': 'core:element-list', '@default': [] },
      '@content': nullable('core:element'),
      '@aside': nullable('core:element'),
      '@scroll_y': { '@extends': 'core:boolean', '@default': true },
    },
    '@to': { 'core:ui': { '@reads': ['@icon', '@title', '@actions', '@content', '@aside', '@scroll_y'] } },
  },
  {
    // DS-26.19: a widget as a UI: its name to edit and its actions on top, its content below, which scrolls down, and an
    // aside; each layout for the space it stands in
    _id: 'core:define-ui-widget',
    '@extends': 'core:define',
    '@description': 'A widget: its name and actions on top, its content below, laid out for the space it stands in.',
    '@fields': {
      '@actions': { '@extends': 'core:element-list', '@default': [] },
      // with none, the form of its fields (DS-23.28)
      '@content': nullable('core:element'),
      '@aside': nullable('core:element'),
      '@scroll_y': { '@extends': 'core:boolean', '@default': true },
      // DS-28.7: whether it offers Add field; a list does not, so what it holds is not confused with fields of its own;
      // and whether Add field is hidden for now, as while a new widget is not shaped yet (DS-28.9)
      '@add_field': { '@extends': 'core:boolean', '@default': true },
      '@add_field_hidden': { '@extends': 'core:boolean', '@default': false },
      // DS-28.15: whether it offers Consolidate, as a ready-made widget does, hidden while Add field is
      '@consolidate': { '@extends': 'core:boolean', '@default': false },
      // DS-28.19: whether it offers Delete, which a widget that is never deleted, as the favorites, turns off
      '@deletable': { '@extends': 'core:boolean', '@default': true },
      // DS-26.19: the title input of its name in place of the plain one, such as one open to write in
      '@title': nullable('core:element'),
    },
    '@to': { 'core:ui': { '@reads': ['@actions', '@content', '@aside', '@scroll_y', '@add_field', '@add_field_hidden', '@consolidate', '@deletable', '@title'] } },
  },
  {
    // DS-26.21: the editable fields of a widget, each as the element that fits its type; a field given in inputs as
    // the cell to show it in instead, one that is @hidden for none
    _id: 'core:define-ui-widget-form',
    '@extends': 'core:define-reading',
    '@description': 'The fields of a widget, each as an input that fits it, with no box around it.',
    // own_fields: the fields the widget declares of its own (DS-24.30), shown after its definition's
    // added_only: only the fields a person added, those of the dataset's definitions it is and its own, as below a
    // widget's own content (DS-26.19)
    '@fields': {
      'core:def-id': nullable('core:def-id'),
      own_fields: nullable('core:field-dictionary'),
      added_only: { '@extends': 'core:boolean', '@default': false },
      inputs: nullable('core:cell-dictionary'),
    },
    '@to': { 'core:ui': { '@reads': ['core:def-id', 'own_fields', 'added_only', 'inputs'] } },
  },
  {
    // DS-26.23: what a table query gives, as a view: its title and count, then a row for each, which opens it; no
    // neuron holds it
    _id: 'core:define-ui-query',
    '@extends': 'core:define-reading',
    '@description': 'What a query gives, as a list to open each from, with its title and how many.',
    '@fields': { '@query': nullable('core:source') },
    '@to': { 'core:ui': { '@reads': ['@query'] } },
  },
  {
    // DS-26.17: the element that shows a neuron as a UI: what a router shows (DS-23.32)
    _id: 'core:define-ui-router',
    '@extends': 'core:define-reading',
    '@description': 'Shows a neuron as a UI, or what a query gives.',
    // keyed by their types (DS-14.8), read where it stands (DS-26.18); @query, given, in place of the neuron (DS-26.23)
    '@fields': { 'core:data-neuron-id': { '@nullable': true }, 'core:ui-id': { '@default': 'core:ui' }, '@query': nullable('core:source') },
    '@to': { 'core:ui': { '@reads': ['core:data-neuron-id', 'core:ui-id', '@query'] } },
  },
  {
    // DS-26.18: a definer whose parameters set to one ${path} are read where it stands, before its output is made
    _id: 'core:define-reading',
    '@extends': 'core:define',
    '@description': 'Makes a definition from what it reads where it stands.',
  },
  {
    // DS-23.31: the panes of the app side by side: one; two across; one over two; two over two; their lines a person drags
    _id: 'core:define-ui-panes',
    '@extends': 'core:define-reading',
    '@description': 'Panes in a layout that suits how many there are, their lines a person may drag.',
    '@fields': { 'core:pane-id[]': { '@max_items': 4 } },
    '@to': { 'core:ui': { '@reads': ['core:pane-id[]'] } },
  },
  {
    // DS-29.16: a pane: its tabs on top when it has more than one, or `@tab_bar` is true, and below them the workspace it
    // shows, filling the rest
    _id: 'core:define-ui-tabbed',
    '@extends': 'core:define-reading',
    '@description': 'The tabs of a pane on top, and the workspace it shows below them.',
    '@fields': { 'core:workspace-id': { '@nullable': true }, 'core:tab-id[]': { '@max_items': 32 }, '@tab_bar': { '@extends': 'core:boolean', '@default': false } },
    '@to': { 'core:ui': { '@reads': ['core:workspace-id', 'core:tab-id[]', '@tab_bar'] } },
  },
]

/** The UI definitions whose elements hold children (DS-23.26); a list and a table take only their items' child (DS-23.20). */
export const TAKES_CHILDREN: ReadonlySet<string> = new Set(['core:ui-grid-row', 'core:ui-row-options', 'core:ui-expanded', 'core:ui-form', 'core:ui-modal', 'core:ui-flex'])

/** DS-23.32: the name of a section of the start page, small, bold, muted and in capitals, above its items. */
const startLabel = (text: string, order: number): JsonObject => ({ '@order': order, '@height': 1.5, '@align_y': 'end', 'core:ui-text': { '@text': text, '@font_size': 0.75, '@font_weight': 'bold', '@color': '@neutral' } })

/**
 * DS-23.32: the start page, what a router shows with nothing open: the app's title; its favorites, a click opening one
 * where it stands; and New of each ready-made kind, which makes a widget of it, of no folder, and opens it.
 */
const START_PAGE: JsonObject = {
  '@padding': 'x',
  '@x_slots': 1,
  '@y_slots': 0,
  '@gap': 0.5,
  '@scroll_y': true,
  '@children': {
    // as tall as a widget's top bar, so its title stands where a widget's does (DS-26.19)
    title: { '@height': 3.5, '@align_y': 'center', 'core:ui-text': { '@text': '${@title}', '@font_size': 1.75, '@font_weight': 'bold' } },
    favorites_label: startLabel('FAVORITES', 1),
    favorites: {
      '@order': 2,
      'core:ui-grid-list': {
        '@of': '${core:widget-favorites.core:list}',
        '@each': 'favorite',
        'core:ui-grid-row': {
          '@click': { '@extends': 'open()', neuron: '${favorite}' },
          'core:ui-icon': { '@icon': '${favorite.core:icon()}', '@text': '' },
          'core:ui-title-input': { '@order': 1, '@grow': true, '@neuron': '${favorite.core:neuron-id()}', '@font_size': 1, '@font_weight': 'normal', '@disabled': true },
        },
      },
    },
    new_label: startLabel('NEW', 3),
    new: {
      '@order': 4,
      'core:ui-grid-list': {
        '@of': { '@extends': 'core:query-table', '@from': 'core:def', '@where': { 'core:chain()': { '@contains': 'core:widget-preset' } }, '@order_by': ['@name'] },
        '@each': 'preset',
        'core:ui-grid-row': {
          '@click': { '@extends': 'new_of_preset()', preset: '${preset.core:neuron-id()}' },
          'core:ui-icon': { '@icon': '${preset.core:icon()}', '@text': '' },
          'core:ui-text': { '@order': 1, '@grow': true, '@text': 'New ${preset.@name}', '@font_size': 1 },
        },
      },
    },
  },
}

/** The entries of `@to` that core definitions hold as data (DS-23.27). The boolean's icon is code. */
export const uiEntries: ReadonlyMap<string, JsonObject> = new Map<string, JsonObject>([
  // the core gives no UI to neurons and values by context: widgets and the elements that show them decide (DS-23.27).
  // Any neuron shows as its form when that is asked (DS-1.7, DS-23.28)
  ['core:neuron', { 'core:ui-form': {} }],
  [
    'core:app',
    {
      'core:string': '@title',
      // DS-23.31: the app fills the window with its panes, in a layout that suits how many there are
      'core:ui': { '@extends': 'core:define-ui-panes', 'core:pane-id[]': '${core:pane-id[]}' },
      'core:ui-start': START_PAGE,
    },
  ],
])
