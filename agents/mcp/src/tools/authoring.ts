import {
  applyBundle,
  BUNDLE_SCHEMA,
  CATALOG_GROUPS,
  catalogOverview,
  catalogText,
  checkBundle,
  cookbookIndex,
  findCatalog,
  findRules,
  FIXES,
  guide,
  GUIDE_TOPICS,
  preview,
  recipe,
  ruleText,
  type CheckReport,
} from '@minderal/kit'
import * as z from 'zod'
import { ToolError } from '../errors.js'
import { authored } from '../output.js'
import { datasetArg, tool, type AnyTool } from './define.js'

const bundleArg = z.union([z.array(z.record(z.string(), z.unknown())), z.object({ ops: z.array(z.record(z.string(), z.unknown())) }).passthrough()]).describe('The bundle: an array of operations (see kit topic "schema"), or { ops: [...] }')

export const authoringTools: AnyTool[] = [
  tool({
    name: 'kit',
    title: 'Authoring kit',
    description:
      'What an agent needs to author a dataset, by topic: "overview" (start here), "guide" (the author guide, by guide_topic), "catalog" (core definitions and their parameters, by group/search/ids), "cookbook" (worked bundles: the index, or one recipe), "schema" (the bundle JSON Schema), "fixes" (common fixes by refusal code). Needs no connection.',
    kind: 'read',
    network: false,
    input: {
      topic: z.enum(['overview', 'guide', 'catalog', 'cookbook', 'schema', 'fixes']),
      guide_topic: z.enum(GUIDE_TOPICS).optional().describe('For topic guide: one part (all when left out)'),
      rules: z.boolean().optional().describe('For topic guide: add the text of every rule it cites'),
      group: z.enum(CATALOG_GROUPS).optional().describe('For topic catalog'),
      search: z.string().optional().describe('For topic catalog: words in the id, name or description'),
      ids: z.array(z.string()).optional().describe('For topic catalog: these definitions'),
      recipe: z.string().optional().describe('For topic cookbook: a recipe name'),
    },
    async run(args) {
      switch (args.topic) {
        case 'overview':
          return {
            text: [
              'Author by bundles: describe what exists (definitions_find, definition_describe), write a bundle (neurons with $references), bundle_check it in a scratch copy, fix what it reports, bundle_apply, then ui_preview.',
              'Guide topics: ' + GUIDE_TOPICS.join(', '),
              'Catalog groups:\n' + catalogOverview(),
              'Cookbook:\n' + cookbookIndex(),
            ].join('\n\n'),
          }
        case 'guide':
          return { text: guide(args.guide_topic, { rules: args.rules === true }) }
        case 'catalog': {
          const entries = findCatalog({ ...(args.group === undefined ? {} : { group: args.group }), ...(args.search === undefined ? {} : { search: args.search }), ...(args.ids === undefined ? {} : { ids: args.ids }) })
          if (args.group === undefined && args.search === undefined && args.ids === undefined) return { text: catalogOverview(), hint: 'Name a group, search or ids for the parameters of each.' }
          return { count: entries.length, text: catalogText(entries) }
        }
        case 'cookbook': {
          if (args.recipe === undefined) return { text: cookbookIndex() }
          const found = recipe(args.recipe)
          if (found === undefined) throw new ToolError('not_found', `No recipe ${args.recipe}. Recipes:\n${cookbookIndex()}`)
          return found
        }
        case 'schema':
          return { schema: BUNDLE_SCHEMA }
        case 'fixes':
          return { fixes: FIXES }
      }
    },
  }),

  tool({
    name: 'spec_lookup',
    title: 'Look up rules',
    description: 'Rules of the specifications (docs/*.md) with their rationale: by id (ranges such as DS-21.9–21.13 work), by section ("§24", "CLI §3"), or by words. A refusal\'s "rule" is such an id.',
    kind: 'read',
    network: false,
    input: { ids: z.array(z.string()).optional(), section: z.string().optional(), search: z.string().optional(), limit: z.number().int().min(1).max(100).optional() },
    async run(args) {
      if (args.ids === undefined && args.section === undefined && args.search === undefined) throw new ToolError('query_needed', 'Give ids, a section or words to search.')
      const found = findRules({ ...(args.ids === undefined ? {} : { ids: args.ids }), ...(args.section === undefined ? {} : { section: args.section }), ...(args.search === undefined ? {} : { search: args.search }), limit: args.limit ?? 20 })
      return { count: found.length, text: found.map(ruleText).join('\n\n') }
    },
  }),

  tool({
    name: 'bundle_check',
    title: 'Check a bundle (dry run)',
    description:
      'Runs a bundle in a scratch copy of the dataset, through the same rules a real write meets, and writes nothing to the dataset: every refusal with its path in the bundle ([op index, "values", …]) and rule text, lints, UI problems of what it made, and its queries. Fix and check again until ok, then bundle_apply with the snapshot it reports. On a dataset without a copy it reads the whole dataset over the network.',
    kind: 'read',
    input: { dataset: datasetArg, bundle: bundleArg, preview: z.boolean().optional().describe('Add the app as text after the bundle (default true)') },
    async run(args, ctx) {
      const { core } = await ctx.connections.core(args.dataset)
      return reportOf(await checkBundle(core, args.bundle), args.preview !== false)
    },
  }),

  tool({
    name: 'bundle_apply',
    title: 'Apply a bundle',
    description:
      'Checks the bundle again on a fresh snapshot, then writes its steps in order. Nothing is written when the check is not ok. If a step fails half-way (the dataset changed in between), what was written is undone in reverse, and what could not be is reported. Gives each $reference\'s new id.',
    kind: 'write',
    input: { dataset: datasetArg, bundle: bundleArg, expect_snapshot: z.string().optional().describe('The snapshot hash bundle_check reported: the report says when the dataset moved since') },
    async run(args, ctx) {
      const { core } = await ctx.connections.core(args.dataset)
      const report = await applyBundle(core, args.bundle, args.expect_snapshot === undefined ? {} : { expectSnapshot: args.expect_snapshot })
      return {
        applied: report.applied,
        summary: report.summary,
        ids: report.ids,
        dataset_changed: report.dataset_changed,
        ...(report.compile_errors.length > 0 ? { compile_errors: report.compile_errors } : {}),
        ...(report.check !== null && !report.check.ok ? { check: reportOf(report.check, false) } : {}),
        ...(report.failure === null ? {} : { failure: report.failure, undone: report.undone.length, not_undone: report.not_undone }),
      }
    },
  }),

  tool({
    name: 'ui_preview',
    title: 'Preview the UI',
    description: 'What a neuron\'s UI shows (or the whole app when no id), as indented text: one line per element with its label, value, what it edits (✎) and what a click does (→), and every element that left something out or failed (DS-23.10). Use it to verify a change.',
    kind: 'read',
    input: {
      dataset: datasetArg,
      id: z.string().optional().describe('A neuron; the app neuron when left out'),
      key: z.string().optional().describe('The UI key (default core:ui)'),
      width: z.number().min(10).max(400).optional().describe('In rem (default 60)'),
      height: z.number().min(10).max(400).optional().describe('In rem (default 40)'),
      follow: z.number().int().min(0).max(6).optional().describe('How many routers, lists and trees inside one another to open (default 3)'),
      items: z.number().int().min(1).max(50).optional().describe('Items shown per list (default 5)'),
      max_lines: z.number().int().min(10).max(1000).optional().describe('Default 200'),
    },
    async run(args, ctx) {
      const { core } = await ctx.connections.core(args.dataset)
      const drawn = await preview(core, args.id, {
        size: { width: args.width ?? 60, height: args.height ?? 40 },
        ...(args.key === undefined ? {} : { key: args.key }),
        ...(args.follow === undefined ? {} : { follow: args.follow }),
        ...(args.items === undefined ? {} : { items: args.items }),
        ...(args.max_lines === undefined ? {} : { maxLines: args.max_lines }),
      })
      return { truncated: drawn.truncated, problems: drawn.problems, ...authored({ ui: drawn.text }) }
    },
  }),
]

/** A check report, with what a person wrote kept apart as author data. */
function reportOf(report: CheckReport, withPreview: boolean): Record<string, unknown> {
  const { smoke, ...rest } = report
  return {
    ...rest,
    ...(smoke === null ? {} : { ui_problems: smoke.ui, queries: smoke.queries }),
    ...(withPreview && smoke !== null ? authored({ app_after: smoke.app }) : {}),
  }
}
