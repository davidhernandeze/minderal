import type { JsonObject, StoredNeuron } from '../../neurons/format.js'
import { fieldEditor } from './ui.js'

/**
 * The app, its panes, tabs and workspaces, and its themes (DS-1.10, DS-7.3–7.9, DS-23.31, §29).
 */

/**
 * DS-23.32: a router's panel: where it has been, from the second crumb on, and below it what it shows, filling the rest;
 * what it shows lays itself out, its title, padding and scrolling included, as a widget does (DS-26.19). The whole panel
 * is never wider than 48 rem, centered: wide enough for a widget laid out side by side from md, as the cluster's, and
 * not as wide as a large window (DS-23.64)
 */
const ROUTER_PANEL: JsonObject = {
  '@extends': 'core:ui-grid',
  '@x_slots': 1,
  '@y_slots': 0,
  '@gap': 0,
  '@max_width': 48,
  '@children': {
    crumbs: {
      '@height': 1.5,
      '@hidden': '${core:breadcrumb.core:empty()}',
      '@x_slots': 0,
      '@y_slots': 1,
      '@gap': 0,
      '@align_y': 'end',
      // the standard padding across on each side (DS-23.54), so the crumbs stand over the title below them
      '@children': {
        start: { '@width': 1 },
        // on a narrow window the crumbs scroll across, whole, the last kept in view (DS-29.10)
        line: { '@order': 1, '@x_size': 0, '@scroll_x': true, '@scrollbar_hidden': true, 'core:ui-breadcrumb': { '@router': '${core:neuron-id()}' } },
        end: { '@order': 2, '@width': 1 },
      },
    },
    // the neuron it shows, or what the query it shows gives (DS-23.32, DS-26.23)
    content: { '@order': 1, '@y_size': 0, content: { '@extends': 'core:define-ui-router', 'core:data-neuron-id': '${core:data-neuron-id}', 'core:ui-id': '${core:ui-id}', '@query': '${@query}' } },
  },
}

/** DS-28.16: the local fields of a workspace that its preset editor's field editor holds (DS-28.7). */
const PRESET_FIELD = { hidden: '@preset_field_hidden', name: '@preset_field_name', kind: '@preset_field_kind', target: '@preset_field_target', invalid: '@preset_field_invalid' }

/**
 * DS-28.16: the preset editor, a modal over a workspace: the preset's name, its title, and its fields by definition;
 * Add field, which opens the field editor over it. A preset of the library's is shown as it is, never changed.
 */
const PRESET_EDITOR: JsonObject = {
  '@x': 0,
  '@y': 0,
  '@x_size': 0,
  '@y_size': 0,
  '@hidden': '${@preset_hidden}',
  'core:ui-modal': {
    '@title': 'Preset',
    '@close': { '@extends': 'close_preset()' },
    name: { '@extends': 'core:ui-title-input', '@neuron': '${@preset}', '@field': '@name', '@placeholder': 'Preset name' },
    body: {
      '@extends': 'core:ui-grid',
      '@order': 1,
      '@x_slots': 1,
      '@y_slots': 0,
      '@gap': 1,
      '@children': {
        fields: { 'core:ui-definition-fields': { '@definition': '${@preset}' } },
        // only a preset of the dataset's own takes a field more
        add_field: { '@order': 1, '@height': 2.5, '@align_x': 'start', '@align_y': 'center', '@hidden': '${@preset.core:library()}', 'core:ui-text-button': { '@text': 'Add field', '@click': { '@extends': 'open_preset_field()' } } },
      },
    },
  },
}

const color = 'core:color'

/** The standard theme variables, with their light and dark values (DS-7.9). */
const variables: readonly (readonly [string, string, string])[] = [
  ['@background', '#ffffff', '#14171a'],
  ['@surface', '#f4f5f7', '#1f2429'],
  ['@border', '#8a8f98', '#6b737d'],
  ['@text', '#1b1f24', '#eceff2'],
  ['@accent', '#2457d6', '#7fa6ff'],
  ['@neutral', '#5b636d', '#a3abb5'],
  ['@info', '#0b6fa4', '#5bb8ea'],
  ['@success', '#1a7a3c', '#5cc983'],
  ['@warning', '#946200', '#e3b341'],
  ['@danger', '#c62828', '#ff8a80'],
  // DS-7.9, DS-23.58: the tones of one color UI icons are drawn in, at rest, under the pointer, and on
  ['@icon', '#5b636d', '#a3abb5'],
  ['@icon_hover', '#1b1f24', '#eceff2'],
  ['@icon_on', '#2457d6', '#7fa6ff'],
]

/**
 * The standard spacing of every theme, in rem: the padding of a grid that asks for one, inline (x) and block (y)
 * (DS-23.54). The core lays out with these, so a theme does not change them yet.
 */
export const SPACING = { '@padding_x': 1, '@padding_y': 0.75 } as const

/** Overrides that give every standard variable its value in one theme (DS-7.8, DS-14.13). */
function overrides(title: string, mode: string, column: 1 | 2): JsonObject {
  const fields: Record<string, JsonObject> = { '@title': { '@default': title }, '@mode': { '@default': mode } }
  for (const entry of variables) fields[entry[0]] = { '@default': entry[column] }
  return fields
}

export const appDefinitions: readonly StoredNeuron[] = [
  {
    _id: 'core:app',
    '@unique': true,
    '@fields': {
      // DS-23.31: its name, which the top bar shows, and what its content shows when nothing is open
      '@title': { '@extends': 'core:string', '@max': 100, '@default': 'Minderal' },
      // DS-23.31: its home, where every router starts, keyed by its type (DS-14.8)
      'core:neuron': { '@nullable': true },
      // DS-23.31, DS-29.16: the panes this device shows, local neurons, 1 to 4, in order, and the one in focus; the app's
      // own local values are the device's, as a singleton has them, never a workspace's (DS-29.14)
      'core:pane-id[]': { '@local': true, '@max_items': 4 },
      'core:pane-id': { '@local': true, '@nullable': true },
      // DS-23.31: the workspace in focus on this device, the one the pane in focus shows, else the first pane's; the core
      // keeps it
      'core:workspace-id': { '@local': true, '@nullable': true },
      // DS-23.31: its favorites, which its sidebar shows, keyed by its type (DS-14.8); stored, so every device has them
      'core:widget-favorites': { '@nullable': true },
      // DS-23.31: whether the sidebar is closed on this device
      '@sidebar_hidden': { '@extends': 'core:boolean', '@local': true, '@default': true },
      '@light_theme': { '@extends': 'core:theme', '@nullable': true },
      '@dark_theme': { '@extends': 'core:theme', '@nullable': true },
    },
    '@functions': {
      // DS-23.31: a neuron opened in the workspace in focus, its breadcrumb made anew from the home, traced to it (DS-29.11)
      // whatever way the workspace went before
      open: {
        '@fields': { neuron: 'core:data-neuron-id' },
        '@steps': [
          { '@extends': '@navigate()', '@router': '${core:workspace-id}', '@neuron': null },
          { '@extends': '@navigate()', '@router': '${core:workspace-id}', '@neuron': '${neuron}', '@trace': true },
        ],
      },
      // DS-23.31: a neuron opened on a new tab of the pane in focus, which is then the workspace in focus
      open_in_tab: {
        '@fields': { neuron: 'core:data-neuron-id' },
        '@steps': [
          { '@extends': 'core:pane-id.add_tab()' },
          { '@extends': '@set_local()', '@neuron': '${core:neuron-id()}', '@values': { 'core:workspace-id': '${core:pane-id.core:workspace-id}' } },
          { '@extends': '@navigate()', '@router': '${core:workspace-id}', '@neuron': '${neuron}', '@trace': true },
        ],
      },
      // DS-23.31: a neuron opened on a new pane, which is then in focus; with 4 already, in the workspace in focus
      open_in_pane: {
        '@fields': { neuron: 'core:data-neuron-id' },
        '@steps': [
          { '@extends': 'add_pane()' },
          { '@extends': '@set_local()', '@neuron': '${core:neuron-id()}', '@values': { 'core:workspace-id': '${core:pane-id.core:workspace-id}' } },
          { '@extends': '@navigate()', '@router': '${core:workspace-id}', '@neuron': '${neuron}', '@trace': true },
        ],
      },
      // DS-26.23: every neuron of a kind, as a table the workspace in focus shows, no neuron holding it
      open_kind: {
        '@fields': { kind: 'core:def-id' },
        // the root of the breadcrumb: no home before it
        '@steps': [{ '@extends': '@navigate()', '@router': '${core:workspace-id}', '@query': { '@extends': 'core:query-of-kind', '@from': '${kind}' }, '@root': true }],
      },
      // DS-28.18: a new preset from scratch: a draft of the empty widget, opened in the workspace in focus with its
      // consolidation editor open
      create_preset: [
        { '@extends': '@create()', '@definition': 'core:widget-preset', '@values': { '@shaped': true, '@draft': true }, '@result': 'draft' },
        { '@extends': 'open()', neuron: '${draft}' },
      ],
      // DS-28.16: a preset opened in its editor, over the workspace in focus
      edit_preset: {
        '@fields': { preset: 'core:def-id' },
        '@steps': [{ '@extends': 'core:workspace-id.open_preset()', preset: '${preset}' }],
      },
      // DS-28.16: a new widget of a preset, of no folder, shaped, opened in the workspace in focus; its kind's table lists it
      new_of_preset: {
        '@fields': { preset: 'core:def-id' },
        '@steps': [
          { '@extends': '@create()', '@definition': '${preset}', '@values': { '@shaped': true }, '@result': 'added' },
          { '@extends': 'open()', neuron: '${added}' },
        ],
      },
      // DS-28.17: what another app shares, a note under the home, its name the title and its text the text, opened
      share: {
        '@fields': { title: { '@extends': 'core:string', '@nullable': true }, text: { '@extends': 'core:markdown', '@nullable': true } },
        '@steps': [
          { '@extends': 'core:neuron.add_note()', title: '${title}', text: '${text}', '@result': 'added' },
          { '@extends': 'open()', neuron: '${added}' },
        ],
      },
      // DS-29.16: one more pane, with one tab on the home, in focus; up to 4
      add_pane: [
        {
          '@if': { 'core:pane-id[].core:count()': { '@under': 4 } },
          '@extends': '@create()',
          '@definition': 'core:workspace',
          '@local': true,
          '@values': { 'core:data-neuron-id': '${core:neuron.core:neuron-id()}' },
          '@result': 'space',
        },
        { '@if': { space: { '@not': null } }, '@extends': '@create()', '@definition': 'core:tab', '@local': true, '@values': { 'core:workspace-id': '${space.core:neuron-id()}' }, '@result': 'tab' },
        { '@if': { tab: { '@not': null } }, '@extends': '@create()', '@definition': 'core:pane', '@local': true, '@values': { 'core:workspace-id': '${space.core:neuron-id()}' }, '@result': 'pane' },
        { '@if': { pane: { '@not': null } }, '@extends': '@push_local()', '@neuron': '${pane.core:neuron-id()}', '@field': 'core:tab-id[]', '@value': '${tab.core:neuron-id()}' },
        { '@if': { pane: { '@not': null } }, '@extends': '@push_local()', '@neuron': '${core:neuron-id()}', '@field': 'core:pane-id[]', '@value': '${pane.core:neuron-id()}' },
        { '@if': { pane: { '@not': null } }, '@extends': '@set_local()', '@neuron': '${core:neuron-id()}', '@values': { 'core:pane-id': '${pane.core:neuron-id()}' } },
      ],
      // DS-29.16: a pane taken away and forgotten, with its tabs and their workspaces, down to 1
      close_pane: {
        '@fields': { pane: 'core:pane-id' },
        '@steps': [
          { '@if': { 'core:pane-id[].core:count()': { '@over': 1 } }, '@extends': '@remove_local()', '@neuron': '${core:neuron-id()}', '@field': 'core:pane-id[]', '@value': '${pane}', '@result': 'gone' },
          { '@if': { gone: { '@not': null } }, '@of': '${gone.core:tab-id[]}', '@each': 'tab', '@extends': 'tab.core:workspace-id.@delete()', '@optional': true },
          { '@if': { gone: { '@not': null } }, '@of': '${gone.core:tab-id[]}', '@each': 'tab', '@extends': 'tab.@delete()', '@optional': true },
          { '@if': { gone: { '@not': null } }, '@extends': 'gone.@delete()' },
        ],
      },
      // DS-29.16: the last pane taken away and forgotten, with its tabs and their workspaces, down to 1
      remove_pane: [
        { '@if': { 'core:pane-id[].core:count()': { '@over': 1 } }, '@extends': '@pop_local()', '@neuron': '${core:neuron-id()}', '@field': 'core:pane-id[]', '@result': 'gone' },
        { '@if': { gone: { '@not': null } }, '@of': '${gone.core:tab-id[]}', '@each': 'tab', '@extends': 'tab.core:workspace-id.@delete()', '@optional': true },
        { '@if': { gone: { '@not': null } }, '@of': '${gone.core:tab-id[]}', '@each': 'tab', '@extends': 'tab.@delete()', '@optional': true },
        { '@if': { gone: { '@not': null } }, '@extends': 'gone.@delete()' },
      ],
    },
  },
  {
    // DS-23.32, DS-29.12: shows one neuron at a time, its fields all primitives, so a device may keep one as a local neuron
    _id: 'core:router',
    '@description': 'Shows one neuron at a time, as this device chose.',
    '@fields': {
      // what it shows; with none, or one no longer there, the app's home (DS-23.32)
      'core:data-neuron-id': { '@nullable': true },
      // DS-23.32: or a query it shows the result of, in place of a neuron, kept as its values were bound (DS-29.7)
      '@query': { '@extends': 'core:source', '@nullable': true },
      'core:ui-id': { '@default': 'core:ui' },
      // DS-29.10: the neurons it went through after the home, in order, the one shown last
      'core:breadcrumb': {},
      // DS-29.7: the local flags each @navigate sets to true, as the overlays over what it shows that it hides; a kind of
      // router names its own
      '@navigate_hides': { '@extends': 'core:inline-list', '@items_extend': 'core:string', '@max_items': 32, '@default': [] },
    },
    // DS-23.32: its panel
    '@to': { 'core:ui': ROUTER_PANEL },
  },
  {
    // DS-29.16: a pane of the app on a device: its tabs, and the workspace it shows
    _id: 'core:pane',
    '@description': 'A pane of the app on this device: its tabs, and the workspace it shows.',
    '@fields': {
      'core:tab-id[]': { '@max_items': 32 },
      'core:workspace-id': { '@nullable': true },
      // DS-29.16: whether its tab bar shows with one tab, as it does while the app has more than one pane; the core keeps it
      '@tab_bar': { '@extends': 'core:boolean', '@default': false },
    },
    '@functions': {
      // DS-29.15: a new tab, on a new workspace, which shows the app's home (DS-23.32), shown at once; up to 32
      add_tab: [
        { '@if': { 'core:tab-id[].core:count()': { '@under': 32 } }, '@extends': '@create()', '@definition': 'core:workspace', '@local': true, '@result': 'space' },
        { '@if': { space: { '@not': null } }, '@extends': '@create()', '@definition': 'core:tab', '@local': true, '@values': { 'core:workspace-id': '${space.core:neuron-id()}' }, '@result': 'tab' },
        { '@if': { tab: { '@not': null } }, '@extends': '@push_local()', '@neuron': '${core:neuron-id()}', '@field': 'core:tab-id[]', '@value': '${tab.core:neuron-id()}' },
        { '@if': { space: { '@not': null } }, '@extends': '@set_local()', '@neuron': '${core:neuron-id()}', '@values': { 'core:workspace-id': '${space.core:neuron-id()}' } },
      ],
      // DS-29.15: a tab closed, it and its workspace forgotten with the local values kept within it, down to 1; when it
      // was shown, the first tab is
      close_tab: {
        '@fields': { tab: 'core:tab-id' },
        '@steps': [
          { '@if': { 'core:tab-id[].core:count()': { '@over': 1 } }, '@extends': '@remove_local()', '@neuron': '${core:neuron-id()}', '@field': 'core:tab-id[]', '@value': '${tab}', '@result': 'gone' },
          { '@if': { gone: { '@not': null } }, '@extends': 'gone.core:workspace-id.@delete()' },
          { '@if': { gone: { '@not': null } }, '@extends': 'gone.@delete()' },
        ],
      },
    },
    // DS-29.16: its tab bar when it has more than one tab, or the app more than one pane, and below it the workspace it shows
    '@to': { 'core:ui': { '@extends': 'core:define-ui-tabbed', 'core:workspace-id': '${core:workspace-id}', 'core:tab-id[]': '${core:tab-id[]}', '@tab_bar': '${@tab_bar}' } },
  },
  {
    // DS-29.15: a tab of the app on a device: the workspace it shows
    _id: 'core:tab',
    '@description': 'A tab of the app on this device, which shows a workspace.',
    '@fields': { 'core:workspace-id': { '@nullable': true } },
  },
  {
    // DS-29.14: a place of the app on a device: its own router and breadcrumb, and the local values of what it shows
    _id: 'core:workspace',
    '@extends': 'core:router',
    '@description': 'A place of the app on this device: what it shows, where it went, and its own local values.',
    // DS-28.16: the preset editor, over it, kept by this device as the rest of it is (DS-29.12): the preset it edits, and the field editor over it
    '@fields': {
      // DS-29.7: showing something else hides the preset editor and its field editor, which stand over what it shows
      '@navigate_hides': { '@default': ['@preset_hidden', '@preset_field_hidden'] },
      '@preset': { '@extends': 'core:def-id', '@nullable': true },
      '@preset_hidden': { '@extends': 'core:boolean', '@default': true },
      '@preset_field_hidden': { '@extends': 'core:boolean', '@default': true },
      '@preset_field_name': { '@extends': 'core:string', '@max': 100, '@nullable': true },
      '@preset_field_kind': { '@extends': 'core:field-kind', '@default': 'text' },
      '@preset_field_target': { '@extends': 'core:def-id', '@nullable': true },
      '@preset_field_invalid': { '@extends': 'core:boolean', '@default': false },
    },
    '@functions': {
      // DS-26.23: a new widget of a kind, of no folder, shaped, opened here; its kind's table lists it
      new_of_kind: {
        '@fields': { kind: 'core:def-id' },
        '@steps': [
          { '@extends': '@create()', '@definition': '${kind}', '@values': { '@shaped': true }, '@result': 'added' },
          { '@extends': '@navigate()', '@router': '${core:neuron-id()}', '@neuron': '${added}' },
        ],
      },
      // DS-28.18: a new preset of a kind: a draft of it, opened here with its consolidation editor open
      create_subpreset: {
        '@fields': { kind: 'core:def-id' },
        '@steps': [
          { '@extends': '@create()', '@definition': '${kind}', '@values': { '@shaped': true, '@draft': true }, '@result': 'draft' },
          { '@extends': '@navigate()', '@router': '${core:neuron-id()}', '@neuron': '${draft}' },
        ],
      },
      // DS-28.16: the preset editor opens on a preset, its field editor closed
      open_preset: {
        '@fields': { preset: 'core:def-id' },
        '@steps': [{ '@extends': '@set_local()', '@neuron': '${core:neuron-id()}', '@values': { '@preset': '${preset}', '@preset_hidden': false, '@preset_field_hidden': true } }],
      },
      close_preset: [{ '@extends': '@set_local()', '@neuron': '${core:neuron-id()}', '@values': { '@preset_hidden': true, '@preset_field_hidden': true } }],
      open_preset_field: [
        {
          '@extends': '@set_local()',
          '@neuron': '${core:neuron-id()}',
          '@values': { '@preset_field_hidden': false, '@preset_field_name': null, '@preset_field_kind': 'text', '@preset_field_target': null, '@preset_field_invalid': false },
        },
      ],
      close_preset_field: [{ '@extends': '@set_local()', '@neuron': '${core:neuron-id()}', '@values': { '@preset_field_hidden': true, '@preset_field_invalid': false } }],
      // DS-28.16: the field the editor holds, added to the preset; a name is marked while missing
      add_preset_field: [
        { '@if': { '@preset_field_name': null }, '@extends': '@set_local()', '@neuron': '${core:neuron-id()}', '@values': { '@preset_field_invalid': true } },
        { '@if': { '@preset_field_name': null }, '@extends': '@return()' },
        { '@extends': '@add_field()', '@definition': '${@preset}', '@name': '${@preset_field_name}', '@kind': '${@preset_field_kind}', '@target': '${@preset_field_target}' },
        { '@extends': 'close_preset_field()' },
      ],
    },
    // DS-23.32, DS-28.16: its panel, and over it the preset editor and its field editor
    '@to': { 'core:ui': { ...ROUTER_PANEL, '@fixed_children': { preset: PRESET_EDITOR, field: fieldEditor(PRESET_FIELD, { close: 'close_preset_field()', add: 'add_preset_field()' }) } } },
  },
  {
    _id: 'core:theme',
    '@fields': {
      '@title': { '@extends': 'core:string', '@max': 100, '@default': 'Theme' },
      '@mode': { '@extends': 'core:string', '@options': ['light', 'dark'], '@default': 'light' },
      ...Object.fromEntries(variables.map(([name]) => [name, color])),
      ...Object.fromEntries(Object.entries(SPACING).map(([name, value]) => [name, { '@extends': 'core:size', '@default': value }])),
    },
    '@to': { 'core:string': '@title' },
  },
  { _id: 'core:theme-light', '@extends': 'core:theme', '@fields': overrides('Light', 'light', 1) },
  { _id: 'core:theme-dark', '@extends': 'core:theme', '@fields': overrides('Dark', 'dark', 2) },
]
