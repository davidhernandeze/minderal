# Agents that write apps

A plan for agents that turn a person's request ("I want an app to track my reading club") into
neurons that the core accepts, at the lowest possible cost. It is a proposal: it has no rule ids
and adds no rules. Rule ids cited here are those of
`dataset.md` on 2026-11-29. The kit described below cites rules through generated data, never
through ids written by hand (see Risks).

Status: proposal. Phase A is built in `../agents/kit` (bundle compiler, scratch dry run, lints, catalog, rule
index, cookbook), and of Phase B the MCP server (`../agents/mcp`) and the Claude Code skills (`../agents/plugin`); the
benchmark, and Phases C to E, are not built. Agents get no tools that administer a cluster yet. Apply is checked, then sequential with compensation: §5 is still a proposal.

## 1. What the concepts say about the task

Writing an app is closer to compiling than to programming:

| property of the model | rule | what it means for an agent |
| --- | --- | --- |
| every author change is a neuron write; no code | DS-1.6, DS-6.1 | the output is JSON, never a program |
| core-reserved keys come from a closed, versioned library | DS-5.8, DS-14.5 | the vocabulary is finite and can be listed |
| core definitions can be read in stored form | DS-5.3 | the vocabulary can be exported as data, not prose |
| every local write is checked against every rule | DS-3.8, DS-8.15 | the core is a complete oracle; an agent never has to judge validity |
| refusals are structured: `code`, `rule`, `at`, `values` | DS-19.34, `neurons/refusals.ts` | errors can be routed by code, often fixed without a model |
| pipelines, queries and rows give the same result on every core | DS-14.16, DS-25.5, DS-20.30 | a dry run in a scratch copy predicts the real result |
| core definitions give a UI to everything | DS-23.27, DS-23.28 | a definition with fields already has a form, a row and a list; most UI is optional |
| definers expand parameters into definitions | §26 | the platform already has macros |
| `impact` lists what an update would break, before it happens | DS-14.22 | edits can be checked before a person agrees to them |
| custom definitions can be found by `@name` | DS-20.25 | an agent can locate the right part of an existing app without reading all of it |

What is *not* deterministic is small: understanding what the person wants, and choosing an entity
model (which definitions, fields, relations, lists, screens and actions). Everything below that
choice can be done by code: ids, ordering, syntax, defaults, boilerplate UI, indexes the queries
need, validation, and most repairs.

What makes a naive agent expensive:

- **Context.** `dataset.md` is about 310 KB, roughly 80k tokens, with 705 rules. Most of it is for
  core implementers (replication, search forms, superseded writes), not for authors.
- **Ids.** Authors cannot choose ids (DS-11.6). A definition cannot name itself before it exists, so a
  self-relation like `mother` takes a create and then an update. An LLM
  that has to track generated uuids across a dozen calls wastes turns and gets them wrong.
- **Retry loops.** Each repair that resends the whole spec and the whole app costs as much as the
  first attempt.
- **Boilerplate.** Grids, rows, tables, menus and `@to` entries are verbose, and an LLM pays output
  tokens for every brace.

## 2. Shape of the solution

Put the model only where judgment is needed, and turn every later stage into code:

```
request ──► [1 plan: LLM] ──► sketch ──► [2 lower: code] ──► bundle ──► [3 compile: code] ──► dry run in scratch copy
                 ▲                                              ▲                                  │
                 │ only when ambiguous                          │ escape hatch: raw neurons        ▼
            clarifying question                                 │                         refusals + lints
                                                                │                                  │
                                         [4 repair: rule table first, small LLM second] ◄─────────┘
                                                                │
                                                                ▼
                                               [5 apply: one atomic write to the real copy]
```

Two formats sit between the stages.

### The bundle: neurons with symbolic references

The canonical output of any agent. It is plain neuron JSON, exactly as `dataset.md` specifies, with
two additions that the compiler removes: `$name` references in place of ids, and a list of
operations. Everything the spec can express can be written as a bundle.

```json
[
  { "ref": "$book", "create": "core:widget", "as": "definition", "values": {
      "@name": "Book",
      "@fields": {
        "title": { "@extends": "core:string", "@max": 200 },
        "author": { "@extends": "core:string", "@nullable": true },
        "finished": { "@extends": "core:boolean", "@default": false },
        "lent_to": { "@extends": "$member", "@nullable": true } },
      "@to": { "core:string": "title" },
      "@indexed_by": ["title"],
      "@functions": { "finish": { "@extends": "@set()", "@values": { "finished": true } } } } },
  { "ref": "$member", "create": "core:widget", "as": "definition", "values": {
      "@name": "Member", "@fields": { "name": "core:string" }, "@to": { "core:string": "name" } } },
  { "ref": "$club", "create": "core:list", "values": { "@items_extend": "core:widget" } },
  { "ref": "$shelf", "create": "core:widget-folder", "values": { "@name": "Reading club", "core:list": "$club" } },
  { "add": "$home", "item": "$shelf" }
]
```

This is a complete app: Book and Member are widgets, so each shows the form of its fields (DS-26.19, DS-26.21), and
the Reading club on the home holds them, its `+ New` adding either (DS-28.5). `$app` is the app neuron and `$home` the
list of its home's widgets, both predefined. For edits, a bundle names existing neurons by their real ids and the
compiler fetches their revisions.

### The sketch: what the planner writes

A small intermediate form for the common case, about ten times shorter than the bundle it lowers
to. It speaks in the person's terms (entities, fields, screens, actions), not in core keys.

```json
{
  "entities": {
    "book":   { "text": "title", "find_by": ["title"],
                "fields": { "title": "text(200)", "author": "text?", "finished": "yes_no", "lent_to": "member?" },
                "actions": { "finish": { "set": { "finished": true } } } },
    "member": { "text": "name", "fields": { "name": "text" } }
  },
  "collections": { "books": "book", "members": "member" },
  "home": "books",
  "menu": ["books", "members"]
}
```

Rules for the sketch, so it never turns into a second specification:

- It has no semantics of its own. Each construct is defined by the bundle it lowers to, and the
  lowering is a set of small, tested **recipes** (`text(200)` → `{ "@extends": "core:string", "@max": 200 }`,
  `collections` → a `core:list` with `@items_extend`, `actions.set` → `@set()`, a `table` screen → a
  `core:ui-table` with columns from the named fields, `count` → `core:to-total`).
- Any node may hold a raw bundle fragment instead (`"raw": { … }`). When a request needs something
  the sketch cannot say, the planner writes neurons for that part only.
- A recipe that proves to be about UI alone is a candidate for a core definer (§26), so people
  benefit from it too. Repetition in templates is deferred in §26, so "a column for each field" stays
  a recipe until definers can repeat.

## 3. The stages

### Stage 0 · The authoring kit (generated)

What every agent reads, built from the library and the spec by a script, never edited by hand:

| part | source | size target |
| --- | --- | --- |
| **catalog**: each core definition authors use, with its parameters, types, defaults and what keys it may sit under | `library.ids()` and `library.storedForm(id)` (DS-5.3) | ~4k tokens, compact table form |
| **author guide**: the rules an author meets, in plain language, each linked to its rule id | the MUST rules of §5, §8, §12, §14–16, §20, §22–26 that refuse a write, picked by a tag in a source list | ~3k tokens |
| **rule index**: rule id → its text | `docs/*.md`, parsed the way `core/scripts/rules.mjs` already parses them | looked up, never sent whole |
| **cookbook**: 20–40 worked bundles and sketches (list app, CRM, inventory, family tree, staff desk, courses by student) | written once, each one applied to a fresh dataset in CI | 3–5 picked per request |
| **JSON Schema** of bundle and sketch, with enums of core ids and parameters | generated from the catalog | for constrained decoding |

Every example in the kit is applied in CI against the current core, so the kit cannot drift from
the spec: when a rule changes and an example breaks, the build fails. The kit carries the
`CORE_VERSION` it was built for.

### Decisions between stages (a decision model, not a generator)

Many steps of the pipeline are not writing but choosing: one label out of a closed set, a few
slots, or a yes or no. A decision model returns a typed answer with a calibrated confidence, takes
much less than a generator, and the confidence says when to move up:

| decision | output | used in |
| --- | --- | --- |
| what the request is | `new_app`, `edit`, `direct_operation`, `question`, `not_expressible` | entry, before anything else |
| which cookbook entries and recipes fit | up to 5 ids from the cookbook | Stage 1 prompt, cache lookup (lever 6) |
| is the request ambiguous for the entity model | yes or no, with the ambiguity it found | Stage 1: ask the person or go on |
| which tier plans it | `small`, `capable`, `top` | model routing (lever 4) |
| the slots of a direct operation | a typed operation, such as `{ "op": "add_field", "definition": "Member", "field": "phone", "type": "text?" }` | Stage 6 |
| which fix a refusal takes, when the table has several | a fix id | Stage 4 |
| does the applied app do what was asked | a score per acceptance point | after Stage 3, and in the benchmark |
| which definitions an edit concerns | definition ids out of `find` results | Stage 6 locate |

A confidence under the threshold of that decision sends it to the next tier: a generator with
structured output, and then the person. The thresholds are set from the benchmark.

Candidates for this role: Jev (TypeSafe AI, `typesafe-ai/jev-1.14.0` through Vercel AI Gateway,
https://jevai.net), a small generator with structured output, or a local classifier trained on the
benchmark's accepted decisions. All of them go behind one `decide(schema, context)` interface, and
the benchmark picks per decision. Jev was in early access on 2026-11-29, and its only description
was an unofficial site, whose price ($0.084 per million input tokens, output free) and request
shape were not confirmed by the vendor. Its limits as reported there, 32k tokens per question and
64k per request, are enough: a decision sees the request and a slice of the kit, never the app.

### Stage 1 · Plan (the only stage that needs a capable model)

- Input: the request, the kit (as a cached prompt prefix), and, for edits, the slice of the
  existing app it concerns (Stage 6).
- Output: a sketch, through structured output against the generated schema, so it is always well
  formed.
- The planner asks a question only when two readings lead to different entity models ("Is a
  member someone who can borrow several books at once?"). Everything else takes the cookbook's
  defaults.
- The planner says when something cannot be expressed yet, instead of inventing it: per-user state,
  schedules and network functions are deferred (§6, §24 Deferred). Each such case goes into a
  **capability gap log**, which is direct input for the core roadmap (DS-1.4).

### Stage 2 · Lower (code)

Sketch → bundle with the recipes. Same sketch, same bundle, every time. No model.

### Stage 3 · Compile and dry run (code)

1. **Resolve references.** Order creates topologically by `$name` dependencies. Where a cycle
   exists (a self-relation, two definitions that relate to each other), create without the
   relation fields first and update after.
2. **Dry run** the whole bundle in a scratch copy: a fresh dataset at a temporary home, filled with
   the current dataset's neurons (or empty, for a new app). Collect every refusal.
3. **Lint** what the core accepts but should not ship. Lints are the SHOULD rules and known smells,
   each a small function:
   - a field that a query orders or compares by, with no index (DS-25.11, `needs_index` later);
   - a list as the source of something that grows on its own (DS-25.3 rationale: use a table query);
   - a definition with no `core:string` entry, so its neurons show their id (DS-16.11);
   - a required field that no UI lets a person fill;
   - a neuron the app neuron does not lead to, when the request asked for something visible (DS-1.9).
4. **Smoke test**: evaluate the app's UI in the scratch copy and fail on any element reported or left
   out (DS-23.10, DS-23.11); run each new function once on a sample neuron and check its report
   (DS-24.21); run each query (DS-25.5).

The result is one report: refusals (code, rule, path into the bundle), lints, and smoke results.

### Stage 4 · Repair (rules first, model second)

A table keyed by refusal code and rule handles the common cases without any model:

| refusal | fix |
| --- | --- |
| `unknown_key` on `max`, `nullable`, `default` | add the missing `@` |
| redeclaring an inherited field with more than `@default` (DS-8.11) | turn it into an override, or move the field |
| `core:inline-list` without `@max_items` (DS-14.4) | add the cookbook default |
| `needs_index` (DS-25.12) | add the paths it names to `@indexed_by` |
| text field with no default where the request implies optional (DS-21.1) | make it `@nullable` |
| `required` on a field the sketch marked optional | same |

What is left goes to a small model with only: the failing fragment, the rule text from the rule
index, and the catalog entry of the definitions involved. A few hundred to two thousand tokens,
never the spec or the app. After two failed rounds on the same refusal, the case moves up one model
tier, then to the person.

### Stage 5 · Apply

One atomic write of the whole bundle to the real copy: all of it or none, published together, as a
synchronous function already writes (DS-24.16). See Core changes.

### Stage 6 · Edits to an existing app

Most requests after the first are edits, and most edits are small:

- **Locate**: find definitions by name (DS-20.25), follow `referrers` and `listsOf`, and send the
  planner only those neurons.
- **Direct operations**: "add a phone to members", "make author required", "rename Book to Title"
  are classified (small model, or a grammar) into a typed operation that becomes a bundle directly.
  No sketch, no planner.
- **Impact first**: before applying an update to a definition, run `impact` (DS-14.22) and show the
  person which neurons would become outdated, invalid or unresolved, with the `@was` conversions
  the change needs (DS-14.17).

### Stage 7 · How agents reach it

Expose the stages as tools, so any agent (Claude Code, an agent inside the app, a local model)
learns the rules by using them, not by memorizing documentation:

| tool | does |
| --- | --- |
| `kit` | returns the catalog, guide or cookbook entries for a topic |
| `describe(id)` | stored form and resolved shape of one definition |
| `find(name)` | custom definitions by name |
| `read(id)` / `referrers(id)` | one neuron, and what points to it |
| `check(bundle or sketch)` | stages 2–4 without applying: refusals, lints, smoke results |
| `preview(id)` | the element tree of a neuron's UI, as compact text |
| `apply(bundle)` | stage 5 |
| `impact(bundle)` | what an edit would break |

Packaged as an MCP server, plus a Claude Code skill for development use. Text read from a dataset
(`@name`, `@description`, field values) is marked as author data in every tool result (DS-20.7):
a dataset shared by someone else is a prompt injection surface.

## 4. Cost levers, in order of impact

1. **Never send the spec.** The kit is ~10k tokens against ~80k, and is a cached prefix, so repeated
   calls pay a fraction of the input price for it.
2. **The model writes the sketch, code writes the neurons.** Output tokens are the expensive ones,
   and the sketch is about ten times smaller.
3. **Structured refusals, repaired by a table.** Most repair rounds cost no model call. The rest
   send a fragment, not the app.
4. **Model routing.** Capable model for planning new apps; small model for repairs, direct edits and
   classification; the person for what neither settles.
5. **Decide, don't generate.** Classification, routing, slot extraction and acceptance scoring go
   to a decision model (§3, Decisions between stages), whose confidence tells when to escalate.
   Many requests, direct edits above all, never reach a generator.
6. **Constrained decoding.** The JSON Schema generated from the catalog makes malformed output and
   unknown core ids impossible, which lets small or local models do more of the work.
7. **Caching by sketch.** Requests that normalize to the same sketch ("a todo app", "a simple
   inventory") reuse a verified bundle. Over time the cookbook covers most first requests.
8. **Distillation, later.** Every accepted request → sketch pair is training data. With enough of
   them, a small fine-tuned model can plan most apps.

Rough expectation, to be measured by the benchmark before anyone relies on it: a top model writing
raw neurons from the full spec with full-context retries spends several hundred thousand tokens on
one app; the pipeline above should spend one to two orders of magnitude fewer, most of them cached.

## 5. Core changes this needs

| change | why | where |
| --- | --- | --- |
| atomic multi-neuron write for authors (a bundle apply) | a half-applied app is data nobody meant, the reason DS-24.16 exists for functions | `core`, spec section in `dataset.md` |
| scratch copy seeded from an existing copy, without touching it | dry runs (Stage 3) | `core` API or `testing.ts` |
| catalog export: every core definition in stored form, with its parameters | Stage 0 | `library.storedForm` exists; add a list of what authors use |
| rule index as JSON | Stage 4 repair prompts, guide links | extend `core/scripts/rules.mjs` |
| refusals carry the path into the written input, for every rule | Stage 4 routing | check coverage against DS-19.34 |
| a walk of a whole UI that gathers what elements left out and their errors | Stage 3 smoke tests; elements already carry both (`model/ui.ts`) | `kit/`, over `dataset/Ui.ts` |

Everything else (recipes, lints, compiler, tools, benchmark) lives in a new package, for example
`kit/`, that uses only the public API of `@minderal/core`.

## 6. Phases

### Phase A · Bundle compiler and dry run

The smallest thing that lets any agent author apps today.

- Bundle format, reference resolution, cycle handling, scratch copy, one report.
- Rule index from `rules.mjs`, catalog from the library.
- Exit: an app of a dozen related definitions with a self-relation, written as one bundle, applies
  with no refusals and gives the same UI as its neurons written one by one.

### Phase B · Tools and benchmark

- MCP server and skill over Phase A.
- Benchmark: 15 requests from small to large (list app, reading club, CRM, inventory with totals,
  family tree, staff desk, courses by student, kiosk with a step that syncs), each with acceptance
  checks written as queries, function runs and UI evaluations, so they are deterministic.
- Baseline: a capable model writing bundles directly, through the tools. Record validity on the
  first try, repair rounds, tokens and time per request.
- Exit: baseline numbers for every request.

### Phase C · Sketch, recipes, repairs

- Sketch schema, recipes, lowering, the repair table, lints, model routing.
- The `decide` interface, with Jev and a small generator as backends, compared per decision on the
  benchmark: accuracy, calibration of the confidence, and cost.
- Exit: the benchmark passes at the baseline's quality or better, with the measured token cost
  reduced. The target is set from Phase B's numbers.

### Phase D · Edits and caching

- Locate, direct operations, impact before apply, the cache of verified bundles by sketch.
- Exit: a benchmark of edit requests on the Phase B apps.

### Phase E · Smaller models

- Constrained decoding with the generated schema; try small and local models per stage on the
  benchmark; distill once enough accepted pairs exist.

## Risks

- **The spec is still moving.** Rules were renumbered on 2026-11-26 and keys renamed during the
  workshop. The kit is generated and its examples run in CI, so a change breaks the build, not the
  agents. Nothing in the kit holds a rule id or a key written by hand.
- **The sketch grows into a second language.** Kept thin by the rules in §2: no semantics of its
  own, an escape hatch to raw neurons, and recipes that graduate into core definers.
- **Agents invent behaviour neurons cannot express.** The planner must report gaps instead (Stage 1),
  and the gap log feeds the core roadmap.
- **Untrusted dataset text.** Every tool marks it as data (Stage 7).
- **Third-party models see requests and dataset slices.** A hosted decision or generation model
  receives what a person asked and parts of their app. Each backend is chosen knowing that, and a
  local backend stays possible behind `decide`.
- **A provider that changes or disappears.** Jev is in early access and closed. Nothing depends on
  one backend: `decide` falls back to a generator with structured output.

## Open questions

- Whether the sketch should be visible and editable by people, as a "blueprint" of their app, or
  stay internal to agents.
- Whether bundle apply becomes a rule of `dataset.md` (atomic author writes) or stays a core API.
- Where generated apps that people like are kept and shared: a cookbook in the library, or
  datasets that reference others (§1 Deferred).
