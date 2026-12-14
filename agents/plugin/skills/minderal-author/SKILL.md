---
name: minderal-author
description: Build or change apps inside a Minderal dataset through the minderal MCP server - design definitions (fields, text, indexes, functions), widgets and lists, write them as a $ref bundle, dry-run it with bundle_check, fix refusals, apply it with bundle_apply and verify the UI with ui_preview. Use when the user asks to build, create, design, model, scaffold or extend an app, tracker, CRM, inventory, list, form, widget or schema in Minderal, or to add or change fields and definitions.
---

# Authoring a Minderal app

A Minderal app is neurons: **definitions** (types with fields), **data neurons** of them, **lists**, and
**widgets** that the app shows. Authoring means writing those neurons, all checked by the core's rules. Do it with a
**bundle**: one JSON array of operations with `$references` between them, dry-run in a scratch copy of the dataset
before anything is written.

Needs a connection (see **minderal-connect**).

## Workflow

1. **Learn the kit once per session.** `kit` topic `overview`; then the parts you need: topic `guide`
   (guide_topic `definitions`, `text`, `lists`, `functions`, `ui`, `bundles`), topic `catalog` (core definitions you
   can extend, by `group` or `search`), topic `cookbook` (worked bundles; `recipe` for one).
2. **See what exists.** `definitions_find`, `definition_describe`, `ui_preview` (the app as text). Reuse and extend
   what is there instead of duplicating a definition.
3. **Write the bundle** (format below; full schema: `kit` topic `schema`). Start from the closest cookbook recipe.
4. **Check.** `bundle_check`. Fix every failure: each refusal has `at: [op index, "values", field…]`, the rule
   text and a fix. Fix `lints` too (they are warnings, but each one is a real defect a user would notice). Repeat
   until `ok: true`. Nothing is written by a check.
5. **Apply.** `bundle_apply` with `expect_snapshot` set to the check's `snapshot.hash`. It checks again, writes in
   order, and undoes what it wrote if a step fails midway. It answers each `$ref`'s id.
6. **Verify.** `ui_preview` on what you made (or the app). `problems` must be empty. Show the user the result.

## Bundle format

```json bundle
[
  { "ref": "$member", "create": "core:widget", "as": "definition", "values": {
      "@name": "Member",
      "@fields": { "name": "core:string", "email": { "@extends": "core:string", "@nullable": true } },
      "@to": { "core:string": "name" },
      "@indexed_by": ["name"] } },
  { "ref": "$people", "create": "core:list", "values": { "@items_extend": "core:widget" } },
  { "create": "core:widget-folder", "values": { "@name": "Members", "core:list": "$people" } },
  { "create": "$member", "values": { "name": "Ana" }, "in": "$people" }
]
```

- Operations: `create` (with `ref`, `as: "definition"` or data, `values`, `place`, `in`), `update` (`rev`
  optional: the current one is read), `add` (`item` to a list), `remove`, `move`, `delete`, `restore`.
- `$name` refers to a neuron the bundle creates, anywhere in values, in any order: the compiler orders the
  operations and splits cycles (a definition relating to itself, two definitions relating to each other).
- `$app` is the app neuron. `$$` escapes a literal `$`. Real ids work too.
- A create with no `in` belongs to no list: a widget of a ready-made kind is then listed by its kind's table, in the
  sidebar's presets.

## Design rules that matter

- **Every definition gets a text**: `"@to": { "core:string": "<field>" }` (lint `no_text` otherwise).
- **Index what you query or sort by**: `@indexed_by` (lint `not_indexed` otherwise).
- **Widgets must be reachable from the app**: of a ready-made kind, whose table lists them, or in a list a reachable
  widget shows (lint `unreachable`).
- Fields: `core:string`, `core:integer`, `core:decimal`, `core:count`, `core:boolean`, `core:date`, `core:url`,
  `core:email`, relations by
  definition id (or `$ref`), with `@nullable`, `@default`, `@max`, `@options`. `@icon` belongs on widgets, never on
  definitions; icons come from a fixed set (`kit` catalog `core:icon`).
- Functions: `"@functions": { "finish": { "@extends": "@set()", "@values": { "finished": true } } }`; see guide
  topic `functions` for steps, inputs and running a function over a list.
- Keep relation forms shallow: a form inside a form inside a form exceeds the UI depth limit (`too_deep`).

## Changing what exists

- **Before updating a definition**, run `definition_impact` with the planned values: it lists neurons that would
  turn invalid or unresolved. Tell the user before applying a change that breaks data, and fix that data in the
  same bundle when you can.
- Prefer adding a nullable field or a `@default` to changing a field's type.
- `definition_from_neuron` turns a neuron's own fields into a definition.

## Example: one more relation

Books lent to members, after the members bundle above:

```json bundle
[
  { "ref": "$member", "create": "core:widget", "as": "definition", "values": {
      "@name": "Member", "@fields": { "name": "core:string" }, "@to": { "core:string": "name" }, "@indexed_by": ["name"] } },
  { "ref": "$book", "create": "core:widget", "as": "definition", "values": {
      "@name": "Book",
      "@fields": {
        "title": { "@extends": "core:string", "@max": 200 },
        "finished": { "@extends": "core:boolean", "@default": false },
        "lent_to": { "@extends": "$member", "@nullable": true } },
      "@to": { "core:string": "title" },
      "@indexed_by": ["title"],
      "@functions": { "finish": { "@extends": "@set()", "@values": { "finished": true } } } } },
  { "ref": "$club", "create": "core:list", "values": { "@items_extend": "core:widget" } },
  { "create": "core:widget-folder", "values": { "@name": "Reading club", "core:list": "$club" } },
  { "ref": "$ana", "create": "$member", "values": { "name": "Ana" }, "in": "$club" },
  { "create": "$book", "values": { "title": "Dune", "lent_to": "$ana" }, "in": "$club" }
]
```

More: `references/checklist.md` (review before applying), and the cookbook (`crm`, `inventory`, `family-tree`,
`task-tracker`, `staff-desk`).
