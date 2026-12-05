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
      // DS-28.10: a click on its icon opens the icon selector on this device
      '@icon_selector_hidden': { '@extends': 'core:boolean', '@local': true, '@default': true },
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
    '@fields': { '@icon': { '@default': 'note' }, text: { '@extends': 'core:neuron-string', '@max': 10000, '@nullable': true } },
    // DS-28.3: the neurons its text names can be found from them (DS-20.27)
    '@indexed_by': ['text'],
    // DS-28.3: its text, which names neurons, as tall as what is written, the widget scrolling down as it grows
    '@to': {
      'core:ui': {
        '@extends': 'core:define-ui-widget',
        // its form (DS-26.21), its text a neuron text as tall as it needs, the fields after it right below
        '@content': { '@extends': 'core:define-ui-widget-form', inputs: { text: { 'core:ui-neuron-text': { '@value': '${text}', '@placeholder': 'Write something…' } } } },
      },
      'core:ui-grid-row': { text: { 'core:ui-neuron-text': { '@value': '${text}' } } },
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
    // widget icon, which adds a blank widget and opens it, where a person names it and chooses its kind (DS-28.9)
    _id: 'core:widget-list',
    '@extends': 'core:widget',
    '@name': 'Widget list',
    '@description': 'Widgets, one under another, and a button to add more.',
    '@fields': {
      // made the first time a widget is added, so a widget list added to another works at once
      '@icon': { '@default': 'list' },
      'core:list': { '@nullable': true },
    },
    '@functions': {
      // adds a new widget of a definition to its list, made the first time, and opens it
      add_widget: {
        '@fields': { definition: 'core:def-id' },
        '@steps': [
          { '@if': { 'core:list': null }, '@extends': '@create()', '@definition': 'core:list', '@values': { '@items_extend': 'core:widget' }, '@result': 'made' },
          { '@if': { 'core:list': null }, '@extends': '@set()', '@values': { 'core:list': '${made}' } },
          { '@extends': 'core:list.@add_new()', '@definition': '${definition}', '@result': 'added' },
          // the new widget opens in the workspace the person added it from (DS-29.7)
          { '@extends': '@navigate()', '@neuron': '${added.core:neuron-id()}' },
          // its result is the widget it added
          { '@extends': '@return()', '@value': '${added}' },
        ],
      },
    },
    // DS-28.5: + and the widget icon on top, which adds a blank widget and opens it, and below it the widgets, each a row
    // of its picture and name that opens it
    '@to': {
      'core:ui': {
        '@extends': 'core:define-ui-widget',
        // a list: no + Field, so its widgets are not confused with fields of its own (DS-28.7)
        '@add_field': false,
        '@actions': [{ '@extends': 'core:ui-icon-button', '@icon': 'widget', '@text': '+', '@label': 'New widget', '@click': { '@extends': 'add_widget()', definition: 'core:widget-blank' } }],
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
          },
        },
      },
    },
  },
  {
    // DS-28.9: a widget a person has just added and not yet given a kind: its name, open to write in, and the kinds of
    // widget to make it, each a button; Enter makes it a note, so it reads "New note" with a note's icon until then; any
    // kind it becomes keeps its id, so it stays open
    _id: 'core:widget-blank',
    '@extends': 'core:widget',
    '@name': 'New note',
    '@description': 'A widget just added, to name and give a kind.',
    '@fields': { '@icon': { '@default': 'note' } },
    '@to': {
      'core:ui': {
        '@extends': 'core:define-ui-widget',
        '@add_field': false,
        '@title': { '@extends': 'core:ui-title-input', '@neuron': '${core:neuron-id()}', '@open': true, '@enter': { '@extends': '@set()', '@values': { '@extends': 'core:widget-note' } } },
        // the definitions of widgets with a core:ui but this one (DS-25.27, DS-25.28), by name; one makes it of that kind
        '@content': {
          '@extends': 'core:ui-grid-list',
          '@each': 'kind',
          '@of': {
            '@extends': 'core:query-table',
            '@from': 'core:def',
            '@where': {
              'core:chain()': { '@contains': 'core:widget' },
              'core:representation-keys()': { '@contains': 'core:ui' },
              '@none': [{ 'core:chain()': { '@contains': 'core:widget-blank' } }, { 'core:chain()': { '@contains': 'core:widget-cluster' } }],
            },
            '@order_by': ['@name'],
          },
          'core:ui-grid-row': { 'core:ui-button': { '@icon': '${kind.core:icon()}', '@text': '${kind.@name}', '@click': { '@extends': '@set()', '@values': { '@extends': '${kind}' } } } },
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
    // DS-28.13: the cluster of the dataset, as its main node made it (cluster.md CL-1.8): what can be read of it in
    // cards, its nodes as a graph around the orchestrator, its users, and the invitations an admin makes
    _id: 'core:widget-cluster',
    '@extends': 'core:widget',
    '@name': 'Cluster',
    '@description': 'The cluster of the dataset: its nodes, its users, and its invitations.',
    '@fields': {
      '@icon': { '@default': 'cluster' },
      'core:cluster': { '@nullable': true },
      'core:widget-graph': { '@nullable': true },
      // its cards, each a read-only value (DS-28.11)
      'core:list': { '@nullable': true },
    },
    '@to': {
      'core:ui': {
        '@extends': 'core:define-ui-widget',
        '@add_field': false,
        // core-ui.md UI-7.3: each asks for the password of this node's user
        '@actions': [
          { '@extends': 'core:ui-invite', '@target': 'user', '@text': '+ User' },
          { '@extends': 'core:ui-invite', '@target': 'admin', '@text': '+ Admin' },
          { '@extends': 'core:ui-invite', '@target': 'dataset', '@text': '+ Dataset' },
          { '@extends': 'core:ui-invite', '@target': 'node', '@text': '+ Node' },
        ],
        '@content': {
          '@extends': 'core:define-ui-responsive',
          'core:area-threshold-dictionary': {
            // below md, one under another: the graph, the cards, the users
            'core:area-threshold': {
              '@extends': 'core:ui-grid',
              '@x_slots': 1,
              '@y_slots': 0,
              '@gap': 1,
              '@children': {
                graph: { '@height': 16, 'core:ui-graph': { '@center': '${core:widget-graph.center.core:neuron-id()}', '@nodes_of': '${core:widget-graph.nodes_of}', '@presence': true } },
                cards: {
                  '@order': 1,
                  'core:ui-grid-list': {
                    '@of': '${core:list}',
                    'core:ui-grid-row': { value: { '@extends': 'core:ui-readonly', '@label': '${@name}', '@neuron': '${of.core:neuron-id()}', '@field': '${field}', '@count_of': '${count_of}' } },
                  },
                },
                users: {
                  '@order': 2,
                  'core:ui-grid-list': {
                    '@of': { '@extends': 'core:query-table', '@from': 'core:user', '@order_by': ['username'] },
                    '@each': 'user',
                    'core:ui-grid-row': {
                      icon: { '@extends': 'core:ui-icon', '@icon': 'person', '@text': '' },
                      name: { '@extends': 'core:ui-text', '@order': 1, '@text': '${user.username}' },
                      roles: { '@extends': 'core:ui-text', '@order': 2, '@text': '${user.roles}', '@font_size': 0.75, '@color': '@neutral' },
                    },
                  },
                },
              },
            },
            // from md, side by side: the cards, the graph in the middle, twice as wide, and the users
            'core:area-threshold-md': {
              '@extends': 'core:ui-grid',
              '@x_slots': 4,
              '@y_slots': 1,
              '@gap': 1,
              '@children': {
                cards: {
                  'core:ui-grid-list': {
                    '@of': '${core:list}',
                    'core:ui-grid-row': { value: { '@extends': 'core:ui-readonly', '@label': '${@name}', '@neuron': '${of.core:neuron-id()}', '@field': '${field}', '@count_of': '${count_of}' } },
                  },
                },
                graph: { '@order': 1, '@x_size': 2, 'core:ui-graph': { '@center': '${core:widget-graph.center.core:neuron-id()}', '@nodes_of': '${core:widget-graph.nodes_of}', '@presence': true } },
                users: {
                  '@order': 2,
                  'core:ui-grid-list': {
                    '@of': { '@extends': 'core:query-table', '@from': 'core:user', '@order_by': ['username'] },
                    '@each': 'user',
                    'core:ui-grid-row': {
                      icon: { '@extends': 'core:ui-icon', '@icon': 'person', '@text': '' },
                      name: { '@extends': 'core:ui-text', '@order': 1, '@text': '${user.username}' },
                      roles: { '@extends': 'core:ui-text', '@order': 2, '@text': '${user.roles}', '@font_size': 0.75, '@color': '@neutral' },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  },
  {
    // DS-28.8: the neurons a person keeps at hand, any of them, the home among them; the app's sidebar shows them
    _id: 'core:widget-favorites',
    '@extends': 'core:widget-list',
    '@name': 'Favorites',
    '@description': 'The neurons kept at hand, in the sidebar.',
    '@fields': { '@icon': { '@default': 'star' } },
  },
]
