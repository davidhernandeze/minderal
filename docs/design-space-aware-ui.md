# Design note: reading and computing, and the space-aware UI

A working note, like `workshop.md`. It records what was agreed for this rework and how each part becomes a
rule. The rules themselves are in `dataset.md` and `core-ui.md`, which cite no part of this note.

It replaces screens (phase 8 as first built) with two ideas:

1. **Reading and computing.** A path reads what is stored, unless a segment says that it computes, with `()`.
   A field can be keyed by the id of its type.
2. **The space-aware UI.** A UI shows a neuron for the **space** it is given, whoever gives it. Several UIs,
   chosen by area thresholds, can show one neuron, and a renderer can ask for any of them.

## 1. Reading and computing

### `x` reads, `x()` computes

| written | means |
| --- | --- |
| `title` | the field `title`: a stored value, or the neuron a relation reaches |
| `core:string` | the field keyed `core:string` (§2) |
| `core:string()` | the neuron converted to `core:string`, through its `@to` |
| `core:ui-row()` | in a string entry, the thing's `core:ui-row` |
| `core:ui-row(width: 8)` | the same, for a space 8 rem wide |
| `mark()` | in a step, the function `mark` |
| `@` | the thing a path starts at, alone |

Before this rework, an id segment always converted: `born_at.core:year` was the year. Now a segment without
`()` is always read. A field and a representation under one id can therefore live side by side:

```json
{ "_id": "def:…note", "@extends": "core:neuron", "@name": "note",
  "@fields": { "core:string": {}, "done": "core:boolean" },
  "@to": { "core:string": { "@extends": "core:to-string-template",
    "@expression": "${core:string} (done: ${done.core:string()})" } } }
{ "_id": "data:…n1", "@extends": "def:…note", "core:string": "buy milk", "done": true }
```

`${core:string}` is `buy milk`, the stored text. `${core:string()}` is `buy milk (done: true)`, the text the
note gives itself. A list shows the second, since the core's own conversions always compute (DS-16.10).

### The grammar

```
path      = segment *( "." segment )
segment   = ( [ "@" ] name / id ) [ call ] *( index )
call      = "(" [ argument *( "," argument ) ] ")"
argument  = name ":" ( literal / path )
literal   = a JSON number, a JSON string, true, false or null
```

Spaces MAY stand around `(`, `)`, `,` and `:` inside a call. An argument holds a literal or a path, and never
another expression, so templates stay a grammar to walk, never code (DS-13.4). A path in an argument starts
where the path holding it starts.

- A call on an **id** converts to that definition (DS-16.13), with the arguments as its inputs. A conversion
  that declares no inputs takes no arguments.
- A call on a **name**, or on the id of a function definition, is a function. It is only the last segment of
  a function path, in a step (DS-24.8), and takes no arguments there: a step sets inputs by key, as before.
- **After a value**, the next segment is a call: `born_at.core:year()`.
- In an **input path**, every id is a call: `@.core:ui-checkbox()`. Keys into JSON are never called.
- `@` alone is the thing the path starts at, in member paths as in input paths. `{ "@open": "${@}" }` opens
  the neuron the element shows.

### Migration

Every path written before this rework changes in the same way:

| before | after |
| --- | --- |
| `"core:ui": "core:ui-form"` | `"core:ui": "core:ui-form()"` |
| `"core:ui": "@.core:ui-text"` | `"core:ui": "@.core:ui-text()"` |
| `"core:ui": "def:…63"` | `"core:ui": "def:…63()"` |
| `"${core:string}"`, meaning the text | `"${core:string()}"` |
| `"${born_at.core:year}"` | `"${born_at.core:year()}"` |
| `"@click": "mark"` | `"@click": "mark()"` |

## 2. Fields keyed by their type

A key of `@fields` MAY be the `core:` or `def:` id of a definition instead of a name. It declares the field of
that type, which needs no other name:

```json
{ "_id": "core:define-responsive-ui", "@extends": "core:define",
  "@fields": { "core:area-threshold-dictionary": {} } }
```

- Its value is an object of the declaration's `@` keys, without `@extends`, since the key gives it. `{}` takes
  every default.
- When the chain already declares the field, the value is an override, holding `@default` alone (DS-14.13).
- The value is stored at the root under the id, as any field is: `"core:area-threshold-dictionary": { … }`.
- Its label is the text of its definition (DS-16.21).
- A path reads it without `()`: `${core:area-threshold-dictionary}`.
- In a form, its child is keyed by the id. In a UI entry, a key that is the id of a definition that is no
  UI definition counts as a name (DS-23.7).
- A UI definition is never the type of a field (DS-23.4), so a UI id is never a field key.

Names stay the rule for records. A task has `title` and `notes`, both `core:string`, and a type says what a
field is, never what it is for. Keys by type suit settings, definer parameters, and anything whose fields have
distinct types.

### Lists and dictionaries by type

A type is a **type expression**: an id, `T[]` or `V<K>`. It stands wherever a field's type is written, and as a key
of `@fields`, so a list or a dictionary needs no name either:

```json
"@fields": {
  "def:…person": { "@nullable": true },
  "def:…person[]": {},
  "core:string[]": { "@max_items": 20 },
  "core:number<core:email>": { "@max_items": 100 },
  "tags": { "@extends": "core:string[]", "@max_items": 10 }
}
```

- `T[]` of a primitive is an inline list: `["a", "b"]`. Its `@max_items` stays required (gap 4).
- `T[]` of a definition that is not inline holds **one id**, that of a list neuron whose items implement T, as
  `"@extends": "core:list", "@items_extend": T` does. An array of ids would make two copies that add a person
  each rewrite the holder, and one addition would be lost (DS-3.5, DS-22.3); a list neuron also has no limit
  (DS-22.15).
- `V<K>` is an inline dictionary of V keyed by K, the value type first, as in `T[]`. V is a primitive: a
  dictionary of neurons needs a keyed list, not yet designed. K implements `core:string`, since keys are text, and
  a key that K refuses or would change is refused.
- Angle brackets, not braces: a `}` would close the `${` of a template.

| path | gives |
| --- | --- |
| `def:…person[]` | the list neuron |
| `def:…person[][0]` | its first person |
| `def:…person[0]` | the same: a person takes no index, so this reads `def:…person[]` (DS-16.16) |
| `def:…person[].core:count()` | how many |
| `core:number<core:email>["ana@x.com"]` | one value |
| `core:string[0]` | item 0 of `core:string[]`: a string takes no index |
| `def:…tags[0]` | item 0 of the field `def:…tags`, when `def:…tags` is itself an inline list |

## 3. The space-aware UI

### The space

Every UI element is worked out for a **space**: a width and a height in rem, each a number or `null`, which
is no limit. A core UI gives the space when it asks for a part. Inside a part, the core gives each element
the space of where it stands:

| where | width | height |
| --- | --- | --- |
| a part asked for at a size | the width given | the height given |
| a part asked for with no size | `null` | `null` |
| a child of a grid, on a divided axis | its cells, less the gaps between them | its cells, less the gaps |
| a child of a grid, on an axis that grows | its `@width`, or `null` | its `@height`, or `null` |
| a fixed child | its share of the grid's width | its share of the grid's height |
| the content of a grid | the grid's | the grid's |
| a child of any other element | the element's width | `null` |
| an item of a list or a table | the list's width | `null` |

A child whose cells the calculator gives has the space of its cells, and nothing loops: what a grid holds
never changes the cells it was given. This replaces gaps 13 and 14.

A conversion to a UI key takes the space as two inputs, `width` and `height`. A string entry that converts
to another UI key passes on the space it was given, unless it sets its own: `"core:ui-row(width: 8)"`.

### Area thresholds

```json
{ "_id": "core:area-threshold", "@extends": "core:inline",
  "@fields": { "@min_width": "core:size?", "@max_width": "core:size?", "@min_height": "core:size?", "@max_height": "core:size?" } }
```

A **threshold** is a definition that implements `core:area-threshold`, and sets its bounds at its root, as a
custom primitive sets parameters. A space **fits** a threshold when each bound it sets holds:

- `@min_width` ≤ the width, and `@min_height` ≤ the height. A length of `null` meets any least bound;
- the width < `@max_width`, and the height < `@max_height`. A length of `null` meets no greatest bound.

A greatest bound is exclusive, so two thresholds meet without overlapping: `"@max_width": 50` and
`"@min_width": 50`. A threshold whose least bound is not below its greatest one is invalid.

The core's thresholds are width only, the breakpoints of the web. Each sets one bound:

| threshold | `@min_width` | at a base size of 16 |
| --- | --- | --- |
| `core:area-threshold` | | any space |
| `core:area-threshold-sm` | 20 | 320 px |
| `core:area-threshold-md` | 37.5 | 600 px |
| `core:area-threshold-lg` | 64 | 1,024 px |

**Best fit.** Among the thresholds a space fits, the best is the one that asks for the most: the greatest sum
of `@min_width` and `@min_height`, with an unset bound as 0. Where the space is known, this is the smallest
slack, (width − `@min_width`) + (height − `@min_height`). Ties go to the threshold that sets more bounds, then
to the first id by code point. With least widths only, best fit is the usual breakpoint: the largest
`@min_width` that the width reaches.

### The dictionary and the definer

`core:area-threshold-dictionary` is an inline dictionary of 1 to 32 keys. Each key is a threshold, and its
value is a UI entry (DS-23.5): an object, or a string entry. Its code chooses the entry of the best-fitting key.

`core:define-responsive-ui` is a core definer (§26). It defines `core:ui`, its one parameter is the
dictionary, keyed by its type, and it takes the space as its inputs. Its output is the entry of the key that
fits best, read where the definer value stands, as if an author had written it there (DS-26.4). When no key
fits, there is no output: the element is left out, and reported as `does_not_fit`.

```json
{ "_id": "def:…project", "@extends": "core:neuron", "@name": "project",
  "@fields": { "name": "core:string", "tasks": "core:list", "team": "core:list" },
  "@to": {
    "core:string": "name",
    "core:ui": { "@extends": "core:define-responsive-ui",
      "core:area-threshold-dictionary": {
        "core:area-threshold": "core:ui-button()",
        "def:…line": "core:ui-row()",
        "def:…roomy": { "@extends": "def:…board-stacked" },
        "def:…wide": { "@extends": "def:…board" } } } } }
{ "_id": "def:…line", "@extends": "core:area-threshold", "@min_width": 12, "@max_height": 8 }
{ "_id": "def:…roomy", "@extends": "core:area-threshold", "@min_width": 30, "@min_height": 20 }
{ "_id": "def:…wide", "@extends": "core:area-threshold", "@min_width": 50, "@min_height": 20 }
```

| space | best fit | shown |
| --- | --- | --- |
| 80 × 45, a laptop window | `def:…wide` | the board, tasks beside team |
| 40 × 45, half of a 1×2 widget | `def:…roomy` | the board, tasks above team |
| 40 × 4, a strip | `def:…line` | the project's row |
| 8 × 6, a tile | `core:area-threshold` | the project's button |

A definer value that takes inputs is never copied (DS-26.7): a copy would freeze one space.

A layout that changes at a width is now one grid extended by another, instead of screen layers:

```json
{ "_id": "def:…64", "@extends": "core:ui-grid", "@name": "countdown layout", "@y_slots": 4,
  "@children": {
    "title": { "@hidden": true, "core:ui-text": { "@text": "${title}" } },
    "time": { "@order": 1, "core:ui-text": { "@text": "${ends_at}", "@color": "${color}" } } } }
{ "_id": "def:…65", "@extends": "def:…64", "@name": "countdown layout, wide",
  "@children": { "title": { "@hidden": false, "@y_size": 1 } } }
{ "_id": "def:…60", "@extends": "core:neuron", "@name": "countdown",
  "@to": { "core:ui": { "@extends": "core:define-responsive-ui", "core:area-threshold-dictionary": {
    "core:area-threshold": { "@extends": "def:…64" }, "core:area-threshold-md": { "@extends": "def:…65" } } } } }
```

### Grids lose `@to`

A grid holds no `@to`, at its root or in an entry, and no screen layers. Screens, their rules (DS-23.38–23.42
as first written) and gaps 13 and 14 are gone, and those rule numbers now hold the space and the thresholds.

### How long a choice holds

A part says, with `holds_for`, the sizes for which the core would give the same part again. It is a range of
the size the part was asked at: `min_width`, `max_width`, `min_height` and `max_height`, each a number or
`null`, with the greatest bounds exclusive. The core works it out from the thresholds of every dictionary it
chose from. The space of a child is a linear function of the size of its part (cells, gaps and shares), so each
bound maps back to that size. A choice in a space that does not depend on that size, such as a column that
grows, sets no bound.

```json
{ "element": { … }, "address": { … }, "holds_for": { "min_width": 37.5, "max_width": 64, "min_height": null, "max_height": null } }
```

A core UI asks for a part again when its container leaves that range, or when a neuron it read changes
(UI-4.4). It need not when the container changes within it.

### Falling back

A renderer MAY ask any representation of a neuron at any time, such as `core:ui-button` for a place too small
for what it got. When a part is left out as `does_not_fit`, the core UI asks the same thing for
`core:ui-button`. `core:neuron` gives every neuron one:

```json
"core:ui-button": { "@text": "${core:string()}", "@click": { "@open": "${@}" } }
```

So any neuron reduces to a button that opens it, and an author can say when, by putting
`"core:ui-button()"` under a threshold.

### State per place

UI state is kept by address (UI-4.5), as before. When a choice changes, the children that keep their keys
keep their state, and the rest start afresh. Going down to a button and back up again keeps the place of what
was open in the content, since what is open belongs to the content's address.

## 4. What changes in the spec

- `dataset.md`:
  - DS-12.5: type expressions that key `@fields` are not names either;
  - DS-12.7: a list of neurons is declared as `T[]`;
  - DS-14.8: type expressions, `T[]` and `V<K>`, as types and as keys;
  - DS-21.23: `@keys_extend` on inline dictionaries;
  - DS-16.16 to 16.18: the grammar, reading and computing, and functions with `()`;
  - DS-17.23: ids in input paths are called;
  - DS-23.3 and 23.5: grids hold no `@to`;
  - DS-23.6: string entries call, and pass on the space;
  - DS-23.7: a key that is a non-UI id counts as a name;
  - DS-23.27: every entry in the new syntax, and `core:neuron`'s `core:ui-button`;
  - DS-23.38 to 23.42: the space, thresholds, best fit and the dictionary, in place of screens;
  - DS-23.49: the calculator reads no screen layers;
  - DS-24.6 and 24.8: function paths end in `()`;
  - DS-26.3, 26.7 and 26.11: definers that take inputs, are never copied, and `core:define-responsive-ui`;
  - every example in the new syntax.
- `core-ui.md`:
  - UI-4.1: a part's `holds_for`;
  - UI-4.10: asking any representation, and falling back;
  - UI-5.4 and 5.7: thresholds instead of screens, and asking again outside `holds_for`.

## 5. Built now, and later

Phase 8 is finished with this design. The parts of §26 that the definer needs come forward from phase 14:
definer values in UI entries and children, and output given by code. Custom definers, output templates and
copying stay in phase 14.

Still open, for later:

- where "open a neuron" goes when the click is inside an app held by another app;
- whether the app stays a singleton with one frame, or can be held twice, as in a 1×2 widget;
- inputs on `@to` entries other than UI keys, and calls with arguments in templates, beyond the space.
