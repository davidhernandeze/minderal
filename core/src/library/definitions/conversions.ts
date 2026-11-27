import type { StoredNeuron } from '../../neurons/format.js'

/**
 * Conversion kinds (DS-17.10–17.15, DS-16.19): what an entry of `@to` or a key of `@from` is made of.
 * `core:to-string-template` comes with representations (phase 5), `core:to-choice` with elements
 * (phase 7); the others with phase 11.
 */
export const conversionDefinitions: readonly StoredNeuron[] = [
  {
    _id: 'core:conversion',
    '@extends': 'core:inline',
    '@fields': {
      // DS-17.12: what a result of @from may become; `["@self"]` when absent
      '@returns': { '@extends': 'core:inline-list', '@items_extend': 'core:string', '@max_items': 64, '@nullable': true },
      // DS-17.15: inputs that give null without running the kind
      '@null_when': { '@extends': 'core:inline-list', '@items_extend': 'core:primitive', '@max_items': 64, '@nullable': true },
    },
  },
  {
    _id: 'core:to-string-template',
    '@extends': 'core:conversion',
    '@fields': { '@expression': 'core:string-template' },
  },
  {
    // DS-17.22, brought forward to phase 7 for the examples of §23; @cases is checked where it is evaluated
    _id: 'core:to-choice',
    '@extends': 'core:conversion',
    '@fields': {
      '@cases': { '@extends': 'core:inline-list', '@items_extend': 'core:primitive', '@max_items': 64 },
      '@else': { '@extends': 'core:primitive', '@nullable': true },
    },
  },
  // the type of @expression: text whose every ${ closes on a path (DS-16.19)
  { _id: 'core:string-template', '@extends': 'core:string', '@multiline': true, '@max': 100000 },
]
