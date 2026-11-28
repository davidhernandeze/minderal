import type { StoredNeuron } from '../../neurons/format.js'

/**
 * Conversion kinds (DS-17.10–17.23, DS-16.19) and neuron parser kinds (DS-17.25–17.30): what an entry of `@to`, a
 * key of `@from` or an entry of `@self` is made of. Parameters whose values hold core-reserved keys, such as the
 * cases of a switch, are syntaxes the kinds read: their structure is checked where they are judged
 * (`model/conversions.ts`), not by `core:primitive`, which refuses core keys in values (DS-5.8).
 */
const syntaxList = () => ({ '@extends': 'core:inline-list', '@items_extend': 'core:primitive', '@max_items': 256 })
const syntaxDictionary = () => ({ '@extends': 'core:inline-dictionary', '@values_extend': 'core:primitive', '@max_items': 256 })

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
    // DS-17.22, brought forward to phase 7 for the examples of §23
    _id: 'core:to-choice',
    '@extends': 'core:conversion',
    '@fields': {
      '@cases': { ...syntaxList(), '@max_items': 64 },
      '@else': { '@extends': 'core:primitive', '@nullable': true },
    },
  },
  // DS-17.14: the input as it is
  { _id: 'core:parse-unchanged', '@extends': 'core:conversion' },
  // DS-17.16: an object holding the input under one field name
  { _id: 'core:parse-into-field', '@extends': 'core:conversion', '@fields': { '@field': { '@extends': 'core:string', '@min': 1, '@max': 128 } } },
  // DS-17.17: the author fields a neuron or a draft shares with the definition it becomes
  { _id: 'core:parse-fields', '@extends': 'core:conversion' },
  // DS-17.18: an object of field names to paths or templates
  { _id: 'core:parse-map', '@extends': 'core:conversion', '@fields': { '@map': syntaxDictionary() } },
  // DS-17.19: the result of one input path
  { _id: 'core:parse-value', '@extends': 'core:conversion', '@fields': { '@value': { '@extends': 'core:string', '@min': 1, '@max': 1000 } } },
  // DS-17.20: the @then of the first @equals that is the input
  { _id: 'core:parse-values', '@extends': 'core:conversion', '@fields': { '@values': syntaxList() } },
  // DS-17.21: says what the input is, with the first case that holds
  { _id: 'core:parse-switch', '@extends': 'core:conversion', '@fields': { '@cases': { ...syntaxList(), '@max_items': 64 } } },
  // the type of @expression: text whose every ${ closes on a path (DS-16.19)
  { _id: 'core:string-template', '@extends': 'core:string', '@multiline': true, '@max': 100000 },

  // DS-17.25: what an entry of the @self of a definition that is not inline extends
  { _id: 'core:neuron-parser', '@extends': 'core:inline' },
  // DS-17.30: when every field of @if reads its value, the fields of @then run with those parameters
  { _id: 'core:parse-when', '@extends': 'core:neuron-parser', '@fields': { '@if': syntaxDictionary(), '@then': syntaxDictionary() } },
]
