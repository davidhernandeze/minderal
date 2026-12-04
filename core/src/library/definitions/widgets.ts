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
      // DS-28.7: + Field opens a modal on this device, which asks the name of the field to add
      '@field_form_hidden': { '@extends': 'core:boolean', '@local': true, '@default': true },
      '@new_field_name': { '@extends': 'core:string', '@max': 100, '@local': true, '@nullable': true },
    },
    '@functions': {
      // DS-28.7: a field of its own, named as the modal says, of a kind; then the modal closes
      add_field: {
        '@fields': { kind: 'core:string' },
        '@steps': [
          { '@extends': '@add_field()', '@name': '${@new_field_name}', '@kind': '${kind}' },
          { '@extends': '@set_local()', '@neuron': '${@}', '@values': { '@new_field_name': null, '@field_form_hidden': true } },
        ],
      },
    },
    // DS-26.19: its UI is a definer value, laid out for the space it stands in; each kind of widget sets what it
    // changes, its content and its actions, or gives a definer of its own that extends it (DS-26.20)
    '@to': { 'core:ui': { '@extends': 'core:define-ui-widget' } },
  },
  {
    _id: 'core:widget-note',
    '@extends': 'core:widget',
    '@name': 'Note',
    '@description': 'A text to keep.',
    '@fields': { '@icon': { '@default': 'note' }, text: { ...text(10000), '@multiline': true } },
    // DS-28.3: its text, as a text area that fills the widget and scrolls inside itself
    '@to': {
      'core:ui': {
        '@extends': 'core:define-ui-widget',
        '@scroll_y': false,
        // its form (DS-26.21), its text a text area that fills it
        '@content': { '@extends': 'core:define-ui-widget-form', inputs: { text: { '@y_size': 0, 'core:ui-text-area': { '@value': '${text}', '@placeholder': 'Write something…' } } } },
      },
      'core:ui-grid-row': { text: input('text') },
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
        '@actions': [{ '@extends': 'core:ui-button', '@text': '+ Task', '@click': { '@extends': 'add_task()' } }],
        '@content': {
          '@extends': 'core:define-ui-widget-form',
          inputs: { tasks: { 'core:ui-table': { '@of': '${tasks}', '@items_ui': 'core:ui-grid-row', 'core:ui-grid-row': { done: { '@order': 0 }, title: { '@order': 1 } } } } },
        },
      },
    },
  },
  {
    // DS-28.5: widgets, held by a list neuron, each drawn as a row of its text that opens it; above them, + New and the
    // selector of the widgets to add, which + New shows on this device (DS-29)
    _id: 'core:widget-list',
    '@extends': 'core:widget',
    '@name': 'Widget list',
    '@description': 'Widgets, one under another, and a button to add more.',
    '@fields': {
      // made the first time a widget is added, so a widget list added to another works at once
      '@icon': { '@default': 'list' },
      'core:list': { '@nullable': true },
      '@selector_hidden': { '@extends': 'core:boolean', '@local': true, '@default': true },
      // DS-28.5: the name the selector's title gives the new widget, on this device
      '@new_widget_name': { '@extends': 'core:string', '@max': 299, '@local': true, '@nullable': true },
    },
    '@functions': {
      // adds a new widget of a definition to its list, made the first time, hides the selector, and gives the widget
      add_widget: {
        '@fields': { definition: 'core:def-id' },
        '@steps': [
          { '@if': { 'core:list': null }, '@extends': '@create()', '@definition': 'core:list', '@values': { '@items_extend': 'core:widget' }, '@result': 'made' },
          { '@if': { 'core:list': null }, '@extends': '@set()', '@values': { 'core:list': '${made}' } },
          { '@extends': 'core:list.@add_new()', '@definition': '${definition}', '@result': 'added' },
          // named as the selector's title says, when it says anything
          { '@if': { '@new_widget_name': { '@not': null } }, '@extends': 'added.@set()', '@values': { '@name': '${@new_widget_name}' } },
          { '@extends': '@set_local()', '@neuron': '${@}', '@values': { '@selector_hidden': true, '@new_widget_name': null } },
          // the new widget opens in the workspace the person added it from (DS-29.7)
          { '@extends': '@navigate()', '@neuron': '${added.core:neuron-id()}' },
          // its result is the widget it added
          { '@extends': '@return()', '@value': '${added}' },
        ],
      },
    },
    // DS-28.5: + New on top, which opens the selector of the widgets to add on this device (DS-29), and below it the
    // widgets, each a row of its picture and name that opens it
    '@to': {
      'core:ui': {
        '@extends': 'core:define-ui-widget',
        '@actions': [{ '@extends': 'core:ui-button', '@text': '+ New', '@click': { '@extends': '@set_local()', '@neuron': '${@}', '@values': { '@selector_hidden': false } } }],
        '@content': {
          '@extends': 'core:ui-grid',
          '@x_slots': 1,
          '@y_slots': 0,
          '@gap': 0.5,
          '@children': {
            // the widgets to add, in a modal over the workspace, open from + New until one is picked or it is closed
            selector: {
              '@hidden': '${@selector_hidden}',
              'core:ui-modal': {
                '@title': 'New widget',
                '@close': { '@extends': '@set_local()', '@neuron': '${@}', '@values': { '@selector_hidden': true, '@new_widget_name': null } },
                // its title is the name of the widget to add, to write (DS-23.63)
                'core:ui-title-input': { '@neuron': '${core:neuron-id()}', '@field': '@new_widget_name', '@placeholder': 'New widget' },
                // the definitions that implement core:widget and have a core:ui (DS-25.27, DS-25.28); a click adds one
                'core:ui-grid-list': {
                  '@search': true,
                  '@each': 'picked',
                  '@of': {
                    '@extends': 'core:query-table',
                    '@from': 'core:def',
                    '@where': { 'core:chain()': { '@contains': 'core:widget' }, 'core:representation-keys()': { '@contains': 'core:ui' }, '@name': { '@contains': '${@search}' } },
                    '@order_by': ['@name'],
                  },
                  // each its icon (DS-23.58) and its name
                  'core:ui-grid-row': {
                    '@click': { '@extends': 'add_widget()', definition: '${picked}' },
                    'core:ui-icon': { '@icon': '${picked.core:icon()}', '@text': '' },
                    'core:ui-text': { '@order': 1, '@text': '${picked.@name}' },
                  },
                },
              },
            },
            items: {
              '@order': 1,
              // the entry of each widget, which reads that widget (DS-23.20)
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
          },
        },
      },
    },
  },
]
