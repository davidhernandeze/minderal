import type { StoredNeuron } from '../../neurons/format.js'

/**
 * The base of every chain (§10, §20). Their entries of `@to` (DS-23.27) and `@functions` (DS-24.12), and
 * the text that code gives `core:neuron` (DS-16.11), arrive with the phases that implement them.
 */
export const baseDefinitions: readonly StoredNeuron[] = [
  {
    // DS-20.1; no `@extends`: it extends itself (DS-10.9)
    _id: 'core:neuron',
    '@fields': {
      '@extends': { '@extends': 'core:def-id', '@default': 'core:neuron' },
      '@fields': { '@extends': 'core:field-dictionary', '@nullable': true },
      '@to': { '@extends': 'core:representation-dictionary', '@nullable': true },
      '@functions': { '@extends': 'core:function-dictionary', '@nullable': true },
      '@indexed_by': { '@extends': 'core:member-path-list', '@nullable': true },
      '@created_at': 'core:timestamp',
      '@deleted_at': { '@extends': 'core:timestamp', '@nullable': true },
      '@parent': { '@extends': 'core:neuron', '@nullable': true },
      '@position': { '@extends': 'core:position', '@nullable': true },
      '@logs': { '@extends': 'core:log-list', '@nullable': true },
      // DS-27.4: who made the first write, and the last
      '@created_by': { '@extends': 'core:author-id', '@nullable': true },
      '@updated_by': { '@extends': 'core:author-id', '@nullable': true },
    },
    // DS-25.11
    '@indexed_by': ['@created_at'],
  },
  {
    // DS-20.5; applies to every `core:` and `def:` neuron by its id, and no neuron extends it (DS-8.8)
    _id: 'core:def',
    '@indexed_by': ['@name'],
    '@fields': {
      '@name': { '@extends': 'core:def-name', '@nullable': true },
      '@description': { '@extends': 'core:string', '@nullable': true, '@max': 1000, '@multiline': true },
      '@unique': { '@extends': 'core:boolean', '@default': false },
      '@from': { '@extends': 'core:from-dictionary', '@nullable': true },
      // DS-27.5, DS-27.8
      '@written_by_roles': { '@extends': 'core:inline-list', '@items_extend': 'core:member-name', '@max_items': 64, '@nullable': true },
      '@log_updates': { '@extends': 'core:boolean', '@default': false },
    },
  },
  {
    // DS-8.13: no data neuron implements an inline definition
    _id: 'core:inline',
    '@description': 'What other neurons use inside themselves: primitives, conversions, UIs, functions, queries, screens and definers.',
  },
]
