import type { JsonObject, StoredNeuron } from '../../neurons/format.js'

/**
 * Widgets (dataset.md §28): `core:widget`, the three core widgets, and the list that holds them, whose UI is made of the
 * definers of §26.
 */

const text = (max: number): JsonObject => ({ '@extends': 'core:string', '@max': max, '@nullable': true })
const input = (path: string, order = 0, placeholder?: string): JsonObject => ({
  '@extends': 'core:ui-text-input',
  '@value': `\${${path}}`,
  ...(order > 0 ? { '@order': order } : {}),
  ...(placeholder === undefined ? {} : { '@placeholder': placeholder }),
})

export const widgetDefinitions: readonly StoredNeuron[] = [
  {
    // DS-28.1: what groups functionality, shown as a part of an app; it has no UI by context (DS-23.27)
    _id: 'core:widget',
    '@name': 'Widget',
    '@description': 'Something a person uses in an app, grouping what belongs together.',
    // DS-28.1: what a person calls it, and its picture, which each kind of widget gives by default
    '@fields': {
      '@name': { '@extends': 'core:string', '@max': 299, '@nullable': true },
      '@icon': { '@extends': 'core:icon', '@default': 'widget' },
      // DS-28.7: Add field opens the field editor on this device, over its workspace: the field being added, a draft
      '@field_form_hidden': { '@extends': 'core:boolean', '@local': true, '@default': true },
      '@new_field_name': { '@extends': 'core:string', '@max': 100, '@local': true, '@nullable': true },
      '@new_field_kind': { '@extends': 'core:field-kind', '@local': true, '@default': 'text' },
      '@new_field_target': { '@extends': 'core:def-id', '@local': true, '@nullable': true },
      '@new_field_required': { '@extends': 'core:boolean', '@local': true, '@default': false },
      '@new_field_value': { '@extends': 'core:primitive', '@local': true, '@nullable': true },
      // DS-28.7: what Add found missing, marked until it is given
      '@new_field_invalid': { '@extends': 'core:boolean', '@local': true, '@default': false },
      // DS-28.10: a click on its icon opens the icon selector on this device
      '@icon_selector_hidden': { '@extends': 'core:boolean', '@local': true, '@default': true },
      // DS-30.11: how its markdown is shown on this device: with line numbers, at a size, and the lines folded, each
      // the key of its field, which has no space, a space and the line, as "text ## Day 1"
      '@markdown_line_numbers': { '@extends': 'core:boolean', '@local': true, '@default': false },
      '@markdown_size': { '@extends': 'core:number', '@min': 0.75, '@max': 2, '@local': true, '@default': 1 },
      '@markdown_folds': { '@extends': 'core:inline-list', '@items_extend': 'core:string', '@max_items': 256, '@local': true, '@default': [] },
    },
    '@functions': {
      // DS-28.10: its icon, as the icon selector gives it; then the selector closes
      set_icon: {
        '@fields': { icon: 'core:icon' },
        '@steps': [
          { '@extends': '@set()', '@values': { '@icon': '${icon}' } },
          { '@extends': '@set_local()', '@neuron': '${@}', '@values': { '@icon_selector_hidden': true } },
        ],
      },
      // DS-28.7: the field the editor holds, added: a name, and a value when it is required, are marked while missing
      add_field: [
        { '@if': { '@new_field_name': null }, '@extends': '@set_local()', '@neuron': '${@}', '@values': { '@new_field_invalid': true } },
        { '@if': { '@new_field_name': null }, '@extends': '@return()' },
        { '@if': { '@new_field_required': true, '@new_field_value': null, '@new_field_kind': { '@not': 'yes_no' } }, '@extends': '@set_local()', '@neuron': '${@}', '@values': { '@new_field_invalid': true } },
        { '@if': { '@new_field_required': true, '@new_field_value': null, '@new_field_kind': { '@not': 'yes_no' } }, '@extends': '@return()' },
        { '@extends': '@add_field()', '@name': '${@new_field_name}', '@kind': '${@new_field_kind}', '@target': '${@new_field_target}', '@required': '${@new_field_required}', '@value': '${@new_field_value}' },
        { '@extends': 'close_field_form()' },
      ],
      // DS-28.7: the field editor closes, and what it held is forgotten
      close_field_form: [
        {
          '@extends': '@set_local()',
          '@neuron': '${@}',
          '@values': { '@field_form_hidden': true, '@new_field_name': null, '@new_field_kind': 'text', '@new_field_target': null, '@new_field_required': false, '@new_field_value': null, '@new_field_invalid': false },
        },
      ],
    },
    // DS-26.19: its UI is a definer value, laid out for the space it stands in; each kind of widget sets what it
    // changes, its content and its actions, or gives a definer of its own that extends it (DS-26.20)
    '@to': { 'core:ui': { '@extends': 'core:define-ui-widget' } },
  },
  {
    // DS-28.9: a ready-made widget: the empty one, and every kind a person makes from it, one at a time. One a person
    // has just added is not shaped yet: its name, open to write in, and "What is?", Skip and each ready-made kind, a
    // button; Enter or Skip keeps it empty, a kind makes it of that kind, and any keeps its id, so it stays open
    _id: 'core:widget-preset',
    '@extends': 'core:widget',
    '@name': 'Empty widget',
    '@description': 'A ready-made widget; just added, one to name and shape.',
    '@fields': {
      '@shaped': { '@extends': 'core:boolean', '@default': true },
      // DS-28.15: whether it may be consolidated as a definition of its own; a kind sets it, a folder never
      '@consolidable': { '@extends': 'core:boolean', '@default': true },
      // DS-28.18: a draft, made to be consolidated into a new preset: its consolidation editor open until it is, or deleted
      '@draft': { '@extends': 'core:boolean', '@default': false },
      // DS-28.15: Consolidate opens the consolidation editor on this device, over its workspace: the definition being made
      '@consolidation_open': { '@extends': 'core:boolean', '@local': true, '@nullable': true, '@default': '${@draft}' },
      '@consolidation_name': { '@extends': 'core:string', '@max': 299, '@local': true, '@nullable': true },
      '@consolidation_icon': { '@extends': 'core:icon', '@local': true, '@nullable': true, '@default': '${@icon}' },
      '@consolidation_off': { '@extends': 'core:integer', '@min': 0, '@max': 64, '@local': true, '@default': 0 },
      '@consolidation_removed': { '@extends': 'core:inline-list', '@items_extend': 'core:string', '@max_items': 256, '@local': true, '@default': [] },
      '@consolidation_required': { '@extends': 'core:inline-list', '@items_extend': 'core:string', '@max_items': 256, '@local': true, '@default': [] },
      '@consolidation_invalid': { '@extends': 'core:boolean', '@local': true, '@default': false },
    },
    '@functions': {
      // DS-28.15: the editor opens afresh, its icon the widget's own
      open_consolidation: [
        {
          '@extends': '@set_local()',
          '@neuron': '${@}',
          '@values': { '@consolidation_open': true, '@consolidation_name': null, '@consolidation_icon': '${@icon}', '@consolidation_off': 0, '@consolidation_removed': [], '@consolidation_required': [], '@consolidation_invalid': false },
        },
      ],
      // a draft closed is a preset not made: it goes (DS-28.18)
      close_consolidation: [
        { '@extends': '@set_local()', '@neuron': '${@}', '@values': { '@consolidation_open': false, '@consolidation_invalid': false } },
        { '@if': { '@draft': true }, '@extends': '@delete()' },
      ],
      // DS-28.15: with no name, the name is marked and nothing made; else the definition, and the editor closes
      consolidate: [
        { '@if': { '@consolidation_name': null }, '@extends': '@set_local()', '@neuron': '${@}', '@values': { '@consolidation_invalid': true } },
        { '@if': { '@consolidation_name': null }, '@extends': '@return()' },
        // a draft: the preset made and its table shown where the draft stood; closing the editor, the draft goes (DS-28.18)
        { '@if': { '@draft': true }, '@extends': 'consolidate_draft()' },
        {
          '@if': { '@draft': false },
          '@extends': '@consolidate()',
          '@name': '${@consolidation_name}',
          '@icon': '${@consolidation_icon}',
          '@off': '${@consolidation_off}',
          '@removed': '${@consolidation_removed}',
          '@required': '${@consolidation_required}',
        },
        { '@extends': 'close_consolidation()' },
      ],
      consolidate_draft: [
        {
          '@extends': '@consolidate()',
          '@name': '${@consolidation_name}',
          '@icon': '${@consolidation_icon}',
          '@off': '${@consolidation_off}',
          '@removed': '${@consolidation_removed}',
          '@required': '${@consolidation_required}',
          '@result': 'made',
        },
        { '@extends': '@navigate()', '@query': { '@extends': 'core:query-of-kind', '@from': '${made}' } },
      ],
    },
    '@to': {
      'core:ui': {
        '@extends': 'core:define-ui-widget',
        '@title': { '@extends': 'core:ui-title-input', '@neuron': '${core:neuron-id()}', '@open': '${@shaped.core:not()}', '@enter': { '@extends': '@set()', '@values': { '@shaped': true } } },
        // no fields to add until it is shaped: it may yet become a kind of its own; nor yet a kind of its own to make
        '@add_field_hidden': '${@shaped.core:not()}',
        '@consolidate': true,
        '@content': {
          '@extends': 'core:ui-grid',
          '@x_slots': 1,
          '@y_slots': 0,
          '@gap': 0.5,
          '@hidden': '${@shaped}',
          '@children': {
            label: { 'core:ui-text': { '@text': 'What is?', '@font_size': 0.75, '@color': '@neutral' } },
            kinds: {
              '@order': 1,
              'core:ui-flex': {
                '@item_max_width': 10,
                skip: { '@extends': 'core:ui-button', '@text': 'Skip', '@click': { '@extends': '@set()', '@values': { '@shaped': true } } },
                // the ready-made kinds but the empty one, by name (DS-25.27, DS-25.28)
                presets: {
                  '@extends': 'core:ui-grid-list',
                  '@order': 1,
                  '@each': 'kind',
                  '@of': {
                    '@extends': 'core:query-table',
                    '@from': 'core:def',
                    '@where': { 'core:chain()': { '@contains': 'core:widget-preset' }, 'core:neuron-id()': { '@not': 'core:widget-preset' } },
                    '@order_by': ['@name'],
                  },
                  'core:ui-button': { '@icon': '${kind.core:icon()}', '@text': '${kind.@name}', '@click': { '@extends': '@set()', '@values': { '@extends': '${kind}', '@shaped': true } } },
                },
              },
            },
          },
        },
      },
    },
  },
  {
    _id: 'core:widget-note',
    '@extends': 'core:widget-preset',
    '@name': 'Note',
    '@description': 'A text to keep.',
    '@fields': { '@icon': { '@default': 'note' }, text: { '@extends': 'core:markdown', '@nullable': true } },
    // DS-28.3: the neurons its text names can be found from them (DS-20.27)
    '@indexed_by': ['text'],
    // DS-28.3: its text, markdown that names neurons (§30), as tall as what is written, the widget scrolling down as it grows
    '@to': {
      'core:ui': {
        '@extends': 'core:define-ui-widget',
        // its form (DS-26.21), its text a markdown editor as tall as it needs, the fields after it right below
        '@content': { '@extends': 'core:define-ui-widget-form', inputs: { text: { 'core:ui-markdown': { '@value': '${text}', '@placeholder': 'Write something…' } } } },
      },
      'core:ui-grid-row': { text: { 'core:ui-neuron-text': { '@value': '${text}' } } },
    },
  },
  {
    // DS-30.12: a part of a markdown text, from a heading to the next, or what comes before the first one
    _id: 'core:markdown-section',
    '@extends': 'core:neuron',
    '@description': 'A part of a markdown text, from one heading to the next.',
    '@fields': { 'core:markdown': { '@nullable': true } },
  },
  {
    // DS-30.13: a markdown text kept in sections, each a neuron of its own, so two people who write in different
    // sections never conflict; its list made the first time it is written
    _id: 'core:widget-markdown',
    '@extends': 'core:widget-preset',
    '@name': 'Markdown',
    '@description': 'A text of headings, lists and code, kept in sections.',
    '@fields': { '@icon': { '@default': 'pencil' }, 'core:list': { '@nullable': true } },
    '@functions': {
      set_markdown: {
        '@fields': { text: { '@extends': 'core:markdown', '@nullable': true }, base: { '@extends': 'core:markdown', '@nullable': true } },
        '@steps': [
          { '@if': { 'core:list': null }, '@extends': '@create()', '@definition': 'core:list', '@values': { '@items_extend': 'core:markdown-section' }, '@result': 'made' },
          { '@if': { 'core:list': null }, '@extends': '@set()', '@values': { 'core:list': '${made}' } },
          { '@extends': 'core:list.@set_markdown()', '@text': '${text}', '@base': '${base}' },
        ],
      },
    },
    '@to': {
      'core:ui': {
        '@extends': 'core:define-ui-widget',
        // its text is all it holds: no + Field
        '@add_field': false,
        '@content': { '@extends': 'core:ui-markdown', '@sections': '${core:list}', '@save': { '@extends': 'set_markdown()' }, '@placeholder': 'Write something…' },
      },
    },
  },
  {
    _id: 'core:widget-task',
    '@extends': 'core:widget',
    '@name': 'Task',
    '@description': 'Something to do, done or not.',
    '@fields': { '@icon': { '@default': 'task' }, title: text(299), done: { '@extends': 'core:boolean', '@default': false } },
    // DS-28.3: as a row, as a checklist shows its tasks: a box to check, and its title to write
    '@to': { 'core:ui-grid-row': { done: { '@extends': 'core:ui-checkbox', '@value': '${done}' }, title: input('title', 1, 'Title') } },
  },
  {
    // DS-28.4: its tasks are a list it holds by a relation, which add_task makes the first time
    _id: 'core:widget-checklist',
    '@extends': 'core:widget',
    '@name': 'Checklist',
    '@description': 'Tasks under a title.',
    '@fields': { '@icon': { '@default': 'checklist' }, title: text(299), tasks: { '@extends': 'core:list', '@nullable': true } },
    '@functions': {
      add_task: [
        { '@if': { tasks: null }, '@extends': '@create()', '@definition': 'core:list', '@values': { '@items_extend': 'core:widget-task' }, '@result': 'made' },
        { '@if': { tasks: null }, '@extends': '@set()', '@values': { tasks: '${made}' } },
        { '@extends': 'tasks.@add_new()', '@definition': 'core:widget-task' },
      ],
    },
    // DS-28.4: + Task on top; its form, its tasks each as its own row (DS-26.21), a box to check and a title to write
    '@to': {
      'core:ui': {
        '@extends': 'core:define-ui-widget',
        // a list: no + Field, so its tasks are not confused with fields of its own (DS-28.7)
        '@add_field': false,
        '@actions': [{ '@extends': 'core:ui-text-button', '@text': '+ Task', '@click': { '@extends': 'add_task()' } }],
        '@content': {
          '@extends': 'core:define-ui-widget-form',
          inputs: { tasks: { 'core:ui-table': { '@of': '${tasks}', '@items_ui': 'core:ui-grid-row', 'core:ui-grid-row': { done: { '@order': 0 }, title: { '@order': 1 } } } } },
        },
      },
    },
  },
  {
    // DS-28.5: widgets, held by a list neuron, each drawn as a row of its text that opens it; above them, + and the
    // widget icon, which adds a new widget and opens it, where a person names it and shapes it (DS-28.9)
    _id: 'core:widget-folder',
    '@extends': 'core:widget-preset',
    '@name': 'Folder',
    '@description': 'Widgets, one under another, and a button to add more.',
    '@fields': {
      // made the first time a widget is added, so a folder added to another works at once
      '@icon': { '@default': 'folder' },
      // DS-28.15: what it holds is its own: never a definition of its own
      '@consolidable': { '@default': false },
      'core:list': { '@nullable': true },
    },
    '@functions': {
      // DS-28.16: adds a new widget of a preset to its list, made the first time, shaped already; its result is the widget
      add_of: {
        '@fields': { preset: 'core:def-id' },
        '@steps': [
          { '@if': { 'core:list': null }, '@extends': '@create()', '@definition': 'core:list', '@values': { '@items_extend': 'core:widget' }, '@result': 'made' },
          { '@if': { 'core:list': null }, '@extends': '@set()', '@values': { 'core:list': '${made}' } },
          { '@extends': 'core:list.@add_new()', '@definition': '${preset}', '@values': { '@shaped': true }, '@result': 'added' },
          { '@extends': '@return()', '@value': '${added}' },
        ],
      },
      // DS-28.17: adds a note to its list, made the first time, given its name and its text, its result the note
      add_note: {
        '@fields': { title: { '@extends': 'core:string', '@nullable': true }, text: { '@extends': 'core:markdown', '@nullable': true } },
        '@steps': [
          { '@if': { 'core:list': null }, '@extends': '@create()', '@definition': 'core:list', '@values': { '@items_extend': 'core:widget' }, '@result': 'made' },
          { '@if': { 'core:list': null }, '@extends': '@set()', '@values': { 'core:list': '${made}' } },
          { '@extends': 'core:list.@add_new()', '@definition': 'core:widget-note', '@values': { '@shaped': true }, '@result': 'added' },
          // what is not given, or given empty, is left unset
          { '@if': { '@none': [{ title: null }, { title: '' }] }, '@extends': 'added.@set()', '@values': { '@name': '${title}' } },
          { '@if': { '@none': [{ text: null }, { text: '' }] }, '@extends': 'added.@set()', '@values': { text: '${text}' } },
          { '@extends': '@return()', '@value': '${added.core:neuron-id()}' },
        ],
      },
      // adds a new widget to its list, made the first time, not shaped yet (DS-28.9), and opens it
      add_widget: {
        '@steps': [
          { '@if': { 'core:list': null }, '@extends': '@create()', '@definition': 'core:list', '@values': { '@items_extend': 'core:widget' }, '@result': 'made' },
          { '@if': { 'core:list': null }, '@extends': '@set()', '@values': { 'core:list': '${made}' } },
          { '@extends': 'core:list.@add_new()', '@definition': 'core:widget-preset', '@values': { '@shaped': false }, '@result': 'added' },
          // the new widget opens in the workspace the person added it from (DS-29.7)
          { '@extends': '@navigate()', '@neuron': '${added.core:neuron-id()}' },
          // its result is the widget it added
          { '@extends': '@return()', '@value': '${added}' },
        ],
      },
    },
    // DS-28.5: + and the widget icon on top, which adds a widget to shape and opens it, and below it the widgets, each a row
    // of its picture and name that opens it
    '@to': {
      'core:ui': {
        '@extends': 'core:define-ui-widget',
        // a list: no + Field, so its widgets are not confused with fields of its own (DS-28.7)
        // never consolidated (`@consolidable`), so it offers no Consolidate, nor keeps room for it
        '@consolidate': false,
        '@add_field': false,
        '@actions': [{ '@extends': 'core:ui-icon-button', '@icon': 'widget', '@text': '+', '@label': 'New widget', '@click': { '@extends': 'add_widget()' } }],
        '@content': {
          '@extends': 'core:ui-grid',
          '@x_slots': 1,
          '@y_slots': 0,
          '@children': {
            // the entry of each widget, which reads that widget (DS-23.20)
            items: {
              'core:ui-grid-list': {
                '@of': '${core:list}',
                // its picture, and its name, or else the name of its kind (DS-23.57); it is edited where the widget is open
                'core:ui-grid-row': {
                  '@click': { '@open': '${@}' },
                  'core:ui-icon': { '@icon': '${@icon}', '@text': '' },
                  'core:ui-title-input': { '@order': 1, '@neuron': '${core:neuron-id()}', '@font_size': 1, '@font_weight': 'normal', '@disabled': true },
                },
              },
            },
            // DS-28.5: + New below them too, as on top
            new: { '@order': 1, '@height': 2.5, '@align_x': 'start', '@align_y': 'center', 'core:ui-text-button': { '@text': '+ New', '@click': { '@extends': 'add_widget()' } } },
          },
        },
      },
    },
  },
  {
    // DS-28.11: one value of the dataset, read, never edited: a field of a neuron, its name with no field, or how many
    // neurons a definition has; its name says what it is
    _id: 'core:widget-readonly',
    '@extends': 'core:widget',
    '@name': 'Read-only value',
    '@description': 'One value of the dataset, to read.',
    '@fields': {
      '@icon': { '@default': 'list' },
      of: { '@extends': 'core:neuron', '@nullable': true },
      field: { '@extends': 'core:string', '@max': 100, '@nullable': true },
      count_of: { '@extends': 'core:def-id', '@nullable': true },
    },
    '@to': {
      'core:ui': {
        '@extends': 'core:define-ui-widget',
        '@add_field': false,
        '@content': { '@extends': 'core:ui-readonly', '@neuron': '${of.core:neuron-id()}', '@field': '${field}', '@count_of': '${count_of}' },
      },
    },
  },
  {
    // DS-28.12: neurons as a graph around a center, the neurons of a definition, each linked to it
    _id: 'core:widget-graph',
    '@extends': 'core:widget',
    '@name': 'Graph',
    '@description': 'Neurons as a graph around a center.',
    '@fields': {
      '@icon': { '@default': 'cluster' },
      center: { '@extends': 'core:neuron', '@nullable': true },
      nodes_of: { '@extends': 'core:def-id', '@nullable': true },
      presence: { '@extends': 'core:boolean', '@default': false },
    },
    '@to': {
      'core:ui': {
        '@extends': 'core:define-ui-widget',
        '@add_field': false,
        '@scroll_y': false,
        '@content': {
          '@extends': 'core:ui-grid',
          '@x_slots': 1,
          '@y_slots': 0,
          '@children': { graph: { '@y_size': 0, 'core:ui-graph': { '@center': '${center.core:neuron-id()}', '@nodes_of': '${nodes_of}', '@presence': '${presence}' } } },
        },
      },
    },
  },
  {
    // DS-28.8: the neurons a person keeps at hand, any of them, the home among them; the app's sidebar shows them
    // DS-28.8: the app's own, never a kind a person makes: a widget, not a folder, so it is no ready-made kind
    _id: 'core:widget-favorites',
    '@extends': 'core:widget',
    '@name': 'Favorites',
    '@description': 'The neurons kept at hand, in the sidebar.',
    '@fields': { '@icon': { '@default': 'star' }, 'core:list': { '@nullable': true } },
  },
]
