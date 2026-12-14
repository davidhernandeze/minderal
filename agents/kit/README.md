# @minderal/kit

The authoring kit of `docs/agents.md` (Phase A): what an agent, or any program, needs to write apps as neurons the
core accepts, built only on the public API of `@minderal/core`. The MCP server (`../mcp`) serves it as tools.

| module | gives |
| --- | --- |
| `catalog.ts` | the core definitions an author uses, grouped (widgets, lists, primitives, functions, queries, …), each with its parameters as compact text |
| `rules.ts` | every rule of the specifications with its rationale, by id (ranges work), section or words; generated from `docs/*.md` |
| `guide.ts` | a short author guide by topic, each line citing the rules it rests on |
| `describe.ts` | a definition resolved along its chain: own and inherited fields, text, conversions, functions, indexes |
| `refusals.ts` | one-line summaries of refusals, missing values and run reports, refusals explained with their rule, and fixes by code |
| `preview.ts` | a neuron's UI, or the whole app, as indented text: labels, values, edits, actions, and what failed |
| `bundle/` | the bundle format and compiler, the scratch dry run, lints, smoke checks, `checkBundle` and `applyBundle` |
| `cookbook/` | seven worked bundles that check clean: notes, reading club, CRM, inventory, family tree, task tracker, staff desk |

## Bundles

A bundle is a JSON array of operations with `$references` between the neurons it creates:

```json
[
  { "ref": "$member", "create": "core:widget", "as": "definition", "values": {
      "@name": "Member", "@fields": { "name": "core:string" }, "@to": { "core:string": "name" }, "@indexed_by": ["name"] } },
  { "ref": "$people", "create": "core:list", "values": { "@items_extend": "core:widget" } },
  { "create": "core:widget-folder", "values": { "@name": "Members", "core:list": "$people" } },
  { "create": "$member", "values": { "name": "Ana" }, "in": "$people" }
]
```

- Operations: `create` (`ref`, `as`, `values`, `place`, `in`), `update` (`rev` optional), `add`, `remove`, `move`,
  `delete`, `restore`. `$app` is predefined; a create with no `in` makes a neuron of no list, which its kind's table lists; `$$` escapes a literal `$`. JSON Schema: `BUNDLE_SCHEMA`.
- `compileBundle` resolves references, orders the operations (earliest first when free to), and splits cycles
  (Tarjan): a create leaves out the values that name a neuron of its cycle, and an update after the cycle writes them.
- `checkBundle(core, bundle)` copies the dataset's stored neurons into a scratch dataset (same id, the same author),
  runs the bundle there through every rule, and reports refusals with their path in the bundle
  (`[op index, "values", …]`) and rule text, lints (no text, unreachable widget, unindexed query, empty definition),
  UI problems of what it made, the queries it holds run, and the snapshot hash. Nothing is written to the dataset.
- `applyBundle(core, bundle)` checks again on a fresh snapshot, then writes the steps in order. When one fails
  midway (the dataset moved since), it undoes what it wrote in reverse and reports anything it could not undo.
  True atomicity needs a core write API (`docs/agents.md` §5).

## Develop

```sh
npm install
npm test          # needs nothing running
npm run rules     # regenerate src/generated/rules.ts after a change to docs/*.md (a test fails when it is stale)
npm run build     # needs core/dist: npm run build in ../../core first
```
