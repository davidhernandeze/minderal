import { library, type Core, type JsonObject, type NeuronInstance } from '@minderal/core'
import { describeDefinition } from '../describe.js'
import { isNeuronId, isObject, strings } from '../json.js'
import { APP_ID } from './run.js'
import type { Written } from './run.js'

/** Something a bundle does that the core accepts but an author most likely did not mean. */
export interface Lint {
  readonly code: 'no_text' | 'unreachable' | 'not_indexed' | 'empty_definition'
  /** The neuron it is about, and the reference that made it. */
  readonly id: string
  readonly ref: string | null
  readonly rule: string
  readonly message: string
}

/**
 * Lints of what a run wrote, read from the core it wrote to:
 * - `no_text`: a definition with fields of its own whose neurons show no text of theirs (DS-16.11);
 * - `unreachable`: a new widget nothing leads to from the app neuron, or from a widget of a ready-made kind, which its
 *   table lists (DS-1.9, DS-28.16): allowed, but no one will see it;
 * - `not_indexed`: a query compares or orders by a path its `@from` does not index (DS-25.11);
 * - `empty_definition`: a definition with no fields, functions or `@to` of its own.
 */
export async function lintWritten(core: Core, written: readonly Written[]): Promise<Lint[]> {
  const lints: Lint[] = []
  const created = written.filter((one) => one.kind === 'create')
  const all = await core.dataset.readAll()
  const byId = new Map(all.map((neuron) => [neuron.id, neuron]))
  // what people see: what the app leads to, and the widgets of a ready-made kind, which its table lists (DS-28.16)
  const reachable = reachableFrom([APP_ID, ...all.filter((neuron) => !neuron.deleted && neuron.role === 'data' && neuron.chain.includes('core:widget-preset')).map((neuron) => neuron.id)], all)

  for (const one of created) {
    const neuron = byId.get(one.id)
    if (neuron === undefined || neuron.deleted) continue
    const ref = one.ref ?? null
    if (neuron.role === 'definition') {
      const view = await describeDefinition(core, neuron.id)
      if (view === undefined) continue
      const own = neuron.stored
      const ownFields = isObject(own['@fields']) ? Object.keys(own['@fields']).filter((name) => !name.startsWith('@')) : []
      // a text field it could be called by: a string, or a relation, whose text is its target's
      const named = view.fields.filter((field) => ownFields.includes(field.name) && isTextual(field.text))
      const text = view.to.find((entry) => entry.key === 'core:string')
      if (named.length > 0 && !view.inline && (text === undefined || text.from.startsWith('core:'))) {
        lints.push({ code: 'no_text', id: neuron.id, ref, rule: 'DS-16.11', message: `Its neurons show ${text === undefined ? 'their id' : `the text of ${text.from}`} as their name: give it "@to": { "core:string": "${named[0]!.name}" }, or a core:to-string-template.` })
      }
      if (ownFields.length === 0 && !isObject(own['@functions']) && !isObject(own['@to']) && own['@fields'] === undefined) {
        lints.push({ code: 'empty_definition', id: neuron.id, ref, rule: 'DS-8.2', message: 'It declares no fields, functions or @to of its own: its neurons are the same as those of what it extends.' })
      }
    } else if (neuron.chain.includes('core:widget') && !reachable.has(neuron.id) && neuron.extends !== 'core:list-entry') {
      lints.push({ code: 'unreachable', id: neuron.id, ref, rule: 'DS-1.9', message: 'Nothing leads to it from the app neuron or from a table of a ready-made kind, so no one sees it: make its kind a preset (extend core:widget-preset), add it to a folder\'s list, or relate it from a neuron one of those shows.' })
    }
    for (const query of queriesIn(neuron.stored as JsonObject)) {
      const missing = await unindexedPaths(core, query)
      if (missing.length > 0) lints.push({ code: 'not_indexed', id: neuron.id, ref, rule: 'DS-25.11', message: `A query from ${String(query['@from'])} compares or orders by ${missing.join(', ')}, which its @indexed_by does not hold: it reads every neuron of the definition, and past 100,000 it is refused with needs_index (DS-25.12). Add them to @indexed_by.` })
    }
  }
  return lints
}

/** Whether a field declaration (as `declarationText` writes it) holds text: `core:string` or a type extending it. */
function isTextual(text: string): boolean {
  const type = text.split(/[?\s{=]/)[0] ?? ''
  return type.startsWith('core:') && library.chain(type).includes('core:string')
}

/** Every neuron the starts lead to, them included: through relations, list entries and children. */
export function reachableFrom(starts: string | readonly string[], all: readonly NeuronInstance[]): Set<string> {
  const byId = new Map(all.filter((neuron) => !neuron.deleted).map((neuron) => [neuron.id, neuron]))
  const children = new Map<string, string[]>()
  for (const neuron of byId.values()) {
    const parent = neuron.stored['@parent']
    if (typeof parent === 'string') children.set(parent, [...(children.get(parent) ?? []), neuron.id])
  }
  const seen = new Set<string>(typeof starts === 'string' ? [starts] : starts)
  const queue = [...seen]
  while (queue.length > 0) {
    const id = queue.shift()!
    const neuron = byId.get(id)
    if (neuron === undefined) continue
    const next = [...(children.get(id) ?? [])]
    for (const [key, value] of Object.entries(neuron.stored)) {
      if (key.startsWith('_') || key === '@extends' || key === '@parent') continue
      for (const text of strings(value)) if (isNeuronId(text)) next.push(text)
    }
    for (const other of next) {
      if (seen.has(other) || !byId.has(other)) continue
      seen.add(other)
      queue.push(other)
    }
  }
  return seen
}

/** Query values anywhere in a neuron: objects with `@from` whose `@extends` is a query (DS-25). */
export function queriesIn(value: unknown): JsonObject[] {
  const found: JsonObject[] = []
  const visit = (node: unknown) => {
    if (Array.isArray(node)) node.forEach(visit)
    else if (isObject(node)) {
      if (typeof node['@from'] === 'string' && typeof node['@extends'] === 'string' && node['@extends'].startsWith('core:') && library.chain(node['@extends']).includes('core:query')) found.push(node)
      Object.values(node).forEach(visit)
    }
  }
  visit(value)
  return found
}

async function unindexedPaths(core: Core, query: JsonObject): Promise<string[]> {
  const from = query['@from']
  if (typeof from !== 'string' || from.includes('$')) return []
  const view = await describeDefinition(core, from)
  if (view === undefined) return []
  const indexed = new Set([...view.indexed_by, '@created_at'])
  const paths = new Set<string>()
  if (isObject(query['@where'])) for (const key of Object.keys(query['@where'])) if (!key.startsWith('@') || key === '@created_at' || key === '@name') paths.add(key)
  if (Array.isArray(query['@order_by'])) {
    for (const entry of query['@order_by']) {
      if (typeof entry === 'string') paths.add(entry)
      else if (isObject(entry) && typeof entry['@path'] === 'string') paths.add(entry['@path'])
    }
  }
  return [...paths].filter((path) => !indexed.has(path) && !indexed.has(path.split('.')[0]!))
}
