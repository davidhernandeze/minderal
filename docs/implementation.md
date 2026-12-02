# Implementation ledger

How `dataset.md` and `core-ui.md` become code in `../core`, and how the web renderer in `../app`
grows with it. This document is a working ledger, like `workshop.md`. It holds no rules: it cites
them.

The plan has phases. Each phase is one step or more, numbered after the cluster steps (Step 6 was the
last), and each step is committed when the user says so.

## Principles

- **The spec is the reference.** Code and tests cite rule ids (DS-0.2). The Examples of each section
  become test cases, written as data tables where they can be, as `grid-cases.json` is. When code and
  a rule disagree, the code is wrong. When a rule cannot be implemented as written, the question
  goes to the user, and a workaround is never chosen silently. Answers are recorded under Gaps.
- **The core works it out, the renderer draws it.** The core gives elements as plain JSON
  (UI-4.1), with no functions or classes in them, so the same output could later cross a channel to
  another runtime or a worker. The web renderer maps UI definitions to Vue components and decides
  nothing else. It starts crude on purpose: it is the first consumer of the core's output, to be
  refined and optimized later.
- **Pure modules, one copy view.** Format checks, parsing, paths, UI conversion and the grid
  calculator take no storage. They read through a *copy view* (a neuron by id, definitions, and later
  index lookups), so the same code runs in unit tests, on cores holding a copy, and in client mode.
- **Both runtimes, always.** Every suite runs in Node.js and in Chromium, as the cluster suites do.
  Behaviour across nodes is tested end to end with the cluster harness.
- **Rule coverage is the gate.** A script lists the rule ids of `dataset.md` and `core-ui.md` that the
  tests cite. A phase is done when every rule in its scope is cited by a passing test, or is listed
  below as deferred, with the reason.
- **The showcase dataset grows.** The dev cluster seeds a dataset built from the spec's examples
  (person, employee, staff desk, countdown, titled list, courses…). Each phase adds the examples it
  can show, so `npm run cluster:reset` always shows everything that works so far.

Every phase ends with the same checks: typecheck, the full suite in both runtimes, `test:couchdb`,
`test:dist`, the app build, the renderer's tests in Chromium (`npm test` in `app/`, since phase 7),
and a look at the app in the browser.

## Decisions

Decisions 1 to 4 are agreed. Decision 5 is a recommendation.

1. **`core.dataset` becomes the neuron API** in phase 4: `read`, `parse`, `create`, `update`,
   `delete`, `restore`, `purge`, `watch`. Raw document access leaves the public API, since a raw
   write would skip DS-3.8. It stays internal for cluster tests.
2. **Client mode.** A core without a copy runs the same rules over its cluster store (`ClusterStore`
   already speaks the same `DocumentStore` API). Services that need the whole copy, such as reverse
   lookups, list pages, indexes and queries, are answered by a node holding the copy, through a new
   capability that arrives with the phase that needs it (phase 6 onwards).
3. **System records** (DS-4.3) live in local databases beside the copy, never replicated, and of two
   kinds:
   - **Derived** records can be rebuilt from the copy: the index (§20), children by parent and position
     (DS-22.15), relations by target (DS-15.8), and the rows of composed definitions (DS-25.20). They
     live in `<copy>.index`, which can be thrown away at any time.
   - **Kept** records cannot be rebuilt: superseded writes (DS-3.5) and interrupted runs (DS-24.28).
     They live in `<copy>.records`, which arrives with the phase that first needs it.

   Each sits on the copy's own engine: leveldb, IndexedDB, or a second CouchDB database. A record's
   `_id` is its sort key, so a lookup is one `allDocs` range:

   - `i/<definition>/<path>/<value>/<neuron>`: one entry for each definition in the neuron's chain,
     with the value in an order-preserving encoding;
   - `c/<parent>/<position>/<child>`;
   - `r/<target>/<field>/<holder>`;
   - `n/<neuron>`: the revision it was emitted from, and the keys it emitted, so the next write
     replaces them without a scan;
   - `meta`: the copy's seq indexed up to, the library version and the format version.

   An indexer follows the copy's changes feed, emits in batches, and advances `meta` after each one.
   Emitting one neuron again gives the same result, so a crash between the two databases only means
   the indexer resumes from `meta`. A lookup first waits for `meta` to reach the copy's current seq,
   which is how DS-20.31 holds. Composed rows have their own seq, and say they are behind instead of
   waiting (DS-25.24).

   **Seeding.** Under DS-20.30, the same neurons and the same library version give the same entries.
   So a holder that needs a full build, such as a phone that joins a large dataset, MAY copy
   `<copy>.index` from another holder on the same library and format version, instead of computing
   it. Its indexer then passes over its own feed once. It keeps a neuron's entries when its revision
   equals that of the `n/` record, and emits the neuron again when it does not. An entry that does not
   match its copy never survives, so the source needs no trust. The phone ends up with the index it
   would have built.

   `<copy>.index` is rebuilt when it is missing, or when the library or format version changes. When a
   definition's `@indexed_by`, `@to` or chain changes, the neurons it covers are emitted again. Client
   cores hold no system records (decision 2). Forgetting a dataset removes all three databases.

   Since phase 6, the `c/`, `r/` and `n/` records depend on the neuron alone. `r/` holds every id at
   the top of a neuron's content, and the lookup reads each holder to tell a relation from an inline
   value, so a change to a definition emits nothing again. On CouchDB, whose database names take no
   `.`, the index is `<copy>-index`.
4. **Writes of several neurons.** Each copy has one write queue. Everything is parsed and checked
   before anything is stored, and then stored with one `bulkDocs`. That leaves one gap: a storage
   failure in the middle of the batch. A write journal (a system record) closes it if tests show the
   gap.
5. **The recommended template** (DS-1.13) is code in the core library (`library/template.ts`) until
   the spec gives it a place.

## Phases

### Phase 1 · Neuron format and the library skeleton

The vocabulary in code: what a stored neuron may look like, its id, its names, and the core
definitions in code form with their stored form.

- **Spec:** §4, §5, DS-8.1–8.8, §10, §11, DS-12.1–12.3, DS-20.6, DS-20.9; T1 from now on.
- **Core:**
  - format checks: JSON form, forbidden keys, integer bounds, size, who owns which key;
  - id forms;
  - UUIDv7 generation;
  - UUIDv5 derivation, using Web Crypto SHA-1 in both runtimes;
  - member and core names;
  - `core:def-name` parsing;
  - a library registry of code-form definitions (`core:neuron`, `core:def`, `core:inline`,
    `core:primitive` and the primitive shells), with their stored form (DS-5.3);
  - `core.library`;
  - the rule coverage script;
  - the T1 static scan (DS-13.3, UI-3.1);
  - `core/README.md`'s vocabulary rewritten to that of `dataset.md`.
- **Renderer:** the app gains tabs: *Cluster* (today's app) and *Inspect*. Inspect sorts the copy's
  documents by role (definition, data neuron, unknown id form) and shows the library in stored form.
- **Milestones:**
  - In both runtimes, the app neuron's id derives as `data:497ea57d-5866-5e37-934a-bd1f48a830c4`
    (§11 example).
  - The id table of §11, the name table of §12 and the `@name` table of §20 pass.
  - The stored forms of `core:neuron` and `core:def` equal the §20 examples.
  - Inspect shows today's `neuron:` seed documents as an unknown id form (DS-8.4).
  - The coverage script reports the phase's rules.
- **Deferred:**
  - DS-4.1 and DS-4.4 go to phase 3, with the shape;
  - DS-4.3 goes to phase 6, with the first system records;
  - DS-4.5 waits for `capabilities.md`;
  - DS-4.6 goes to phase 7, with UI state;
  - DS-8.7 and DS-10.3 go to phase 3;
  - DS-8.3, DS-10.1, DS-11.6 and DS-11.7 go to phase 4, since they are refusals of writes;
  - DS-10.7 is how the library grows, not something a test checks.

### Phase 2 · Primitives and their pipelines

Every core primitive parses and judges a value exactly as the spec says.

- **Spec:**
  - DS-14.3–14.7, DS-17.1–17.5, DS-17.9;
  - DS-19.22–19.29, DS-19.34;
  - §21 (its `@to` keys wait for phase 5);
  - the code conversions of core primitives (DS-21.8, DS-21.15, DS-21.17) and `core:null`
    (DS-19.26), with steps 2 and 4 of DS-19.5 for primitives.
- **Core:**
  - the pipeline: `pipe` with `next`, `accept` and `reject`, called exactly once (DS-19.25);
  - parameter resolution (DS-19.23);
  - form and size checks (DS-19.28);
  - every primitive of DS-21.1;
  - refusals carrying a code, where it happened, and the values that explain it.
- **Renderer:** Inspect gains a *playground*: pick a core primitive, set its parameters, type an input,
  and see the result or the refusals.
- **Milestones:**
  - Every row of the §21 examples passes.
  - DS-19.29 holds for every core primitive over a generated corpus, including Unicode edge cases.
  - The callback misuse cases of §19 pass.
  - A test pins Unicode 16.0 (DS-21.2) in both runtimes.
- **Deferred:**
  - DS-21.26, the `@to` keys of primitives, goes to phase 5, with representations;
  - the grammar of `core:member-path` (DS-16.16) goes to phase 5;
  - reading a neuron instance as the input of a primitive (DS-17.19) goes to phase 5;
  - the declaration types (`core:field-declaration` and the rest), and refusing `core:null` as a
    field's type, go to phase 3.

  Only rules deferred as a whole are named by id, so the coverage script leaves them out of the
  phase.

### Phase 3 · Definitions, defaults and neuron states

A core reads any neuron of its copy and says whether it is valid, invalid (and why) or unresolved
(and what is missing).

- **Spec:**
  - DS-3.7, DS-3.9–3.16;
  - DS-8.7–8.23, judged on read;
  - §9, DS-10.3;
  - DS-14.8–14.15, DS-15.1–15.7;
  - DS-20.1–20.11, DS-21.4, DS-21.25;
  - DS-2.2–2.3, judged on read;
  - T3 on reading.
- **Core:**
  - The resolver gives the shape, the `@to` entries, the functions, the conversions, the indexed
    paths and the reserved keys. Its cache is keyed by the revisions of each chain and cleared by the
    core's own changes feed (DS-9.3).
  - The judge.
  - A first neuron instance: id, revision, state, values with their defaults, broken rules, missing
    definitions.
- **Renderer:** Inspect shows each neuron's state, its values with defaults marked, and the rules it
  breaks. An unresolved neuron gets the generic element with the DS-3.16 message.
- **Milestones:**
  - The examples of §8, §9, §10, §14 (declarations, overrides, defaults) and §15 pass.
  - DS-10.3: every core definition resolved from its stored form equals the one shipped.
  - Cluster e2e in both runtimes: a neuron that arrives before its definition is unresolved, and
    turns valid when the definition arrives.
  - A stricter definition written on one node makes its implementations invalid on another.
- **Deferred:**
  - DS-2.2, DS-3.12, DS-3.13, DS-3.14, DS-8.19, DS-8.21, DS-8.23 and DS-20.3 go to phase 4, since they
    refuse writes;
  - DS-20.4, when a neuron was last written, waits for `cluster.md`, which records time with
    revisions;
  - outdated values (DS-14.19) go to phase 11. Until then a value that fails its field is invalid,
    even when `@was` would read it;
  - checking what entries of `@to` and `@from` hold goes to phases 5, 7 and 11. A core key that only
    those phases define, such as `@expression`, makes a neuron unresolved until then.

### Phase 4 · Writing

Neurons are created, updated, deleted, restored and purged only through the core, which refuses every
write that breaks a rule.

- **Spec:**
  - DS-1.10–1.14, §2;
  - DS-3.8, DS-3.12–3.14;
  - DS-8.4, DS-8.11, DS-8.17, DS-8.19–8.21;
  - DS-11.3–11.7, DS-12.8;
  - DS-14.10, DS-14.14, DS-15.5;
  - DS-18.16, DS-18.18;
  - DS-19.1–19.4 (own form);
  - DS-20.2–20.3, DS-20.17–20.23;
  - T3 on writing.
- **Core:**
  - the neuron API of decision 1;
  - one write queue for each copy;
  - `createDataset` writes the app neuron from the recommended template, and joining never does;
  - singletons are read from their defaults and created by their first write, at the derived id.
- **Renderer:**
  - Inspect can create a neuron (pick a definition, give values as JSON), edit one as JSON, and
    delete, restore and purge, and it lists deleted neurons.
  - Every refusal is shown with its code and values.
  - The dev cluster seeds the first showcase neurons through the neuron API.
- **Milestones:**
  - The §2 table passes.
  - Each refusal code is tested for each rule that gives it.
  - The app neuron exists after `createDataset`, and no core creates one on joining.
  - Cluster e2e: two copies offline write the same singleton for the first time and meet as one
    neuron.
  - A client-mode core creates and updates through a holder.
- **Deferred:** deleting, restoring and purging the list entries that name a neuron goes to phase 6,
  with lists.

### Phase 5 · Representations, paths and relations

Every neuron and value has a text. Member paths and templates evaluate within their budgets, and
relations are followed, may dangle, and can be looked up backwards.

- **Spec:**
  - DS-12.6–12.10, DS-15.8;
  - §16, where DS-16.13 parses into primitives only until phase 11;
  - DS-13.4–13.9;
  - DS-17.19, DS-21.26;
  - T2 on templates, T4, T5 on paths.
- **Core:**
  - Path and template parsers that walk their grammar (DS-13.4).
  - The evaluator, with a budget of 1,000 steps and cycle detection.
  - `@to` lookup, where the nearest entry wins.
  - Converting to primitive keys, and labels.
  - Dangling relations, and the reverse lookup, first by scan.
  - The instance gains its text, `to(key)` and its dangling relations.
- **Renderer:** neurons are listed by their text, relations are links, and a path console evaluates
  a path from the selected neuron.
- **Milestones:**
  - The §16 table (`David Hdz, born 1990, mother: Ana López`) and the §21 path table pass.
  - T4 passes.
  - T5: a representation that reaches itself, two that reach each other, and a chain of 100,000
    relations each give an error within budget while the core keeps serving.
- **Deferred:**
  - DS-16.7, unusable entries, goes to phase 11: only the conversion kinds that come there can be
    unusable;
  - DS-16.14, keys that are UI definitions, goes to phase 7;
  - indexes into a list neuron go to phase 6, with lists, and an outdated relation read as its draft
    to phase 11.

### Phase 6 · Parents, positions and lists

Lists hold items by entries and by children, in order, read in pages.

- **Spec:** DS-20.12–20.16, §22 except logs (which come with phase 12), DS-14.26–14.27, indexes into
  lists in DS-16.17, DS-11.5.
- **Core:**
  - positions (DS-20.16) and the order of children;
  - list entries at derived ids;
  - add, remove and move as internal write operations, which phase 12 wraps as functions;
  - deletion cascades (DS-22.8–22.12);
  - the first system records: children by parent and position, and relations by target, kept from
    the changes feed, so a page never reads the whole list (DS-22.15).
- **Renderer:** Inspect shows lists a page at a time, with what is left out and why.
- **Milestones:**
  - The §20 position table and the §22 tables pass.
  - Cluster e2e: two copies apart add the same person and leave one entry.
  - `person_list[-1].first_name` evaluates.
  - One page of a 100,000-item list is read without reading the rest, checked by counting reads.
- **Deferred:**
  - DS-22.13, a required list made in the saving, goes to phase 10 with drafts;
  - DS-22.17–22.19, logs, go to phase 12. Purging a neuron already purges its log list and log
    entries;
  - a list's `core:count` reads each child to tell items from what is left out. Counting from the
    records alone, without reading an item, goes to phase 13 with the index of items;
  - a client core reads children, lists and holders from every document of the copy it reads through.
    A capability that answers them from a holder's records goes to phase 13.

### Phase 7 · Elements, and the renderer opens the app

The app neuron opens in the browser and shows its frame, menu and home, drawn from elements that the
core works out.

- **Spec:**
  - §23.1–23.33, with `@open` as the only event until phase 12;
  - DS-3.16, DS-13.9;
  - `core-ui.md` §1, §3 and §4 (UI-4.7 waits for phase 12, UI-4.9 for phase 14);
  - T2 and T5 on rendering.
- **Core:**
  - `core.ui.element(thing, key, size)` gives `{ ui, attributes, children, thing, left_out, error }`.
  - Layers, asking and contexts.
  - The entries of DS-23.27.
  - Forms.
  - Lists and trees, whose items are evaluated one by one, on demand, each with its own budget
    (DS-23.30).
  - The app frame.
  - Each evaluation records the neurons it read, and an element is given again when one of them
    changes (UI-4.4).
- **Renderer:** `app/src/renderer/` holds one component for each supported UI definition:
  - UI definitions it does not support fall back to the nearest one in their chain (UI-1.3), and
    then to the generic element;
  - every dataset value is drawn as text (UI-3.1);
  - URLs follow the scheme allowlist (UI-3.2);
  - opening a neuron and going back follow UI-4.6, with UI state kept for each dataset (DS-4.6);
  - an *App* tab joins the other two.
- **Milestones:**
  - The staff desk's rows are composed from three definitions.
  - The "what is shown" tables of §23 are asserted on the element JSON in Node.js, and drawn in
    Chromium.
  - T2 in the browser: injection payloads in every string position show as literal text, and the
    sentinel never runs.
  - A write on Media box re-renders the browser within the notice window.
  - A person shown with their spouse gives an error the second time.
- **Brought forward:** `core:to-choice` (DS-17.22), and `core:condition` (DS-25.6) as it reads, since
  the examples of §23 use them for `@severity` and `@text`.
- **Deferred:**
  - trees (DS-23.23, `core:ui-tree`, `core:ui-tree-row`, `core:ui-expanded`, `core:branches`), by the
    user's choice, until a phase is chosen for them: built after phase 15 (Step 23);
  - grids and screens go to phase 8, as planned;
  - events other than `@open` are kept in the element as written, and run from phase 12;
  - tables of a query and the rows of `core:composed` go to phase 13;
  - entries and children that are definer values go to phase 14;
  - an input edits its field from phase 10 (DS-23.19);
  - UI-4.7, running events, goes to phase 12, and UI-4.9, definer values, to phase 14;
  - UI-3.3 and UI-3.4, theme values, go to phase 9;
  - UI-3.5 and UI-3.6 wait for formatted text, outside these phases.
- **Notes**, choices made while building it, each within the rules:
  - an element is evaluated in **parts**: an element and what it holds, up to the items of a list and
    the content of an app, which are parts of their own (DS-23.30). A part is named by an address:
    where it starts, then the children and items that lead to it. Asking for an address again
    evaluates it again, so a core UI keeps its place when neurons change (UI-4.4);
  - an element carries the chain of its UI definition, so a core UI finds the nearest one it draws
    without reading definitions (UI-1.3), and each part says which neurons it read, and whose children;
  - an entry that sets `@of` shows what it names, asked for the same key, as a child's `@of` does
    (DS-23.16, the staff desk example);
  - `core:ui-content` is not asked of its `@of`: its own part asks what is open, or that thing, for
    `@ui`. With an `@of` that reaches nothing it is still shown, since something may be open (DS-23.32);
  - the `@to` of `core:neuron` applies to neurons, never to values (DS-16.5), in representations too;
  - an entry of `@to` may be `null` (DS-23.5), the one value of a dictionary that DS-21.23 does not refuse;
  - an attribute this library does not define at all, such as `@size`, makes the neuron unresolved
    (DS-3.9); one it defines elsewhere, such as `@icon` on a text, is left out and reported (DS-23.11);
  - `@cases` of `core:to-choice` is an inline list of at most 64 cases, provisional until phase 11;
  - the generic element in place of a child holds no `@order`, so it comes by its key (DS-23.8).

### Phase 8 · Grids, sizes and the space-aware UI

Layouts written in the dataset are placed by the core's calculator, and drawn with CSS grid at any
size. A UI is worked out for the space that holds it, and chosen by area thresholds. Paths read unless they
compute with `()`, and a field may be keyed by its type. The design is in `design-space-aware-ui.md`.

- **Spec:** DS-12.5, DS-12.7, DS-14.8, DS-16.16–16.18, DS-16.20, DS-17.23, DS-21.23, DS-23.3, DS-23.5–23.7, DS-23.27, DS-23.34–23.51,
  DS-26.11, `grid-cases.json`, UI-4.1, UI-4.10, `core-ui.md` §5 and §6.
- **Core:**
  - the path grammar with calls and arguments, and fields keyed by type expressions: ids, `T[]` and `V<K>`;
  - the calculator, a pure function;
  - the space of each element, from the size of its part, through cells, gaps, shares and visible lengths;
  - area thresholds, best fit, the dictionary, and `core:define-responsive-ui`, brought forward from phase 14;
  - `holds_for` on every part asked for at a size;
  - grid elements carry the calculator's output and their space.
- **Renderer:**
  - CSS grid as UI-6.5 says, with the overlay for fixed children, and scrolling;
  - a `ResizeObserver` asks for a part again when its size leaves the range it holds for;
  - a part left out as `does_not_fit` is drawn as the thing's button (UI-4.10);
  - a base size setting (UI-5.2);
  - the window size can be given in the URL (UI-5.6).
- **Milestones:**
  - Every case of `grid-cases.json` passes in both runtimes.
  - UI-6.6: a browser test draws each case with children of set lengths, and compares the boxes in
    rem within one device pixel.
  - The app layout and countdown examples change layout at the `md` width, and give the narrow layout when
    the base size is set large.
  - The project example gives a board, a stacked board, a row and a button in four spaces.
- **Deferred:** UI-5.5, a runtime without lengths, waits for such a runtime, outside these phases.
- **Gaps decided:** 13 and 14, both superseded by the space (DS-23.40) before this phase was committed.
- **Notes**, choices made while building it, each within the rules:
  - a size is given when a part is asked for: `core.ui.element(thing, key, size)`, `app(size)`,
    `content(address, open, size)` and `items(address, request, size)`, in rem. The address keeps it, at
    its start or on its last item or content step, so a list or a content inside a grid is asked for at
    the size its part was evaluated at;
  - a grid element holds `layout`, the output of the calculator, and `space`, the space it was worked out for.
    Its `children` are its placed children of `@children` in order, or its content; its fixed children are in
    `fixed`. A step into a fixed child is `@fixed_children`, then its name;
  - each length of a space carries how it follows the size of its part, `factor × size + offset`, so a bound
    of a threshold chosen deep inside maps back to that size for `holds_for`. A length that is clamped to 0 or
    that does not follow the size sets no bound;
  - a child whose placement attribute is an error is placed as one that sets nothing, and its cells
    show the generic element (DS-23.12);
  - a child left out by the calculator, and an element no threshold fits, are reported as `not_valid` with the
    reason `does_not_fit`, since refusal codes are a closed set;
  - definer values are evaluated in entries and in named children, with code output for
    `core:define-responsive-ui` only. Custom definers with output templates, copying, and
    `core:define-two-by-two-grid` stay in phase 14, and a definer value of one of them shows the generic element
    for now;
  - the renderer draws every length in rem, and the base size is the root font size, set only while
    the App tab is open; the dev app's own chrome is in px. A window size is given as
    `?window=WIDTHxHEIGHT` in logical px (UI-5.6);
  - the content of an app measures its area and is asked for at that size (UI-5.7). A list does not:
    its items take the width of the list that the core knows (DS-23.40);
  - a column of an axis that grows is not stretched (`justify-content: start`): it is as long as its
    longest child (DS-23.44);
  - function paths end in `()` in the spec from now on; steps are still kept as written until phase 12;
  - a copy's snapshot reads every `def:` id that a string or a key names, whole or inside a type expression,
    a call or a template, so the definitions a type names are there when it is resolved;
  - `@max_items` stays required for `T[]` and `V<K>` of primitives (gap 4), so `"core:string[]": {}` is refused,
    and a list of neurons, `"def:…person[]": {}`, is not.

### Phase 9 · Themes

Light, dark and custom themes, each device choosing its own.

- **Spec:** §7, `core-ui.md` §2, UI-3.3–3.4, DS-21.13–21.14, T6.
- **Core:**
  - `core:theme`, `core:theme-light` and `core:theme-dark`;
  - the choice of DS-7.5;
  - the value of each variable;
  - the contrast rule of UI-2.5, with the WCAG 2.2 ratio.
- **Renderer:**
  - the active theme becomes CSS custom properties;
  - a picker offers light, dark, custom themes or none, kept as UI state;
  - `@color`, `@background` and severities are drawn.
- **Milestones:**
  - The §7 examples pass.
  - T6 passes.
  - The contrast cases pass.
  - When the app's dark theme is deleted, the core's dark theme is used.
- **Notes**, choices made while building it, each within the rules:
  - `core.ui.theme({ picked, system })` gives the theme a device applies, with every variable a parsed
    `core:color` or `#808080`, and what it read; `core.ui.themes()` gives those a person may pick. Until indexes
    (phase 13), custom themes are found by reading every neuron of the copy;
  - the core's themes are read as a neuron of their defaults (DS-7.8), at a data id no neuron has;
  - `contrastRatio`, `readableOn` and `parseColor` are exported, so every core UI applies UI-2.5 the same way;
  - the renderer applies the theme to the App stage only: each variable is a custom property, `--tc-<name>` for
    the core's and `--tv-<name>` for custom ones, and the renderer's own colors map to them (UI-2.7). The dev
    app's chrome keeps its own colors;
  - what a person picked is UI state in the browser's storage, beside what is open and the base size;
  - a severity colors the text and the border of a flag or a button. An element that sets `@background` with no
    `@color` gets the theme's `@text` or `@background` by contrast (UI-2.5);
  - the seed adds the §7 example, Orange night, as the app's dark theme.

### Phase 10 · Instances, editing and saving

Forms edit neurons through instances. Saving writes everything or nothing, and an instance that falls
behind adapts.

- **Spec:** DS-18.7–18.18, DS-19.10, DS-19.19–19.20, DS-23.19, UI-4.4–4.5.
- **Core:**
  - theoretical content;
  - edits, parsed as they are set;
  - the save plan (DS-18.14);
  - saving, the deepest neuron first, all or none;
  - adapting, reporting what gave way.
- **Renderer:**
  - text inputs and checkboxes edit their field;
  - unsaved edits are marked, and can be saved or discarded;
  - a save can be previewed;
  - an instance that is behind shows it and offers to adapt.
- **Milestones:**
  - A refused edit leaves the content as it was.
  - Saving a relation that holds a draft creates the neuron and links it.
  - Cluster e2e: two devices edit one neuron, one saves, and the other adapts and reports what gave
    way.
- **Deferred:** DS-18.12 waits for publishing and superseded writes (`cluster.md`), as DS-3.5 does.
- **Notes**, choices made while building it, each within the rules:
  - `core.dataset.edit(id)` and `core.dataset.draft(definition)` give an `Editing`: `set(path, value)`, `discard`,
    `read`, `documents`, `plan`, `save`, `behind` and `adapt`. Edits live in memory only (DS-18.6);
  - a theoretical neuron holds a `data:` id that no neuron has, as a key, so its content is read as documents by
    the same readings as stored ones: paths, text and UI elements see it as if it were stored (DS-18.7). On saving,
    each key becomes a new id, the deepest first;
  - saving re-parses every value against the definitions as they are then, checks every neuron with the others
    in place, and writes them in one `bulk`, the created ones first. A saving with no edits writes nothing;
  - theoretical neurons come from edits in this phase. Those from outdated values (DS-14.19) and from inputs that
    convert (DS-19.6) come with phase 11;
  - `core.ui` takes `{ overlay }`, the documents of instances being edited, and an input element says in
    `edits` which field of which neuron it edits (DS-23.19). A value read from an inline field keeps where it came
    from for that;
  - the renderer keeps one instance for each neuron a person edits, reads every part through them, marks unsaved
    inputs, previews a saving (DS-18.14), saves or discards them together, and adapts an instance when its neuron
    changes, saying what gave way (DS-18.11). Inputs for relations, and so drafts made in the UI, wait for the
    inputs of the core UI (§23 Deferred).

### Phase 11 · Conversions, drafts and changing types

Definitions read foreign inputs through `@from`, and stored values keep working when a field's type
changes.

- **Spec:**
  - DS-12.5;
  - DS-16.13, for keys that are not primitives;
  - DS-17.6–17.30;
  - the rest of §19 (DS-19.5–19.21, DS-19.30–19.33);
  - DS-14.17–14.25, DS-22.13.
- **Core:**
  - the conversion kinds;
  - re-entry, where each key runs once, at most 8 deep, within a budget of 100,000;
  - neuron parsers, run in two passes;
  - outdated values and `@was`;
  - the listing of DS-14.22 before a definition is updated.
- **Renderer:**
  - the playground parses any input into any definition, and shows the keys it went through;
  - Inspect marks outdated and theoretical values, and previews DS-14.22 before a definition is
    edited.
- **Milestones:**
  - The tables of §17 and §19 pass (a person from a string, from CRM JSON, from a business card; a
    link from an email).
  - The position, job and boss examples of §14 pass.
  - The Luis and Ana tables of §18 pass, the offline device included, as cluster e2e.
- **Notes**, choices made while building it, each within the rules:
  - parsing is one engine (`model/parse.ts`), asynchronous because an input neuron's `@to` and a template's paths
    read through a reading. Primitives in code keep their synchronous pipeline (`parsing/primitives.ts`), which the
    engine runs; custom primitives' conversions of `@from` run in the engine;
  - the judge stays synchronous: a value that breaks its field but is valid for a type in `@was` is a candidate, and
    a reading settles it by parsing (DS-14.19, DS-14.24). Every reading, write check and instance reads settled
    neurons. An outdated relation that reads a draft is a theoretical neuron of the reading (DS-18.7), and an instance
    being edited holds it as part of its content, saved with it, but not as an edit (DS-14.21);
  - `core.dataset.parse(input, definition, { kind })` gives the own form with drafts nested;
    `core.dataset.parseReport` also gives the keys it went through (DS-19.33); `core.dataset.impact(id, rev, values)`
    lists what an update to a definition would make outdated, invalid or unresolved (DS-14.22), with the `@was` it
    would add;
  - `core.dataset.create` reads any input a data neuron's definitions read, so `create(employee, "Ana")` works; a
    draft in a relation is still refused (DS-19.20);
  - the parameters that hold syntaxes (`@cases`, `@values`, `@map`, `@if`, `@then`) are checked by their structure,
    since `core:primitive` refuses core keys in values (DS-5.8);
  - a conversion in code keyed by a definition that is not inline reads the neuron as its text, which is how
    `core:string` reads `core:neuron` (DS-17.19);
  - an instance being saved creates a list for each required list relation that nothing set (DS-22.13).

### Phase 12 · Functions and events

Buttons run functions. A run writes as a whole, and reports.

- **Spec:** §24 except asynchronous functions, DS-23.24, logs (DS-22.17–22.19), UI-4.7, T5 for
  functions.
- **Core:**
  - declarations and custom functions;
  - steps, `@of`, `@optional` and `@result`;
  - the core functions of DS-24.12 (`@find` comes with phase 13);
  - the run budget, writing all or none, and the report.
- **Renderer:**
  - clicks run events, and their report is shown;
  - any function of a neuron can be run (DS-24.14).
- **Milestones:**
  - The §24 examples (`mark`, `mark_all`, `orphan_last`) and the limits table pass.
  - In the browser, the staff desk's Mark button marks the employee, creates the notification and
    logs it.
  - A run that fails writes nothing.
- **Deferred:**
  - asynchronous functions, DS-24.24–24.29, as the phase says: their parts, timeouts and permissions come with
    `capabilities.md`;
  - DS-24.20, a run whose neurons a later write supersedes, waits for publishing and superseded writes, as DS-3.5 and
    DS-18.12 do. A report says `superseded: []` until then.
- **Notes**, choices made while building it, each within the rules:
  - a run writes into a staged copy (`dataset/Staged.ts`): a store and lookups that read the copy through what the
    run wrote. The writer checks nothing until the end (DS-24.16), then every neuron with the others in place, and
    the run is stored in one `bulk`, the neurons it created first. A step with `@optional` that fails gives back what
    it wrote;
  - the core's functions are definitions with code (`core:function-set` …), which `core:neuron`, `core:list`,
    `core:number` and `core:boolean` declare under their `@` names as steps, such as `"@set": "core:function-set()"`;
  - only functions with steps count toward the 8 calls deep of DS-24.19; the core's, with code, call none;
  - a write already refuses an asynchronous step in a synchronous function (DS-24.11), though none runs yet;
  - `@if` and `@of` are read where the step stands, each item of `@of` with `@each` named, and `@if` for each item;
  - `core.dataset.run(id, name, inputs)` runs any function of a neuron, its inputs given as JSON, never templates
    (DS-24.14); `core.dataset.functions(id)` lists them. `core.ui.run(event)` runs what an element's event carries:
    the core gives a step event as `{ "@run": step, "@on": …, "@names": …, "@fill": … }`, with where its paths
    start, the names it sees, and what fills its one unset input (DS-23.24);
  - the renderer asks before it runs an event on a neuron with unsaved edits, and saves them on "Save and run"
    (UI-4.7). Inspect runs any function of a neuron and shows its report.

### Phase 13 · Indexes and queries

Neurons are found by the values they index, and tables page through large sets without reading all
of them.

- **Spec:** DS-20.24–20.32, §25, DS-23.21, and DS-15.8 and DS-22.16 answered from the index.
- **Core:**
  - the search form;
  - the index as a system record, kept from the changes feed and emitted again when a definition is
    written;
  - list queries;
  - table queries answered from the index, or `needs_index`;
  - `@find`, `core:live-list` and `core:to-total`;
  - composed definitions, whose rows are emitted in the background, with the query saying it may be
    behind meanwhile.
- **Renderer:** `core:ui-table`, with headers and pages, and the "behind" and "may have missed" marks
  (DS-25.14).
- **Milestones:**
  - The index and search form tables of §20 pass.
  - The §25 examples and case table pass.
  - Ordering 300,000 neurons by a path that is not indexed gives `needs_index`. This one runs in
    Node.js only.
  - The courses-by-student table is drawn in the browser.
  - Two copies with the same neurons give the same entries.
  - A holder seeds its index from another holder's. It keeps the entries whose revision matches,
    emits again those that do not, and ends up with an index equal to one built from scratch. A
    tampered entry in the source does not survive.
- **Notes**, choices made while building it, each within the rules:
  - the records of decision 3 hold, with these besides `i/`, `c/`, `r/` and `n/`: `e/<extends>/<neuron>`, so a definition
    write emits again every neuron below it; `x/<definition>/<neuron>`, the neurons of a definition in order of their
    ids; `k/<composed>`, the composed definitions; `w/<composed>/<reached>/<first>`, what the rows of a first-part neuron
    reached; `t/<composed>/<first>`, rows left out after 1,000; `m/<definition>/<path>/<neuron>`, values read through
    another neuron, which emit nothing; and `q/<composed>/<first>`, rows waiting to be emitted again, which are the
    rows' own progress;
  - values are encoded so keys sort as DS-25.8 orders: booleans, JSON, numbers (decimals as numbers), texts by their
    search form. A query reads the index for one condition on an indexed path, or in the order of an indexed path, and
    meets the rest of its condition and orders ties in memory;
  - a query is bound where it is written (DS-25.7) and then run anywhere: in a UI's `@of`, a step's `@of`, `@find`, a
    live list or `core:to-total`. A UI reads its result a page at a time by offset;
  - a row of a composed definition is read as a data neuron keyed `<composed>+<part ids>`, never stored. Its rows are
    emitted with its first part's neuron; a write elsewhere queues the rows it concerns, which are emitted in the
    background while queries say they may be behind, and a part that read them is asked for again when they are;
  - a client core computes the index on each lookup from the copy it reads through (decision 2);
  - `core.dataset.lookup`, `core.dataset.indexed` and `core.dataset.query` read the index; tests seed an index with
    `seedIndex` from `@minderal/core/testing`;
  - the 300,000-neuron milestone takes about two minutes in Node.js.

### Phase 14 · Definers

- **Spec:** §26, UI-4.9.
- **Core:**
  - definer values evaluated where they stand;
  - keeping or copying a definer, with `@fields` and `@from` always copied;
  - `core:define-two-by-two-grid`.
- **Renderer:** when an author sets a definer value, the renderer offers to copy or keep it, and shows
  the output.
- **Milestones:** the §26 examples and table pass.
- **Notes**, choices made while building it, each within the rules:
  - `model/definers.ts` gives the output of any definer value for the inline definition expected where it stands: a
    UI key or `core:ui` for a named child, `core:step`, `core:query`, `core:conversion`, or a primitive in `@fields`. A
    definer defines the keys of the `@to` of its chain down to `core:define`, never what `core:neuron` gives every
    neuron. An output that is an object without `@extends` gets the key it was read from;
  - code is given only the attributes a value sets, as DS-26.10 says; a template reads defaults too (DS-26.4);
  - `core:define-responsive-ui` stays with the elements, which know the space; elsewhere its value is an error, and it
    is never copied;
  - a write copies with `{ copy: [path] }`, and `@fields` and `@from` always; `core.dataset.definerOutput` and
    `core.dataset.copyDefiner` are what Inspect offers (UI-4.9);
  - a step written as a definer value is accepted by `core:step`, and checked against its definer on a write.

### Phase 15 · Safety and conformance sweep

- **Spec:** DS-13.10, T1 to T6, on every path a dataset value takes.
- **Work:**
  - fill the gaps the earlier phases left in T2, T3 and T5;
  - every rule in scope is cited by a test;
  - review the deferred list below.
- **Milestone:** the coverage script reports nothing missing outside the deferred list.
- **Notes**, choices made while building it, each within the rules:
  - `core/tests/e2e/safety.test.ts` runs T2 to T5 on every path a value takes, in Node.js and Chromium: an author's
    write, a received neuron, a definition resolved, parsing, templates, queries, lookups, functions, steps, events and
    elements. The web renderer's half of T2 and T6 stays in `app/tests`, and T1 in `safety.nodejs.test.ts`;
  - every public entry that takes JSON and does not write (`query`, `lookup`, `run`, `runStep`, `ui.run`) checks it
    as a write does (DS-5.4, DS-5.5) before reading it: a step's `@values` with `__proto__` set the prototype of a
    copy, and a query's condition was copied key by key;
  - DS-16.7 on writes: an own entry of `@to` for a primitive or a definition that is not inline is refused when a
    path it reads is no member path, or names a field the neuron has not, or gives a field its key has not. UI entries
    follow DS-23.5 and definer values DS-26.5;
  - a name in a query that a candidate has not makes the condition fail for it, as a dangling relation does; one of
    DS-5.5 is refused as a key of the condition;
  - a value read by `dataset.evaluate` gives its declaration and, read from a field, the neuron and field (DS-18.2);
  - `npm run rules -- --missing` lists every rule no test cites, outside the deferred list and the review list.

### Trees, after phase 15

Deferred in phase 7, and built after phase 15, when T5 needed them.

- **Spec:** DS-23.23, the tree rows of DS-23.26 and DS-23.27, DS-23.30 for nodes, and the tree case of T5.
- **Notes**, choices made while building it, each within the rules:
  - a tree's first nodes are a page of items, as a list's are. Each node is a part (DS-23.30), whose element carries
    `node`: the address of its branches, read a page at a time as items are, whether it has none, and, when the tree
    shows `core:ui-expanded`, the address of what it shows open. Those are two steps an address MAY end with,
    `{ "branches": true }` and `{ "expanded": true }`; the first is no part, so it does not count towards the 32;
  - opening a node starts the cycle check again from it, as DS-23.30 says ("up to the nearest node that a person
    opened"): a loop of relations opens as far as a person opens it, and a node that is its own branch, or an open
    node that shows a tree of itself, is a cycle (DS-13.7);
  - a node with no branches still opens when the tree shows `core:ui-expanded`;
  - `{ "@inverse": name }` reads the holders of the node in that relation from the index, deleted ones left out;
    a holder added later changes the tree when the node is read again, not by itself (UI-4.4 tracks children);
  - the renderer keeps which nodes are open in the component, as UI state (UI-4.5);
  - the seed has Topics, a tree of topics under topics.

### Phase 16 · Revisions, publishing and superseded writes

- **Spec:** `cluster.md` §5, §6 and §7; DS-3.4–3.6, DS-20.4, DS-24.20.
- **Work:**
  - the core makes its own revision ids, with the time of the write (CL-5.1, CL-5.2), and stores every write with
    them; a neuron instance gives that time (DS-20.4);
  - the publisher is recorded in the cluster document (CL-6.1); it ends the branches it receives that compete with a
    published revision, or the newer of several unpublished ones (CL-6.3, CL-6.4);
  - every copy reads the current revision of a neuron by CL-6.5, not by CouchDB's own choice of winner;
  - a core learns that its writes are superseded, keeps them as local system records, reports them, lists them, and
    gives what a merge needs (CL-7.1–7.4); a run reports what of it was superseded (DS-24.20).
- **Milestones:** the lamp of the `cluster.md` examples, written offline on a phone while the desk publishes; two
  phones that meet away from the desk.
- **Notes**, choices made while building it, each within the rules:
  - `storage/revisions.ts` makes every revision id of a neuron, and writes it with `new_edits` false; the check that a
    write names the current revision is the core's own. Ids are 36 digits after the generation, so they are never
    one CouchDB makes (CL-5.1 was changed to say so: 24 digits of hash, not 20);
  - reads, the CouchDB API a core without a copy reads through, and the changes feed with documents all give the
    current revision of CL-6.5, not PouchDB's winner;
  - every holder runs the publisher's settling, which acts only on the publisher's copy. It follows the copy's
    changes from a checkpoint, so writes made while it was closed are settled first, and keeps the revision it
    published for each neuron as a local record. A push is settled before it is answered (CL-6.3);
  - a copy records what it pulled from the publisher only where it holds competing leaves;
  - `core.sync()` pushes and then pulls (CL-4.5), so what the publisher ended comes back in the same sync;
  - a write is noted as the copy's own until a revision that follows it, written elsewhere, is current, or the
    publisher publishes it; a write is superseded when no live branch holds it, or a published revision that does not
    follow it is current. `core.superseded()`, `core.watchSuperseded()`, `core.mergeOf()` and
    `core.dismissSuperseded()` give and keep them;
  - a run's report is given as the run ends, so what of it is superseded later is reported by `watchSuperseded`,
    one neuron at a time (DS-24.20).

### Phase 17 · Groups, purges and received writes

- **Spec:** `cluster.md` §8, §9 and §10; DS-18.12, DS-20.21, DS-20.22, DS-22.12.
- **Work:** group records written with a saving and with a deletion and its entries, published whole or superseded
  whole; purge records that reach every copy and refuse what comes after; the gate of gap 20 cited by its rules.
- **Milestones:** a saving whose owner is superseded on another copy; a tablet away for a long time that pulls a
  purge.
- **Notes**, choices made while building it, each within the rules:
  - a saving, a deletion or a restore with its entries, and a purge are groups: `store.bulk(…, { group: true })`
    writes them all or none, with one time, after their group record. Storage keeps no order within one request, so
    the record goes in a request of its own just before them (CL-8.2 was changed to say so);
  - the publisher holds the revisions a group names, not their neurons, until it stores them all; meanwhile its copy
    reads those neurons as published, or not at all when the group creates them. A record whose writes never come
    holds nothing back;
  - on the publisher's own copy its writes are settled before the write returns, so its groups are published at once;
    they are not noted as its own, since none can be superseded;
  - a purge is a group of the purge record and the deletions of the neuron, its entries and its logs. When it is
    superseded, the deletions end nothing that is current, so the neuron reads as published (CL-9.2);
  - a published purge ends every branch of the neuron, drops what was noted or kept of writes to it, and compacts
    the copy, which takes old content away; the copy keeps the neuron's id in a local list, and the gate refuses its
    revisions from then on (CL-10.2). A copy learns that a purge is published when the record comes back marked
    published (CL-9.1 was changed to say so): a pull applies the replication filter before it knows what the copy
    holds, so a record merely seen on the publisher may not be settled yet;
  - a group's write gives way to any live revision of its neuron the publisher stored before the group came, settled
    or not: under CL-6.2 that revision is published already. Judging only by the recorded published revision let a
    purge end a restore the publisher had stored but not yet settled;
  - DS-18.12's "another neuron relates to it" is not yet checked when a group is superseded: a created neuron that
    was written again keeps its branch, one only related to does not.

### Phase 18 · Nodes, joining and presence

- **Spec:** CL-1.1–1.5, CL-2.1–2.3, `cluster.md` §3 and §4, CL-11.1–11.3. (The rules added on 2026-12-01 for
  trusted nodes are phases 21 and 23.)
- **Work:** most of it is built (joining, channels, relays, notices, client mode, presence). Tests cite its rules,
  and fill what is missing: copying from the publisher on joining (CL-2.2), and the publisher first in client mode
  (CL-3.4).
- **Milestone:** `npm run rules -- --missing` reports nothing outside the deferred and review lists.
- **Decisions**, asked on 2026-12-01 and written into the specs:
  - a cluster run without the CLI (the app's development cluster, the core's test harness) has its orchestrator admit
    the Node.js nodes that join as trusted, by an option of `createDataset` and `openDataset`; browsers never (CL-1.6);
  - a main node without a copy is deferred (`cli.md`), and refused with `not_available` until then;
  - `GET /clusters/<id>/revoked` and `PUT /clusters/<id>/publisher` join the control API; revoking happens by itself
    when the publisher reports a forbidden write.
- **Notes**, choices made while building it, each within the rules:
  - the cluster document says when the cluster keeps meta neurons (`meta`), as the CLI's do: CL-1.9 and CP-2.3 apply
    there, and a core without a copy is served by trusted holders alone (CL-3.4). Clusters without the CLI behave as
    before;
  - a holder that serves a core without a copy refuses its writes unless that core's owner wrote them, as the
    publisher does (CL-6.8): the write is the holder's own, with the owner as its author (CL-3.4);
  - the orchestrator's relay tells a holder which node sent a CouchDB request, as its token says, so the publisher
    judges, reports and revokes it (CL-6.8, CL-6.9, CL-12.3) behind a relay as well;
  - `core.leave()` tells the orchestrator, records in the registry that the node left, its token ended, and closes the
    core; opened again it reaches no orchestrator (`core.left`), its copy all there. The CLI ends a node's tokens when it
    leaves, is removed or is revoked, and the main node deletes its `core:node` neuron;
  - a copy named publisher settles everything it holds, the writes it made before included (CL-12.5);
  - the orchestrator and the publisher are not removed by `DELETE /clusters/<id>/nodes/<node>`;
  - the control API keeps the status of the cluster protocol's refusals, such as a 404 for PouchDB's request of the
    server above a node's database, and logs only what it did not expect.
- **Notes**, choices made while building it, each within the rules:
  - the tests that already showed these rules cite them; two needed changes: an orchestrator without a copy now
    relays a joining node's copy, and the requests of a core without one, to the publisher first, and a core
    without a copy asks the publisher first itself (CL-2.2, CL-3.4); another holder serves when it is away;
  - a request a core makes for a specific node, such as a pull from the copy that sent a notice, goes to that node;
  - the heartbeat and lease of CL-11.1 are the defaults; a cluster MAY be started with shorter ones, as the tests do.

### Phase 19 · Identity and authorship

The design note `docs/design-cli-clustering.md` (2026-12-01) made these rules; phases 19 to 23 build them.

- **Spec:** `dataset.md` §27; CL-6.8, CL-6.9.
- **Work:**
  - `core:user`, `@created_by` and `@updated_by` set by the core on every write, `@written_by_roles` and
    `@log_updates` on definitions, `@triggered_by` in log entries;
  - the author a core acts for, and the refusal of a write its author may not make (`not_permitted`);
  - the publisher's check of each revision's author and of the node that sent it, ending forbidden branches first.
- **Milestones:** the §27 examples; a node that pushes a forbidden write is reported for revocation.
- **Notes**, choices made while building it, each within the rules:
  - every write of a core goes through one store, `dataset/authored.ts`, that stamps `@created_by` and `@updated_by`
    and refuses what its author may not write: the writer's, a run's, an event's and raw writes alike. With no
    author the keys are left out, which reads `null`;
  - `core.actAs(author)` sets who a core writes as; `system` only on a trusted node, which until phase 21 is the one
    node of a dataset that was never attached (CL-1.6 was changed to say so, browsers included);
  - roles are names on a user; a username is unique, checked through the index;
  - an update of a definition that logs updates writes its log list (when new), the neuron and the entry as one group;
    a run's own `@log` entries say who ran it;
  - a run whose final write is refused fails with that refusal, and writes nothing;
  - the publisher checks each revision it did not write itself, before anything else of its settling. A pushed
    revision's sender is noted before it is stored, since the copy's own changes may settle it first. A forbidden
    revision ends with a mark, so its writer keeps no superseded write; when it followed the published revision, the
    published content is written again on top of it, so the neuron does not vanish. The same now holds when a group
    is superseded whole;
  - the publisher keeps the forbidden writes it ended, and reports them to the orchestrator (`POST
    _minderal/forbidden`), which accepts reports from the publisher alone and keeps them; revoking is phase 23;
  - the sender of a revision is known for pushes; a revision the publisher pulls from another holder is checked for
    its author alone, until phase 23.

### Phase 20 · The CLI and its orchestrator

- **Spec:** CLI-1.1, CLI-1.3, CLI-2.1, CLI-2.2, CLI-2.5, CLI-3.1, CLI-3.2, CLI-4.1, CLI-7.2, CLI-7.3, CLI-8.1. (Clusters,
  node tokens, the node mode and the rest of the routes need the joining of phase 21, and moved there on 2026-12-01.)
- **Work:** a new package `cli/` with the `minderal` command; the orchestrator mode with its id, operator token,
  rules, LevelDB state and the first routes of its control API; a supervisor that runs node processes and restarts
  them with backoff.
- **Milestones:** an orchestrator started fresh and restarted, keeping its id and rules and never printing its token
  again; a process that crashes and is restarted with backoff.
- **Notes**, choices made while building it, each within the rules:
  - `cli/` is the `minderal` package: TypeScript run by `tsx` in development and compiled to `dist/` for the `bin`;
    its tests run the command itself as a child process;
  - the orchestrator's state is a PouchDB database on LevelDB under `<data>/orchestrator`, the adapter the core already
    uses on Node.js; only one process opens it, and the commands that change it say so when an orchestrator runs there;
  - the control API is the CLI's own HTTP server. When clusters come (phase 21), each is a core of its own, and the
    CLI passes `/<orchestrator id>/clusters/<id>/…` on to it, checking node tokens on the way;
  - an unknown orchestrator id answers as no orchestrator at all, and a route the operator calls answers 401 without
    a token and 403 with another one;
  - the supervisor counts each process's starts and waits, which its tests read; the orchestrator logs what it does,
    and prints its operator token and first invitation to the terminal alone.

### Phase 21 · acl@1, invitations and attaching

- **Spec:** `capabilities.md` §4; `cli.md` §5 and §6; CL-1.6, CL-1.7, CL-1.8, CL-2.4; CLI-1.2, CLI-2.3, CLI-2.4,
  CLI-3.3, CLI-4.2, CLI-4.3, CLI-7.1, CLI-8.2; `spawn@1` (CP-3.1).
- **Work:** the main node with `acl@1` (hashes, the cluster's key, sessions), the meta neurons written by `system`,
  the four invitations, logging in, and attaching a dataset made with `createDataset`.
- **Milestones:** Ana attaches her dataset, invites Luis, who links his phone; a trusted CLI node joins with a
  `?trust=` invitation, and a browser that opens one is refused.
- **Notes**, choices made while building it, each within the rules:
  - the core gained what a runtime hosting orchestrators needs, in `@minderal/core/server`: `admit` and `recordNode`
    (trusted, owner, main), `embed` (a dataset endpoint served by another HTTP server), `ask` (a capability of another
    node) and `asServerCore`. Every core gained `attachDataset`, `copyFrom(node)`, a `token` option to join with, and a
    `capabilities` option: `only` the platform's ones an operator enabled, and those the runtime `add`s (CP-1.2, CP-1.3);
  - a node's token is kept in the registry and carried by every request to the orchestrator: calls, the channel, and
    replication through it. The CLI checks it before the cluster's core sees the request, and a request that names a
    node (`x-minderal-node`, `?node=`) names the token's own. Joining takes an invitation; `_minderal/status` an
    invitation or a node token;
  - attaching sends the attaching core's own node too, and is answered with its node id, token and the cluster
    document, which replaces its own. The main node is spawned and joins first; once the attaching core is online as a
    member, the orchestrator asks the main node's `acl@1` to set up: it copies everything from that core, makes the key,
    `core:cluster` and the admin, and the orchestrator records the admin as that node's owner. `attachDataset` gives the
    member back then. The copy comes before any `core:node` neuron exists, so nothing written before attaching is
    judged by a node's owner (CL-6.8);
  - the main node keeps a `core:node` neuron for each node of the cluster document (name, runtime, owner, trusted). Their
    `capabilities` list waits for `core:capability` in phase 22;
  - `acl@1` keeps its hashes, sessions and key in a LevelDB of the node's own, beside its copy. Every request that
    changes something names its caller's session (`as`), and the node checks it itself, since a request may come from
    any node. A user invitation is the orchestrator's token, and the admin's call that makes it records its hash on the
    `acl@1` node with the roles it gives; the invited person's call uses it once. A failed login waits 400 ms in all;
  - local nodes (the main node, `spawn@1`, `POST /clusters/<id>/nodes`) keep a channel to the orchestrator rather than
    an endpoint of their own, run `minderal node` in a directory under `--data`, and stop when their orchestrator is
    gone, even killed;
  - a main node without a copy is refused with `not_available` for now: its writes as `system` need a trusted holder
    to make them (CL-3.4), which is phase 23. The publisher is still the first holder to join when no main node is
    named; only trusted holders from phase 23 on.

### Phase 22 · Capability contracts, targets and secrets

- **Spec:** `capabilities.md` §1, §2, §3 and §5; CL-1.9; DS-24.24–24.29.
- **Work:** contracts with typed errors and timeouts, `core:function-ask` with `@on`, `@used_by_roles`,
  `core:secret` and `core:secret-value`, `secrets@1` with encrypted values and approval.
- **Milestone:** the `capabilities.md` examples: a phone runs a step that fetches on the main node with a secret it
  never sees.
- **Decisions**, asked on 2026-12-01 and written into the specs:
  - a node's capabilities, when the main node first records them, are enabled; `database@1` for everyone, the others for
    `admin`, until an admin chooses (CL-1.9);
  - a step names the main node and a secret by fields of its neuron: `core:cluster` gains `main_node`, and the example
    of `capabilities.md` declares `cluster` and `api_key` fields;
  - the author a target checks is the calling node's owner, which the orchestrator knows by its token; only a trusted
    node names another (CP-2.3);
  - values reach an approved `secrets@1` node encrypted for its own X25519 key (CP-5.4).
- **Notes**, choices made while building it, each within the rules:
  - a run with asynchronous steps writes each part as it ends (DS-24.25); its report gives `parts`, the neurons each
    wrote, and `written` all of them, a failed run included (DS-24.26). A step with `@optional` gives back only what its
    own part wrote;
  - `core:function-ask` sends `@args` as the capability's wire arguments, which the target checks (CP-1.5), and reads
    the result as a value: its head, and its bytes as `body`, with `json` when they parse. A path reads its keys by
    index, `answer["json"]["items"]` (DS-16.17);
  - a failed ask is a refusal of the step: `unavailable` (a code added to DS-19.34), `timed_out`, `cancelled`,
    `not_permitted`, and `not_valid` for arguments that break the contract (CP-1.5) or an error of the contract, with
    the error's name;
  - the call carries the author the caller acts for; the orchestrator's relay adds the node that sent it, from its
    token. The target admits it before decoding anything: CL-1.9 and CP-2.3 apply in a cluster with trusted nodes,
    to every capability but those that check a session of their own (`acl@1`, `secrets@1`, `spawn@1`), `serve@1`,
    which runs locally, and `database@1`, whose writes the publisher judges (CL-6.8);
  - a secret's value travels as a marker that `core:secret-value` gives only inside `@args`; the target puts the
    value in, offering `secrets@1`, or refuses with `not_permitted`. Values at rest use a key file of the node;
  - a run that waits is a `_local` record of its copy; the core moves it to the interrupted runs when it starts again,
    and `interruptedRuns()` gives each once (DS-24.28);
  - an admin's choices for a node's capabilities are kept in the cluster document, beside its owner, and the main node
    writes them into its `core:capability` neurons; the orchestrator keeps which nodes hold the secrets.

### Phase 23 · Trusted nodes, revocation and availability

- **Spec:** `cluster.md` §12; CL-3.4, CL-6.1 and CL-11.4 as changed on 2026-12-01.
- **Work:** leaving, removing and revoking nodes and users; the publisher as the main node, or the first trusted CLI
  holder; client mode only through trusted holders, and with it a main node without a copy (CLI-6.1); what works with
  which nodes online.
- **Milestone:** `npm run rules -- --missing` reports nothing outside the deferred and review lists.

### Phase 24 · Reusable definitions and widgets

The app work of 2026-12-02 made these rules (`app.md`, and `dataset.md` §26 and §28); phases 24 to 29 build them.

- **Spec:** DS-23.52, DS-23.53, DS-25.26, DS-25.27, DS-26.1, DS-26.10 to DS-26.16, `dataset.md` §28.
- **Work:** the two definers renamed to the convention (code, tests, the dev seed, the grid cases); `core:chain`;
  core definitions as candidates of `core:def` queries; `@search` and the name it gives queries; the five new
  definers; `core:widget` and its three widgets, `add_task`, `core:widget-list`; the recommended template's home.
- **Milestone:** a new dataset opens on Home, and in Node and the browser a test adds a note, a task and a
  checklist with its tasks, and finds the dataset's own widget definition in the picker by typing part of its name.

### Phase 25 · The CLI for the app

- **Spec:** CLI-3.4, CLI-5.1 as changed on 2026-12-02, the new routes of CLI-3.3; CP-4.2 as changed.
- **Work:** `--app-url` and join links; dataset invitations by the operator; listing and ending invitations, with
  their ids and makers; `GET /clusters/<id>`; renewing sessions and logging out (`acl@1` `logout`); and in the core
  `listDatasets`.
- **Milestone:** every route the app needs answers in the CLI's tests.

### Phase 26 · The app's shell and kit

- **Spec:** `app.md` §1, §2, §3 and §11.
- **Work:** the app rebuilt around a router and the kit; the renderer moved onto the kit, drawing the new definers
  (stacks, menu layouts, searchable lists); the device datasets: create, open, forget; the inspector, kept from
  the current app, which drops its join form, actions and documents panels; `npm run dev` with a CLI orchestrator
  on `--app-url http://localhost:5173` next to Vite, and the old dev cluster as `npm run dev:cluster`.
- **Milestone:** in Chromium, a person creates a dataset, adds widgets on Home, reloads, and finds them; the
  inspector shows them.

### Phase 27 · Sessions, orchestrators and attaching

- **Spec:** `app.md` §4, §5 and §6.
- **Work:** logging in, renewing and logging out; orchestrator entries with the operator's screens; Attach, with
  the admin logged in after it.
- **Milestone:** in Chromium against a CLI orchestrator, the operator makes a dataset invitation, and Ana attaches
  the dataset she made and sees its cluster screens.

### Phase 28 · Joining and invitations

- **Spec:** `app.md` §7 and §8.
- **Work:** the join screen for each kind of invitation; the Invitations screen; join links and QR codes.
- **Milestone:** Ana invites Luis; in a second browser profile Luis opens the join link and ends on the dataset as
  a node of his; Ana ends an invitation and it no longer works.

### Phase 29 · Managing the cluster and its users

- **Spec:** `app.md` §9 and §10.
- **Work:** the Cluster screen (nodes, capabilities, secrets, the publisher, revoked nodes, rules) and the Users
  screen (roles, removal, passwords).
- **Milestone:** `npm run rules -- --missing` reports nothing for `app.md`, and Ana does every flow of §9 and §10
  in Chromium.

## Deferred, outside these phases

- **Formatted text** (UI-3.5–3.6, T7) waits until it is specified.
- **Binary content** (DS-4.5) waits for `storage@1`, and schedules for `scheduling@1`, both deferred in
  `capabilities.md`.
- Dataset references, and runtimes other than the browser and the CLI (UI-5.5).

## Rules checked by review, not by a test

These rules are about the documents, or are design statements that the rest of the specification makes concrete.
Code cannot follow or break them on its own, so the coverage script leaves them out.

- DS-0.1, DS-0.4, DS-0.5, DS-0.6, DS-0.8: how the documents are read and changed. DS-0.2, DS-0.3 and DS-0.7 are
  checked on the documents by `core/tests/spec/document.nodejs.test.ts`.
- DS-1.4, DS-6.3, DS-6.4, DS-6.6, DS-6.7: what a dataset holds and what a core UI decides. Their concrete forms are
  tested where they are rules: §13, §18, §23, DS-4.6 and `core-ui.md`.

## Risks

- **Unicode 16.0.** Node.js 22.16 reports Unicode 16.0. The categories used by DS-20.6, DS-20.28 and
  DS-21.7 must match in Chromium too: phase 2 pins them with a test in both runtimes.
- **Scale tests in the browser.** Lists of 100,000 items and sets of 300,000 neurons are slow in
  IndexedDB, so the browser runs smaller versions and Node.js runs the full ones.
- **The spec is still moving.** The redaction refactor is in review. The ledger records which spec
  commit each phase was built against, and a later change to a rule already implemented becomes a
  task in this ledger.
- **Phases 11 and 13 are the largest.** Each may take two steps.

## Gaps

Places where the spec is silent or contradicts itself, each with the user's decision.

1. **The two list parameters of `core:string`** (DS-21.6) have no `@max_items` in the spec, and
   `@remove_any_other_special_characters` holds one-character strings, which item types cannot
   express.

   *Decided:* both are inline lists of `core:string` with `@max_items` 1,000, and configuring a
   declaration checks that each kept character is one character.
2. **Whether `core:time` is one of the long texts of DS-21.12.**

   *Decided:* no. It keeps the defaults of `core:string`.
3. **The `@name` of core definitions.**

   *Decided:* core definitions hold no `@name`, `core:neuron` and `core:def` included. Each shows by
   its id (DS-16.11). The §20 examples of `dataset.md` were changed to match.
4. **`@max_items` and "no default"** (DS-14.4, DS-21.23). Under DS-8.16, an unset `@max_items` would
   read `core:number`'s `0`.

   *Decided:* keep the general rule. The code of inline lists and dictionaries marks `@max_items` as
   required.
5. **The §17 example of `core:string`** shows `@slice` reading only `@slice`, while DS-21.7 has it
   also trim the end when `@trim` is set.

   *Decided:* the rule wins (DS-0.4), and `@slice` reads `["@slice", "@trim"]`.
6. **The app neuron of a dataset created without a copy** (DS-1.12): a data-less orchestrator has
   nowhere to write it.

   *Decided:* the creator keeps the recommended template pending, in a local document, and writes it
   through the first node holding the data. The app neuron's id is derived, so a retry or a race
   still ends as one neuron.
7. **Where raw document access lives** once `core.dataset` writes only through the rules.

   *Decided:* a separate entry, `@minderal/core/testing`, exports `rawDocuments(core)` for tests and
   development tools. The main API has only the checked writes.
8. **The type of `@expression`** (DS-16.19). The spec says a `${` with no closing `}` is not a valid
   value, but names no type for it.

   *Decided:* a core primitive `core:string-template`, a multiline `core:string`
   whose parser `@template` checks that every `${` closes on a member path or an input path.

   ```json
   { "_id": "core:string-template", "@extends": "core:string", "@multiline": true, "@max": 100000,
     "@from": { "@self": [{ "@parser": "@template", "@reads": [] }] } }
   { "_id": "core:to-string-template", "@extends": "core:conversion",
     "@fields": { "@expression": "core:string-template" } }
   ```
   A definition whose `@to` holds `"@expression": "Hello ${first_name"` is refused with `not_valid`
   (DS-16.19) at `@to.core:string.@expression`, reason "${ has no closing }", at offset 6.
9. **What `@input` means in a primitive's own `@to`** (DS-17.23). Read as the primitive's own value,
   `${@input}` in Price's text asks Price for its text again, forever.

   *Decided:* the input of an input path is written `@`, not `@input`, in templates and in every other
   input path (`"@.core:ui-checkbox"`). In a primitive's own `@to`, `@` is the value as the definition
   below the entry's owner reads it. In Price's entry, that is `core:decimal`. `@` alone is not a
   name, so it clashes with no core name: `@created_at` stays a member path, and a step after `@`
   comes after a dot. `dataset.md` was changed to match (DS-14.5, DS-17.23, and the examples of §16,
   §17 and §23).

   ```json
   { "_id": "def:…price", "@extends": "core:decimal", "@name": "Price", "@decimals": 2,
     "@to": { "core:string": { "@extends": "core:to-string-template", "@expression": "$ ${@}" } } }
   { "_id": "def:…item", "@extends": "core:neuron", "@name": "Item", "@fields": { "amount": "def:…price" },
     "@to": { "core:string": { "@extends": "core:to-string-template", "@expression": "${amount}" } } }
   { "_id": "data:…lamp", "@extends": "def:…item", "amount": 12.5 }
   ```
   The lamp's text is `$ 12.5`: `${@}` gives `core:decimal`'s text, `12.5`. Past the last custom
   primitive, `@` is read as `core:primitive`.
10. **Code-given entries of `@to` in stored form.** DS-16.3 says they show as objects with `@reads`.
    The note under the §20 example of `core:neuron` says the stored form leaves them out.

    *Decided:* the rule wins (DS-0.4). The §20 example of `core:neuron` and its note were changed to
    match.

    ```json
    { "_id": "core:def", …, "@to": { "core:string": { "@reads": [] }, "core:def-name": { "@reads": [] } } }
    { "_id": "core:email", …, "@to": { "core:url": { "@reads": [] } } }
    { "_id": "core:timestamp", …, "@to": { "core:year": { "@reads": [] }, "core:month": { "@reads": [] },
      "core:day": { "@reads": [] }, "core:date": { "@reads": [] }, "core:time": { "@reads": [] } } }
    ```
    The other way, the note wins: these entries are missing from stored forms, and a reader of the
    stored form can't tell that `core:email` converts to `core:url`.

11. **Whether an element's `@text` is required** (DS-23.10, DS-23.13, DS-23.26). The text of an element
    is required, but `core:string` has `"@default": ""`, which DS-8.16 would give every `@text`. Reading
    only the declaration's own `@default` would instead make a button's `@severity` required.

    *Decided:* layer 4 is the `@default` of each attribute's declaration, or `null` when it is nullable,
    never the `@default` of its type. DS-23.26 gives `@severity` the default `neutral` on `core:ui-flag` and
    `core:ui-button`. `dataset.md` was changed to match (DS-23.13, DS-23.26).

    ```json
    { "core:ui-flag": { "@severity": "danger" } }
    { "core:ui-flag": { "@text": "Status" } }
    ```
    The first is left out and reported: its `@text` is required. The second is a flag "Status" with
    the severity `neutral`. Since gap 19, `core:string` has no default at all, so `@text` is required either way.
12. **Where a form gives a field's label** (DS-23.28). An element is its UI, attributes, children and
    thing, and neither `core:ui-input` nor `core:ui-row` declares a label.

    *Decided:* a child of a form holds `label`, the field's label (DS-16.20), beside its attributes,
    and the core UI shows it with the element. `dataset.md` DS-23.28 and `core-ui.md` UI-4.1 were changed
    to match.

    ```json
    { "_id": "def:…person", "@fields": { "first_name": "core:string",
        "birth": { "@extends": "core:date", "@label": "Born on" } } }
    ```
    Its form has the children `first_name`, labelled "First Name", and `birth`, labelled "Born on", each
    an element of `core:ui-text-input`.
13. *Superseded by the space (DS-23.40, `design-space-aware-ui.md`): screens are gone.* **Which width picks the screen layers of a child of `@children`** (DS-23.41). A child's width is the
    cells it takes, and its own screen layer can change how many it takes, so "the width of the grid"
    loops.

    *Decided:* the attributes that the holder reads, `@x_size`, `@y_size`, `@x`, `@y`, `@width`,
    `@height`, `@hidden` and `@order`, take the screen layers of the holder's width. Everything else in
    the child takes those of its own width, the cells it got. `dataset.md` DS-23.41 was changed to match.

    ```json
    { "@x_slots": 12, "@children": {
      "side": { "@x_size": 12,
        "@to": { "core:screen-tablet": { "@x_size": 3, "@x_slots": 2 } } } } }
    ```
    In a grid 50 rem wide, `side` takes 3 columns, since the holder is a tablet. At about 12 rem it is
    not a tablet, so its `@x_slots` stays 1.
14. *Superseded by the space (DS-23.40): a length the core cannot know is `null`, no limit.* **The width of a grid that the core cannot measure** (DS-23.42): a part asked for with no size, a
    column on an axis that grows with `@width` `null`, or a grid inside a row.

    *Decided:* it is the width of the nearest container the core knows: the cells of the grid that
    holds it, or the size the part was asked with. With no size at all, the width is 0, so only screens
    with a `@min_width` of 0 apply. `dataset.md` DS-23.42 was changed to match.

    ```json
    { "@x_slots": 0, "@children": { "card": { "@extends": "def:…64" } } }
    ```
    Asked for at 80 rem, `card` is as wide as what it holds, and takes the screen layers of 80 rem.


15. **The `position` example and DS-19.26** (§14). With `"@returns": ["@self", "core:null"]`, a stored `"Boss"` was
    said to read the default, but `core:null` gives the default only when `@use_default_on_null` is `true`.

    *Decided:* DS-19.26 stays. The example sets `@use_default_on_null`, and says that without it `"Boss"` stays
    invalid.

    ```json
    { "_id": "def:…position", "@extends": "core:string", "@options": ["engineer", "designer"],
      "@default": "engineer", "@use_default_on_null": true,
      "@from": { "core:string": { "@extends": "core:parse-values",
        "@values": [{ "@equals": "Eng", "@then": "engineer" }], "@returns": ["@self", "core:null"] } } }
    ```
16. **A renamed field and DS-17.24** (§17). Renaming `name` in `person` itself is a local write that makes its own
    conversion unusable, which DS-17.24 refuses.

    *Decided:* the example renames `name` in a definition `person` extends: `person` stays valid, a string is an
    integrity error, and the next local write to `person` is refused.

    ```json
    { "_id": "def:…base", "@fields": { "full_name": "core:string" } }
    { "_id": "def:…person", "@extends": "def:…base",
      "@from": { "core:string": { "@extends": "core:parse-into-field", "@field": "name" } } }
    ```

17. **A declaration that names a custom function** (§24 example). It was written as the bare id,
    `{ "mark": "def:…47" }`, while a step's function path is always called (DS-24.6, DS-24.8).

    *Decided:* the example calls it, and a declaration without the call is refused (DS-24.8). The stored form of
    `core:neuron` in §20 declares the core's functions the same way, `"@set": "core:function-set()"`, and the
    orphanator of §25 calls `found.orphan()` and `total_orphaned.@increment()`.

    ```json
    { "@functions": { "mark": "def:…47()" } }
    ```

18. **Ids in `@indexed_by`** (DS-20.26, §20 examples). They were written without a call, `"core:string"`, to mean the
    key of `@to`, while an id without a call reads the field it keys (DS-16.16).

    *Decided:* an indexed path is a member path like any other: `core:string()` indexes the text, and an id without a
    call the field it keys. DS-20.26 and the §20 examples were changed to match.

    ```json
    { "_id": "def:…person", "@indexed_by": ["core:string()", "last_name", "tags", "mother"] }
    ```

19. **A text parameter with no default** (§26 table). `heading` is declared `core:string`, said to be required, while
    `core:string`'s `""` made it optional under DS-8.16.

    *Decided:* text, numbers and decimals have no default of their own: an optional one says so with `@nullable` or
    its own `@default`. The §26 example then holds as written. Booleans keep `false`, and `core:color` keeps
    `#808080`, which themes need. `dataset.md` DS-21.1 and the §8, §12 and §17 examples were changed to match. Core parameters that lost
    a default were already required by their rules (ids, `@field`, `@expression`, element `@text`, `@max_items`),
    except `@message` of `@check` and `@log`, which is now required too. A dataset written before may hold data
    neurons that leave such a field unset: they read as invalid (DS-8.18) until it is set.

20. **A received neuron with a forbidden key** (DS-13.6, T3). Storage (PouchDB) copies a document key by key
    before it stores it, so `__proto__` becomes the prototype of that copy and is dropped: the neuron is stored
    without it, under the revision id of the sender. `Object.prototype` never changes, but the copy then holds other
    content than the sender under the same revision (DS-3.3), and the neuron cannot be judged invalid.

    *Decided:* a core refuses such a neuron where it enters, before storage copies it, and records it as refused:
    replication pulls through a filter, and a push to a core's CouchDB API is answered `forbidden` for that document.
    `core.refusedReceived()` gives the record, a local document that never replicates. `dataset.md` DS-13.6 and T3
    were changed to match.

    ```json
    { "_id": "data:2b8f…", "@extends": "def:9a1e0c44-…", "first_name": "David", "tags": { "__proto__": { "x": 1 } } }
    ```
    Pulled from a peer, it is stored as `{ …, "tags": {} }`.

21. **A value stored under a name the shape no longer declares** (DS-12.4, DS-8.12). After a rename the old value
    stays, and the neuron is invalid "until an author updates" it, but an update merges values, and `null` for an
    undeclared key is refused as unknown (DS-19.4). The only ways back are declaring the name in the neuron's own
    `@fields`, or deleting it.

    *Decided:* in an update, `null` for a key the neuron holds and its shape does not declare removes it. `null` for a
    declared field is a value, and for a name the neuron does not hold is unknown. `dataset.md` DS-12.4 was changed
    to match.

    ```json
    { "full_name": "Ana", "name": null }
    ```
    Removes `name` from Ana, now valid with `full_name`.

## Ledger

| phase | status | steps | spec commit |
| --- | --- | --- | --- |
| 1 Neuron format and library skeleton | done | 7 | dee115c |
| 2 Primitives and pipelines | done | 8 | dee115c |
| 3 Definitions, defaults, states | done | 9 | 1235518 |
| 4 Writing | done | 10 | e6fc8a1 |
| 5 Representations, paths, relations | done | 11 | 2fe87b5 |
| 6 Parents, positions, lists | done | 12 | 8a3e547 |
| 7 Elements and the first renderer | done | 13 | e5e2bb8 |
| 8 Grids, sizes, the space-aware UI | done | 14 | 2c4d8b1 |
| 9 Themes | done | 15 | fb87897 |
| 10 Instances, editing, saving | done | 16 | 56eb8c4 |
| 11 Conversions, drafts, changing types | done | 17 | de83763 |
| 12 Functions and events | done | 18 | ac36f3c |
| 13 Indexes and queries | done | 19 | 6e12ffc |
| 14 Definers | done | 20 | a174166 |
| 15 Safety and conformance | done | 22 | 0b651ef |
| Trees, after phase 15 | done | 23 | d825f04 |
| 16 Revisions, publishing, superseded writes | done | 24 | 866ea37 |
| 17 Groups, purges, received writes | done | 25 | 2459813 |
| 18 Nodes, joining, presence | done | 26 | 696135c |
| 19 Identity and authorship | done | 27 | ce8bd3e |
| 20 The CLI and its orchestrator | done | 28 | 16110b1 |
| 21 acl@1, invitations and attaching | done | 29 | 52d748a |
| 22 Capability contracts, targets and secrets | done | 30 | 17a7678 |
| 23 Trusted nodes, revocation and availability | done | 31 | 2ffd82a |
| 24 Reusable definitions and widgets | | | |
| 25 The CLI for the app | | | |
| 26 The app's shell and kit | | | |
| 27 Sessions, orchestrators and attaching | | | |
| 28 Joining and invitations | | | |
| 29 Managing the cluster and its users | | | |
