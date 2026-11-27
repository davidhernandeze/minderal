import type { JsonObject, StoredNeuron } from '../../neurons/format.js'

/**
 * The app and its themes (DS-1.10, DS-7.3–7.9, DS-23.31). Their UI entries (the frame, DS-23.31) arrive
 * with phase 7, and what a core UI does with themes with phase 9.
 */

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
]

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
      '@home': { '@extends': 'core:neuron', '@nullable': true },
      '@menu': { '@extends': 'core:list', '@nullable': true },
      '@light_theme': { '@extends': 'core:theme', '@nullable': true },
      '@dark_theme': { '@extends': 'core:theme', '@nullable': true },
    },
  },
  {
    _id: 'core:theme',
    '@fields': {
      '@title': { '@extends': 'core:string', '@max': 100, '@default': 'Theme' },
      '@mode': { '@extends': 'core:string', '@options': ['light', 'dark'], '@default': 'light' },
      ...Object.fromEntries(variables.map(([name]) => [name, color])),
    },
    '@to': { 'core:string': '@title' },
  },
  { _id: 'core:theme-light', '@extends': 'core:theme', '@fields': overrides('Light', 'light', 1) },
  { _id: 'core:theme-dark', '@extends': 'core:theme', '@fields': overrides('Dark', 'dark', 2) },
]
