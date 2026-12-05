import type { Json, JsonObject, Place } from '@minderal/core'
import { describeRun, explainRefusal } from '@minderal/kit'
import * as z from 'zod'
import { ToolError } from '../errors.js'
import { authored } from '../output.js'
import { datasetArg, idArg, jsonObject, placeArg, revArg, tool, type AnyTool } from './define.js'
import { summary } from './read.js'

const placed = (place: unknown) => (place === undefined ? {} : { place: place as Place })

export const writeTools: AnyTool[] = [
  tool({
    name: 'neuron_create',
    title: 'Create a neuron',
    description:
      'Creates a data neuron of a definition, or with as: "definition" a definition extending it (fields in "@fields", text in "@to"). in: adds it to a list. A refusal names the rule and the path of the value to fix. For several related neurons at once, prefer bundle_check + bundle_apply.',
    kind: 'write',
    input: {
      dataset: datasetArg,
      definition: z.string().describe('What it extends: a definition id (def:…, core:…)'),
      values: jsonObject.optional().describe('Its fields and core keys'),
      as: z.enum(['data', 'definition']).optional(),
      place: placeArg,
      in: z.string().optional().describe('A list to add it to'),
    },
    async run(args, ctx) {
      const { core } = await ctx.connections.core(args.dataset)
      const neuron = await core.dataset.create(args.definition, args.values ?? {}, { ...(args.as === undefined ? {} : { as: args.as }), ...placed(args.place) })
      if (args.in !== undefined) await core.dataset.add(args.in, neuron.id)
      return { created: await summary(core, neuron, 'summary', false) }
    },
  }),

  tool({
    name: 'neuron_update',
    title: 'Update a neuron',
    description: 'Sets the fields values names, and only those (DS-18.16), from the rev you read; null clears a nullable field. Refused as "behind" when someone wrote since: read it again and retry. Before changing a definition, run definition_impact.',
    kind: 'write',
    input: { dataset: datasetArg, id: idArg, rev: revArg, values: jsonObject, place: placeArg },
    async run(args, ctx) {
      const { core } = await ctx.connections.core(args.dataset)
      const neuron = await core.dataset.update(args.id, args.rev, args.values, placed(args.place))
      return { updated: await summary(core, neuron, 'summary', false) }
    },
  }),

  tool({
    name: 'neuron_delete',
    title: 'Delete a neuron',
    description: 'Deletes a neuron: it stays stored and can be restored (neuron_restore) until purged. A definition that any neuron extends cannot be deleted (DS-8.19); deleting a list deletes none of its items (DS-22.10).',
    kind: 'write',
    removes: true,
    input: { dataset: datasetArg, id: idArg, rev: revArg },
    async run(args, ctx) {
      const { core } = await ctx.connections.core(args.dataset)
      const neuron = await core.dataset.delete(args.id, args.rev)
      return { deleted: args.id, rev: neuron?.rev ?? null }
    },
  }),

  tool({
    name: 'neuron_restore',
    title: 'Restore a neuron',
    description: 'Restores a deleted neuron (see deleted_list).',
    kind: 'write',
    input: { dataset: datasetArg, id: idArg, rev: revArg },
    async run(args, ctx) {
      const { core } = await ctx.connections.core(args.dataset)
      const neuron = await core.dataset.restore(args.id, args.rev)
      return { restored: await summary(core, neuron, 'summary', false) }
    },
  }),

  tool({
    name: 'neuron_purge',
    title: 'Purge a neuron',
    description: 'Removes a deleted neuron for good, with its list entries (DS-22.11). Cannot be undone: needs confirm.',
    kind: 'destructive',
    input: { dataset: datasetArg, id: idArg, rev: revArg },
    confirmText: (args) => `Purging ${args.id} removes it for good`,
    async run(args, ctx) {
      const { core } = await ctx.connections.core(args.dataset)
      await core.dataset.purge(args.id, args.rev)
      return { purged: args.id }
    },
  }),

  tool({
    name: 'neuron_parse',
    title: 'Parse a value (dry)',
    description: 'What a definition would make of an input (its @from parsers, DS-21), without writing: the value it gives, or the refusals.',
    kind: 'read',
    input: { dataset: datasetArg, definition: z.string(), input: z.unknown().describe('The input, such as a text'), kind: z.string().optional().describe('The @from key, such as core:string') },
    async run(args, ctx) {
      const { core } = await ctx.connections.core(args.dataset)
      return core.dataset.parseReport(args.input, args.definition, args.kind === undefined ? {} : { kind: args.kind })
    },
  }),

  tool({
    name: 'definition_impact',
    title: 'Impact of a definition change (dry)',
    description: 'What changing a definition would do, without writing: the definition as it would be stored, and the neurons that would turn invalid, unresolved or outdated. Run it before neuron_update on a definition.',
    kind: 'read',
    input: { dataset: datasetArg, id: idArg, rev: revArg, values: jsonObject.describe('The update you plan') },
    async run(args, ctx) {
      const { core } = await ctx.connections.core(args.dataset)
      const impact = await core.dataset.impact(args.id, args.rev, args.values)
      return { invalid: impact.invalid, unresolved: impact.unresolved, outdated: impact.outdated, ...authored({ definition: impact.definition }) }
    },
  }),

  tool({
    name: 'definition_from_neuron',
    title: 'Make a definition from a neuron',
    description: 'Turns a neuron\'s own fields into a definition (DS-26.7); with adopt, the neuron then extends it.',
    kind: 'write',
    input: { dataset: datasetArg, id: idArg, rev: revArg, name: z.string().optional(), adopt: z.boolean().optional() },
    async run(args, ctx) {
      const { core } = await ctx.connections.core(args.dataset)
      const made = await core.dataset.defineFrom(args.id, args.rev, { ...(args.name === undefined ? {} : { name: args.name }), ...(args.adopt === undefined ? {} : { adopt: args.adopt }) })
      return { definition: await summary(core, made.definition, 'summary', false), neuron: await summary(core, made.neuron, 'summary', false) }
    },
  }),

  tool({
    name: 'list_add',
    title: 'Add to a list',
    description: 'Adds a neuron to a list (a core:list-entry, DS-22.4); adding it twice is impossible.',
    kind: 'write',
    idempotent: true,
    input: { dataset: datasetArg, list: idArg, item: idArg, place: placeArg },
    async run(args, ctx) {
      const { core } = await ctx.connections.core(args.dataset)
      const entry = await core.dataset.add(args.list, args.item, placed(args.place))
      return { entry: entry.id, list: args.list, item: args.item }
    },
  }),

  tool({
    name: 'list_remove',
    title: 'Remove from a list',
    description: 'Takes a neuron out of a list (deletes its entry), or out of a parent\'s children. The neuron itself stays.',
    kind: 'write',
    removes: true,
    input: { dataset: datasetArg, list: idArg, item: idArg },
    async run(args, ctx) {
      const { core } = await ctx.connections.core(args.dataset)
      await core.dataset.remove(args.list, args.item)
      return { removed: args.item, list: args.list }
    },
  }),

  tool({
    name: 'neuron_move',
    title: 'Move a neuron',
    description: 'Moves a neuron to another place among the children of its parent (DS-20.14).',
    kind: 'write',
    input: { dataset: datasetArg, id: idArg, rev: revArg, place: z.union([z.enum(['first', 'last']), z.object({ before: z.string() }), z.object({ after: z.string() })]) },
    async run(args, ctx) {
      const { core } = await ctx.connections.core(args.dataset)
      const neuron = await core.dataset.move(args.id, args.rev, args.place as Place)
      return { moved: args.id, rev: neuron.rev }
    },
  }),

  tool({
    name: 'function_run',
    title: 'Run a function',
    description: 'Runs a function of a neuron (see neuron_read "functions") with its inputs. A synchronous function writes as a whole or not at all (DS-24.16); the report says what it wrote, and why it failed.',
    kind: 'write',
    input: { dataset: datasetArg, id: idArg, name: z.string().describe('The function name'), inputs: jsonObject.optional() },
    async run(args, ctx) {
      const { core } = await ctx.connections.core(args.dataset)
      const report = await core.dataset.run(args.id, args.name, (args.inputs ?? {}) as JsonObject)
      return {
        ok: report.ok,
        summary: describeRun(report),
        written: report.written,
        skipped: report.skipped,
        ...(report.failed === null ? {} : { failed: { step: report.failed.step, refusals: report.failed.refusals.map((refusal) => explainRefusal(refusal)) } }),
        ...authored({ result: report.result as Json, report: report.report }),
      }
    },
  }),

  tool({
    name: 'superseded_list',
    title: 'Superseded writes',
    description: 'Writes of this node that lost to a concurrent one (CL-5): each with what it held and what won. With id and rev, the three-way view (superseded, current, base) to merge by hand with neuron_update.',
    kind: 'read',
    input: { dataset: datasetArg, id: z.string().optional(), rev: z.string().optional() },
    async run(args, ctx) {
      const { core } = await ctx.connections.core(args.dataset)
      if (args.id !== undefined) {
        if (args.rev === undefined) throw new ToolError('rev_needed', 'Give the rev of the superseded write.')
        const merge = await core.mergeOf(args.id, args.rev)
        if (merge === undefined) throw new ToolError('not_found', 'No such superseded write.')
        return authored(merge)
      }
      const all = await core.superseded()
      return { total: all.length, writes: all.slice(0, 50).map(({ content, ...rest }) => ({ ...rest, ...authored({ content }) })) }
    },
  }),

  tool({
    name: 'superseded_dismiss',
    title: 'Dismiss a superseded write',
    description: 'Marks a superseded write as seen: it is no longer listed.',
    kind: 'write',
    input: { dataset: datasetArg, id: idArg, rev: revArg },
    async run(args, ctx) {
      const { core } = await ctx.connections.core(args.dataset)
      await core.dismissSuperseded(args.id, args.rev)
      return { dismissed: { id: args.id, rev: args.rev } }
    },
  }),
]


