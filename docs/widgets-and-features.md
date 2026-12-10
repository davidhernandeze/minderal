# Building widgets and features

How Minderal is meant to grow: the ideas behind widgets (`dataset.md` §28), the definers that show them (§26) and
the values each device keeps (§29), and the way a new feature goes from an idea to the spec, the core, the renderer
and its tests. It is a guide: it adds no rules, and where it and a specification differ, the specification is right.

## 1. The ideas

### The dataset is the app

Everything a person sees is a neuron, or is worked out from neurons: the app, its home, every widget, every field a
person added. A new kind of widget is a definition in the dataset, not a release of the code. The core library holds
the behaviour (core definitions, as code) and the dataset holds the data and the definitions built from them, never
code (`dataset.md` §6, §10). So a feature is first a question of which neurons express it, and only then of which
core definitions are missing to let them.

### The core works it out, the renderer draws it

The core turns neurons into **elements**: plain JSON, with no functions or classes, that say which UI definition
draws each part, with its attributes, children, layout, what it reads and what it edits (`core-ui.md` UI-4.1). The
renderer maps each UI definition to a component and draws it. It decides nothing about the data: no rule, no
default, no layout of its own. Two renderers, on the web and on a phone, draw one dataset the same way because
everything that matters was decided in the core.

A feature that seems to need the renderer to "know" something is a feature the core has not expressed yet.

### What shows a thing says how it looks

The core gives no UI to a neuron by the context it is shown in (DS-23.27). A widget says how it looks opened, with
its `core:ui`. A list says how each of its items looks, with its item entry (DS-23.20). A widget list draws every
widget it holds with its own row, whatever that widget would show opened (DS-28.2). Any neuron can still be shown as
its form (DS-1.7, DS-23.28), so nothing is ever impossible to show; but no look is chosen for an author by a context
they never named.

This keeps every look in one place: where the thing is shown. Change the home's rows and every widget on the home
changes; change a widget and every place it is opened changes.

### Small reusable core definitions, named by what they are

Prefer many small core definitions that each do one thing over one large one that does several:

- **One definer per shape.** `core:define-ui-widget` lays out any widget; `core:define-ui-widget-form` shows any
  widget's fields; `core:define-ui-panes`, `core:define-ui-tabbed` and `core:define-ui-router` build the frame. Each
  takes a few parameters and gives an element (DS-26.1, DS-26.2).
- **Core names over author-named keys.** A field that holds a neuron to show is `core:data-neuron-id`, not `shown`
  or `target`; the panes of the app are `core:pane-id[]`. A field keyed by its type (DS-14.8) says what it holds, and
  a definer reads it where it stands without being told its name.
- **Inherit, then change only what differs.** A definer value along a chain combines with the ones before it
  (DS-26.20). The note says it does not scroll and shows its text as a neuron text, whose marks are links (DS-23.65); everything else is
  `core:widget`'s.
- **No backward compatibility yet.** Nothing is released, so a better name or shape replaces the old one everywhere:
  the definitions, the spec, the tests and the seed, in one change.

### What belongs to a device stays on the device

A panel left open, a name being typed, which tab is shown: these are about one person on one device, and a dataset
would pay a write and a sync on every device for each of them (DS-4.6). They are **local values**: fields declared
with `@local`, which a device sets with `@set_local` and never writes into the neuron (§29). What a device keeps whole,
such as its panes, tabs and workspaces, are **local neurons**, with `local:` ids (DS-29.12). A **workspace** scopes
the local values of the neurons it shows (DS-29.14): a widget can have its field editor open in one pane and closed in
another.

### The spec first, and rules cited by tests

Every behaviour is a rule with an id in a specification (`DS-`, `UI-`, `CL-`, …). Code comments and tests cite the
rules they follow; the Examples of a section become test cases. When code and a rule disagree, the code is wrong. A
specification reads as if every decision was right the first time: it states what is, never what changed.

## 2. Anatomy of a widget

A widget is a neuron whose definition implements `core:widget` (DS-28.1). From `core:widget` it gets:

- `@name`, its name, and `@icon`, its picture, one of the core UI's own emojis (DS-23.58). An empty name is no name
  on purpose: it shows by its icon alone. A null one shows the name of its kind.
- Add field, which adds a field to this one widget (DS-28.7), with the local fields of the field editor that run it.
- Its `core:ui`: `core:define-ui-widget` (DS-26.19). On top, its icon, its name as a title to click and edit, and its
  actions at the end of the line, which move below it in a narrow space. Below, its content, the form of its fields
  by default, with the theme's standard padding across, filling the rest and scrolling down. The workspace that shows
  it is never wider than 20 rem, centered on a wide window (DS-23.32, DS-23.64), so a widget needs no width of its own.

### A widget of its own

A counter: a number, a step, and a button that adds the step to the number.

```json
{ "_id": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4f01", "@extends": "core:widget-preset", "@name": "Counter",
  "@fields": {
    "@icon": { "@default": "check" },
    "count": { "@extends": "core:integer", "@default": 0 },
    "step": { "@extends": "core:integer", "@default": 1 } },
  "@functions": { "increment": [{ "@extends": "count.@increment()", "@by": "${step}" }] },
  "@to": { "core:ui": { "@extends": "core:define-ui-widget",
    "@actions": [{ "@extends": "core:ui-button", "@text": "+1", "@click": "increment()" }] } } }
```
```json
{ "_id": "data:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4f02", "@extends": "def:…4f01", "@name": "Push-ups", "count": 12 }
```

Opened, it shows the check and `Push-ups`, with its action, `+1`, at the end of the line; below, `Count` and `Step` each above a number box,
saved as a person types (DS-23.61). Nothing in it is about how to draw a button or a number box: those are the core
UI's. A new widget offers `Counter` as a kind at once, under "What is?", since it extends `core:widget-preset`, a
ready-made widget (DS-28.9).

What to notice:

- **Its `core:ui` names only what differs.** The title, the padding, the scrolling, Add field and the form come from
  `core:widget`'s value of the same definer (DS-26.20).
- **Its behaviour is a function of its own** (§24), run by an event (DS-23.24). A step reads like a sentence: on
  `count`, `@increment`, by `${step}`.
- **Its fields are its form.** Each is the input that fits its type, under its label (DS-26.21): a number box for an
  integer, a checkbox for a boolean, a date for a date, a choice for `@options`, a picker for a relation,
  a neuron text for a `core:neuron-string`.

### Changing how its fields show

`inputs` of `core:define-ui-widget-form` gives some fields a cell of their own, or hides them (DS-26.21). Here the
step is hidden and the count is shown as large text:

```json
{ "core:ui": { "@extends": "core:define-ui-widget",
    "@content": { "@extends": "core:define-ui-widget-form", "inputs": {
      "step": { "@hidden": true },
      "count": { "core:ui-title": { "@text": "${count}", "@font_size": 3 } } } } } }
```

A widget that shows something else entirely gives its own `@content`; the fields a person adds to it still show,
below that content (DS-26.19).

### State of the screen, not of the data

Anything that opens, closes or is being typed is a local field. A widget keeps its field editor open or closed in
`@field_form_hidden`, and the name being given to a new field in `@new_field_name`, both local: a button runs
`@set_local`, and the form is hidden by `${@field_form_hidden}`.

```json
{ "@fields": { "details_hidden": { "@extends": "core:boolean", "@local": true, "@default": true } },
  "@to": { "core:ui": { "@extends": "core:define-ui-widget",
    "@actions": [{ "@extends": "core:ui-button", "@text": "More",
      "@click": { "@extends": "@set_local()", "@neuron": "${@}", "@values": { "details_hidden": false } } }],
    "@aside": { "@extends": "core:ui-text", "@hidden": "${details_hidden}", "@text": "Details" } } } }
```

`More` shows the details on this device, in this workspace; another pane showing the same widget keeps them hidden.

A neuron that stores a local field is invalid (DS-29.2), so a local value can never leak into the dataset.

## 3. How widgets are held

Widgets are leaves (DS-28.1): no core widget is a list. A widget that holds others does it through a relation to a
list neuron, as the checklist holds its tasks and the widget list its widgets (DS-28.4, DS-28.5). This keeps every
definition to one chain, and every list pages and searches as any list does (§22).

The holder says how what it holds shows. The widget list's item entry draws each widget as its icon and its name,
which opens it; the checklist's table draws each task as the task's own row, a checkbox and its title. A widget
list inside a widget list takes widgets at once, at any depth: its list is made the first time `add_widget` runs.

## 4. Building a feature

### Step 1: say it in neurons

Write the definition and a data neuron that a person would end up with, as JSON, before anything else. Most
features are a new combination of what exists: a definition that extends `core:widget`, a function, an action, a
`core:ui` with one changed parameter. If the JSON reads well and the core accepts it, the feature needs no code.

When it does not, find the one missing piece, and make it small and generic: a definer that lays out one shape, a
UI definition that draws one kind of thing, a core function that does one step. Name it by the conventions:

- definers `core:define-<what it defines>-<name>`: `core:define-ui-widget`, `core:define-ui-panes`;
- UI definitions `core:ui-<what it is>`: `core:ui-modal`, `core:ui-neuron-picker`, `core:ui-title-input`;
- core functions `@<verb>`: `@set_local`, `@add_field`, `@mention`, `@navigate`;
- fields of core definitions by their type when one fits (`core:neuron`, `core:pane-id[]`), else by `@<name>`.

### Step 2: write the rules

Add the rules to the specification that owns the subject (`docs/README.md`), in the section where they belong:
the rule with its id, an Example that shows the neurons, a Rationale for any choice a reader could question. Write
it as the way things are. When a rule replaces another, the old one goes, with every example and reference to it.

### Step 3: the core

- Core definitions are data in `core/src/library/definitions/` (`widgets.ts`, `ui.ts`, `app.ts`, `functions.ts`),
  each with a comment that cites its rule.
- What a definer gives from code is in `core/src/model/definers.ts`; how elements are built, in
  `core/src/model/ui.ts`; core functions, in `core/src/model/functions.ts`.
- The recommended template, what a new dataset holds, is `core/src/library/template.ts` (DS-1.13).

### Step 4: the renderer

A new UI definition gets one component in `web/src/renderer/`, registered in `registry.ts`. It draws the element's
attributes and children and nothing else: no `v-html` (UI-3.1), lengths in rem (UI-5.3), colors from the theme's
variables (UI-2.3). An input saves through `useFieldSave`, which knows local fields from stored ones. When a
component needs something the element does not say, the core is missing it: add it there.

### Step 5: the tests

- **Core** tests in `core/tests/e2e/` run in Node.js and in Chromium. Each `describe` or `it` cites the rules it
  covers. `core/tests/support/frame.ts` reads the app's frame as a core UI does: the focused workspace, what it
  shows, a widget's title, a field by its label, a button by its text.
- **Renderer** tests in `web/tests/` draw elements in Chromium and act on them as a person does.
- `npm run rules -- --missing` in `core/` lists every rule no test cites. It should list nothing outside the lists
  in `docs/README.md`.

### Step 6: see it

`npm run dev` in `web/` opens the app on an empty dataset. With `?inspect=true` in the address, a bar on top offers
**Inspect** to read each neuron as stored and **Pick an element** to see what the core gave for any part of the
screen. **Start over** makes another empty dataset.

## 5. Things to avoid

- **A look given by context.** If something should show a certain way somewhere, the holder says so in its entry.
- **Device state in neurons.** If it is about one screen, it is a local value or a local neuron.
- **Names that hide the type.** A field that holds a neuron to show is `core:data-neuron-id`.
- **The renderer deciding.** A default, a fallback or a rule in a component is a rule the core does not have.
- **A large definer for one widget.** Split it into shapes that other widgets can take.
- **History in the spec or in comments.** Say what is, cite the rule, and let `git log` keep what was.
