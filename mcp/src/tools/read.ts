import type { Core, Json, NeuronInstance } from '@minderal/core'
import { definitionText, describeDefinition, describeMissing, describeRefusal } from '@minderal/kit'
import * as z from 'zod'
import { ToolError } from '../errors.js'
import { authored, DEFAULT_LIMIT, page } from '../output.js'
import { datasetArg, idArg, jsonObject, limitArg, offsetArg, tool, type AnyTool } from './define.js'

const viewArg = z.enum(['summary', 'values', 'stored']).optional().describe('summary (default): id, definition, state, text, functions; values: and every field\'s value; stored: and the stored JSON')

export const readTools: AnyTool[] = [
  tool({
    name: 'neuron_read',
    title: 'Read neurons',
    description: 'Reads neurons by id: what they extend, their state (valid, invalid, unresolved), revision (needed to update), text, and the functions they can run; with view "values" every field\'s value, with "stored" the stored JSON.',
    kind: 'read',
    input: { dataset: datasetArg, ids: z.array(z.string()).min(1).max(50).describe('Neuron ids'), view: viewArg },
    async run(args, ctx) {
      const { core } = await ctx.connections.core(args.dataset)
      const neurons = []
      for (const id of args.ids) {
        const neuron = await core.dataset.read(id)
        neurons.push(neuron === undefined ? { id, found: false } : await summary(core, neuron, args.view ?? 'summary'))
      }
      return { neurons }
    },
  }),

  tool({
    name: 'definitions_find',
    title: 'Find definitions',
    description: 'Custom definitions of the dataset (what its data neurons extend): by name (case ignored), or all of them a page at a time. Use definition_describe on one to see its fields.',
    kind: 'read',
    input: { dataset: datasetArg, name: z.string().optional().describe('A definition name, such as "Book"'), limit: limitArg, offset: offsetArg },
    async run(args, ctx) {
      const { core } = await ctx.connections.core(args.dataset)
      const limit = args.limit ?? DEFAULT_LIMIT
      const offset = args.offset ?? 0
      let ids: readonly string[]
      let more = false
      if (args.name !== undefined) ids = await core.dataset.lookup('core:def', '@name', args.name)
      else {
        const result = await core.dataset.query({ '@extends': 'core:query-table', '@from': 'core:def', '@order_by': ['@name'], '@limit': limit, '@offset': offset })
        ids = result.ids
        more = result.more
      }
      const definitions = []
      for (const id of ids) {
        const neuron = await core.dataset.read(id)
        if (neuron === undefined) continue
        const stored = neuron.stored as Record<string, Json>
        const fields = typeof stored['@fields'] === 'object' && stored['@fields'] !== null ? Object.keys(stored['@fields']) : []
        definitions.push({ id, extends: neuron.extends, state: neuron.state, deleted: neuron.deleted, fields: fields.length, ...authored({ name: stored['@name'] ?? null, description: stored['@description'] ?? null }) })
      }
      return { definitions, offset, more }
    },
  }),

  tool({
    name: 'definition_describe',
    title: 'Describe a definition',
    description: 'A definition resolved along its chain: own and inherited fields with their types, its text (@to core:string), conversions, functions, indexes and who may write it. Works for core definitions (core:…) without a connection; a data neuron\'s id describes its definition.',
    kind: 'read',
    input: { dataset: datasetArg, id: idArg, view: z.enum(['text', 'json']).optional().describe('text (default) is compact; json adds the stored form') },
    async run(args, ctx) {
      const core = args.id.startsWith('core:') && args.dataset === undefined && ctx.connections.list().length === 0 ? null : (await ctx.connections.core(args.dataset)).core
      const view = await describeDefinition(core, args.id)
      if (view === undefined) throw new ToolError('not_found', `No definition ${args.id} here.`)
      const text = definitionText(view)
      if (view.kind === 'core') return args.view === 'json' ? { text, definition: view } : { text }
      return args.view === 'json' ? authored({ text, definition: view }) : authored({ text })
    },
  }),

  tool({
    name: 'query_run',
    title: 'Run a query',
    description:
      'Runs a query (DS-25): { "@extends": "core:query-table", "@from": <definition id>, "@where": { field: value | { "@starts_with": … } }, "@order_by": ["field" | { "@path": …, "@descending": true }], "@limit": n, "@offset": n }. Gives the ids of matching data neurons with their text. Index what you compare or order by (definition @indexed_by).',
    kind: 'read',
    input: {
      dataset: datasetArg,
      query: jsonObject.describe('The query JSON'),
      at: z.string().optional().describe('The neuron the query runs at, for ${…} paths such as ${core:neuron-id()}'),
      limit: limitArg,
      offset: offsetArg,
      view: viewArg,
    },
    async run(args, ctx) {
      const { core } = await ctx.connections.core(args.dataset)
      const limit = args.limit ?? DEFAULT_LIMIT
      const result = await core.dataset.query(args.query as Json, { ...(args.at === undefined ? {} : { at: args.at }), limit, offset: args.offset ?? 0 })
      const rows = []
      for (const id of result.ids.slice(0, limit)) {
        const neuron = await core.dataset.read(id)
        rows.push(neuron === undefined ? { id } : await summary(core, neuron, args.view ?? 'summary', false))
      }
      return { rows, more: result.more, missed: result.missed, behind: result.behind }
    },
  }),

  tool({
    name: 'neurons_lookup',
    title: 'Look up neurons',
    description: 'The neurons of a definition whose indexed path equals a value (text compared without case), such as members by name. The path must be in the definition\'s @indexed_by.',
    kind: 'read',
    input: { dataset: datasetArg, definition: z.string().describe('The definition id'), path: z.string().describe('An indexed path, such as "name"'), value: z.unknown().describe('The value it equals') },
    async run(args, ctx) {
      const { core } = await ctx.connections.core(args.dataset)
      const ids = await core.dataset.lookup(args.definition, args.path, args.value as Json)
      const found = []
      for (const id of ids.slice(0, DEFAULT_LIMIT)) {
        const neuron = await core.dataset.read(id)
        found.push(neuron === undefined ? { id } : await summary(core, neuron, 'summary', false))
      }
      return { neurons: found, total: ids.length }
    },
  }),

  tool({
    name: 'neuron_relations',
    title: 'Relations of a neuron',
    description: 'What points at a neuron (referrers, with the fields), the lists it is in, its children, its items when it is a list, and the ids it names that do not exist (dangling).',
    kind: 'read',
    input: { dataset: datasetArg, id: idArg, limit: limitArg },
    async run(args, ctx) {
      const { core } = await ctx.connections.core(args.dataset)
      const neuron = await core.dataset.read(args.id)
      if (neuron === undefined) throw new ToolError('not_found', `No neuron ${args.id}.`)
      const limit = args.limit ?? 20
      const [referrers, lists, children] = await Promise.all([core.dataset.referrers(args.id), core.dataset.listsOf(args.id), core.dataset.children(args.id, { limit })])
      const isList = neuron.chain.includes('core:list')
      const items = isList ? await core.dataset.items(args.id, { limit }) : undefined
      return {
        id: args.id,
        referrers: referrers.slice(0, limit),
        referrers_total: referrers.length,
        in_lists: lists,
        children: children.items.map((child) => child.id),
        more_children: children.next !== null,
        ...(items === undefined ? {} : { items: items.items.map((item) => item.id), more_items: items.next !== null }),
        dangling: neuron.dangling,
      }
    },
  }),

  tool({
    name: 'list_items',
    title: 'List items',
    description: 'The items of a list (or the children of a parent), a page at a time, each with its text; search filters a searchable list. Pass next as "after" for the following page.',
    kind: 'read',
    input: {
      dataset: datasetArg,
      list: idArg,
      kind: z.enum(['items', 'children']).optional().describe('items (default) of a core:list, or children by @parent'),
      limit: limitArg,
      after: z.string().optional().describe('The "next" of the previous page'),
      search: z.string().optional(),
    },
    async run(args, ctx) {
      const { core } = await ctx.connections.core(args.dataset)
      const request = { limit: args.limit ?? DEFAULT_LIMIT, ...(args.after === undefined ? {} : { after: args.after }), ...(args.search === undefined ? {} : { search: args.search }) }
      const result = args.kind === 'children' ? await core.dataset.children(args.list, request) : await core.dataset.items(args.list, request)
      const items = []
      for (const item of result.items) {
        const neuron = await core.dataset.read(item.id)
        items.push({ id: item.id, position: item.position, ...(neuron === undefined ? {} : { extends: neuron.extends, state: neuron.state, ...authored({ text: neuron.text }) }) })
      }
      return { items, next: result.next }
    },
  }),

  tool({
    name: 'neuron_evaluate',
    title: 'Evaluate',
    description: 'Evaluates a member path on a neuron ("author.name", "core:decimal()") or converts it to a @to key (core:string for its text).',
    kind: 'read',
    input: { dataset: datasetArg, id: idArg, path: z.string().optional().describe('A member path'), key: z.string().optional().describe('A @to key, such as core:string (default when no path)') },
    async run(args, ctx) {
      const { core } = await ctx.connections.core(args.dataset)
      const evaluation = args.path !== undefined ? await core.dataset.evaluate(args.id, args.path) : await core.dataset.represent(args.id, args.key ?? 'core:string')
      if (!evaluation.ok) return { ok: false, refusals: evaluation.refusals.map(describeRefusal) }
      return { ok: true, ...authored(evaluation.value) }
    },
  }),

  tool({
    name: 'deleted_list',
    title: 'Deleted neurons',
    description: 'Neurons deleted and not purged: each can be restored (neuron_restore) with its rev.',
    kind: 'read',
    input: { dataset: datasetArg, limit: limitArg, offset: offsetArg },
    async run(args, ctx) {
      const { core } = await ctx.connections.core(args.dataset)
      const deleted = await core.dataset.deleted()
      const listed = page(deleted, args.offset ?? 0, args.limit ?? DEFAULT_LIMIT)
      return { ...listed, items: listed.items.map((neuron) => ({ id: neuron.id, rev: neuron.rev, extends: neuron.extends, deleted_at: neuron.stored['@deleted_at'] ?? null, ...authored({ text: neuron.text }) })) }
    },
  }),
]

/** A neuron as tools give it: never more than the view asks. */
export async function summary(core: Core, neuron: NeuronInstance, view: 'summary' | 'values' | 'stored', functions = true): Promise<Record<string, unknown>> {
  const base: Record<string, unknown> = {
    id: neuron.id,
    rev: neuron.rev,
    extends: neuron.extends,
    role: neuron.role ?? null,
    state: neuron.state,
    deleted: neuron.deleted,
  }
  if (neuron.missing.length > 0) base['missing'] = neuron.missing.map(describeMissing)
  if (neuron.broken.length > 0) base['broken'] = neuron.broken.map(describeRefusal)
  if (functions) base['functions'] = await core.dataset.functions(neuron.id).catch(() => [])
  const data: Record<string, unknown> = { text: neuron.text }
  if (view !== 'summary') data['values'] = Object.fromEntries(Object.entries(neuron.values).map(([key, read]) => [key, (read as { value: Json }).value]))
  if (view === 'stored') data['stored'] = neuron.stored
  return { ...base, ...authored(data) }
}
