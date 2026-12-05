import { library, type Json } from '@minderal/core'
import { brief, isObject } from './json.js'

/** How the catalog groups core definitions, by what they extend (dataset.md §10). */
export const CATALOG_GROUPS = ['base', 'primitives', 'lists', 'widgets', 'app', 'identity', 'ui', 'definers', 'functions', 'queries', 'conversions', 'other'] as const
export type CatalogGroup = (typeof CATALOG_GROUPS)[number]

/** A core definition as an author meets it: what it extends, its parameters and what it gives. */
export interface CatalogEntry {
  readonly id: string
  readonly extends: string | null
  readonly group: CatalogGroup
  readonly name: string | null
  readonly description: string | null
  /** A singleton: never extended, duplicated or deleted (DS-2). */
  readonly unique: boolean
  /** Its own fields (parameters, for inline definitions), each as a compact declaration. Inherited ones are on `extends`. */
  readonly fields: Readonly<Record<string, string>>
  /** Fields kept per device and never stored (DS-29): never written by authors. */
  readonly local_fields: readonly string[]
  /** Function names it gives its neurons. */
  readonly functions: readonly string[]
  /** Its own `@to` keys: what it converts to. */
  readonly to: readonly string[]
  /** For a function: the type it runs on (DS-24.12). */
  readonly runs_on: string | null
}

const IDENTITY = new Set(['core:user', 'core:node', 'core:cluster', 'core:capability', 'core:secret', 'core:secret-value', 'core:author-id'])
const APP = new Set(['core:app', 'core:router', 'core:pane', 'core:tab', 'core:workspace', 'core:theme', 'core:theme-light', 'core:theme-dark'])
const LISTS = new Set(['core:list', 'core:list-entry', 'core:log-list', 'core:neuron-log', 'core:live-list'])
const BASE = new Set(['core:neuron', 'core:def', 'core:inline'])

export function groupOf(id: string): CatalogGroup {
  if (BASE.has(id)) return 'base'
  if (IDENTITY.has(id)) return 'identity'
  if (APP.has(id)) return 'app'
  if (LISTS.has(id)) return 'lists'
  const chain = library.chain(id)
  if (chain.includes('core:widget')) return 'widgets'
  if (chain.includes('core:function')) return 'functions'
  if (chain.includes('core:query')) return 'queries'
  if (chain.includes('core:define')) return 'definers'
  if (chain.includes('core:ui')) return 'ui'
  if (chain.includes('core:conversion')) return 'conversions'
  if (chain.includes('core:primitive')) return 'primitives'
  return 'other'
}

/**
 * A field declaration in one short line: its type, `?` when nullable, its other parameters, and its default, so
 * `{ "@extends": "core:string", "@max": 200, "@nullable": true }` reads `core:string? {@max:200}`.
 */
export function declarationText(declaration: unknown, name?: string): string {
  if (typeof declaration === 'string') return declaration
  if (!isObject(declaration)) return brief(declaration)
  // a field named by a definition id (`core:list`, `def:…[]`) is a relation of that type
  const type = typeof declaration['@extends'] === 'string' ? declaration['@extends'] : name !== undefined && name.includes(':') ? name : '(inherited)'
  const nullable = declaration['@nullable'] === true ? '?' : ''
  const rest = Object.entries(declaration).filter(([key]) => !['@extends', '@nullable', '@default', '@description', '@local'].includes(key))
  const parameters = rest.length === 0 ? '' : ` {${rest.map(([key, value]) => `${key}:${brief(value, 40)}`).join(', ')}}`
  const fallback = Object.hasOwn(declaration, '@default') ? ` = ${brief(declaration['@default'], 40)}` : ''
  const local = declaration['@local'] === true ? ' (local)' : ''
  return `${type}${nullable}${parameters}${fallback}${local}`
}

let built: CatalogEntry[] | undefined

/** Every core definition of this library, as authors meet them. */
export function catalog(): readonly CatalogEntry[] {
  if (built !== undefined) return built
  built = library.ids().map((id) => entryOf(id))
  return built
}

function entryOf(id: string): CatalogEntry {
  const form = (library.storedForm(id) ?? {}) as Record<string, Json>
  const fields: Record<string, string> = {}
  const local: string[] = []
  if (isObject(form['@fields'])) {
    for (const [name, declaration] of Object.entries(form['@fields'])) {
      if (isObject(declaration) && declaration['@local'] === true) local.push(name)
      else fields[name] = declarationText(declaration, name)
    }
  }
  return {
    id,
    extends: library.extendsOf(id) ?? null,
    group: groupOf(id),
    name: typeof form['@name'] === 'string' ? form['@name'] : null,
    description: typeof form['@description'] === 'string' ? form['@description'] : null,
    unique: form['@unique'] === true,
    fields,
    local_fields: local,
    functions: isObject(form['@functions']) ? Object.keys(form['@functions']) : [],
    to: isObject(form['@to']) ? Object.keys(form['@to']) : [],
    runs_on: typeof form['@runs_on'] === 'string' ? form['@runs_on'] : null,
  }
}

export interface CatalogQuery {
  readonly group?: CatalogGroup
  readonly ids?: readonly string[]
  /** Words in the id, name or description. */
  readonly search?: string
}

export function findCatalog(query: CatalogQuery = {}): CatalogEntry[] {
  let found = [...catalog()]
  if (query.ids !== undefined && query.ids.length > 0) found = found.filter((entry) => query.ids!.includes(entry.id))
  if (query.group !== undefined) found = found.filter((entry) => entry.group === query.group)
  if (query.search !== undefined && query.search.trim() !== '') {
    const words = query.search.toLowerCase().split(/\s+/).filter((word) => word !== '')
    found = found.filter((entry) => words.every((word) => `${entry.id} ${entry.name ?? ''} ${entry.description ?? ''}`.toLowerCase().includes(word)))
  }
  return found
}

/** The catalog as compact text: one line per definition, its fields indented under it. */
export function catalogText(entries: readonly CatalogEntry[], options: { readonly fields?: boolean } = {}): string {
  const lines: string[] = []
  let group: CatalogGroup | undefined
  for (const entry of entries) {
    if (entry.group !== group) {
      group = entry.group
      lines.push(`## ${group}`)
    }
    const parent = entry.extends === null || entry.extends === entry.id ? '' : ` < ${entry.extends}`
    const flags = [entry.unique ? 'unique' : '', entry.runs_on === null ? '' : `runs on ${entry.runs_on}`].filter((one) => one !== '')
    lines.push(`${entry.id}${parent}${flags.length === 0 ? '' : ` [${flags.join(', ')}]`}${entry.description === null ? '' : ` — ${entry.description}`}`)
    if (options.fields !== false) {
      for (const [name, text] of Object.entries(entry.fields)) lines.push(`    ${name}: ${text}`)
      if (entry.functions.length > 0) lines.push(`    functions: ${entry.functions.join(', ')}`)
    }
  }
  return lines.join('\n')
}

/** One line per group: how many definitions, and their ids. */
export function catalogOverview(): string {
  const lines: string[] = []
  for (const group of CATALOG_GROUPS) {
    const ids = catalog().filter((entry) => entry.group === group).map((entry) => entry.id)
    if (ids.length > 0) lines.push(`${group} (${ids.length}): ${ids.join(', ')}`)
  }
  return lines.join('\n')
}
