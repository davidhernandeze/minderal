import type { JsonObject, StoredNeuron } from '../../neurons/format.js'

/**
 * Identity and the cluster's own records (dataset.md §27, cluster.md CL-1.8, capabilities.md §2 and §5): users, the
 * cluster, its nodes, their capabilities and its secrets. Only `system` writes their neurons (DS-27.6).
 */

const nullable = (type: string, settings: JsonObject = {}): JsonObject => ({ '@extends': type, '@nullable': true, ...settings })
const names = (settings: JsonObject = {}): JsonObject => ({ '@extends': 'core:inline-list', '@items_extend': 'core:member-name', '@max_items': 64, ...settings })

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
    '@fields': { username: 'core:member-name', roles: names({ '@default': [] }) },
    '@to': { 'core:string': 'username' },
  },
  {
    _id: 'core:cluster',
    '@description': 'The cluster of this dataset: where its orchestrator is, and its rules.',
    '@written_by_roles': [],
    '@unique': true,
    '@indexed_by': ['orchestrator'],
    '@fields': {
      orchestrator: nullable('core:url'),
      max_nodes_per_user: { '@extends': 'core:count', '@default': 5 },
      main_node: nullable('core:node'),
    },
  },
  {
    _id: 'core:capability',
    '@description': 'Something a node does for others, and who may ask it.',
    '@written_by_roles': [],
    '@fields': {
      id: 'core:capability-id',
      enabled: { '@extends': 'core:boolean', '@default': false },
      '@used_by_roles': nullable('core:inline-list', { '@items_extend': 'core:member-name', '@max_items': 64 }),
    },
    '@to': { 'core:string': 'id' },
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
    },
    '@to': { 'core:string': 'name' },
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
]
