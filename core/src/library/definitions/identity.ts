import type { Json, JsonObject, StoredNeuron } from '../../neurons/format.js'

/**
 * Identity and the cluster's own records (dataset.md §27, cluster.md CL-1.8, capabilities.md §2 and §5): users, the
 * cluster, its nodes, their capabilities and its secrets. Only `system` writes their neurons (DS-27.6).
 */

const nullable = (type: string, settings: JsonObject = {}): JsonObject => ({ '@extends': type, '@nullable': true, ...settings })
const names = (settings: JsonObject = {}): JsonObject => ({ '@extends': 'core:inline-list', '@items_extend': 'core:member-name', '@max_items': 64, ...settings })
/** DS-28.1: the picture a meta neuron shows, its definition's by default, as a widget's. */
const icon = (name: string): JsonObject => ({ '@extends': 'core:icon', '@default': name })
/** DS-27.10: one value of the neuron a view shows, read, never edited, its name above it (DS-28.11). */
const card = (label: string, order: number, value: JsonObject): JsonObject => ({ '@order': order, value: { '@extends': 'core:ui-readonly', '@label': label, '@neuron': '${core:neuron-id()}', ...value } })
/** DS-27.10: cards one under another, a gap between them. */
const cards = (children: JsonObject): JsonObject => ({ '@extends': 'core:ui-grid', '@x_slots': 1, '@y_slots': 0, '@gap': 1, '@children': children })
/** DS-27.10: the neurons of a list or a query as rows, each its icon and its name. */
const rows = (of: Json, each: string, name: string, extra: JsonObject = {}): JsonObject => ({
  'core:ui-grid-list': {
    '@of': of,
    '@each': each,
    'core:ui-grid-row': {
      icon: { '@extends': 'core:ui-icon', '@icon': `\${${each}.core:icon()}`, '@text': '' },
      name: { '@extends': 'core:ui-text', '@order': 1, '@text': name },
      ...extra,
    },
  },
})
/** DS-27.10: a list under its label, small and muted, as a card's. */
const section = (label: string, order: number, list: JsonObject): JsonObject => ({
  '@order': order,
  '@x_slots': 1,
  '@y_slots': 0,
  '@gap': 0.5,
  '@children': { label: { 'core:ui-text': { '@text': label, '@font_size': 0.75, '@color': '@neutral' } }, list: { '@order': 1, ...list } },
})
/** DS-27.10: a device link any user makes, then the invitations an admin makes, each asking for the password of this node's user (core-ui.md UI-7.3). */
const INVITES: Json[] = [
  { '@extends': 'core:ui-invite', '@target': 'device', '@text': '+ Device' },
  { '@extends': 'core:ui-invite', '@target': 'user', '@text': '+ User' },
  { '@extends': 'core:ui-invite', '@target': 'admin', '@text': '+ Admin' },
  { '@extends': 'core:ui-invite', '@target': 'dataset', '@text': '+ Dataset' },
  { '@extends': 'core:ui-invite', '@target': 'node', '@text': '+ Node' },
]
const users = (): JsonObject =>
  rows({ '@extends': 'core:query-table', '@from': 'core:user', '@order_by': ['username'] }, 'user', '${user.username}', {
    // the user of this device's node, marked after their username (DS-27.11)
    you: { '@extends': 'core:ui-text', '@order': 2, '@text': '(You)', '@font_size': 0.75, '@color': '@neutral', '@hidden': '${user.@you.core:not()}' },
    roles: { '@extends': 'core:ui-text', '@order': 3, '@text': '${user.roles}', '@font_size': 0.75, '@color': '@neutral' },
  })
const graph = (): JsonObject => ({ 'core:ui-graph': { '@center': '${core:neuron-id()}', '@nodes_of': 'core:node', '@presence': true } })
const clusterCards = (): JsonObject =>
  cards({
    orchestrator: card('Orchestrator', 0, { '@field': 'orchestrator' }),
    main: card('Main node', 1, { '@field': 'main_node' }),
    nodes: card('Nodes', 2, { '@neuron': null, '@count_of': 'core:node' }),
    users: card('Users', 3, { '@neuron': null, '@count_of': 'core:user' }),
    max: card('Max nodes per user', 4, { '@field': 'max_nodes_per_user' }),
  })

export const identityPrimitives: readonly StoredNeuron[] = [
  // DS-27.4: a user's id, or `system`
  { _id: 'core:author-id', '@extends': 'core:string', '@max': 64, '@description': 'Who made a write: a user, or system.' },
  // CP-1.1: `<name>@<major>`
  { _id: 'core:capability-id', '@extends': 'core:string', '@max': 64, '@description': 'A capability and its major version, such as fetch@1.' },
  {
    _id: 'core:secret-value',
    '@extends': 'core:string',
    '@max': 10000,
    '@description': 'The value of a secret: given only on a node offering secrets@1, where a capability puts it in (capabilities.md CP-5.2).',
  },
]

export const identityDefinitions: readonly StoredNeuron[] = [
  {
    _id: 'core:user',
    '@description': 'Someone who writes the dataset: a person or an AI agent.',
    '@written_by_roles': [],
    '@indexed_by': ['username'],
    // DS-27.11: @you, whether the user is the one who owns this device's node, kept by the core as a local value
    '@fields': { '@icon': icon('person'), username: 'core:member-name', roles: names({ '@default': [] }), '@you': { '@extends': 'core:boolean', '@local': true, '@device_wide': true, '@default': false } },
    '@to': { 'core:string': 'username', 'core:ui': { '@extends': 'core:define-ui-user' } },
  },
  {
    _id: 'core:cluster',
    '@name': 'Cluster',
    '@description': 'The cluster of this dataset: where its orchestrator is, and its rules.',
    '@written_by_roles': [],
    '@unique': true,
    '@indexed_by': ['orchestrator'],
    '@fields': {
      orchestrator: nullable('core:url'),
      max_nodes_per_user: { '@extends': 'core:count', '@default': 5 },
      '@icon': icon('cluster'),
      main_node: nullable('core:node'),
    },
    '@to': { 'core:ui': { '@extends': 'core:define-ui-cluster' } },
  },
  {
    _id: 'core:capability',
    '@description': 'Something a node does for others, and who may ask it.',
    '@written_by_roles': [],
    '@fields': {
      id: 'core:capability-id',
      enabled: { '@extends': 'core:boolean', '@default': false },
      '@icon': icon('star'),
      '@used_by_roles': nullable('core:inline-list', { '@items_extend': 'core:member-name', '@max_items': 64 }),
    },
    '@to': { 'core:string': 'id', 'core:ui': { '@extends': 'core:define-ui-capability' } },
  },
  {
    _id: 'core:node',
    '@description': 'A node of the cluster: a device or a server that takes part in it.',
    '@written_by_roles': [],
    '@indexed_by': ['node_id', 'owner'],
    '@fields': {
      node_id: { '@extends': 'core:string', '@max': 64 },
      name: { '@extends': 'core:string', '@max': 200 },
      runtime: { '@extends': 'core:string', '@max': 64 },
      owner: nullable('core:user'),
      trusted: { '@extends': 'core:boolean', '@default': false },
      capabilities: nullable('core:list', { '@items_extend': 'core:capability' }),
      // what its runtime is: a laptop for a server or a computer, a phone for a browser (DS-27.10)
      '@icon': icon('laptop'),
    },
    '@to': { 'core:string': 'name', 'core:ui': { '@extends': 'core:define-ui-node' } },
  },
  {
    _id: 'core:secret',
    '@description': 'A secret the cluster keeps: its value lives only on trusted nodes.',
    '@written_by_roles': [],
    '@indexed_by': ['name'],
    '@fields': { name: 'core:member-name', description: nullable('core:string', { '@max': 1000 }) },
    // its value is given by code, only where a capability puts it in (CP-5.2)
    '@to': { 'core:string': 'name', 'core:secret-value': { '@reads': [] } },
  },

  // DS-27.10: each meta neuron as a view (DS-26.22): its icon and its name on top, what can be read of it below
  {
    _id: 'core:define-ui-user',
    '@extends': 'core:define-ui-view',
    '@description': 'A user as a view: its roles, and the nodes it owns.',
    '@fields': {
      '@icon': { '@default': '${core:icon()}' },
      '@title': { '@default': '${username}' },
      '@content': {
        '@default': cards({
          roles: card('Roles', 0, { '@field': 'roles' }),
          nodes: section('Nodes', 1, rows({ '@extends': 'core:query-table', '@from': 'core:node', '@where': { owner: '${core:neuron-id()}' }, '@order_by': ['name'] }, 'node', '${node.name}')),
        }),
      },
    },
  },
  {
    _id: 'core:define-ui-node',
    '@extends': 'core:define-ui-view',
    '@description': 'A node as a view: its runtime, its owner, whether it is trusted, and its capabilities.',
    '@fields': {
      '@icon': { '@default': '${core:icon()}' },
      '@title': { '@default': '${name}' },
      '@content': {
        '@default': cards({
          runtime: card('Runtime', 0, { '@field': 'runtime' }),
          owner: card('Owner', 1, { '@field': 'owner' }),
          trusted: card('Trusted', 2, { '@field': 'trusted' }),
          id: card('Node id', 3, { '@field': 'node_id' }),
          capabilities: section('Capabilities', 4, rows('${capabilities}', 'capability', '${capability.id}')),
        }),
      },
    },
  },
  {
    _id: 'core:define-ui-capability',
    '@extends': 'core:define-ui-view',
    '@description': 'A capability as a view: whether it is enabled, and the roles that may use it.',
    '@fields': {
      '@icon': { '@default': '${core:icon()}' },
      '@title': { '@default': '${id}' },
      '@content': { '@default': cards({ enabled: card('Enabled', 0, { '@field': 'enabled' }), roles: card('Used by roles', 1, { '@field': '@used_by_roles' }) }) },
    },
  },
  {
    // DS-28.13: the cluster as its main node made it (cluster.md CL-1.8): its cards, its nodes as a graph around it, its
    // users, and the invitations an admin makes
    _id: 'core:define-ui-cluster',
    '@extends': 'core:define-ui-view',
    '@description': 'The cluster as a view: its nodes as a graph, its users, its invitations.',
    '@fields': {
      '@icon': { '@default': '${core:icon()}' },
      '@title': { '@default': 'Cluster' },
      '@actions': { '@default': INVITES },
      '@content': {
        '@default': {
          '@extends': 'core:define-ui-responsive',
          'core:area-threshold-dictionary': {
            // below md, one under another: the graph, the cards, the users
            'core:area-threshold': {
              '@extends': 'core:ui-grid',
              '@x_slots': 1,
              '@y_slots': 0,
              '@gap': 1,
              '@children': { graph: { '@height': 16, ...graph() }, cards: { '@order': 1, cards: clusterCards() }, users: { '@order': 2, ...users() } },
            },
            // from md, side by side: the cards, the graph in the middle, twice as wide, and the users
            'core:area-threshold-md': {
              '@extends': 'core:ui-grid',
              '@x_slots': 4,
              '@y_slots': 1,
              '@gap': 1,
              '@children': { cards: { cards: clusterCards() }, graph: { '@order': 1, '@x_size': 2, ...graph() }, users: { '@order': 2, ...users() } },
            },
          },
        },
      },
    },
  },
]
