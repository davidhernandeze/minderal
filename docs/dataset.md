# Dataset specification

The rules a Minderal dataset follows. This document is the specification: an implementation
that satisfies every rule here is correct, and two implementations written from it behave the
same. The other documents under `docs/` and how they relate are listed in `README.md`.

## §0 How this document works

### Reading it

- **DS-0.1** The words MUST, MUST NOT, SHOULD, SHOULD NOT and MAY are used as defined in
  RFC 2119. A sentence without one of them is explanation, not a rule.
- **DS-0.2** Every rule has an id `DS-<section>.<number>`. Code, tests and other documents
  cite rules by id.
- **DS-0.3** A section has, in this order: its rules; **Examples** (valid and invalid cases,
  each with its expected outcome); **Rationale** (why, never normative); **Deferred** (questions
  that belong to a later section, naming it); **Open questions** (questions this section must
  still answer).
- **DS-0.4** Examples illustrate rules and never add to them. Where an example and a rule
  disagree, the rule wins and the example is a defect. Examples shorten ids and leave out
  `@created_at` (DS-20.2).

### Changing it

- **DS-0.5** The document evolves under its own rules. Any rule MAY be added, changed or removed
  at any time.
- **DS-0.6** Every change MUST be checked against every existing rule for coherence. A change
  that contradicts another rule MUST change that rule in the same edit.
- **DS-0.7** A rule id is never reused, and the id of a removed rule stays unused.
- **DS-0.8** A section is **verified** when its Open questions list is empty and both authors
  have agreed to its text. Deferred items do not block verification.

## Terms

Each term is defined normatively in the section named beside it. Terms not yet specified are
marked *pending*.

| term | meaning | section |
| --- | --- | --- |
| dataset | the complete set of neurons describing one app | §1 |
| app | what a dataset describes; it starts at the app neuron | §1 |
| widget | a neuron that groups data, functions that work on it and a UI; a word, not a definition | §1 |
| core UI | the engine that shows a dataset and handles user interaction on one runtime | §1, `core-ui.md` |
| runtime | the environment a core UI runs in: browser, CLI, Kotlin, Swift | §1 |
| author | an end user or an AI agent that changes a dataset | §1 |
| recommended template | the starting content the core library uses to create a new app neuron | §1 |
| singleton definition | a definition with at most one implementation in a dataset, declared with `@unique`, which cannot be extended, duplicated or deleted | §2, §20 |
| copy | one core's stored replica of a whole dataset | §3 |
| published | said of a write once its place among the writes to its neuron is settled for every copy, such as one received on reconnecting | §3 |
| superseded | said of a write made on one copy that a published one came before | §3 |
| adapting | carrying an instance's unsaved edits onto the current revision of its neuron | §18 |
| revision | one stored version of a neuron; a copy has one current revision of each | §3, §18, `cluster.md` |
| neuron state | valid, invalid or unresolved, as judged by the copy reading the neuron | §3 |
| index | what a copy keeps to find neurons by the values they emit; not part of any neuron | §20 |
| index entry | the search form of one value a neuron emits for one path of `@indexed_by` | §20 |
| search form | a value reduced for finding: what an index stores and what a lookup compares | §20 |
| deleted neuron | a neuron that holds `@deleted_at`: still stored, and missing for every rule until it is restored | §20 |
| purging | removing the content of a deleted neuron for good | §20 |
| name | a definition's `@name`: the text people see for it. Members have names of another kind (§12) | §20 |
| neuron | the unit a dataset is made of: one id, one stored document | §4 |
| system record | data a core stores next to the neurons for its own operation; not a neuron | §4 |
| UI state | a core UI's own state on one device (selection, scroll, drafts); not part of the dataset | §4 |
| stored form | a neuron as a JSON document; every dataset neuron has this form | §5 |
| code form | a neuron as an object in the core library; every core definition has this form | §5 |
| core-reserved key | a key starting with `@`, defined only by the core | §5 |
| theme variable | a named value of a core UI standard, such as a color, that neurons reference instead of setting a style | §6, `core-ui.md` §2 |
| theme | what gives a value to each theme variable: light and dark, which ship with the core library, or a data neuron | §7, `core-ui.md` §2 |
| definition | a neuron that shapes, validates and gives defaults to the neurons that implement it; id `core:…` or `def:…` | §8 |
| data neuron | a neuron holding the app's data; id `data:…`; never extended | §8 |
| implement | X implements D when D is in X's extends chain; directly when X's `@extends` is D | §8 |
| shape | the fields a data neuron may hold: those declared in its chain plus its own `@fields` | §8 |
| self-evolved neuron | a data neuron that extends `core:neuron` alone and takes its structure from its own `@fields` | §8 |
| core definition | a definition shipped in the core library code, id `core:…` | §8, §10 |
| base neuron | `core:neuron`, the core definition every chain ends at; it extends itself | §10 |
| resolved definition | what a core derives from a definition and its chain: shape, representations, functions, parsers | §9 |
| member | a field (a relation included) or a function, named in one namespace | §9, §12 |
| relation | a field whose type is not inline: a named link from a neuron to one data neuron | §12, §15 |
| dangling relation | a relation whose target is missing from the copy or no longer fits its declaration | §12 |
| dataset value | any value read from a dataset neuron, whether it came from an author, a copy or a peer | §13 |
| instruction | a dataset value a core definition reads as instructions in its own syntax, such as a template or a query | §6, §13 |
| field | a named value a data neuron stores at its root: inline data or, in a relation, one `data:` id | §8, §14 |
| primitive | a definition implementing `core:primitive`: an inline, size-bounded value type | §14 |
| inline definition | a definition no data neuron implements, used inside other neurons: primitives, conversion kinds, neuron parser kinds | §8 |
| required field | a field a data neuron must hold, since nothing gives it a default | §14 |
| parameter | a field of an inline definition, set where that definition is used, such as `@max` | §8, §14 |
| parser pipeline | the `@self` parsers a primitive runs on a value in its own form: when parsing to produce it, on a read to check it | §14, §17, §19 |
| parsing | turning an input into a definition's own form, or refusing it; never writes | §19 |
| own form | what a definition's `@self` takes: a primitive's JSON form, or an object of a neuron's fields | §19 |
| conversion | a `@from` entry keyed by a definition id: how to read an input of that definition; in `@to`, how to give one | §16, §17 |
| returned definition | a definition named in a conversion's `@returns`: what its result may become, to re-enter through the key of that definition | §17, §19 |
| outdated value | a stored value valid for an earlier type of its field, read through a conversion | §14 |
| draft | the result of parsing an input into a definition that is not inline: a neuron's content, with no id or revision | §19 |
| theoretical neuron | a draft shown and edited as an instance, not in the dataset until it is saved | §18 |
| theoretical content | what an instance holds beyond what is stored: parsed values, edits, theoretical neurons | §18 |
| saving | writing an instance's theoretical content as a whole | §18 |
| integrity error | a refusal caused by a definition that cannot do what it declares, not by the input | §19 |
| neuron instance | the in-memory result of reading a neuron through its definitions | §18 |
| value instance | the in-memory result of reading one field of a neuron instance | §18 |
| neuron parser | an entry in a definition's `@self` that configures a core parser working on several fields of one neuron | §17 |
| parser | code in a core definition that converts, changes or refuses a value, configured by parameters | §17 |
| target condition | a setting a relation's declaration requires its target to hold, such as `@items_extend` on a list | §15 |
| representation | what a neuron or a value gives under a key of `@to`: computed on read, never stored | §16 |
| text | the representation under `core:string`, the default one: what is shown when no key is named | §16 |
| converting | what a core does to give the representation under a definition's id | §16 |
| conversion kind | a core definition that configures a conversion, in `@from` or in `@to`, such as `core:to-string-template` | §17 |
| member path | names and ids joined by `.` that walk from a neuron through relations to a value or a representation | §16 |
| input path | a path into the input of a conversion | §17 |
| label | the text a core UI shows for a member: its `@label`, or one derived from its name | §16 |
| collection | a data neuron whose items are neurons of their own: a list | §14, §22 |
| parent, child | the neuron that `@parent` names, and each neuron whose `@parent` names it | §20 |
| position | the text that places a neuron among the children of its parent | §20 |
| list | a data neuron that implements `core:list`; its items are its children, or neurons its entries name | §22 |
| list entry | a neuron that puts a neuron with a life of its own in a list; implements `core:list-entry` | §22 |
| item | a data neuron that is in a list | §22 |
| log entry | a neuron that records one event of another neuron; implements `core:neuron-log` | §22 |
| UI definition | an inline definition that implements `core:ui`: a kind of UI, such as `core:ui-grid-row` | §23 |
| custom UI | a `def:` UI definition: a UI definition with some attributes and children set | §23 |
| attribute | a parameter of a UI definition, such as `@text` | §23 |
| element | what converting to a UI definition gives: a UI with its attributes, its children and the thing it shows | §23 |
| thing | the neuron, draft or value that an element shows | §23 |
| child (of an element) | an element inside an element, keyed by its UI definition or by a name | §23 |
| layer | one of the places an element takes its attributes and children from | §23 |
| context | a UI definition that elements ask a thing for, so that it can say how it is shown there | §23 |
| grid | an element of `core:ui-grid`: it lays out other grids in cells, or shows one element, its content | §23 |
| cell | one column of one line of a grid | §23 |
| fixed child | a grid laid over another, which stays in place when it scrolls | §23 |
| space | the width and the height, in rem, that an element is worked out for | §23 |
| area threshold | a definition that bounds the spaces a UI is for, chosen by best fit | §23 |
| read, compute | what a path segment does without a call, and with one: `x`, `x()` | §16 |
| function definition | an inline definition that implements `core:function` | §24 |
| custom function | a `def:` function definition: steps that authors put together | §24 |
| input | a field that authors declare on a function: what it is given | §24 |
| step | a call to a function, inside a function or an event | §24 |
| asynchronous | said of a function that may take time, and writes in parts | §24 |
| query | a value of `core:query-list` or `core:query-table`: a source, conditions, an order and a page | §25 |
| list query, table query | a `core:query-list`, read from a list in memory, and a `core:query-table`, read from a definition through its index | §25 |
| candidate | what a query looks at: an item of its list, a neuron of its definition, or a row | §25 |
| composed definition | a custom definition whose rows combine neurons of several definitions through relations, indexed as one | §25 |
| row (of a composed definition) | one combination of its parts; read like a neuron, never stored | §25 |
| run, report | one execution of a function, and what it says of it | §24 |
| definer | an inline definition whose parameters give a value of another inline definition, such as a grid | §26 |
| copy (of a definer) | storing what a definer gives in place of the definer, on the write that sets it | §26 |
| frame | the `core:ui` of `core:app`: what surrounds the content of an app | §23 |

## §1 Purpose and scope

- **DS-1.1** A dataset is the complete set of neurons that describes one app: its data, its UI,
  and how its data interacts.
- **DS-1.2** One dataset describes exactly one app. One app is described by exactly one dataset.
- **DS-1.3** A **widget** is a neuron that groups data, functions that work on it, and a UI. Any neuron MAY
  do that: a widget is not a kind of definition, and neither is a subapp. A UI MAY show other neurons,
  widgets included (§23).
- **DS-1.4** Every widget MUST be fully described by neurons of the dataset. Behavior that a
  widget needs and neurons cannot express belongs in a core definition, never in code specific to
  one dataset or one widget.
- **DS-1.5** Every neuron of a dataset is readable and writable by every widget of that dataset.
  No widget owns a neuron or hides it from another widget. Which *authors* may write a neuron is DS-27.5.
- **DS-1.6** Authors are end users and AI agents. Every change an author can make to an app
  (creating, changing or removing a widget, its data or its behavior) MUST be expressible as
  creating, updating or deleting neurons. No author action requires changing code.
- **DS-1.7** A core UI given a dataset MUST be able to show every neuron in it: any neuron shows as its form
  (DS-23.28), whatever else says how it looks. Two datasets rendered by the same core UI produce two different apps.
- **DS-1.8** The data and the functions of a neuron work without a UI, and other neurons MAY use them.
- **DS-1.9** A neuron MAY exist without the app neuron leading to it. It still belongs to the dataset and
  shares its data (DS-1.5).

### The app neuron

- **DS-1.10** `core:app` is a singleton definition (§2). Its singleton neuron is the **app
  neuron**, which holds the initial state of the app. Unlike other singletons (DS-2.2), a dataset
  MUST always contain the app neuron.
- **DS-1.11** `core:app` extends `core:neuron`. The app neuron is where the app starts: a core UI opening the
  dataset shows the `core:ui` of the app neuron first (DS-23.31).
- **DS-1.12** The app neuron MUST be created when the dataset is created, and at no other time. A
  core that finds no app neuron in its copy of a dataset MUST NOT create one: its copy may be
  incomplete.
- **DS-1.13** The app neuron is created from the **recommended template**: content shipped with
  the core library, which changes freely between library versions. The template is applied
  once, at creation. Later changes to the template MUST NOT change existing datasets. The frame
  (DS-23.33) is not part of it.
- **DS-1.14** The neurons the recommended template produces MUST satisfy every rule of this
  document.

### Examples

Deferred until neuron shape is specified: the app neuron as JSON, valid and invalid.

### Rationale

- **DS-1.5** Sharing all data is the point of the model: the same person neuron shows up in a
  contacts widget and in a family-tree widget without copying or syncing between them.
- **DS-1.6** AI agents are authors on equal terms with users. Keeping every change inside neuron
  writes means an agent needs to learn the dataset rules, not the codebase.
- **DS-1.12** In a replicated dataset a core can hold a copy that has not been filled yet. If it
  created an app neuron whenever it found none, two app neurons would appear once copies
  converge.
- **DS-1.13** The template is a product decision that will keep changing. Applying it only at
  creation keeps existing apps stable.
- **DS-1.3** Every neuron can have fields, functions and a UI, so a definition for widgets would declare
  nothing. An author who wants one to extend can write it.
- **DS-1.8, DS-1.9** A neuron can be pure structure or process, such as a counter or an import routine,
  that others use and that nobody shows.

### Deferred

- Referencing other datasets from a dataset. Planned, not yet specified; until then DS-1.2 holds
  without exception.
- Where the recommended template lives and whether it gets its own document under `docs/`.

## §2 Singletons

A singleton definition has at most one implementation in a dataset, its singleton neuron. That
neuron can be updated, but it can never be extended, duplicated or deleted. Singletons hold data
that exists once per dataset: the app's state, settings, counters that span widgets.

- **DS-2.1** Any definition, core or custom, MAY be a singleton definition. It declares it
  with `@unique` (DS-20.8).
- **DS-2.2** For each singleton definition, at most one neuron in the dataset MAY extend it
  directly: its **singleton neuron**. `core:app` is the exception: its singleton neuron MUST
  exist (DS-1.10).
- **DS-2.3** No other neuron in the dataset MAY have a singleton definition anywhere in its
  extends chain. In particular:
  - no second neuron MAY extend the singleton definition (no duplicate);
  - no neuron MAY extend the singleton neuron (no extension; DS-8.5 already rules this out for
    every data neuron);
  - no definition MAY extend the singleton definition (no indirect duplicate through a
    sub-definition).
- **DS-2.4** A singleton neuron MUST NOT be deleted.
- **DS-2.5** A singleton neuron MAY be updated like any other neuron.
- **DS-2.6** A core MUST refuse a local write that would break DS-2.2 to DS-2.4, DS-2.10 or
  DS-2.11, and leave the dataset unchanged.
- **DS-2.7** The id of a singleton neuron is a `data:` id (DS-8.2), and MUST be derived
  deterministically from the id of its singleton definition, as DS-11.4 specifies.

### Creation on use

- **DS-2.8** Apart from the app neuron (DS-1.12), a singleton neuron is created on use, from its
  definition.
- **DS-2.9** While a singleton neuron does not exist, reading it MUST return a neuron built from
  its definition's defaults, with the id DS-2.7 gives, and MUST NOT write anything. The
  singleton neuron is created by the first write to it.

### Changing a definition's singleton status

- **DS-2.10** A definition MAY become a singleton definition only while at most one neuron
  extends it directly, no definition extends it, and no other neuron, deleted or not, has the id
  DS-11.4 derives from it.
- **DS-2.11** A singleton neuron created before its definition became a singleton keeps its id.
  DS-2.7 applies only to singleton neurons created while the definition is a singleton.
- **DS-2.12** A singleton definition MAY stop being a singleton at any time. Its singleton neuron
  becomes an ordinary neuron and keeps its id.

### Examples

| case | result |
| --- | --- |
| a second neuron that extends `core:app` | refused (DS-2.2) |
| a neuron that extends the app neuron | refused (DS-2.3, DS-8.5) |
| a definition that extends `core:app` | refused (DS-2.3) |
| deleting the app neuron | refused (DS-2.4) |
| updating the app neuron | accepted (DS-2.5) |
| reading a custom singleton never written | a neuron built from its defaults, at the derived id; nothing is stored (DS-2.9) |
| the first update to it | the singleton neuron is created at the derived id (DS-2.9, DS-2.7) |
| `"@unique": true` on a definition that two neurons extend | refused (DS-2.10) |

### Rationale

- **DS-2.1** Custom singletons let authors extend dataset-wide data, such as settings their own
  widgets share, without a core change.
- **DS-2.3** Forbidding a singleton definition anywhere in a chain, not only as the direct
  parent, closes every route to a second implementation: a duplicate, an extension, or a
  sub-definition whose implementations would also count.
- **DS-2.7** Two cores can each create a singleton neuron while disconnected. With the same id,
  the two writes meet as two revisions of one document, and replication keeps one. With
  different ids they would be two neurons, which no core could tell apart as a mistake.
- **DS-2.9** Reading never writes, so a core whose copy is still filling in cannot store a
  defaults-only neuron that later competes with the real one during replication. A collision
  can only come from two authors writing at once, which is an ordinary conflict on one
  document. The app neuron follows DS-1.12 instead, because it must exist from the start.
- **DS-2.10, DS-2.11** A definition with one existing implementation can become a singleton
  without moving data. That implementation's id was not derived (DS-2.7), so cores find it as
  the one direct implementation, not by id. The derived id must be free, or the first write to the
  singleton (DS-2.9) would land on another neuron.
- **DS-2.12** Dropping the constraint cannot break any other rule, so it needs no condition.

### Deferred

- What a core does when replication brings in a neuron that breaks DS-2.2 to DS-2.4, written by
  a core that did not enforce them or concurrently with a status change. Not yet specified.

## §3 Distribution and enforcement

A dataset has copies on many devices. Each core keeps its own writes correct, and expects data
from other copies to be out of step with its definitions now and then. How copies find each
other and exchange writes is specified in `cluster.md`. This section specifies what every copy
must guarantee.

### Copies

- **DS-3.1** A dataset MAY have any number of copies. A core either holds a full copy of the
  dataset or holds none, in which case it reads and writes through a core that holds one. A
  core MUST NOT hold part of a dataset.
- **DS-3.2** A core holding a copy MUST work offline: it reads and writes every neuron of its
  copy without a network connection, and sends its writes to other copies once it can.
- **DS-3.3** Copies that have received the same writes MUST hold the same neurons, with the same
  winning revision of each.
- **DS-3.4** A write is **published** once its place among the writes to its neuron is settled for every
  copy. What a copy receives on reconnecting is already published; what it wrote offline is not.
  How a write is published → `cluster.md` CL-6.2.
- **DS-3.5** The first published write wins. When a copy holds an unpublished write to a neuron and
  receives a published one that did not know of it, the received revision becomes the current one
  and the copy's own write is **superseded**: it is never published. A core MUST report a superseded
  write and MUST keep it with its content as a system record (DS-4.3), outside the neurons, for a
  later merge. The merge itself → `cluster.md`.
- **DS-3.6** When two writes to a neuron that did not know of each other meet, and neither is published, the
  oldest wins: the one whose core recorded the earlier time when it wrote it, and, at the same time, the smaller
  revision id compared by code point. Every copy that holds both reads it as current, and it is published before
  the other, which is then superseded, unless another write was published first (`cluster.md` CL-6.4, CL-6.6).
- **DS-3.7** A dataset is self-describing: a core interprets every neuron using only the
  neurons of its copy and the core definitions of its library.
- **DS-3.8** A core MUST enforce every rule of this document on its own writes, and refuse a
  write that breaks one, leaving its copy unchanged.

### Neuron states

- **DS-3.9** A neuron read by a core is in exactly one **state**, judged against the definitions
  in that core's copy at the time it is read:
  - **valid**: it follows every definition in its extends chain;
  - **invalid**: every definition in its chain is present, and it breaks at least one of them
    or one of them is itself invalid (DS-9.8);
  - **unresolved**: at least one definition in its chain is missing from the copy, either a core
    definition the core's library does not have or a custom definition not in the copy; or the
    neuron holds a core-reserved key (DS-5.8) that the core's library does not define; or its id
    has a form the core's library does not define (DS-8.4); or a value cannot be judged because
    a definition it needs is missing (DS-14.24, DS-14.25).
- **DS-3.10** Invalid and unresolved neurons are expected in normal operation. A core MUST keep
  them, replicate them, and return them when read.
- **DS-3.11** A core MUST NOT change a neuron on its own to make it valid. Only an author's write
  changes a neuron. What a function writes is a write of the author who ran or scheduled it (DS-24.14).
- **DS-3.12** A core MUST refuse an update to an invalid neuron unless the neuron is valid after
  the update.
- **DS-3.13** An invalid neuron MAY be deleted, subject to DS-2.4. Deleting, restoring and purging
  are not updates (DS-20.17).
- **DS-3.14** A core MUST refuse any update to or deletion of an unresolved neuron.
- **DS-3.15** Reading an unresolved neuron returns its stored content unchanged, with its state
  and the ids of the missing definitions.
- **DS-3.16** A core UI rendering an unresolved neuron MUST show a generic element in place of
  its UI. When a missing definition is a core definition, the element MUST recommend updating
  the core library. When it is a deleted definition, the element MUST say so and
  offer to restore it (DS-20.20). Otherwise it MUST say the definition is missing from the dataset.

### Examples

Deferred until neuron shape is specified. Cases to cover: a neuron replicated in after its
definition gained a required field (invalid; readable; an update that leaves the field empty is
refused; an update that fills it is accepted); a neuron extending a core definition this library
does not have (unresolved; readable with the missing id; update and deletion refused; core UI
recommends a library update); the same neuron read on two copies holding different revisions of
its definition (valid on one, invalid on the other).

### Rationale

- **DS-3.2** Offline work is a requirement, not an optimization: a dataset with a copy on a
  device is fully usable on that device with no network.
- **DS-3.5** The dataset moves on while a copy is offline, and what moved first is what everybody else
  already sees. One copy adapting is better than all of them changing under their readers. Nothing
  is lost: what gave way is kept for a merge.
- **DS-3.9, DS-3.10** Definitions are neurons and replicate like any other, so a copy often holds
  neurons written against a newer or older revision of their definition. Treating that as an
  error would make normal sync look like corruption.
- **DS-3.11** If every copy repaired the same invalid neuron on its own, each would write a new
  revision of it and the copies would conflict. Leaving repairs to authors means one write.
- **DS-3.12** An author can always fix an invalid neuron, and can never make it worse.
- **DS-3.14** Without the definition a core cannot judge a write. It cannot tell whether the
  result is valid, and cannot tell whether the neuron is a singleton (DS-2.4), so it cannot know
  whether deletion is allowed.

### Deferred

- How copies exchange and publish writes, what happens when a device's clock is wrong, how superseded
  writes are kept and merged, and client mode: specified in `cluster.md`.

## §4 Neurons

Neurons are the information of a dataset. Everything an author or a widget reads or writes is a
neuron; anything else stored with the dataset belongs to the core.

- **DS-4.1** Every piece of information in a dataset that authors or widgets can read or write is
  a neuron.
- **DS-4.2** A neuron has an id unique in its dataset, and is stored as exactly one document. A
  document holds exactly one neuron.
- **DS-4.3** A core MAY store system records next to the neurons, for its own operation. System
  records are not neurons: no widget can read or write them, and DS-1.5 does not apply to them.
  They are specified in `cluster.md`, which says which of them replicate (CL-1.5).
- **DS-4.4** A structure nested inside a neuron is a value of one of that neuron's fields, never
  a neuron.
- **DS-4.5** Binary content MUST be reached through a neuron. Where it is stored is specified in
  `capabilities.md`.
- **DS-4.6** UI state is not part of the dataset. It is not a neuron and MUST NOT replicate. A
  core UI MAY keep it in storage local to its runtime, kept separate for each dataset. A definition MAY make part of
  it a neuron's own: a local value (§29).

### Examples

Case to cover: a definition holding the UI of its neurons in `@to` (a value, in one document).

### Rationale

- **DS-4.2** One neuron per document makes a neuron the unit of replication and of conflict:
  two authors editing two neurons never conflict.
- **DS-4.3** Which devices hold a dataset and how far each has synced are facts about the copies,
  not about the app, and an author has no reason to edit them.
- **DS-4.5** Files can be far larger than any document, and not every device can store them. A
  neuron keeps the reference, and nodes able to hold files keep the content.
- **DS-4.6** A selected tab or a scroll position is about one person on one device. Replicating
  it would cost a write and a sync on every device for every click.

### Deferred

- How UI state is handled beyond local storage. Planned, not yet specified.

## §5 Neuron format

A neuron is either a JSON document or an object in the core library, and both follow the same
rules. This section fixes the format beneath every neuron: what JSON is allowed, how large a
neuron can be, and which keys belong to whom.

### Two forms

- **DS-5.1** A neuron has one of two forms. The **stored form** is a JSON document (RFC 8259).
  The **code form** is an object in the core library. Dataset neurons exist only in stored form.
  Core definitions exist only in code form.
- **DS-5.2** Every rule of this document applies to both forms, except where a rule says
  otherwise.
- **DS-5.3** A core MUST be able to return the data of a code-form neuron, everything except its
  code, in stored form. Authors read core definitions this way.

### JSON

- **DS-5.4** A stored neuron is a JSON object. Within each object keys are unique, and their order
  carries no meaning. Strings are well-formed Unicode. Integers lie within ±(2⁵³−1).
- **DS-5.5** The keys `__proto__`, `constructor` and `prototype` MUST NOT appear at any depth.
- **DS-5.6** A stored neuron, serialized as UTF-8, MUST NOT exceed 5,000,000 bytes.

### Keys

- **DS-5.7** A key at the root of a stored neuron belongs to one of three owners, told apart by
  its first character:
  - `_`: the storage. `_id` holds the neuron's id (DS-4.2). Every other `_` key is storage
    metadata, managed by the storage and not part of the neuron's data.
  - `@`: the core. These are core-reserved keys.
  - anything else: authors. These are field names (DS-8.12), written as DS-12.1 specifies.
- **DS-5.8** Every key starting with `@`, at any depth, is a **core-reserved key**: only core
  definitions define one. Authors MUST NOT define a key starting with `@`.

### Examples

```json
{ "_id": "…", "@extends": "core:neuron", "first_name": "Ada" }
```
Valid format: storage id, a core-reserved key, an author key. (Ids and required keys are
specified later.)

```json
{ "_id": "…", "_extends": "core:neuron" }
```
Invalid: `_extends` is not a storage key. Storage refuses the document.

```json
{ "_id": "…", "@extends": "core:neuron", "settings": { "__proto__": { "admin": true } } }
```
Invalid: `__proto__` at depth 2 (DS-5.5).

```json
{ "_id": "…", "@extends": "core:neuron", "count": 9007199254740993 }
```
Invalid: integer outside ±(2⁵³−1) (DS-5.4).

### Rationale

- **DS-5.3** An AI agent choosing what to extend needs to read `core:string` the same way it
  reads a custom definition.
- **DS-5.4** JavaScript, Kotlin and Swift all read integers in ±(2⁵³−1) as the same value. Beyond
  that range JavaScript silently rounds.
- **DS-5.5** Code that merges JSON into JavaScript objects can be made to change every object in
  the program through these keys. Forbidding them in the format lets the guarantee that a
  dataset never runs code be tested on the format alone.
- **DS-5.6** Every runtime and storage engine can hold a neuron of this size. Larger content
  belongs to the `disk` capability (DS-4.5).
- **DS-5.7** CouchDB and PouchDB reject any root key starting with `_` other than their own, so
  core keys cannot use that prefix. `$` is not an option either, since it marks operators in
  Mango queries.
- **DS-5.8** One prefix for core keys at every depth means one rule for readers: `@` marks what the core
  defines, wherever it appears.
- **DS-3.9, DS-5.8** A newer core can add core-reserved keys. An older core reading one treats
  the neuron as unresolved, so it can read it but never write it, and the newer data survives.

## §6 Code, UI and state

DS-1.1 and DS-1.4 say a dataset describes its app and that behavior neurons cannot express
belongs in core definitions. This section says what that means for code, for UI and for state.

### Code

- **DS-6.1** Executable code exists only in core definitions. A dataset neuron MUST NOT hold
  code, and a core MUST NOT execute or evaluate any value of a dataset neuron as code.
- **DS-6.2** A dataset neuron gets behavior only by extending core definitions and giving them
  values. A value a core definition reads as instructions, such as a template or a query,
  follows a syntax specified by that core definition. No such syntax is a general-purpose
  language.

### UI

- **DS-6.3** Everything a core UI needs to show a neuron is in the neurons of the dataset and in core
  definitions (§23), except the core UI's own components.
- **DS-6.4** Neurons say what a UI shows and where: which UI elements, their layout, labels and
  order. The core UI's components decide how an element looks.
- **DS-6.5** A dataset neuron MUST NOT set a visual style by a literal value. Where a neuron
  styles a UI element, it references a theme variable, and the variable holds the value.

### State

- **DS-6.6** All state of an app is stored in dataset neurons and shared by every device holding
  the dataset. UI state (DS-4.6) is the only exception.
- **DS-6.7** A neuron MUST NOT declare state that stays on one device. Every piece of state it
  defines is stored in neurons (DS-6.6).

### Examples

Deferred until neuron shape is specified. Cases to cover: a label referencing a theme color
variable (valid); a label holding the literal value `red` (invalid, DS-6.5); a template value
`${first_name} ${last_name}` (valid: a syntax of a core definition, DS-6.2); a value holding
JavaScript (never executed; invalid where the core definition's syntax does not accept it); a
widget's current step (stored in a neuron, synced to every device).

### Rationale

- **DS-6.1, DS-6.2** A dataset can come from anyone the dataset is shared with, and is written
  by AI agents as well as people. Behavior assembled only from core definitions keeps every line
  that runs in the reviewed library. §13 specifies how this is enforced and tested.
- **DS-6.4, DS-6.5** Datasets get their own look without fine-grained styling: a label can turn
  the theme's accent color, but cannot be painted an arbitrary red. Every app then stays within
  what the core UI's standards support, on every runtime.
- **DS-6.6, DS-6.7** One rule for state keeps widgets simple: whatever a widget remembers, every
  device sees. A kiosk's current step syncs across devices.

### Deferred

- Per-user state, such as a user's own preferences. Identity is §27; per-user state is not yet specified.

## §7 Core UI

A core UI shows a dataset to a user and turns what the user does into neuron writes.
The engine itself is specified in `core-ui.md`. This section says what the dataset holds for it.

- **DS-7.1** A neuron's UI is shown only through a core UI. Everything a user does in a core UI
  that changes the app reaches the dataset as neuron writes, through the core (DS-1.6).

### Themes

- **DS-7.2** A theme gives a value to theme variables (DS-6.5). The variables, their types and how
  a theme is applied are specified in `core-ui.md` §2.
- **DS-7.3** The core library provides two themes, light and dark, as core definitions.
- **DS-7.4** Authors MAY add themes to a dataset. A custom theme is a data neuron that implements
  `core:theme`. A `def:` that implements it is a base for themes, and not one itself.
- **DS-7.5** Which theme is active is UI state (DS-4.6): each device picks its own. A device that has not
  picked one follows its system setting, or light when it has none, and uses the first there is of:
  the `@light_theme` or `@dark_theme` of the app neuron (DS-23.31); the core's light or dark theme. A
  theme that is missing from the copy or not valid counts as not picked, and as not there.
- **DS-7.6** Authors MAY add theme variables beyond the core's. Giving
  those variables a value in every theme is the authors' responsibility; `core-ui.md` UI-2.4
  says what a core UI shows when a theme lacks one.
- **DS-7.7** The theme variables of a theme are the fields of its shape whose type implements `core:color`
  (DS-21.13). The core's are those `core:theme` declares (DS-7.9). A custom variable is one that a
  custom theme declares, in its own `@fields` or in a definition it implements.
- **DS-7.8** Light and dark are the core definitions `core:theme-light` and `core:theme-dark`.
  Both extend `core:theme`, and their overrides (DS-14.13) give every standard variable a
  value. A theme's value for a variable is what its neuron reads for that field (DS-8.16): for
  light and dark, their defaults. A custom theme that extends `core:theme-dark` and stores one
  variable is the dark theme with that one value replaced.
- **DS-7.9** `core:theme` extends `core:neuron` and declares these fields. Those of type `core:color` have no
  default of their own, so a theme that does not extend light or dark reads `#808080` (DS-21.13) for each
  one it does not store. Its `core:string` in `@to` is `"@title"`.

  | field | type | light | dark | used for |
  | --- | --- | --- | --- | --- |
  | `@title` | `core:string`, `@max` 100, default `Theme` | `Light` | `Dark` | its text |
  | `@mode` | `core:string`, `light` or `dark`, default `light` | `light` | `dark` | what a core UI does not draw itself |
  | `@background` | `core:color` | `#ffffff` | `#14171a` | the page |
  | `@surface` | `core:color` | `#f4f5f7` | `#1f2429` | what lies on the page, such as cards and inputs |
  | `@border` | `core:color` | `#8a8f98` | `#6b737d` | lines around things |
  | `@text` | `core:color` | `#1b1f24` | `#eceff2` | text and icons |
  | `@accent` | `core:color` | `#2457d6` | `#7fa6ff` | what stands out, such as what is selected |
  | `@neutral` | `core:color` | `#5b636d` | `#a3abb5` | muted text, and the severity `neutral` |
  | `@info` | `core:color` | `#0b6fa4` | `#5bb8ea` | the severity `info` |
  | `@success` | `core:color` | `#1a7a3c` | `#5cc983` | the severity `success` |
  | `@warning` | `core:color` | `#946200` | `#e3b341` | the severity `warning` |
  | `@danger` | `core:color` | `#c62828` | `#ff8a80` | the severity `danger` |
  | `@icon` | `core:color` | `#5b636d` | `#a3abb5` | UI icons at rest (DS-23.58) |
  | `@icon_hover` | `core:color` | `#1b1f24` | `#eceff2` | UI icons under the pointer |
  | `@icon_on` | `core:color` | `#2457d6` | `#7fa6ff` | UI icons of an icon button that is on (DS-23.66) |

- **DS-7.10** A neuron refers to a theme variable by its name, in an attribute or a field of type
  `core:theme-color` (DS-21.14). A core MUST NOT refuse a theme because of how its colors look together.

### Examples

```json
{ "_id": "data:2b8f…", "@extends": "core:theme-dark", "@title": "Orange night", "@accent": "#FF8A3D",
  "@fields": { "brand": "core:color" }, "brand": "#00b894" }
```
A custom theme: dark, with another accent, stored as `#ff8a3d`, and a variable of its own.

```json
{ "core:ui-flag": { "@text": "${status}",
    "@color": { "@extends": "core:to-choice", "@cases": [ { "@if": { "late": true }, "@then": "@danger" } ],
                "@else": "brand" } } }
```
A flag whose text has a color that depends on a field. With the light theme, which has no `brand`, it is
`#808080` (`core-ui.md` UI-2.4).

```json
{ "core:ui-text": { "@text": "${name}", "@color": "red" } }
```
No error, and not red: `red` is the name of a variable that no theme here has, so it is `#808080`.

```json
{ "core:ui-text": { "@text": "${name}", "@color": "#ff0000" } }
```
Refused: not the name of a variable (DS-6.5, DS-21.14).

Also to cover: two devices on the same dataset showing different themes; an app with `@dark_theme` on a device
in dark mode (shown with it), on one that picked light (shown with light), and after that theme is
deleted (the core's dark); a `def:` that extends `core:theme-light` (not offered as a theme).

### Rationale

- **DS-7.1** A core UI is one way to write a dataset, next to AI agents writing neurons directly.
  Routing it through the core means the same rules hold for both, and a faulty core UI still
  cannot store an invalid neuron.
- **DS-7.3, DS-7.4** Light and dark cover most apps without any setup. Custom themes keep a
  dataset's look open without allowing per-element styling (DS-6.5).
- **DS-7.4** Themes are neurons so they can be shared: a theme travels like any other data, and
  can move between datasets once datasets can reference each other.
- **DS-7.5** Light or dark is a preference of the person at the device, like the system setting
  it follows, not a property of the app. An app with a look of its own offers one for each, and what a
  person picked still comes first.
- **DS-7.9** Every text color of light and dark has a contrast of at least 4.5 with `@background` and with `@surface`,
  and the border and each icon color of 3, as a picture needs. Only colors are variables for now (DS-10.7).

### Deferred

- Sharing a theme between datasets. → dataset references, not yet specified.

## §8 Definitions and data neurons

Every neuron is a definition or a data neuron. Definitions shape, validate and give defaults to
the neurons that implement them. Data neurons hold the app's data. A neuron's id says which it
is, so a neuron never changes role.

### Roles and ids

- **DS-8.1** Every neuron is either a **definition** or a **data neuron**, never both. A neuron's
  role never changes.
- **DS-8.2** A neuron's id says its role:
  - `core:<key>`: a core definition (code form only, DS-5.1);
  - `def:<uuid>`: a custom definition, stored in the dataset;
  - `data:<uuid>`: a data neuron, stored in the dataset.
  Core definitions are always definitions.
- **DS-8.3** A neuron's id is set when it is created and never changes. Each form is specified by
  a core definition: `core:<key>` by `core:def-key` (DS-10.5), `def:<uuid>` by
  `core:def-neuron-id` and `data:<uuid>` by `core:data-neuron-id` (DS-11.1). Their types: DS-20.9.
- **DS-8.4** A dataset stores only `def:` and `data:` neurons. A core MUST refuse a local write
  that creates a neuron with any other id, or with a malformed `def:` or `data:` id. A stored
  neuron whose id has a form the core's library does not define is unresolved (DS-3.9).

### Extending

- **DS-8.5** Every neuron's `@extends` names exactly one definition. Definitions and data
  neurons both extend definitions. No neuron extends a data neuron. A neuron that does not hold
  `@extends` extends `core:neuron`, and `core:neuron` extends itself (DS-10.8, DS-10.9).
- **DS-8.6** A neuron X **implements** a definition D when D is in X's extends chain, and
  implements it **directly** when X's `@extends` is D. A data neuron is created from the
  definition it extends directly.

### Shape

- **DS-8.7** Core-reserved keys (DS-5.8) are declared by core definitions, in `@fields`. The ones
  a neuron may hold are:
  - every neuron: those `core:neuron` declares;
  - a definition: also those `core:def` declares;
  - a data neuron: also those any other definition in its chain declares;
  - a primitive: also `@default` and the parameters of its chain (DS-14.6);
  - a threshold: also its bounds (DS-23.38);
  - a UI definition: also `@children` and the attributes of its chain (DS-23.3), and a grid also
    `@fixed_children` (DS-23.47);
  - a function definition: also the `@` parameters of its chain (DS-24.3);
  - a query definition: also the `@` parameters of its chain (DS-25.1);
  - a definer: also `@to` and the `@` parameters of its chain (DS-26.1);
  - a composed definition: also `@parts` (DS-25.19).
  A neuron that holds any other core-reserved key that the core's library defines is invalid.
- **DS-8.8** `core:def` describes what a definition may hold. It applies to every `core:` and `def:`
  neuron because of its id, itself included. No neuron extends it.
- **DS-8.9** Author keys are declared as fields in `@fields`:
  - fields declared in a definition apply to every data neuron that implements it, and never
    to the definition itself;
  - fields declared in a data neuron's own `@fields` apply to that data neuron only.
- **DS-8.10** The **shape** of a data neuron is every field declared by the definitions in its
  chain, plus the fields in its own `@fields`.
- **DS-8.11** A neuron MUST NOT declare in its `@fields` a field that a definition in its chain
  already declares. This holds for definitions and data neurons alike: a sub-definition adds
  fields, and never redeclares one it inherits. The one entry it MAY hold for an inherited field is an
  override, with `@default` alone (DS-14.13). An entry for an inherited field with `@extends` or any other key,
  such as a type, `@max` or `@nullable`, is a redeclaration, and a core MUST refuse it.
- **DS-8.12** Every author key at the root of a data neuron MUST be a field of its shape. A
  definition holds no author keys at its root.

### Inline definitions

- **DS-8.13** A definition that implements `core:inline` is an **inline definition**.
  `core:primitive`, `core:conversion`, `core:neuron-parser`, `core:ui`,
  `core:function`, `core:query`, `core:area-threshold` and `core:define` extend it. No data neuron implements an inline definition. It is used inside
  other neurons: in a field declaration (DS-14.8), a conversion of `@from`
  or `@to` (DS-17.11, DS-16.2), a UI (DS-23.5), a definer value (DS-26.3), a neuron parser entry (DS-17.26), a step (DS-24.6), or a query (DS-25.1), and a threshold as a key of an area threshold dictionary (DS-23.42).
- **DS-8.14** The `@fields` of an inline definition are its **parameters**: they are set where the
  definition is used, not by data neurons. Only fields declared from `core:inline` down are
  parameters, and they are never relations, besides inputs of functions (DS-24.2). A parameter that is not set reads as its default,
  found as DS-19.23 says for a primitive, DS-23.13 for a UI definition, and DS-8.16 for any other.

### Validation

- **DS-8.15** A neuron is valid (DS-3.9) when its core-reserved keys follow their declarations
  and, for a data neuron, every value follows the field that declares it or is outdated (DS-14.19),
  every required field is set (DS-14.15, DS-15.5), and the neuron follows its neuron parsers
  (DS-17.28). A core checks this on every local write that creates or updates a neuron (DS-3.8),
  and judges it on every read.

### Defaults

- **DS-8.16** An inline field of a data neuron's shape that the neuron does not store reads as its
  default, the first of: the `@default` of the nearest override of the field in its chain
  (DS-14.13); the `@default` of the field's declaration; `null` if the field is nullable
  (DS-14.12); the nearest `@default` in the chain of the field's type (DS-14.6), when it is valid for
  the field (DS-14.11). A field with none of them is required (DS-14.15). Reading a default MUST NOT
  write it.
- **DS-8.17** A default that is generated rather than fixed, such as a new id or the creation
  time, is stored when the neuron is created. The id and `@created_at` are the only
  generated defaults. A field with a generated default added after the neuron was created follows
  DS-14.14.

### Changing definitions

- **DS-8.18** An author MAY update a definition even when neurons that implement it become
  invalid. They stay invalid until an author updates them (DS-3.11, DS-3.12).
- **DS-8.19** A core MUST refuse a local deletion of a definition that any neuron extends
  directly. Deleted neurons do not count (DS-20.18).
- **DS-8.20** An author MAY change a neuron's `@extends`. After the update the new target MUST
  exist in the copy and be a definition, and the neuron MUST be valid. A core MUST refuse a local
  write that would make a chain loop. A neuron whose chain loops is invalid.
- **DS-8.21** A core MUST refuse an update that makes an inline definition not inline, or the
  reverse, or that gives a custom primitive a chain with another JSON form. An author creates a
  new definition and changes the fields to it instead (DS-14.17).

### Self-evolved data neurons

- **DS-8.22** A data neuron MAY add fields over time in its own `@fields` (DS-8.9), whatever
  definition it extends. A data neuron that extends `core:neuron` alone and takes its whole
  structure from them is a **self-evolved** neuron.
- **DS-8.23** An author MAY create a definition from a data neuron A. The new definition extends
  the definition A extends directly, and declares A's own fields,
  representations, functions and indexed paths (DS-20.24). Its `@name` is the author's to give. A does not change. A MAY then be updated to extend the new definition, moving
  those declarations out of its own `@fields`, `@to`, `@functions` and `@indexed_by` in the same write (DS-8.11, DS-16.4,
  DS-8.20).

### Examples

```json
{ "_id": "data:3f6c2a9e-8b1d-4c57-9e0a-5d2b7f41c8a6", "@extends": "core:neuron",
  "@fields": { "first_name": "core:string" }, "first_name": "David" }
```
Valid: a self-evolved data neuron (DS-8.22). `first_name` is declared in its own `@fields`.

```json
{ "_id": "def:9a1e0c44-2f7b-4d8e-b3a6-61c0e5d9f2b7", "@extends": "core:neuron", "@name": "person",
  "@fields": { "first_name": "core:string", "last_name": { "@extends": "core:string", "@default": "" } } }
```
Valid: a custom definition. Its fields apply to the data neurons that implement it, not to it. `first_name` has no
default, so it is required; `last_name` is optional, with its own default (DS-21.1).

```json
{ "_id": "data:3f6c2a9e-8b1d-4c57-9e0a-5d2b7f41c8a6",
  "@extends": "def:9a1e0c44-2f7b-4d8e-b3a6-61c0e5d9f2b7", "first_name": "David" }
```
Valid: the self-evolved neuron after adopting `person` (DS-8.23). Its own `@fields` is gone,
and `last_name` reads as its default, `""` (DS-8.16).

```json
{ "_id": "data:7b2d…", "@extends": "data:3f6c2a9e-8b1d-4c57-9e0a-5d2b7f41c8a6" }
```
Refused: a data neuron cannot be extended (DS-8.5).

```json
{ "_id": "def:9a1e0c44-…", "@extends": "core:neuron", "first_name": "David" }
```
Refused: a definition holds no author keys at its root (DS-8.12).

```json
{ "_id": "data:3f6c2a9e-…", "@extends": "def:9a1e0c44-…",
  "@fields": { "first_name": "core:string" }, "first_name": "David" }
```
Refused: `first_name` is declared both by `person` and in the neuron's own `@fields` (DS-8.11).

Also to cover: deleting `person` while a data neuron extends it (refused, DS-8.19); adding a
field to `person` (implementations stay valid and read its default); making a field of
`person` stricter so an implementation breaks it (allowed, the implementation becomes invalid,
DS-8.18); a sub-definition of `person` declaring `first_name` again (refused, DS-8.11);
`person` updated to declare a field a sub-definition already declares (allowed, the
sub-definition becomes invalid, DS-8.18); a stored neuron with id `ref:…` (unresolved, DS-8.4).

### Rationale

- **DS-8.1, DS-8.2** A data neuron that could also be extended would make every edit to it a
  change to the shape of other neurons. Fixing the role in the id makes it impossible to change
  by an update, and readable without loading the neuron.
- **DS-8.2** The storage indexes ids in order, so all definitions, or all data neurons, can be
  listed with one range read on the prefix.
- **DS-8.4** A newer library may define a new id form. An older core treats such a neuron as
  unresolved rather than invalid, so it can neither change nor delete data it does not
  understand.
- **DS-8.9, DS-8.22** Data can take shape before anyone writes a definition for it. Its own
  declarations sit on the neuron itself, so it is still fully declared and validated like any
  other.
- **DS-8.23** The new definition sits where A's structure came from: under A's definition, plus
  what A added. Adopting it changes nothing about what A holds.
- **DS-8.11** One declaration per field in any chain keeps the shape unambiguous: a core never
  has to choose between two declarations of the same name, and every implementation of a
  definition is also a valid implementation of each definition above it.
- **DS-8.13, DS-8.14** A parameter and a field are the same thing: a name, a type and a default.
  They differ only in who sets the value, and a definition is either implemented by data neurons
  or used inline, never both. One key, `@fields`, serves both.
- **DS-8.8** The id says what a neuron may hold, and the chain says what is made from it. If
  `person` extended `core:def`, every person would be allowed to hold what definitions hold.
- **DS-8.21** Every field using the definition would change kind at once, with no author looking
  at them.
- **DS-8.12** Every value is checked against a declaration. Without this, two cores could store
  or show different things for the same neuron.
- **DS-8.16** Reading defaults instead of storing them means adding a field with a default
  to a definition never invalidates the neurons that implement it, and never forces a write to each of them.
- **DS-8.17** A generated default read twice would give two values. Storing it once keeps every
  read, on every copy, the same.
- **DS-8.18** Copies receive definition changes and data changes in any order, so implementations
  out of step with their definition happen anyway. Refusing the update would only block a
  definition from evolving.
- **DS-8.19** Under DS-3.14 the implementations of a missing definition could never again be
  updated or deleted.

## §9 Resolved definitions

Before a core can use a definition it combines the definition with its chain into one resolved
definition. This section says what that result holds and when it is valid. How it is held in
memory is up to each implementation.

### Resolving

- **DS-9.1** For each definition it uses, a core derives a **resolved definition** from the
  definition and every definition in its chain. It holds:
  - the shape: every field the chain declares, each with its declaration (DS-8.10);
  - the entries of `@to` (DS-9.6);
  - the functions declared in `@functions`;
  - the conversions (DS-17.8) and neuron parsers (DS-17.27) declared in `@from`;
  - the paths in `@indexed_by` (DS-20.24);
  - the declarations of the core-reserved keys that apply to its implementations (DS-8.7).
- **DS-9.2** Two cores with the same copy and the same core library version MUST derive the same
  resolved definition. Its in-memory form is not specified.
- **DS-9.3** Every use of a definition (validation, defaults, rendering, running a function) MUST
  reflect the version of each definition in its chain that is in the copy at that moment. A core
  MAY cache resolved definitions, and MUST NOT act on a stale one.
- **DS-9.4** A core uses a resolved custom definition exactly as it uses a core definition. The
  one difference is that core definitions MAY contain code (DS-6.1). Core definitions come
  already resolved (DS-10.3).

### Inherited members

- **DS-9.5** A neuron MUST NOT declare in `@functions` a name that a definition in its chain
  already declares there. Like fields (DS-8.11), functions are added, never redeclared.
- **DS-9.6** A neuron MAY hold in `@to` a key that a definition in its chain also holds. For one key, the entry nearest to the neuron wins: its own first (DS-16.4), then that of
  the definition it extends, and so on. The entries of a UI definition are layers instead (DS-23.13).
- **DS-9.7** Fields and functions share one namespace. A neuron MUST NOT declare a name in `@fields` or
  `@functions` that it, or a definition in its chain, declares in the other. A data neuron's own
  declarations (DS-8.9) are in the same namespace. The keys of `@to` are ids and not in it.

### Invalid definitions

- **DS-9.8** A definition is invalid when it breaks a rule of this document, judged like any
  neuron (DS-3.9). A neuron whose chain includes an invalid definition is invalid: it can be read
  and deleted (DS-3.13), and an update to it is refused until the definition is fixed and the
  neuron is valid after the update (DS-3.12).
- **DS-9.9** When a chain has a missing definition (DS-3.9) and also an invalid one, the neuron
  is unresolved.

### Examples

```json
{ "_id": "def:9a1e0c44-…", "@extends": "core:neuron", "@name": "person",
  "@fields": { "first_name": "core:string", "last_name": "core:string", "mother": "def:9a1e0c44-…" },
  "@to": { "core:string": { "@extends": "core:to-string-template", "@expression": "${first_name} ${last_name}" } } }
```
The resolved definition of `person`: shape `first_name`, `last_name` and the relation `mother`; its
`core:string` entry, and the other entries of `core:neuron`.

```json
{ "_id": "def:c3d70b18-…", "@extends": "def:9a1e0c44-…", "@name": "employee",
  "@fields": { "badge": "core:string" },
  "@to": { "core:string": { "@extends": "core:to-string-template", "@expression": "${last_name}, ${first_name}" } } }
```
Valid: `employee` adds a field and replaces `core:string` (DS-9.6). Its resolved definition has
shape `first_name`, `last_name`, `mother`, `badge`; and its own text.

```json
{ "_id": "def:c3d70b18-…", "@extends": "def:9a1e0c44-…",
  "@fields": { "mother": "def:9a1e0c44-…" } }
```
Refused: `mother` is already declared by `person` (DS-8.11).

Also to cover: `person` updated to declare `badge`, so `employee` becomes invalid (DS-8.11,
DS-8.18) and so does every data neuron extending `employee` (DS-9.8); such a data neuron read
(allowed), deleted (allowed) and updated (refused until `employee` drops `badge`); a definition
cached by a core, then updated by a replicated write (the next use reflects the update, DS-9.3).

### Rationale

- **DS-9.1, DS-9.2** The core UI targets several runtimes. Specifying the result instead of a
  JavaScript object keeps every runtime equal, and makes two implementations testable against
  each other.
- **DS-9.3** Definitions change through replication at any moment. A stale resolved definition
  would accept writes another core refuses, breaking convergence of validity.
- **DS-9.4** Code that uses definitions has one path, whatever the definition's origin.
- **DS-9.5** A function redeclared lower in a chain would mean a neuron behaves
  differently depending on which of its definitions a caller has in mind.
- **DS-9.6** A representation only shows a neuron; it never changes what the neuron holds. A
  more specific definition can show its implementations its own way.
- **DS-9.7** References name a member without saying what kind it is (`${first_name}`,
  `${mother.last_name}`, `person_list[-1].orphan`). One namespace makes every name resolve to
  exactly one member.
- **DS-9.8** A neuron cannot be checked against a broken definition. Freezing updates matches
  DS-3.12: a neuron only moves to a valid state. Read and delete stay possible, so no data is
  trapped.
- **DS-9.9** A missing definition may be what makes another look invalid. Unresolved, the
  stricter state, keeps the neuron untouched until the copy is complete.

## §10 Core definitions

Core definitions come with the core library as code. Library code relies on them directly, and
they need no resolving. They follow every rule a custom definition follows. The base neuron,
`core:neuron`, is one of them, and every chain ends at it.

### The library

- **DS-10.1** Core definitions are part of the core library and exist only in code form (DS-5.1).
  Authors read them (DS-5.3) and never create, update or delete them (DS-8.4).
- **DS-10.2** Within one version of the core library, every core definition exists and never
  changes, and library code MAY assume so. Two library versions MAY have different core
  definitions. How a core handles neurons written under another version's core definitions
  beyond DS-3.9 is not specified yet.
- **DS-10.3** Each core definition comes with its resolved definition (DS-9.1) ready, so a core
  does not resolve it at runtime. That resolved definition MUST equal what §9 derives from the
  core definition's stored form (DS-5.3), apart from code. Core definitions therefore follow
  DS-8.11, DS-9.5 and DS-9.7 like any custom definition.
- **DS-10.4** Every definition in a core definition's chain, and every definition it references,
  is a core definition.

### Ids

- **DS-10.5** A core definition's id is `core:` followed by a key in lowercase kebab-case,
  matching `^core:[a-z][a-z0-9]*(-[a-z0-9]+)*$`. The core definition `core:def-key` specifies
  this form. `core:` is the only group: every core definition id starts with it.
- **DS-10.6** Library code refers to core definitions by these ids.
- **DS-10.7** The core library grows as an opinionated library of definitions. A form or a behavior that
  many apps share is a core definition of its own, such as `core:email`, and not a setting that each
  author puts together. An older core treats a neuron that uses one it lacks as unresolved (DS-3.9).

### The base neuron

- **DS-10.8** A neuron that does not hold `@extends` extends `core:neuron`. Its default (DS-8.16)
  is `core:neuron`, and holding `"@extends": "core:neuron"` means the same.
- **DS-10.9** `core:neuron` does not hold `@extends`. It extends itself: its chain is
  `core:neuron` alone, and it follows its own declarations. It is the only neuron whose
  `@extends` is its own id. Any other neuron whose `@extends` is its own id has a looping chain
  and is invalid (DS-8.20).
- **DS-10.10** Every chain that is neither invalid nor unresolved ends at `core:neuron`.

### Examples

```json
{ "_id": "core:neuron", "@fields": { "…": "…" } }
```
`core:neuron` as DS-5.3 returns it: no `@extends` (DS-10.9). It is never stored in a dataset
(DS-8.4). Its content: §20.

```json
{ "_id": "data:3f6c2a9e-8b1d-4c57-9e0a-5d2b7f41c8a6",
  "@fields": { "first_name": "core:string" }, "first_name": "David" }
```
Valid: no `@extends`, so it extends `core:neuron` (DS-10.8). Equal to holding
`"@extends": "core:neuron"`.

```json
{ "_id": "def:9a1e0c44-…", "@extends": "def:9a1e0c44-…" }
```
Refused: only `core:neuron` may extend itself (DS-10.9).

Also to cover: `core:Neuron`, `core:neuron_id`, `core:-neuron` (malformed keys, DS-10.5);
the library test resolving every core definition from its stored form and comparing it with the
shipped resolved definition (DS-10.3).

### Rationale

- **DS-10.2** Library code that can rely on its core definitions needs no checks for them. A
  dataset holds neurons from many library versions, which DS-3.9 already handles.
- **DS-10.3** Shipping the resolved form saves work on every start, and the equality keeps core
  definitions under the same rules as custom ones, testable by resolving them.
- **DS-10.4** A dataset may hold any custom definitions, or none. A core definition that relied
  on one would break in every dataset without it.
- **DS-10.5, DS-10.6** A readable key is a stable name for code to use, where a uuid would mean
  nothing to a reader.
- **DS-10.5** One group is enough: a core definition's chain already says its category (a
  primitive implements `core:primitive`), and core definitions are never stored, so a prefix
  would not speed up any read. Keys MAY start with a category word by convention, such as
  `core:ui-grid` or `core:function-set`. A new group stays possible later, since older cores
  treat it as an unknown id form.
- **DS-10.7** An email address is the same thing in every dataset. Defined once, with code (DS-6.1), it is
  checked the same way everywhere, and no author writes a pattern for it.
- **DS-10.8, DS-10.9** A chain needs a root. Letting the root point at itself avoids a value that
  is not an id, and a neuron that simply extends the base needs no key at all.

### Deferred

- More core definitions. On demand (DS-10.7).
- Rules across core library versions. Not before the core stabilizes.
- The code of core definitions and its tests. → the core codebase.

## §11 Dataset neuron ids

Custom definitions and data neurons are identified by uuids. The core generates them, so copies
that never talk to each other still never pick the same id. Singleton neurons, list entries and log
lists are the exception: their id is derived, so every copy picks the same one.

### Form

- **DS-11.1** A `def:` or `data:` id is its prefix followed by a uuid (RFC 9562) in lowercase
  hexadecimal, in the 8-4-4-4-12 layout, matching
  `^(def|data):[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`.
  `core:def-neuron-id` specifies the `def:` form and `core:data-neuron-id` the `data:` form. An
  id that does not match is malformed (DS-8.4).
- **DS-11.2** Validation accepts every uuid version DS-11.1 matches. Only generation (DS-11.3)
  and derivation (DS-11.4) fix a version.

### Assignment

- **DS-11.3** When a core creates a neuron, it generates the uuid as a UUIDv7 (RFC 9562 §5.7),
  except for singleton neurons (DS-11.4), list entries and log lists (DS-11.5). The id is a generated
  default (DS-8.17).
- **DS-11.4** The id of a singleton neuron created while its definition is a singleton (DS-2.7,
  DS-2.11) is `data:` followed by the UUIDv5 (RFC 9562 §5.5) whose namespace is
  `48686262-c541-4e38-8e7b-77de822f6088` and whose name is the singleton definition's id,
  encoded as UTF-8.
- **DS-11.5** The id of a list entry or of a log list is `data:` followed by the UUIDv5 whose namespace is
  `3a95b794-bbc7-4f7c-b84f-a6f996cccb0c` and whose name, encoded as UTF-8, is:
  - for a list entry (DS-22.4), the id in its `@parent`, a space and the id in its `@item`;
  - for a log list (DS-22.17), the id of the neuron it belongs to, a space and `@logs`.
- **DS-11.6** Authors MUST NOT choose the id of a neuron they create. A core MUST refuse a create
  that names an id.
- **DS-11.7** An id that has identified a neuron MUST NOT identify a different neuron, even after
  the first is deleted or purged (DS-20.21). The exceptions are ids derived again after their former
  neuron was purged: a singleton id for the same definition (DS-11.4), once that neuron had stopped
  being a singleton (DS-2.12), and those of DS-11.5.

### Examples

```text
data:497ea57d-5866-5e37-934a-bd1f48a830c4
```
The app neuron's id: UUIDv5 of `core:app` in the namespace of DS-11.4. Every copy derives the
same one.

```text
def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d07
```
Well-formed: a UUIDv7, as a core generates it.

```text
data:01936F2A-7C4E-7B21-9D3F-5A8E2C1B4D07    malformed: uppercase
def:01936f2a7c4e7b219d3f5a8e2c1b4d07         malformed: no hyphens
data:01936f2a-7c4e-7b21-cd3f-5a8e2c1b4d07    malformed: variant is not RFC 9562
```

Also to cover: an author's create naming an id (refused, DS-11.6); two offline copies first
writing the same singleton, which meet as one neuron (DS-11.4, DS-3.3); listing every
definition with one range read on `def:`, oldest first.

### Rationale

- **DS-11.1** Storage ids are case-sensitive. A single spelling per uuid keeps one uuid from
  naming two neurons.
- **DS-11.3** UUIDv7 starts with a timestamp, so new ids land at the end of the storage's id
  index, and a range read on a prefix returns neurons roughly in creation order. Its 74 random
  bits keep copies that work offline from colliding. The creation time it reveals is stored in
  `@created_at` anyway.
- **DS-11.4** Two copies that create the same singleton offline produce the same id, so their
  writes meet as one neuron and DS-3.3 settles them. A random id would leave two.
- **DS-11.6** An id chosen by an author can be chosen twice. On two offline copies, one creation
  would silently replace the other when they sync. A function can create several linked neurons at
  once (DS-24.16).
- **DS-11.7** A reference to a deleted or purged neuron must never start pointing at an unrelated one. A
  re-derived id names the same thing it always did.
- **DS-11.5** Two offline copies that add the same person to the same list write the same entry, and meet
  as one neuron. With random ids the person would be in the list twice, and no copy could prevent it.

## §12 Names and relations

Every member has a name, and the name is its key: it identifies the member in neurons and in
references. A relation is a field that links a data neuron to another data neuron. How one is
declared is specified in §15.

### Names

- **DS-12.1** A member name that authors declare matches `^[a-z][a-z0-9]*(_[a-z0-9]+)*$`
  (lowercase ASCII snake_case), is at most 64 characters long, and is neither `constructor` nor
  `prototype` (DS-5.5).
- **DS-12.2** A core-reserved key is `@` followed by a name that matches DS-12.1.
- **DS-12.3** Kebab-case belongs to core definition ids (DS-10.5), never to names.
- **DS-12.4** Renaming a member means removing it and declaring a new one. A core MUST NOT move
  values stored under the old name (DS-3.11). Implementations that still hold a value under the
  old name are invalid until an author updates them (DS-8.12, DS-12.6, DS-8.18): in an update, `null` for a name the
  neuron holds and its shape does not declare removes that value. How a member is labelled for display →
  the core UI.

- **DS-12.5** The ids that are keys of `@from` (DS-17.6) and of `@to` (DS-16.2), and the type expressions that are
  keys of `@fields` (DS-14.8), are not names, and DS-12.1 and DS-12.2 do not apply to them.

### Relations

- **DS-12.6** A **relation** is a field whose type is not inline (DS-14.2). Like any field, it is
  declared in `@fields` and stored at the root of a data neuron under its name. A definition holds no
  relations but those `core:neuron` declares, `@parent` and `@logs`, which are about the definition
  itself.
- **DS-12.7** A relation holds the `data:` id of exactly one neuron, or null where its
  declaration allows it (DS-15.6). A relation to many neurons is a relation to a list neuron, which a type
  such as `def:…person[]` declares (DS-14.8).
- **DS-12.8** On a local write that sets a relation, the target MUST exist in the copy and
  implement the definition the relation's declaration names, and meet its target conditions
  (DS-15.2).

### Missing targets

- **DS-12.9** A relation whose target is missing from the copy, no longer implements the
  definition the declaration names, or no longer meets its target conditions (DS-15.2), is
  **dangling**. A dangling relation does not change the state of the neuron holding it (DS-3.9). Reading the neuron reports which
  relations are dangling; following a dangling relation returns no neuron.
- **DS-12.10** A data neuron that other neurons relate to MAY be deleted, subject to DS-2.4. The
  relations to it become dangling. A core MUST NOT clear them on its own (DS-3.11). Restoring it
  (DS-20.17) makes them work again.

### Examples

```json
{ "_id": "def:9a1e0c44-…", "@name": "person",
  "@fields": { "first_name": "core:string", "last_name": { "@extends": "core:string", "@nullable": true }, "mother": "def:9a1e0c44-…" } }
```
A definition declaring the relation `mother`. No `@extends`, so it extends `core:neuron`.

```json
{ "_id": "data:2b8f…", "@extends": "def:9a1e0c44-…", "first_name": "David",
  "@fields": { "best_friend": "core:neuron" },
  "mother": "data:3c1d…", "best_friend": "data:5e7a…" }
```
Valid: `mother` is declared by `person`; `best_friend` is declared in the neuron's own `@fields`
(DS-8.9). Targeting `core:neuron` lets it point at any data neuron.

```json
{ "_id": "data:2b8f…", "@extends": "def:9a1e0c44-…", "best_friend": "data:5e7a…" }
```
Invalid: `best_friend` is declared neither by `person` nor in the neuron's own `@fields`
(DS-8.12).

```json
{ "_id": "data:2b8f…", "@extends": "def:9a1e0c44-…", "mother": "def:9a1e0c44-…" }
```
Refused: a relation holds a `data:` id (DS-12.7).

```json
{ "_id": "def:9a1e0c44-…", "mother": "data:3c1d…" }
```
Refused: a definition holds no field values (DS-8.12).

```text
first_name   last_connection   a2b   ok
First_Name   last-connection   2fa   _x   last__connection   malformed
```

Also to cover: `data:3c1d…` deleted, after which `mother` reads as dangling and the neuron stays
valid (DS-12.9, DS-12.10); `mother` renamed to `parent` in `person`, after which
implementations holding `mother` are invalid until updated (DS-12.4); a definition created from
`data:2b8f…` (DS-8.23), which extends `person` and declares `best_friend`;
the target of `mother` changing its `@extends` away from `person` (dangling, DS-12.9).

### Rationale

- **DS-12.1** A hyphen would read as a minus in expressions such as `${first_name}`. Snake_case is
  an identifier in JavaScript, Kotlin and Swift, so names can map to code without escaping.
- **DS-12.4** A key that changed in place would make every copy that has not yet seen the change
  disagree about which value it names. A new name is a new member, with no ambiguity.
- **DS-12.6** A field's type already says whether the neuron holds the value or points at it, and
  names share one namespace (DS-9.7). Separate keys would say the same thing twice.
- **DS-12.7** One id per relation keeps neurons flat. Lists already exist as neurons with their own
  rules, so "many" has one way to be expressed.
- **DS-12.9** Replication delivers neurons in any order, and a related neuron can be deleted on
  another copy at any moment. If a neuron's state depended on its targets, it could turn invalid
  without anyone touching it.

## §13 Code safety

A dataset can come from anyone it is shared with. Whatever it holds, a core runs only the code
of its own library, and stays responsive. This section says how the library keeps DS-6.1 and
DS-6.2, and which tests prove it. Rendering safety is specified in `core-ui.md` §3.

### Where code comes from

- **DS-13.1** A core runs only code built into its core library. It MUST NOT load or run code
  received from a dataset, a peer, a capability or the network. Peers exchange data only.
- **DS-13.2** New core definitions and parsers reach a core only with a new library version
  (DS-10.2). The library has no runtime plugins.

### Handling dataset values

- **DS-13.3** Library code MUST NOT pass a dataset value to an API that evaluates or loads code.
  In JavaScript these are at least: `eval`, `Function` and `new Function`, `setTimeout` and
  `setInterval` with a string, `import()` with a specifier that is not a literal, the Node `vm`
  module, and workers or script elements created from data.
- **DS-13.4** An interpreter of an instruction (DS-6.2) walks the instruction according to its
  syntax's grammar. It MUST NOT translate the instruction into code of any language and run it.
- **DS-13.5** Objects that library code builds from dataset values have no prototype, or are
  maps. Library code looks members up among an object's own keys only, so no dataset name can
  reach a property the object inherits.
- **DS-13.6** A core MUST refuse a neuron received from another copy that holds a key forbidden by DS-5.5,
  where it enters the copy and before anything stores or copies it, and records its id and revision as refused. It
  MUST NOT merge it into any object. One stored anyway, such as by an older core, is invalid (DS-3.9): a core MAY
  return it as data and MAY delete it (DS-3.13), which purges it (DS-20.23).

### Bounded evaluation

- **DS-13.7** Every evaluation of an instruction MUST terminate. An evaluation that would follow
  a reference cycle, such as a representation that reaches itself again, MUST
  stop and return an error.
- **DS-13.8** Every evaluation of an instruction has a step budget. The syntax's specification
  sets the budget and what counts as a step. An evaluation that runs out of budget MUST stop and
  return an error.
- **DS-13.9** An error from DS-13.7 or DS-13.8 never changes a neuron. Where the result was to be
  shown, the core UI shows the generic element with the error.

### Required tests

- **DS-13.10** Every release of the core library MUST pass the tests below, on every path a
  dataset value takes: an author's write, a write received from another copy, resolving a
  definition, parsing an input, evaluating a template, query or function, and rendering in each core UI. The test
  framework is not specified.
  - **T1, static scan.** The library source contains no use of an API listed in DS-13.3 or
    `core-ui.md` UI-3.1. Each use outside dataset paths is a listed, reviewed exception.
  - **T2, injection.** Code-like payloads in every string position of a neuron, including at
    least `"); x()//`, `${constructor.constructor("x()")()}`, `{{7*7}}`, `<script>x()</script>`,
    `<img src=x onerror=x()>` and `javascript:x()`. Passing: a sentinel side effect `x` never
    runs, and every place that shows the value shows its literal text.
  - **T3, prototype pollution.** Each key of DS-5.5 at depths 1, 2 and 10, through every entry
    point. Passing: local writes are refused, received neurons are refused where they enter (or invalid when stored), and
    `Object.prototype` and every library prototype are unchanged afterwards.
  - **T4, member lookup.** References naming `constructor`, `__proto__`, `prototype`,
    `to_string` and `has_own_property` in definitions that do not declare them. Passing: each
    resolves to no member and returns an error, never an inherited property.
  - **T5, termination.** A representation that refers to itself; two that refer to each other; a function that calls itself;
    a UI that shows its own neuron, directly, through a list, and through a tree of relations that loop;
    a relation chain 100,000 neurons long; an instruction built to exceed its step budget.
    Passing: each evaluation returns an error within its budget, and the core keeps serving
    other reads.
  - **T6, theme values.** Values that do not parse as their variable's type, such as
    `red; background:url(x)` for a color. Passing: no such value reaches a style, and the element
    shows the type's default (`core-ui.md` UI-2.4, UI-3.4).
  - **T7, formatted text.** Formatted text values (`core-ui.md` UI-3.5) carrying the payloads of
    T2 in every node and attribute. Passing: as T2.

### Examples

```json
{ "_id": "data:2b8f…", "@extends": "def:9a1e0c44-…",
  "first_name": "<img src=x onerror=alert(1)>" }
```
Valid, and harmless: a string. Every core UI shows the characters as written.

```json
{ "_id": "def:9a1e0c44-…",
  "@to": { "core:string": { "@extends": "core:to-string-template", "@expression": "${core:string()}" } } }
```
Valid to store. Evaluating it returns a cycle error (DS-13.7); the core UI shows the generic
element with that error (DS-13.9).

### Rationale

- **DS-13.1, DS-13.2** Code that arrives with data is code nobody reviewed. Keeping every line
  that runs in the library means reviewing the library is enough.
- **DS-13.4** An interpreter that compiled to JavaScript would turn every bug in its compiler into
  arbitrary code execution. Walking a grammar keeps the worst bug a wrong result.
- **DS-13.5** Names are author-chosen. Looking them up only among own keys means a name can never
  reach a function the language put there.
- **DS-13.6** A storage engine that copies a document key by key turns `__proto__` into the prototype of the copy and
  drops it, so the copy would hold other content than the sender under the same revision (DS-3.3). Refusing it where it
  enters keeps every copy that stores a revision holding the same content.
- **DS-13.7, DS-13.8** A dataset cannot run code, but without limits it could still hang every
  core that opens it. Termination and budgets keep one hostile neuron from stopping an app.
- **DS-13.10** Rules about code are only as good as the evidence for them. Listing the tests in
  the specification makes every implementation prove the same guarantees.

### Deferred

- A step budget for queries. Not yet specified; paths, parsing, UI and functions have theirs (DS-16.9,
  DS-19.17, DS-23.29, DS-24.19).
- The formatted text type and its node set. → the core UI.

## §14 Fields and primitives

A field is a named value of a neuron. When its type is a primitive, the neuron holds the value
itself, and the primitive says how an input becomes that value, how a UI edits it, and how it can
be shown. Otherwise the field is a relation (§15) and holds an id. Primitives are inline and
bounded in size. Data that grows without limit is a collection, made of neurons (§22). Parsers are
specified in §17, parsing in §19, and the core primitives in §21.

### Fields

- **DS-14.1** A field's value is stored at the neuron's root under the field's name (DS-8.12) and
  replicates with the neuron. An inline value has no id.
- **DS-14.2** A field's type is a definition. When it implements `core:primitive`, the field is
  **inline** and holds a value. When it is not an inline definition (DS-8.13), the field is a
  relation and holds an id. Any other type is invalid.

### Primitives

- **DS-14.3** `core:primitive` is the group of **inline primitives**: types whose values are
  stored inside a neuron. Every primitive bounds the serialized size of its values, by itself or
  through a parameter.
- **DS-14.4** `core:inline-list` and `core:inline-dictionary` are primitives for small fixed
  structures. Their items are values of inline primitives, and every declaration of either MUST
  set `@max_items`, by itself or through a custom primitive in its chain (DS-21.23). A key of an inline dictionary is any string that does not start with `@` and
  is not a key DS-5.5 forbids. A core primitive that extends one of them MAY specify its own keys and
  items (DS-20.10).
- **DS-14.5** A core primitive MAY declare parameters in `@fields` (DS-8.14), which configure its
  parsers and its UI input, such as `@max` on `core:string`. Every name the core library defines, including parameters, parsers and
  core functions, starts with `@`. None is named `@self`, which belongs to §17, and `@` alone
  is the input of an input path (DS-17.23). Names without `@` are always author-defined.
- **DS-14.6** A custom definition MAY extend a primitive. Such a **custom primitive** only sets
  parameters of the primitives in its chain and `@default`, the value a field of that type starts
  with, and MAY hold conversions in `@from` (DS-17.7) and `@to` (DS-16.2). It sets them at its root, as a field declaration does
  (DS-14.8): they are not fields or members of it. Its `@default` MUST be valid for it (DS-14.11). It
  declares no fields or functions. Core primitives set `@default`, and parameters
  they inherit, in the same way.
- **DS-14.7** A primitive MUST NOT declare a parameter named `@extends`, `@nullable`, `@default`,
  `@label` or `@was`, or like a key that `core:neuron` or `core:def` declares (§20). Another inline
  definition MUST NOT declare one named `@extends` or `@label`. For attributes of a UI, see also DS-23.3.

### Declaring a field

- **DS-14.8** A field declaration in `@fields` is either:
  - the id of the field's type, such as `"first_name": "core:string"`; or
  - an object whose keys all start with `@`: `@extends` (required), the type's id; `@nullable`, a
    boolean, `false` when absent; `@label` (DS-16.20); `@was` (DS-14.18); in an inline field,
    `@default`, a value, and any parameters of the primitives in the `@extends` chain; in a
    relation, target conditions (DS-15.2).
  - an **override**: an object that holds `@default` alone, for a field that the chain declares (DS-14.13).

  A field's type is a **type expression**: the `core:` or `def:` id of a definition, or one of:
  - `T[]`, a list of T. When T is a primitive, it means `"@extends": "core:inline-list", "@items_extend": T`,
    whose `@max_items` MUST be set (DS-21.23). When T is a definition that is not inline, it means
    `"@extends": "core:list", "@items_extend": T`: a relation to one list neuron whose items implement T, never an
    array of ids (DS-12.7);
  - `V<K>`, a dictionary of V keyed by K: `"@extends": "core:inline-dictionary", "@values_extend": V,
    "@keys_extend": K`. V is a primitive: a dictionary of neurons has no form yet.
  Any other T or V is invalid, and so is `@items_extend`, `@values_extend` or `@keys_extend` written beside one.

  A key of `@fields` MAY be a type expression instead of a name, such as `core:area-threshold-dictionary`,
  `core:string[]` or `core:number<core:email>`. It declares the field of that type, which needs no other name: its
  value is an object of the keys above without `@extends`, which the key gives, such as
  `"core:area-threshold-dictionary": {}`. When the chain already declares that field, the value is an override
  instead. An `@extends` there that is not the key is invalid. The field's value is stored under the key, and a
  path reads it by the key, without a call (DS-16.17). A UI definition is never such a key (DS-23.4).
  The first form means the same as the second with `@extends` alone. An object without `@extends` is always an
  override.
- **DS-14.9** A declaration holding any other key is invalid. A `@default` MUST be valid for the
  field (DS-14.11).

### Writing and checking values

- **DS-14.10** On a local write, a core parses each written field value (§19), an inline one into the
  field's primitive, configured by its declaration, and a relation as DS-19.19 says, and stores
  the result. Parsing MAY change the value,
  such as cutting a string to `@slice`, or refuse it. If any value is refused, the whole write is
  refused (DS-3.8).
- **DS-14.11** A stored value that is not `null` is valid when it has the JSON form of its field's
  primitive and running the primitive's pipeline (DS-19.22) returns it unchanged. No conversion
  runs. This check applies to every stored value, whichever copy wrote it. A value that fails it
  may still be outdated (DS-14.19).
- **DS-14.12** A stored `null` is valid only in a field whose declaration sets `@nullable` to
  `true`, and no pipeline runs on it. Parsing a `null` MAY give a value, such as the default
  (DS-19.26). A nullable field's default is `null` unless its declaration or an override gives one.
- **DS-14.13** An **override** gives an inherited inline field a new default, and changes nothing else of its
  declaration. It is the only way to do so:
  - it is an entry of `@fields` that holds `@default` alone, as `"first_name": { "@default": "Juan" }`. It names
    an inline field that a definition in the chain declares, and an override of a relation is invalid;
  - an entry without `@extends` whose field no definition in the chain declares is invalid, and so is the
    definition holding it. It never becomes a new field, so a typo, or a field that a definition in the chain
    later removes, fails;
  - on a local write, a core parses the value into the inherited declaration (§19) and stores the result. When
    parsing refuses it, the write is refused, so `"USA"` against `@max` 2 is. A stored override that is not
    valid for that declaration (DS-14.11) makes its definition invalid;
  - the nearest override in the chain wins (DS-8.16);
  - only a definition holds one: a data neuron stores the value instead, and one that holds an override is
    invalid. A primitive has one value, and sets `@default` at its root (DS-14.6). A UI definition sets
    attributes at its root (DS-23.3).

  A custom function sets defaults for the inputs it inherits the same way (DS-24.3).
- **DS-14.14** A neuron created before its definition gained a field with a generated default
  reads that field as `null`, whatever the field's declaration. On the next write an author makes
  to that neuron, the core generates the value and stores it.
- **DS-14.15** An inline field is **required** when DS-8.16 finds no default for it and none is generated (DS-8.17), such as a
  `core:timestamp` that is not nullable and declares no `@default`. A data neuron that does not hold it
  is invalid, and a core MUST refuse a local write, including the one that creates the neuron, that
  leaves it so. It reads `null`, in a singleton neuron that does not exist yet (DS-2.9) too.
- **DS-14.16** Given the same input, the same parameters and the same core library version, a
  pipeline returns the same result on every core.

### Changing a field's type

- **DS-14.17** When an author changes a field's type in a definition from A to B, or makes the field
  not nullable or required, a core MUST refuse the update unless the new declaration reads the old values:
  - A and B are both not inline (DS-15.9), or A implements B, or B or its chain has a usable
    conversion (DS-17.24) keyed by A or by a definition A implements, or A is not inline and its `@to`, own or
    inherited, has B as a key (DS-19.6). It MAY return another
    definition (DS-17.12), such as the type in between. The same holds for every type left in
    `@was`; and
  - when the field was nullable and no longer is, or was not required and now is (DS-14.15, DS-15.5),
    parsing `null` into the new declaration is accepted.
- **DS-14.18** `@was` is an array of ids: the earlier types of the field, and `core:null` when it was
  nullable and no longer is, or was not required and now is. The core adds them in the update of DS-14.17. An author MAY remove
  them. Moving from one relation type to another adds none.
- **DS-14.19** A stored value that is not valid for its field is **outdated** when it is valid for a
  type in `@was`, configured by its chain alone, and parsing it into the field's declaration
  (DS-19.5) is accepted. It reads as the result. For a type that is not inline, a valid value is a
  well-formed `data:` id. An absent relation or required field counts as `null`. An outdated value does not make
  its neuron invalid.
- **DS-14.20** In an inline field whose `@was` names a type that is not inline, a well-formed
  `data:` id is outdated whatever the new type accepts. Its input is the instance of the neuron
  it names. When that neuron is missing or not valid, or the input is refused, the field reads
  `null` and is reported like a dangling relation. The state of the neuron holding it never
  depends on that (DS-12.9).
- **DS-14.21** On the next write an author makes to the neuron, an outdated value of an inline field
  is replaced by its result, unless DS-14.20 reads it as `null` or reading it ran the `core:null`
  key (DS-19.13). The latter, and an outdated value of a relation, stay until a write sets that
  field or an author saves the neuron (DS-18.10). A core MUST NOT replace either on its own (DS-3.11).
- **DS-14.22** A core MUST be able to list, before an update to a definition, the neurons of its copy
  whose values would be outdated, invalid or unresolved after it.
- **DS-14.23** When a write changes the type of a field in a data neuron's own `@fields`, its value
  is parsed into the new type in the same write. No `@was` is added.
- **DS-14.24** A value that is neither valid nor outdated because parsing it was refused for a
  missing definition (DS-19.21) makes its neuron unresolved (DS-3.9).
- **DS-14.25** When the type of a field, or a definition in the type's chain, is missing from the
  copy, the value is judged by its form:
  - a well-formed `data:` id is treated as a dangling relation;
  - `null` or an absent value in a nullable field has no effect on the state;
  - `null` in a field that is neither nullable nor has `@was` makes the neuron invalid;
  - anything else makes the neuron unresolved.

### Collections

- **DS-14.26** A `core:list` is a **collection**. It does not implement `core:primitive`, so it is never the
  type of an inline field. A relation MAY name it (§15).
  There is no collection with keys: a neuron's fields, an inline dictionary, or a list whose items have an
  indexed key field (DS-20.24) take its place.
- **DS-14.27** A list is a data neuron that holds its settings, such as `@items_extend`, and none of its
  items. Each item is a neuron of its own, linked to the list as §22 says. A neuron reaches a list
  through a relation (§12).

### Examples

The primitives below are specified in §21.

```json
{ "_id": "def:9a1e0c44-…", "@name": "person",
  "@fields": {
    "first_name": "core:string",
    "nickname": { "@extends": "core:string", "@nullable": true, "@max": 40 },
    "country": { "@extends": "core:string", "@default": "MX", "@max": 2 },
    "tags": { "@extends": "core:inline-list", "@items_extend": "core:string", "@max_items": 10 } } }
```
Valid: shorthand and full declarations; `tags` is an inline list bounded by `@max_items`.

```json
{ "_id": "def:4d02…", "@extends": "core:string", "@name": "short text", "@max": 254 }
```
Valid: a custom primitive that only sets a parameter (DS-14.6).

```json
{ "_id": "def:4d02…", "@extends": "core:string", "@name": "country", "@max": 2, "@default": "MX" }
```
Valid: a field of type `country` reads `MX` until it is set. The declaration `country` in `person` above,
with a name of its own.

```json
{ "_id": "def:4d02…", "@extends": "core:string", "@name": "country", "@fields": { "@max": { "@default": 2 } } }
```
Invalid: a primitive holds its parameters and `@default` at its root, and declares no fields (DS-14.6).

```json
{ "_id": "def:4d02…", "@extends": "core:string", "@fields": { "domain": "core:string" } }
```
Invalid: a custom primitive declares no fields (DS-14.6).

```json
{ "first_name": { "@extends": "core:string", "max": 40 } }
```
Invalid declaration: `max` is not a declaration key or parameter; the parameter is `@max`
(DS-14.9).

```json
{ "_id": "def:7c31…", "@extends": "def:9a1e0c44-…", "@name": "mexican_person",
  "@fields": { "first_name": { "@default": "Juan" }, "nickname": { "@default": "Juanito" } } }
```
Valid: a sub-definition giving defaults to inherited fields without redeclaring them (DS-14.13). Its
implementations read `first_name` as `"Juan"` until they store one (DS-8.16), and `nickname` stays
nullable with `@max` 40.

```json
{ "_id": "def:7c31…", "@extends": "def:9a1e0c44-…", "@name": "mexican_person",
  "@fields": { "first_name": { "@default": "Juan", "@max": 20 } } }
```
Refused: anything but `@default` in an entry for an inherited field is a redeclaration (DS-8.11).

```json
{ "_id": "def:7c31…", "@extends": "def:9a1e0c44-…", "@name": "mexican_person",
  "@fields": { "frist_name": { "@default": "Juan" } } }
```
Invalid: no definition in the chain declares `frist_name`, and an entry without `@extends` never declares a
field (DS-14.13).

```json
{ "_id": "def:7c31…", "@extends": "def:9a1e0c44-…", "@name": "american_person",
  "@fields": { "country": { "@default": "USA" } } }
```
Refused: `country` is a `core:string` with `@max` 2 in `person`, and `"USA"` is parsed into that declaration
(DS-14.13).

```json
{ "_id": "data:2b8f…", "@extends": "core:theme-dark", "@accent": "#e4572e" }
```
A custom theme: dark, with `@accent` replaced (DS-7.8).

```json
{ "_id": "data:2b8f…", "@extends": "def:9a1e0c44-…", "nickname": "a very long nickname that goes past forty" }
```
A local write with this value is refused: it is longer than `@max` (DS-21.7). Received from another copy,
it is invalid (DS-14.11). With `"@slice": 40` in the declaration, a local write stores its first 40
characters (DS-14.10).

Also to cover: `null` written to `first_name` (refused unless a pipeline turns it into a value);
a `person` list holding 100,000 people (a `core:list` data neuron, with a person and an entry for each, never
one array); a `core:timestamp` field, not nullable and with no `@default`, missing from a new neuron
(refused, DS-14.15) or added to `person` later (its neurons are invalid until it is set, DS-8.18); a
field of a string with `@options` and no `@default` of its own (required, as every text without one is, DS-21.1).

```json
{ "_id": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d10", "@extends": "core:string", "@name": "position",
  "@options": ["engineer", "designer"], "@default": "engineer",
  "@from": { "core:string": { "@extends": "core:parse-values", "@values": [
    { "@equals": "Eng", "@then": "engineer" } ] } } }
```
```json
{ "position": { "@extends": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d10", "@was": ["core:string"] } }
```
`position` was a string and is now one of a closed list (DS-14.17). A stored `"engineer"` is valid, a
stored `"Eng"` is outdated and reads `"engineer"`, and a stored `"Boss"` is invalid. With
`"@returns": ["@self", "core:null"]` in the conversion and `"@use_default_on_null": true` on `position`, `"Boss"`
would read the default, `"engineer"`, or `null` if the field is nullable (DS-17.13, DS-19.26), and stay stored until
`position` is set or the neuron is saved (DS-14.21). Without `@use_default_on_null`, `core:null` gives `null`, which
the field refuses, and `"Boss"` stays invalid.

```json
{ "_id": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d12", "@extends": "core:string", "@name": "job",
  "@options": ["software_engineer", "product_designer"], "@default": "software_engineer",
  "@from": {
    "core:string": ["def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d10"],
    "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d10": { "@extends": "core:parse-values", "@values": [
      { "@equals": "engineer", "@then": "software_engineer" },
      { "@equals": "designer", "@then": "product_designer" } ] } } }
```
```json
{ "position": { "@extends": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d12",
                "@was": ["core:string", "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d10"] } }
```
A second change. A stored `"Eng"` is read as a `position` first, `"engineer"`, which re-enters as
`"software_engineer"` (DS-19.12). A stored `"engineer"` matches both keys, and `position`'s wins
(DS-19.8).

```json
{ "_id": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d11", "@name": "employee",
  "@fields": {
    "name": "core:string",
    "boss": { "@extends": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d11", "@nullable": true,
              "@was": ["core:string"] } },
  "@from": { "core:string": { "@extends": "core:parse-into-field", "@field": "name",
                               "@null_when": ["", "-"] },
              "core:null": ["@self"] } }
```
`boss` was a string and is now a relation. A stored `"Ana"` reads as a draft employee named Ana, so
`${boss.name}` reads `Ana`; a stored `""` reads as `null`; a `data:` id is the relation itself.

```json
{ "boss": { "@extends": "core:string", "@nullable": true,
            "@was": ["def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d11"] } }
```
The way back. A stored `data:` id reads as the employee's text, since `core:string`
converts `core:neuron` (DS-17.19).

Also to cover: a nullable field made required with no default (refused) and with
`@use_default_on_null` (accepted, `@was: ["core:null"]`); a relation whose type has not arrived
(dangling, DS-14.25); text in a field whose type has not arrived (unresolved).

### Rationale

- **DS-14.3, DS-14.26, DS-14.27** A list inside a neuron grows toward the size limit (DS-5.6), and
  two copies appending to it offline conflict: one revision wins and the other's items are lost.
  Items as neurons of their own never conflict with each other and have no size limit.
- **DS-14.5** One rule for every reader, person or agent: `@` means the core defined it, no `@`
  means an author did. Parsers, their parameters and core functions are all written with `@`.
- **DS-14.6** Without code (DS-6.1), the only thing a custom primitive can add is configuration.
  It reads like a field declaration with a name, so both are written the same way.
- **DS-14.15** A made-up time or option would look like something an author wrote.
- **DS-14.10, DS-14.11** A local write can normalize what an author typed. A value from another
  copy cannot be normalized without changing a neuron behind an author's back (DS-3.11), so it is
  checked instead. "Unchanged by the pipeline" is the one test that gives every copy the same
  verdict.
- **DS-14.13** A primitive is one value and has one default. Any other definition has fields, and a default
  for each. Definitions hold no field values (DS-8.12) and cannot redeclare fields (DS-8.11).
  An override sets a value for what a definition inherits, which is what light and dark need, without
  either. One way to write a default keeps what any author or code agent writes the same, and an entry
  without a type that could silently become a new field would hide typos.
- **DS-14.17, DS-14.19** Old values stay readable when a field's type changes, on copies that have
  not seen the change and in neurons nobody has touched. Converting on read writes nothing, and
  every core gets the same result.
- **DS-14.18** Without the list, any value a permissive type can convert would be valid, and a
  mistake could not be told from an older form.
- **DS-14.20** Text that looks like an id would otherwise be shown as the id.
- **DS-14.21** Replacing a relation's old text creates a neuron. Doing it on any write would create
  one per neuron that names the same person, on every copy.
- **DS-14.22** A conversion that exists may still refuse some values (`"Boss"`). Seeing them first
  lets an author complete it.
- **DS-14.25** A missing definition could be either kind. The form of the value is enough to keep a
  missing target from freezing every neuron that points at it.
- **DS-14.14** A generated value computed on read would differ between reads and copies. `null`
  until the next write keeps reads the same everywhere and writes nothing on its own.

### Deferred

- More UI inputs (DS-23.26), and formatted text. → the core UI.
- The same field with a new meaning and an unchanged type (cents to euros) cannot be detected. A
  new field is the way.

## §15 Declaring relations

A relation's declaration is a field declaration (DS-14.8). It names the definition its target must
implement, whether the relation may be empty, and any settings the target must hold. A core can
also follow relations backwards.

### Declarations

- **DS-15.1** A relation's declaration has no `@default`.
- **DS-15.2** A full declaration MAY hold **target conditions**: core-reserved fields of the
  target definition's shape, each with a value, such as `@items_extend` on a `core:list` target.
  A target meets the conditions when, for each one, the value it reads for that field (DS-8.16)
  equals the condition's value.
- **DS-15.3** A target condition that is not a core-reserved field of the target definition's shape
  makes the declaration invalid.

### Targets

- **DS-15.4** A relation's target definition is a definition (`core:` or `def:`). `core:neuron`
  as the target accepts any data neuron. A singleton definition as the target accepts its
  singleton neuron. `core:def` is never a target.

### Empty relations

- **DS-15.5** A relation whose declaration is not nullable MUST hold a `data:` id. A data neuron
  where it is absent or `null` is invalid, and a core MUST refuse a local write, including the
  one that creates the neuron, that leaves it so. A dangling relation still holds an id, and an
  outdated one that reads as a draft is not empty, so both meet this rule.
- **DS-15.6** In a nullable relation, `null` and an absent key both mean the relation is empty.

### Core relations

- **DS-15.7** Core definitions declare relations whose names start with `@` (DS-12.2), such as
  `@parent` and `@logs` on `core:neuron` (§20). A neuron stores them at its root under the same names.

### Reverse lookup

- **DS-15.8** A core MUST be able to return, from its copy, every neuron that holds a given
  id in a relation, in a field whose type is missing (DS-14.25) or as an outdated value
  (DS-14.20), with the name of each field that holds it. An id in any other inline field does not
  count. This works whether or not a neuron with that id is in the copy. The result reflects the copy at that moment (DS-9.3). How the
  core indexes this is not specified.

### Changing a declaration

- **DS-15.9** Changing a relation's declaration follows DS-8.18. Making it non-nullable follows
  DS-14.17. Changing its target definition to another that is not inline, or its conditions, makes
  the relations that no longer match dangling (DS-12.9), never invalid.

### Examples

```json
{ "_id": "def:9a1e0c44-…", "@name": "person",
  "@fields": {
    "mother": { "@extends": "def:9a1e0c44-…", "@nullable": true },
    "employer": "def:5f10…" } }
```
`mother` may be empty; `employer` must hold an id (DS-15.5).

```json
{ "_id": "def:6a7e…", "@name": "orphanator",
  "@fields": { "person_list": { "@extends": "core:list", "@items_extend": "def:9a1e0c44-…" } } }
```
`person_list` accepts only a list neuron whose `@items_extend` is `person` (DS-15.2).

```json
{ "_id": "def:6a7e…", "@fields": { "person_list": { "@extends": "core:list", "@max": 10 } } }
```
Invalid: `@max` is not a field of `core:list` (DS-15.3).

```json
{ "_id": "def:6a7e…", "@fields": { "shape": "core:to-string-template" } }
```
Invalid: a field's type is a primitive or is not inline (DS-14.2).

```json
{ "_id": "data:2b8f…", "@extends": "def:9a1e0c44-…", "mother": null }
```
Refused on creation: `employer` is not nullable and is absent (DS-15.5). `mother` being `null` is
fine (DS-15.6).

Also to cover: two definitions whose non-nullable relations point at each other (neither data
neuron can be created first, so one function creates both, DS-24.16); a reverse lookup for a deleted mother (still returns her children, DS-15.8), and for the mother of a
deleted child (leaves the child out, DS-20.18); a list
whose `@items_extend` changes, after which `person_list` relations to it are dangling (DS-15.2,
DS-12.9).

### Rationale

- **DS-15.1** A default for a relation would have to be one specific neuron, chosen when the
  definition was written. Nothing in a definition can know that neuron.
- **DS-15.2** "A list of persons" is the common case. Stating it in the declaration avoids a
  definition whose only purpose is one setting.
- **DS-15.5** A required relation that could be empty would make "required" mean nothing. A
  dangling one still records the author's intent, and replication can make any relation dangle.
- **DS-15.3** `@max` on an inline field and `@items_extend` on a relation read the same: one sets an
  inline value's parameter, the other requires it of the target.
- **DS-15.8** Children of a mother, the neurons a delete will leave dangling, and the items of a
  list all need the same question answered backwards.
- **DS-15.9** A relation's state never depends on another neuron's content (DS-12.9), so a
  changed target can only make it dangle.

## §16 Representations

`@from` (§17) says which definitions something can be made from, and `@to` says which it can become.
Each key of `@to` is the id of a definition, and what it gives is a representation: a person as an
email, a moment as a year. `core:string` is the default one, shown when no key is named. A
representation is computed when read and never stored. The UIs among the keys are specified in §23. This section also specifies member paths, which name
representations, and the labels a core UI shows.

### The `@to` object

- **DS-16.1** A representation is computed when read. It is never stored and never written.
- **DS-16.2** `@to` is an object. Each of its keys is the `core:` or `def:` id of a primitive other than
  `core:null`, or of a definition that is not inline, or of a UI definition, whose value DS-23.5 specifies.
  The `@to` of a definer follows DS-26.2 instead. Any other value is one of:
  - a member path (DS-16.16), as a string: its result;
  - a conversion in object form (DS-17.11), whose input is the neuron or the value. It MUST NOT hold
    `@returns`, and its kind is not `core:parse-switch`, since the key says the output.
  An object holding any other key or value is invalid. A key whose definition is missing from the copy
  does not change the state of the neuron holding it, nor of its implementations.
- **DS-16.3** A core definition MAY write an entry of `@to` in code (DS-6.1), such as `core:year` on
  `core:timestamp`. In its stored form (DS-5.3) such an entry is an object with `@reads` (DS-17.9).
- **DS-16.4** Definitions, custom primitives included, MAY hold `@to`. A data neuron MAY hold its own, which
  applies to it only (DS-8.9) and comes before those of its chain (DS-9.6).
- **DS-16.5** The `@to` of a definition applies to the neurons that implement it or, when it is inline, to its
  values, and never to the definition. To a definition itself applies that of `core:def`, and that of
  `core:neuron` for the keys `core:def` does not hold.
- **DS-16.6** In the `@to` of a primitive, every path is an input path (DS-17.23), on the value. In any other,
  it is a member path.
- **DS-16.7** An entry is unusable when its kind cannot read the neuron or the value, when it gives an object
  of fields to a primitive that does not take one, or when it names a field missing from
  the shape of the key's definition. A core MUST refuse a local write of a neuron whose own entries are
  unusable. One that became unusable otherwise returns an error when it is evaluated.
- **DS-16.8** A representation depends only on the value or the neuron it shows, the neurons its paths
  reach, and their definitions: no clock, language or time zone. Showing a value in the reader's
  language and time zone belongs to the core UI.
- **DS-16.9** Evaluating a path or a representation has a step budget (DS-13.8) of 1,000. Each path
  segment, each index, each part of a template, each representation evaluated and each step of parsing
  a result (DS-19.17) is one step, and what it evaluates counts toward the same budget. A result longer
  than 100,000 characters is an error.

### Text

- **DS-16.10** The representation under `core:string` is the **text** of a neuron or a value, and the default one:
  what is shown wherever no key is named, by a core UI, in a template (DS-16.19), and when a relation
  is shown. A `null` has none, which is written as nothing.
- **DS-16.11** `core:neuron` gives under `core:string` its id, so a data neuron shows its id unless its chain or
  its own `@to` sets another text; a widget gives its `@name` (DS-28.1). A definition's
  `@name` (DS-20.5) names the definition, and is no default of its neurons'. `core:def` gives the definition's `@name` when it holds one, and
  its id otherwise. Under `core:def-name`, a data neuron gives the `@name` of the nearest definition in its chain that
  has one, or `null`: what kind of thing it is, in words, such as "Folder".
- **DS-16.12** `core:primitive` gives under `core:string` a string as it is, a number as DS-21.17 writes it, a
  boolean as `true` or `false`, a list as the texts of its items joined by `, `, and a dictionary as
  RFC 8785 writes it. A custom primitive MAY replace it.

### Converting

- **DS-16.13** **Converting** a neuron or a value to a definition B evaluates the entry under the key B, its own
  or inherited (DS-9.6). What that gives becomes the result:
  - `null` stays `null`;
  - a neuron that implements B is the result itself;
  - anything else is parsed into B (DS-19.1), configured by B's chain alone, so the result is a value
    that is valid for B or, when B is not inline, a draft. For `core:string` itself, `@multiline` is
    `true` and `@max` is 100,000.
  When it is refused, the evaluation returns an error (DS-13.9).
- **DS-16.14** A key that is a UI definition is converted as §23 says. DS-16.9, DS-16.13 and DS-16.7 do not apply to it.
- **DS-16.15** Only a key that is exactly B converts to B. Without one, the evaluation returns an error, even
  when another key's definition extends B.

### Member paths

- **DS-16.16** A **member path** is one or more segments separated by `.`, or `@` alone, which is the thing it
  starts at. A segment is a name (DS-12.1), a core name (DS-12.2) or an id. It MAY have a **call** after it, and
  indexes after that:
  `path = "@" / segment *( "." segment )`, `segment = ( [ "@" ] name / id [ call ] / id "[]" / id "<" id ">" ) *( index )`,
  `call = "(" [ argument *( "," argument ) ] ")"`, `argument = name ":" ( literal / path )`,
  `index = "[" ( integer / string ) "]"`, where `id` is a `core:` id (DS-10.5) or a `def:` id (DS-11.1),
  `literal` is a JSON string, a JSON number, `true`, `false` or `null`, `integer` matches
  `^(0|-?[1-9][0-9]*)$` and `string` is a JSON string. Spaces MAY stand around the tokens of a call, and nowhere
  else. A name is given once in a call. A segment without a call **reads** what is stored; one with a call
  **computes**. `id[]` and `id<id>` name the fields keyed by those types (DS-14.8), are read, and take no call.
  `T[n]`, an id followed by an integer index, is `T[][n]` when a value of `T` takes no integer index (DS-16.17), so
  `core:string[0]` is item 0 of the field `core:string[]`. When a value of `T` takes one, it is the field `T`, then
  the index. A string index has no such form: `V["k"]` is never `V<K>["k"]`.
- **DS-16.17** A core evaluates a path from a starting neuron, one segment at a time, looking each name up in
  the current namespace (DS-9.7):
  - a **relation**, named by its name or by the id that keys it (DS-14.8), moves to its target, or to its draft
    when it is outdated (DS-14.19). If the relation is empty or dangling, the path's result is `null` and
    evaluation stops;
  - an **inline field**, named the same way, gives its value;
  - an **id with a call** converts what the path has reached to that definition (DS-16.13, and DS-23.4 for a UI),
    with the arguments of the call as its inputs. A result that is a neuron or a draft is moved to. A `null` stops
    evaluation. A conversion takes no inputs unless this specification gives it some, as DS-23.6 does to a UI,
    and an argument it does not take is an error;
  - an **argument** that is a path starts where the path holding it starts, and gives its result: a value as it
    is, a neuron by its id;
  - an **index** takes one thing out of what comes before it. An integer gives an item of a list that a
    path reached (DS-22.14), and moves to it, or an item of an inline list: `[0]` is the first and
    `[-1]` the last. A string gives the value of that key of an inline dictionary. When there is
    nothing there, the path's result is `null` and evaluation stops. A value takes an integer index when its
    definition implements `core:list` or `core:inline-list`, or is `core:primitive` or extends it with no other
    `core:` definition between them. That depends on the definition alone, never on the other fields of the
    namespace;
  - after a value, the next segment MUST be an id with a call, such as `born_at.core:year()`;
  - inside a UI, the first segment MAY be the name of an item (DS-23.22);
  - a field with a call, any other segment or index, including a name that is not in the namespace, makes the
    evaluation return an error (DS-13.9).
  Where text is needed, a path gives the text of its result (DS-16.10).
- **DS-16.18** The name of a function, or the id of a function definition, with an empty call, is only the last
  segment of a function path (DS-24.8). In any other path it is an error, and so is a function named without a
  call.

### String templates

- **DS-16.19** `core:to-string-template` is a conversion kind (DS-17.10) with one parameter of its own,
  `@expression`, and gives a string. The expression is literal text except for:
  - `${path}`, replaced by the text (DS-16.10) of the path's result;
  - `$${`, replaced by a literal `${`.
  The paths are member paths in the `@to` of what is not a primitive, and input paths (DS-17.23)
  anywhere else, where a template with paths that all give `null` gives `null`. A `}` inside the string
  of an index does not close the `${`. An `@expression` with a `${` that has no closing `}`, or whose
  content is not a path, is not a valid value (DS-14.11). Whether each name in a path exists is checked
  only when the template is evaluated.

### Labels

- **DS-16.20** Every member has a **label**: the `@label` its declaration gives, or else a label
  derived from its name by removing a leading `@`, splitting at `_`, capitalizing the first letter
  of each word, and joining the words with single spaces. A field keyed by an id is labelled by the text of
  its definition instead (DS-16.21). A shorthand declaration has no `@label`. No core definition declares a
  member or parameter named `@label`.
- **DS-16.21** The label of a representation is the text of the definition that is its key (DS-16.11).
- **DS-16.22** A path that goes on past a value of a type that implements `core:data-neuron-id` follows it to the
  neuron it names, as it follows a relation: on a router, `${core:data-neuron-id.core:string()}` is the text of the
  neuron it shows. So does a path past a value of a type that implements `core:local-neuron-id` (DS-29.12). A step's
  path that ends at such a value runs its function on that neuron: `gone.core:workspace-id.@delete()` forgets the
  workspace a tab names. An id that names no neuron ends the path with `null`. A path that ends at the value gives the
  id itself.

### Examples

```json
{ "_id": "def:5c10aa7e-2b94-4f0d-8c3e-7d1f60b2a911", "@extends": "core:string", "@name": "Description",
  "@description": "One sentence about a neuron, for a card or a search result." }
```
```json
{ "_id": "def:9a1e0c44-…", "@name": "person",
  "@fields": { "first_name": "core:string", "last_name": "core:string",
               "mail": { "@extends": "core:email", "@nullable": true },
               "born_at": { "@extends": "core:timestamp", "@label": "Birthday" },
               "mother": { "@extends": "def:9a1e0c44-…", "@nullable": true } },
  "@to": {
    "core:string": { "@extends": "core:to-string-template", "@expression": "${first_name} ${last_name}" },
    "core:email": "mail",
    "def:5c10aa7e-2b94-4f0d-8c3e-7d1f60b2a911": { "@extends": "core:to-string-template",
      "@expression": "${core:string()}, born ${born_at.core:year()}, mother: ${mother}" } } }
```
Description is a type of its own, so a company or an invoice can have one too. With `5c10…` for its id:

| path, for David with mother Ana López | result |
| --- | --- |
| `core:string()` | `David Hdz` |
| `def:5c10…()` | `David Hdz, born 1990, mother: Ana López`, whose label is `Description` |
| `core:email()` | his `mail`, or `null` |
| `core:url()` | an error: there is no such key (DS-16.15) |
| `core:email().core:url()` | `mailto:…`: an email has that key (DS-21.26) |
| `mother.core:email()` | Ana's email, or `null` with no mother |
| `mother.mother.def:5c10…()` | his grandmother's description |

Labels of fields: `first_name` → "First Name", `born_at` → "Birthday".

```json
{ "_id": "def:9a1e0c44-…", "@to": { "core:string": "def:5c10aa7e-2b94-4f0d-8c3e-7d1f60b2a911()" } }
```
A person is shown by its description: a key may point at another (DS-16.16). That description can then
not use `${core:string()}`, which would reach itself (DS-13.7).

```json
{ "_id": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d07", "@name": "crm_contact",
  "@fields": { "name": "core:string", "crm_id": "core:string" },
  "@to": { "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d08": {} } }
```
A contact as a `person`: a draft with the fields both have (DS-17.17).

```json
{ "_id": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d31", "@extends": "core:decimal", "@name": "Price", "@decimals": 2,
  "@to": { "core:string": { "@extends": "core:to-string-template", "@expression": "$ ${@}" } } }
```
Reads `$ 12.5` wherever a price is shown. The stored value is `"12.5"`.

```json
{ "@expression": "Price: $${amount}" }
```
Reads `Price: ${amount}`: the escape is literal text.

```json
{ "@expression": "Hello ${first_name" }
```
Invalid value: `${` has no closing `}` (DS-16.19).

```json
{ "@to": { "core:string": { "@extends": "core:to-string-template", "@expression": "${mother.first_name.last_name}" } } }
```
Evaluation error: after the value of `first_name` comes a name (DS-16.17).

Also to cover: a data neuron with its own `core:string` (DS-16.4); a definition created from it carrying
it (DS-8.23); a data neuron with no text in its chain but `core:neuron`'s (shown by its id); a text of
5,000 characters in three lines (kept as it is, DS-16.13); the
definition `person` shown as `person` (DS-16.5); a dangling `mother` read by `${mother.last_name}`
(empty); `"core:email": "first_name"` for `David` (an error: not an email, DS-16.13); a key pointing at
itself (an error, DS-13.7); a key whose definition has not arrived (an error, and the neuron stays
valid, DS-16.2).

### Rationale

- **DS-16.2** One shape for `@from` and `@to` is one thing to learn, and one family of kinds serves both.
  An output keyed by a definition has a type, a name and a description, and means the same wherever it
  appears. A UI can ask any neuron for its description without knowing what it is.
- **DS-16.10** One key for "how this looks by default" lets a core UI show any neuron, in a list
  or at the end of a relation, without knowing its definition.
- **DS-16.11** What a data neuron is called comes from its own data, such as a person's first and
  last name. Only a definition needs a name of its own.
- **DS-16.13** The usual limits of `core:string` are for a field. A long text has to be shown whole. A key that could give something else than its definition would only be a name.
- **DS-16.15** Several keys can extend one definition, and choosing between them would be a guess.
- **DS-16.17** Stopping at an empty relation instead of failing lets templates show partial
  data, which is the common case with optional relations.
- **DS-16.19** Templates are the main way authors build text. A grammar this small has nothing in
  it to run (DS-13.4).
- **DS-16.16, DS-16.17** A path reads unless it says that it computes: `born_at` is what is stored, and
  `born_at.core:year()` is worked out. So a field and a representation under one id never meet, and a reader of a
  template sees which parts cost something. Arguments are literals or paths, never expressions, so the grammar stays
  one to walk (DS-13.4).
- **DS-16.16** `T[n]` is short for `T[][n]` only when `T` itself takes no integer index. A string or a single
  relation can never be indexed, so the short form has one meaning, and adding a field `T` next to `T[]` never
  changes what a template reads. Where `T` takes an index, as a list does, the long form stays, and so does it for
  dictionaries, since `V<core:string>` and `V<core:email>` can both exist.
- **DS-16.20** Names are keys and never change for display (DS-12.4). A derived label covers most
  members; `@label` covers the rest without renaming anything.

### Deferred

- More conversion kinds and core types to convert to, added on demand (DS-10.7).
- Labels in other languages. Not yet specified.

## §17 Parsers

A parser is code that converts, changes or refuses a value. Only the core library has parsers.
Definitions say in `@from` which inputs they can be made from and what holds once a value has
their own form. Parsing itself is specified in §19.

### Where parsers live

- **DS-17.1** A parser is code in a core definition. A dataset neuron configures parsers only by
  setting parameters: in a field declaration (DS-14.8), at the root of a custom primitive
  (DS-14.6), or in the `@from` of a definition (DS-17.6).
- **DS-17.2** A parser's name is a core name (DS-12.2), such as `@max` or
  `@remove_any_other_special_characters`. A parser MAY have the same name as a parameter it reads. Parsers
  are not members, so DS-9.7 does not apply to their names.
- **DS-17.3** Two parsers in one chain MUST NOT have the same name.

### Parameters

- **DS-17.4** Every value set for a parameter MUST be valid for its declaration (DS-14.11).
  Otherwise the neuron holding it is invalid.
- **DS-17.5** Parameters are the only way to switch a parser on or off. An optional parser is
  controlled by a boolean parameter whose default is `false`, or by a nullable parameter whose
  default is `null`. At that default, the parser passes its input on unchanged.

### The `@from` object

- **DS-17.6** `@from` is an object. Each of its keys is one of:
  - `@self`: an array, what runs on a value already in the definition's own form (DS-19.4);
  - a `core:` or `def:` id: a **conversion**, how to read an input of that definition. The id
    names a primitive or a definition that is not inline.
  An object holding any other key is invalid. A key or a returned definition (DS-17.12) missing
  from the copy does not change the state of the definition holding it, nor of its
  implementations.
- **DS-17.7** Core definitions and custom definitions that are not inline MAY hold `@from`. A custom
  primitive MAY hold it without `@self`. A data neuron MUST NOT hold it.
- **DS-17.8** A definition inherits the conversions of its chain. For one key, the definition
  nearest to it wins. `@self` is never replaced: DS-19.22 and DS-17.27 say how it accumulates.
- **DS-17.9** In the stored form of a core primitive (DS-5.3), `@self` is an array with one object
  for each parser the primitive itself defines, in the primitive's own order: `@parser`, its name,
  and `@reads`, an array of the parameter names it reads. A conversion of `@from` written in code is an
  object with `@reads` and, unless it is `["@self"]`, `@returns` (DS-17.12). The code is left out.
  Each name in `@reads` is a parameter of the primitive or of one in its chain.

### Conversions

- **DS-17.10** A **conversion kind** is a core definition that implements `core:conversion`. The same kinds
  serve `@from` and `@to` (DS-16.2). The ids of conversion kinds and neuron parser kinds (DS-17.25)
  start with `core:parse-` or `core:to-`, and no other core definition's id does.
- **DS-17.11** A conversion in a custom definition is an object with `@extends` (required), a
  conversion kind's id, and the kind's parameters. `{}` means
  `{ "@extends": "core:parse-fields" }`. In `@from`, a conversion written as a string means
  `{ "@extends": "core:parse-value", "@value": <the string> }`, and one written as an array means
  `{ "@extends": "core:parse-unchanged", "@returns": <the array> }`. A conversion holding any other
  key is invalid.
- **DS-17.12** `@returns` says what the result of a conversion of `@from` may become. It is a non-empty array
  without duplicates, `["@self"]` when absent, tried in order (DS-19.11). Each entry is one of:
  - `"@self"`: the definition being parsed into, which for an inherited conversion is the one
    inheriting it;
  - the id of a **returned definition**, which is a primitive or is not inline. The result becomes
    an input of that definition and re-enters through the key that names it. Re-entering is allowed
    only when the definition being parsed into has that key, its own or inherited, for exactly that
    id, and never when it is the conversion's own key;
  - `"core:null"`, only as the last entry: what no other entry fits, and what a kind has nothing to
    give for (DS-17.13), becomes `null` and goes to the `core:null` key.
- **DS-17.13** A conversion kind has nothing to give when its input equals no `@equals` (DS-17.20), no
  case holds (DS-17.21) or an evaluation fails (DS-17.23). It then gives `null` when `core:null` is in `@returns`, and rejects the
  input otherwise.
- **DS-17.14** `core:parse-unchanged` has no parameters of its own. It gives its input as it is.
- **DS-17.15** `core:conversion` has two parameters, so every kind has them: `@returns` (DS-17.12) and
  `@null_when`, an array of JSON values, empty when absent. An input equal to one of them gives `null`, and the kind does not
  run.
- **DS-17.16** `core:parse-into-field` has one parameter, `@field`, a field name. It gives an
  object holding the input under that name.
- **DS-17.17** `core:parse-fields` has no parameters of its own. From a neuron or a draft, it gives an
  object with every author field whose name is in both its shape and the shape of the
  entry of `@returns` being tried or, in `@to`, of the key's definition, each with the value the input reads for it. A relation's value is its id.
- **DS-17.18** `core:parse-map` has one parameter, `@map`: a non-empty object from field names to
  either a path or a `core:to-string-template` in object form, without `@returns`, evaluated on the
  input. It gives an object with each result under its name. Its paths are input paths in `@from`, and
  as DS-16.6 says in `@to`.
- **DS-17.19** `core:parse-value` has one parameter, `@value`, an input path (DS-17.23). It
  gives its result alone, so it is how a custom primitive reads a neuron or an object.
  `core:string` converts `core:neuron` to its text (DS-16.10).
- **DS-17.20** `core:parse-values` has one parameter, `@values`: a non-empty array of objects with
  `@equals` and `@then`. The first whose `@equals` is the same JSON value as the input gives its
  `@then`.
- **DS-17.21** `core:parse-switch` looks at its input and says what it is. It has one parameter,
  `@cases`: a non-empty array of objects with `@then`, an entry of `@returns` other than
  `core:null`, and one or both of:
  - `@has`: a non-empty array of input paths (DS-17.23). Each must be there, or on a neuron or a
    draft read something other than `null`;
  - `@if`: a `core:condition` (DS-25.6) on input paths.
  The first case that holds gives the input as it is, with `@then` as its type (DS-19.11).
- **DS-17.22** `core:to-choice` has two parameters: `@cases`, a non-empty array of objects with `@if`, a
  `core:condition` (DS-25.6), and `@then`; and `@else`, `null` when absent. The first case that holds gives its `@then`, and
  none gives `@else`. Each of both is a JSON value or, when it is an object with `@extends`, a conversion
  without `@returns` whose kind is not `core:parse-switch`, evaluated on the same input. Its paths are input paths in `@from`, and as DS-16.6
  says in `@to`. A path that reaches a neuron gives its id.
- **DS-17.23** An **input path** is one or more segments, and is evaluated on the input of a
  conversion:
  - on a JSON value: `path = first *( "." key / "[" ( string / integer ) "]" )`,
    `first = key / "[" string "]"`, where `key` matches `^[A-Za-z_][A-Za-z0-9_-]*$`, `string` is a
    JSON string and `integer` a non-negative array index. A segment that is not there gives
    `null` and evaluation stops. `@` alone is the whole input. In a template, an object or an
    array is an error, unless the input is a value of a primitive (DS-16.6). There `@` MAY also be
    followed by ids, each with a call, as in DS-16.17: `@.core:year()`. A key is never called;
  - on a neuron or a draft: the name of an inline field, or an id with a call, each optionally followed by ids
    with calls as in DS-16.17, or the name of a relation, which gives its id.
- **DS-17.24** A conversion is **unusable** when:
  - it names a field missing from the shape of an entry of `@returns` that is not inline, or from
    the shape of the definition its key names;
  - its kind cannot read its key, or gives an object of fields while every entry of `@returns` is
    inline, such as `core:parse-fields` on a primitive;
  - `@returns` names a definition that has no key to re-enter through (DS-17.12), `core:null`
    included, or names its own key;
  - a `@then` of its `core:parse-switch` is not in its `@returns`;
  - `@null_when` is not empty and the definition being parsed into has no `core:null` key.
  A core MUST refuse a local write of a definition whose own conversions are unusable. One made
  unusable by another definition, or received from another copy, does not make the definition
  holding it invalid. Selecting it is an integrity error (DS-19.14).

### Neuron parsers

- **DS-17.25** A **neuron parser kind** is a core definition that implements `core:neuron-parser`.
- **DS-17.26** In a definition that is not inline, each entry of `@self` is an object with
  `@extends` (required), a neuron parser kind's id, and the kind's parameters. An entry holding
  any other key is invalid.
- **DS-17.27** The entries of a definition apply to every data neuron that implements it, and not
  to the definition itself. Every entry along a chain applies: a sub-definition adds entries and
  never removes inherited ones.
- **DS-17.28** Parsing an input into a definition that is not inline runs the neuron parsers that
  apply after parsing its field values (DS-19.10). A neuron parser MAY change field values or
  refuse. A neuron follows its neuron parsers when they leave every field value unchanged,
  as read: stored, default (DS-8.16) or converted (DS-14.19).
- **DS-17.29** A neuron parser reads and changes only the field values of its own neuron. It MUST
  NOT read another neuron.
- **DS-17.30** `core:parse-when` has two parameters:
  - `@if`: a non-empty object from field names to values. It holds when every field named reads a
    value equal to the one given, compared as JSON values;
  - `@then`: a non-empty object from field names to objects of parameters. When `@if` holds, each
    field named also runs through its pipeline with these parameters in place of its own.
  Every field named MUST be in the shape, every field in `@then` inline, every value in `@if`
  valid for its field, and every
  parameter in `@then` one of the field's primitive's chain, valid for its declaration.

### Examples

```json
{ "_id": "core:string", "@extends": "core:primitive",
  "@fields": {
    "@slice": { "@extends": "core:integer", "@nullable": true, "@min": 0 },
    "@min": { "@extends": "core:integer", "@nullable": true, "@min": 0 },
    "@max": { "@extends": "core:integer", "@default": 1000, "@min": 0, "@max": 100000 } },
  "@from": {
    "@self": [
      { "@parser": "@slice", "@reads": ["@slice"] },
      { "@parser": "@max", "@reads": ["@max"] },
      { "@parser": "@min", "@reads": ["@min"] } ],
    "core:number": { "@reads": [] } } }
```
Part of `core:string` as DS-5.3 returns it; all of it is in DS-21.6 to DS-21.8. `@slice` and
`@min` do nothing while they are `null` (DS-17.5). It reads a number through a conversion in
code.

```json
{ "_id": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d01", "@extends": "core:string", "@name": "short text",
  "@max": 254, "@trim": true }
```
Valid: a custom primitive that switches on one parser and configures another.

```json
{ "_id": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d01", "@extends": "core:string", "@max": "long" }
```
Invalid: `"long"` is not valid for `@max` (DS-17.4).

```json
{ "_id": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d01", "@extends": "core:string", "@from": { "@self": [] } }
```
Invalid: a custom primitive holds no `@self` (DS-17.7).

```json
{ "_id": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d07", "@name": "crm_contact",
  "@fields": { "name": "core:string", "email": { "@extends": "core:string", "@nullable": true },
               "crm_id": "core:string" },
  "@from": {
    "core:inline-dictionary": { "@extends": "core:parse-map", "@map": {
      "name": { "@extends": "core:to-string-template", "@expression": "${firstName} ${lastName}" },
      "email": "contact.mail",
      "crm_id": "id" } } } }
```
```json
{ "_id": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d08", "@name": "person",
  "@fields": { "name": "core:string", "email": { "@extends": "core:string", "@nullable": true } },
  "@from": {
    "core:string": { "@extends": "core:parse-into-field", "@field": "name" },
    "core:inline-dictionary": { "@extends": "core:parse-switch",
      "@cases": [
        { "@has": ["firstName", "id"], "@then": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d07" },
        { "@if": { "type": "card" }, "@then": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d0f" } ],
      "@returns": ["def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d07",
                   "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d0f"] },
    "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d07": {},
    "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d0f": {} } }
```
`crm_contact` reads the CRM's JSON; `person` can be made from a string, from a CRM contact, whose
`crm_id` is left out (DS-17.17), from a `business_card` (`…0f`), or from the JSON of either, which
`core:parse-switch` tells apart.

```json
{ "_id": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d0a", "@name": "empty_employee", "@fields": { "name": "core:string" } }
```
```json
{ "_id": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d0b", "@name": "employee",
  "@fields": { "name": "core:string", "status": { "@extends": "core:string", "@default": "new" } },
  "@from": {
    "core:string": { "@extends": "core:parse-into-field", "@field": "name",
                     "@returns": ["def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d0a"] },
    "core:inline-dictionary": { "@extends": "core:parse-value", "@value": "label",
                                "@returns": ["core:string"] },
    "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d0a": {},
    "@self": [ { "@extends": "core:parse-when", "@if": { "status": "new" },
                 "@then": { "name": { "@max": 40 } } } ] } }
```
`"Ana"` gives a draft `empty_employee`, which re-enters through its key and gives the employee.
`{ "label": "Ana" }` gives a string, which re-enters through `core:string` and goes the same way. A
stored `empty_employee` starts at its key. All three end in `@self`.

```json
{ "_id": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d0e", "@name": "link", "@fields": { "url": "core:url" },
  "@from": {
    "core:string": ["core:url", "core:email", "core:null"],
    "core:email": { "@extends": "core:to-string-template", "@expression": "mailto:${@}",
                    "@returns": ["core:url"] },
    "core:url": { "@extends": "core:parse-into-field", "@field": "url" },
    "core:null": { "@extends": "core:parse-values", "@values": [
      { "@equals": null, "@then": { "url": "https://example.com" } } ] } } }
```
An email becomes a `core:url`, and that becomes a `link`: three types, each run once, though all
are strings (DS-19.15). `"hello"` is neither, so `core:null` catches it and gives the link that
appears from nowhere (DS-17.13, DS-19.13).

```json
{ "_id": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d09", "@name": "measure",
  "@fields": { "a": "core:number", "b": "core:boolean" },
  "@from": { "@self": [
    { "@extends": "core:parse-when", "@if": { "b": true }, "@then": { "a": { "@max": 100 } } } ] } }
```
```json
{ "_id": "data:8c41…", "@extends": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d09", "a": 150, "b": true }
```
Breaks the entry of its definition: with `b` true, `a` runs with `@max: 100` (DS-17.30). With `b`
false it is valid.

Also to cover: `name` renamed in a definition that `person` extends, so `@field` names a missing field
(`person` stays valid, strings are refused as an integrity error, and the next local write to `person` is refused,
DS-17.24); a sub-definition replacing the `core:string` conversion
(DS-17.8); a conversion returning a definition without a key
(unusable, DS-17.24); two
keys returning each other (integrity error, DS-19.15); a key returning itself (unusable,
DS-17.24); a path `["Content-Type"]`; `@from` on a data neuron (invalid, DS-17.7).

### Rationale

- **DS-17.1** Parsers run on every value of every neuron. They follow DS-6.1 and DS-13.2 like any
  code.
- **DS-17.2** Only the core defines parsers, yet they carry `@`: one rule for every core name (DS-14.5) is
  simpler than an exception, and an author never has to know which core names have namesakes.
- **DS-17.5** A separate list of active parsers could disagree with the parameters. One mechanism
  leaves nothing to reconcile.
- **DS-17.9** An AI agent choosing what to configure needs to see what exists, without reading
  library code.
- **DS-17.26** A rule about data belongs to its shape. A data neuron that needs one gets a
  definition (DS-8.23).
- **DS-17.27** Entries that could be removed lower in a chain would let an implementation of a
  sub-definition break the definition above it.
- **DS-17.29** A neuron's state never depends on another data neuron (DS-12.9). A rule that read
  one would break that.
- **DS-17.30** Reusing field parameters gives conditional rules without an expression language
  (DS-6.2).
- **DS-17.6** An input kind is a definition, so a kind is described, named and extended like
  anything else. Ids survive renaming a definition. `@self` stands for the definition's own id,
  which an author cannot write before the core generates it (DS-11.6). Each parameter has one owner
  (DS-8.11), so ids as keys are free to name kinds.
- **DS-17.11** A definition that describes a foreign format reads that format itself, so its
  mapping is written once for every definition made from it.
- **DS-17.18** When showing, a template shows `null` as nothing (DS-16.19). When parsing, that would turn
  unrelated JSON into blank names and accept it.
- **DS-17.24** Invalidating the definition would invalidate every neuron that implements it, while a
  conversion affects only outdated values (DS-14.19). A neuron parser checks every
  stored one, so a broken one still makes its definition invalid (DS-17.30).
- **DS-17.12** One mapping to the definition serves every input that can reach it, and a new type
  needs only the step from the type before it (DS-14.17). An array has an order, so the choice
  between what a result may become is the author's and is the same on every core. Re-entering
  needs a key, so a definition is never made from one its author did not name.
- **DS-17.15, DS-17.20** A parser must be able to handle any input. `core:null` reads `null`
  and what fits nothing else, `@null_when` gives `null`, and `core:primitive` and `core:neuron` are the keys
  for anything not read by a closer one (DS-19.7). `"core:primitive": ["core:null"]` sends all the
  rest to `core:null`.

### Deferred

- Comparisons in `@if` beyond equality, reaching keys inside an inline dictionary, and further
  parser kinds, when a real case needs one (DS-10.7).
- Reading pictures and other files, which is slow and may need a capability. → asynchronous
  functions (DS-24.24) and `capabilities.md`.

## §18 Instances

Reading stored data through its definitions gives an instance: an in-memory object with the
data, its state and what its definitions say about it. Instances are how library code, core UIs
and authors' tools use neurons. Their in-memory form is up to each implementation.

### Kinds

- **DS-18.1** Reading a neuron gives a **neuron instance**: its id, its revision, its state
  (DS-3.9), its field values with defaults (DS-8.16) and outdated values converted (DS-14.19),
  which relations dangle (DS-12.9), its representations, and its functions. Definitions and data neurons both give one.
- **DS-18.2** Reading a field of a neuron instance gives a **value instance**: the value, the
  field's primitive with the parameters that apply, and the neuron and field it came from. A value
  instance has no id and is not a neuron (DS-14.1). The representations and functions of a
  primitive apply to value instances.
- **DS-18.3** The instance of an invalid neuron also reports every rule the neuron breaks and
  where. Reading an unresolved neuron gives what DS-3.15 returns, and nothing else.

### Data

- **DS-18.4** An instance shows stored values as they are stored. An outdated value (DS-14.19) reads
  as its result, which is theoretical (DS-18.7), and the instance reports the stored one with it. Judging a value (DS-14.11) MUST
  NOT replace it with the pipeline's result.
- **DS-18.5** A neuron instance holds one revision of its neuron and does not change when the
  neuron does. Definitions and related neurons are looked up in the copy at the moment they are
  used (DS-9.3).
- **DS-18.6** Instances exist only in memory. They MUST NOT be stored or replicated. How long one
  lives, and whether two reads share one, is not specified.

### Theoretical content

- **DS-18.7** An instance's **theoretical content** is what it reads beyond what is stored: the results
  of outdated values, its theoretical neurons, and the edits made to it. It reads and behaves as if
  it were stored: representations and member paths use it. An instance MUST be able to say which of
  its content is theoretical.
- **DS-18.8** A **theoretical neuron** is a draft with a neuron instance of its own: its definition,
  fields and representations, with no id and no revision. It belongs to one relation of one neuron,
  its **owner**, or to none when it is a new neuron. The same value in two neurons, or in two
  relations of one, gives two theoretical neurons. A new one starts from a parsed input, or from its defaults
  alone, and then MAY lack required fields and relations until it is saved. Saving it parses the required
  relations it lacks as `null` (DS-19.10). Theoretical neurons MAY hold
  others, within DS-19.16. A core MAY parse one only when it is first read.
- **DS-18.9** An author MAY edit an instance: set its fields, and those of the theoretical neurons it
  holds, at any depth. Each value is parsed (DS-19.19, DS-19.5) when it is set, and one that is
  refused leaves the content as it was. Neuron parsers, required fields and required relations are checked on saving,
  so an edit MAY break them on the way. An edit stores nothing, and no other instance sees it. A
  relation set to another neuron or to `null` drops the theoretical neuron it held.
- **DS-18.10** **Saving** an instance writes it as a whole:
  1. the revision is checked (DS-18.18);
  2. every theoretical neuron it holds becomes a data neuron with a new id (DS-11.3, DS-11.5), the deepest
     first, and the relation of its owner takes that id;
  3. the results of outdated values replace the stored ones, unless DS-14.20 reads them as `null`,
     and edits are stored. Defaults are not (DS-8.16).
  Every neuron is parsed and checked (DS-8.15, DS-12.8) before anything is written; a relation to a
  neuron the same saving creates counts as existing. A core MUST write all of it on its copy or none,
  and report every refusal (DS-19.33). Writes from two instances are never one saving.
- **DS-18.11** When the neuron of an instance has a newer revision in the copy, the instance is behind
  and MUST NOT be saved (DS-18.18). **Adapting** it gives an instance of the current revision that
  keeps its edits to the fields whose stored value is the same in both revisions. Its other edits,
  and those to a theoretical neuron whose relation now stores something else, give way to the
  stored ones. A core MUST report each edit that gave way, with its value. A core UI SHOULD adapt
  the instances it is showing when a newer revision arrives.
- **DS-18.12** The writes of one saving are published together, the created neurons before the owner.
  When the owner's write is superseded (DS-3.5), a neuron that the saving created is removed from
  the copy and never published, unless it has been written again or another neuron relates to it.
  It is kept with the superseded write (DS-3.5).
- **DS-18.13** A neuron named by a `data:` id is not part of the instance that names it. It is edited and
  saved on its own.
- **DS-18.14** Before saving, a core MUST be able to list what it would do: the neurons it would create
  and the stored values it would replace, each with its old value.
- **DS-18.15** Theoretical content is not in the dataset. It is not replicated (DS-18.6), and queries
  and reverse lookups (DS-15.8) do not find it.
- **DS-18.16** Any write other than saving changes only the fields it sets, besides what DS-14.21
  replaces.

### Pipeline runs

- **DS-18.17** A pipeline run shares no state with any other run.

### Writing from an instance

- **DS-18.18** An update, deletion, restore or purge (DS-20.17) names the revision it started from. A core MUST refuse it when
  that is not the neuron's current revision in the copy it writes to. A first write to a
  singleton neuron (DS-2.9) names no revision, and is refused when the neuron already exists.
  Writes from other copies: DS-3.5.

### Examples

With `employee` from §14, whose `boss` is now a relation, and
`{ "name": "Luis", "boss": "Ana" }` stored:

| step | instance of Luis | dataset |
| --- | --- | --- |
| read | `boss` is a theoretical employee named `Ana` | `"boss": "Ana"` |
| set `boss.name` to `Ana López` | `${boss.name}` reads `Ana López` | `"boss": "Ana"` |
| save | `boss` is a neuron | a new employee `Ana López`, and `"boss": "data:01936f2a-…"` |

The same on two devices, one of them offline:

| step | online device | offline device |
| --- | --- | --- |
| both read Luis | theoretical `Ana` | theoretical `Ana` |
| online sets `boss.name` and saves | Luis's `boss` is the new neuron `Ana López`; published | theoretical `Ana` |
| offline sets `boss.name` to `Ana Ruiz`, not saved | | theoretical `Ana Ruiz` |
| offline reconnects, receives Luis, adapts | unchanged | `boss` is `Ana López`; `Ana Ruiz` is reported (DS-18.11) |

Had the offline device saved, its write to Luis would be superseded (DS-3.5), and its `Ana Ruiz`
neuron removed and kept with it, since nothing else relates to her (DS-18.12).

Other cases wait for functions: an instance read, the neuron updated, the
old instance still showing the old value (DS-18.5) while `${mother}` shows her current name; an
update from that old instance (refused, DS-18.18); the instance of a neuron whose `nickname` is
longer than `@max` (shows the whole stored value and reports the broken rule, DS-18.3, DS-18.4);
two copies updating one neuron offline (both accepted on their copy; the second to publish is
superseded, DS-3.5).

### Rationale

- **DS-18.4** A reader needs the value that is there. Showing the pipeline's result would hide
  what makes the neuron invalid, and would look like a repair (DS-3.11).
- **DS-18.5** A neuron that changed underneath its reader could mix two revisions in one
  operation. Definitions stay current because an outdated one would accept writes it should not.
- **DS-18.7, DS-18.9** A neuron whose data has not caught up with its definitions looks and edits like
  one that has. The data catches up when an author saves.
- **DS-18.10** Saving is where an author asks for drafts to be created (DS-19.20), so reading or setting
  one field never creates a neuron. All or none, since half of it would leave relations that point
  nowhere.
- **DS-18.8** The owner is what changes on saving: it stores the new reference, and everyone who reads
  the owner receives it. Equal text in two owners says nothing about being the same thing.
- **DS-18.11, DS-18.12** An unsaved edit and an offline saving meet a published change the same way: the
  published one stands, and what gave way is kept or reported.
- **DS-18.13** Saving another real neuron could conflict with its own editors.
- **DS-18.18** Without it, two writers on one copy that read the same revision would overwrite each
  other with no sign of it.
- A neuron stores no derived values: its id says what it is (DS-8.2), and any other value derived from it
  is a representation (DS-16.1). A core MAY cache one like any other computation.

### Deferred

- Keeping unsaved edits across restarts, as UI state (§4). → the core UI.

## §19 Parsing

Parsing turns an input into a definition's own form or refuses it. It first converts the input if
needed, in as many steps as its conversions declare, then runs the definition's `@self`. It never
writes: writing is a separate layer that takes the result.

### Parsing an input

- **DS-19.1** Parsing takes an input, a definition, optionally the **kind** of the input (a key of
  the definition's `@from`, or a definition whose `@to`, own or inherited, has it as a key), and, for an update, the instance of the neuron being updated. The
  definition is a primitive or is not inline. It gives a value, a **draft** or refusals. A draft
  is the content of a neuron, with no id or revision.
- **DS-19.2** Parsing depends only on what it takes and on the definitions in the copy. It reads
  no other data neuron, besides those that a representation of an input neuron reaches (DS-16.13), and writes nothing. A core MUST offer parsing without writing. On a write,
  the writing layer takes the result, assigns the id (DS-11.3), and applies every rule about
  revisions, relation targets, storage and replication.
- **DS-19.3** An input is a neuron instance, or a JSON value that follows DS-5.4 to DS-5.6. Any
  other input is refused. An instance that is not valid (DS-3.9) is refused. A value that is absent in
  a runtime's code, such as JavaScript's `undefined`, is `null`.
- **DS-19.4** The **own form** of a primitive is its JSON form. The own form of any other
  definition is a JSON object whose every key is a field of its shape or a core-reserved key its
  data neurons may hold (DS-8.7), other than `@extends`. For an update, the shape is the neuron's.
- **DS-19.5** A core takes the first of these that applies:
  1. a kind is named: DS-19.9;
  2. the input has the definition's own form and, for a primitive, its pipeline (DS-19.22) accepts
     it: DS-19.10;
  3. the input is a neuron or a draft: DS-19.6;
  4. a key matches the input directly (DS-19.7): its conversion is selected;
  5. the input is refused, for the pipeline's reasons when step 2 ran it.
- **DS-19.6** For an input neuron, a core goes along its chain, from the neuron itself to `core:neuron`, and
  takes the first of these that there is:
  - a key of `@from`, own or inherited, that is exactly that definition: its conversion is selected;
  - a key of the `@to` that the neuron or the definition itself holds, that is exactly the definition
    being parsed into: the input is converted with it (DS-16.13), configured by the declaration being
    parsed into in place of the chain alone. A refusal refuses the input, and `null` goes to DS-19.13. A
    neuron that implements the definition gives its id in a relation, and its fields (DS-17.17) anywhere
    else.
  At one definition, `@from` comes first. With none, the input is refused.
- **DS-19.7** A key matches **directly** when:
  - it names a primitive, the input has its JSON form, and the primitive's pipeline, configured
    by its chain alone, accepts it. The conversion's input is the pipeline's result. As a key,
    `core:inline-list` matches any JSON array, `core:inline-dictionary` any JSON object, and
    `core:primitive` any JSON value. DS-14.4 does not apply to keys;
  - it names another definition, and the input is a neuron or a draft that implements it.
  Matching directly never converts. A selection among neurons follows DS-19.6.
- **DS-19.8** When several keys match, the one whose definition implements all the others is
  selected. When there is none, it is the first by id, compared by code point, among the keys that no
  other matching key's definition implements. The report (DS-19.33) names the others.
- **DS-19.9** When a kind is named, the input becomes one of that definition, and then its key
  reads it, as in DS-19.12 for a result of that type. When `@from` has no such key, the kind's `@to`
  converts it, as in DS-19.6. The definition's own form is not tried, nor
  are its other keys, except to re-enter. An input that does not fit it is refused, which is not an
  integrity error.
- **DS-19.10** A result that goes to `"@self"` is handled as follows. A `null` result is subject to
  DS-14.12 or DS-15.5 where a field holds it.
  - into a primitive, it runs its pipeline (DS-19.22);
  - into any other definition, each field value is parsed: an inline one into its primitive,
    configured by its declaration, and a relation as DS-19.19 says. A required relation that the input does
    not set, and that the neuron being updated does not hold, is parsed as `null`. Then the neuron parsers run
    (DS-19.30), every required field MUST be set (DS-14.15), and every required relation MUST hold an id
  or a draft.
- **DS-19.11** The result of the selected conversion has a **type**, an entry of its `@returns`: the one
  the conversion names with it (DS-17.21, DS-19.26), or else the first that it fits:
  - it fits `"@self"` when it has the definition's own form;
  - it fits the id of a definition R when it matches R as a key does (DS-19.7), has R's own form
    and, for a primitive, R's pipeline accepts it, or a key of R matches it directly. For
    `core:primitive`, `core:inline-list`, `core:inline-dictionary` and `core:neuron` it MUST match.
    Testing this runs no conversion, and a parser that rejects while testing only means it does not
    fit;
  - anything fits `core:null`, the last entry: the result becomes `null`.
- **DS-19.12** After each conversion, the core looks at the type of the result and takes the next step:
  - `"@self"`: DS-19.10;
  - `core:null`, or a `null` result: DS-19.13;
  - a definition R: the result is taken as it is when it matches R as a key does, and is otherwise
    parsed into R (DS-19.5), configured by its chain alone, with R's own conversions and `@self`.
    What that gives is the input of the conversion under the key that names R, and of no other key;
  - anything else breaks the chain: an integrity error (DS-19.14).
- **DS-19.13** A `null` given anywhere while parsing, by a conversion, by parsing into R, or by a
  `@self` parser, stops what is running and goes to the conversion under the `core:null` key, with
  `null` as its input. That is how a value appears from nowhere, as when the input itself is `null`.
  When there is no such key, or it has already run, it is an integrity error. The `core:null`
  conversion cannot return itself. Its own `null` gets a type like any result: it fits `"@self"`,
  and is then the result, or a definition that has a `core:null` key.
- **DS-19.14** A parser that calls `reject`, and a conversion that rejects, refuse the whole input: no
  other entry, key or `core:null` is tried, and the caller gets the report. An **integrity error**
  does the same, and says that the definition is at fault: an unusable conversion (DS-17.24), a
  result that fits no entry, a `null` with no `core:null` key, or a repeated key (DS-19.15).
- **DS-19.15** Each key of a definition runs at most once on the way from an input to a result. A
  result whose type is a key already run, or a definition already being parsed into for the same
  input, is an integrity error. Keys are compared by id, so a primitive and one that extends it are two. What a conversion gives
  counts as the same input; the value of a relation does not.
- **DS-19.16** Parsing more than 8 definitions deep refuses, counting those that are not primitives,
  whether reached through `@returns`, a named kind or a relation (DS-19.19).
- **DS-19.17** Parsing an input has a step budget (DS-13.8) of 100,000. Each parser, neuron parser, conversion, step of a representation (DS-16.9),
  case of a switch, value read by a path, and item of a list or dictionary is one step. An input that
  runs out of it is refused.
- **DS-19.18** A definition's `@self`, inherited entries included, runs on every result parsed into
  that definition, whichever way it was reached: own form, one conversion or several. It runs after
  the last conversion, except on `null`, and no conversion skips it. `accept` ends it early
  (DS-19.24). A definition without `@self` gives the result as it is.
- **DS-19.19** The value of a relation is parsed into:
  - itself, when it is a well-formed `data:` id;
  - the id of the neuron, when it is an instance that implements the target definition, or when it
    converts to one that does (DS-19.6);
  - `null`, when it is `null` and the relation is nullable;
  - a draft, by parsing it into the target definition, in any other case. `null` here is read by
    that definition's `core:null` key. The draft takes the relation's target conditions (DS-15.2) as the
    values of the fields that its input does not set.
  Parsing checks no target (DS-19.2). Target conditions (DS-15.2) are checked on the write.
- **DS-19.20** A result whose relations hold drafts stores nothing by itself. A core MUST refuse to
  write one except by saving (DS-18.10), which creates them. Linking an existing neuron instead: DS-25.18.
- **DS-19.21** Unless DS-19.5 ends at step 2, a core MUST refuse the input when a key's definition
  is missing from the copy or not valid, or when the definition of an entry of `@returns` it has to
  test is. A core MUST NOT fall back to another key or entry. With a kind named, only that key's definition
  and those reached from it count.

### Order and settings

- **DS-19.22** A pipeline runs the `@self` parsers of every primitive in the chain, from
  `core:primitive` to the field's type, and within one primitive in the order of its `@self`
  (DS-17.9).
- **DS-19.23** A parameter's value is the one the field's declaration sets, or else its default
  (DS-8.14): the nearest one a primitive in the chain sets at its root (DS-14.6), then the parameter's
  own. A nearer setting MAY
  be looser than the one it replaces.

### Callbacks

- **DS-19.24** A core gives each parser a `pipe` with its `input`, its `args` (the values of the
  parameters it reads, and nothing else), and three callbacks:
  - `next(value)`: the next parser runs with `value` as its input. After the last parser, `value`
    is the pipeline's result. `null` breaks the chain and goes to `core:null` (DS-19.13), as it does
    with `accept`;
  - `accept(value)`: the pipeline ends with `value` as its result, and no later parser runs;
  - `reject(code)`: the chain ends and the caller gets the refusal (DS-19.14), with a code of DS-19.34.
  `next` and `accept` called without a value use the input. Passing `null` is passing a value.
- **DS-19.25** A parser MUST call exactly one callback, exactly once, before it returns. Its return
  value means nothing. A parser that calls none, calls a second one, or throws has rejected the
  value.
- **DS-19.26** A conversion in a core primitive gets the same `pipe`, with the field's `default`
  (DS-8.16), whether the field is `nullable`, and without `accept`: `next(value)` gives its result, `next(value, type)` names its type
  too, an entry of its `@returns` (DS-19.11), and DS-19.18 says when `@self`
  follows. `core:null`, whose only value is `null`, is how a definition reads `null`; it MUST NOT be a
  field's type. `core:primitive` converts `core:null` to the field's default when
  `@use_default_on_null` is `true`, and to `null` otherwise.
- **DS-19.27** A parser depends only on its `input`, `args`, `default` and `nullable`: no clock, network, randomness or
  other neuron. Generating a default from a `null` input (DS-8.17) is the only exception, and it
  never generates a neuron's id (DS-19.2).

### Results

- **DS-19.28** Every value other than `null` that a `@self` parser passes to `next` or `accept` MUST have the JSON form of
  the primitive, and the result MUST fit its size bound (DS-14.3). Otherwise the pipeline refuses
  the value, even after `accept`.
- **DS-19.29** Running a pipeline on its own result MUST return it unchanged, for every setting of
  its parameters. Every release of the core library MUST test this for every core primitive.

### Neuron parsers

- **DS-19.30** Neuron parsers (DS-17.26) run after every field value is parsed, and only when none
  was refused. They run from the base of the chain toward the neuron's own definition, and within
  one definition in array order. For an update, fields the input does not hold read the neuron's
  values.
- **DS-19.31** A neuron parser gets the same `pipe`, whose `input` is the neuron's field values,
  without `accept`: no entry can cancel another. DS-19.25 and DS-19.27 apply to it.
- **DS-19.32** After the neuron parsers run, a core runs them a second time. If the second pass
  would change a value or refuse, the core MUST refuse the input. A core MUST refuse a write
  whose neuron would not be valid (DS-8.15).

### Reporting

- **DS-19.33** A refused input reports every refusal of the stage that refused, conversion, fields
  or neuron parsers, and each entry of `@returns` that did not fit: the field or the definition and entry, the
  parser or conversion, the parameter values it read, the keys already passed (DS-19.12), and the
  code (DS-19.34). The same report describes a stored value
  that breaks its pipeline (DS-18.3). A result reached through `core:null` from another input is
  reported with what led there.
- **DS-19.34** Every refusal, of an input or of a write, has one of these codes, where it happened, and the
  values that explain it:

  | code | when | values |
  | --- | --- | --- |
  | `wrong_form` | a value does not have the JSON form of its type, or a parser gave one that does not (DS-19.28) | the type |
  | `too_short` | a text under `@min` | `@min` |
  | `too_long` | a text over `@max`, a list or dictionary over `@max_items`, or a value over a limit in bytes or digits | the limit |
  | `out_of_range` | a number, decimal, timestamp or date outside its limits | the limits |
  | `not_an_option` | a text that is not in `@options` | `@options` |
  | `not_valid` | a value that breaks a form its type checks, such as an email, or a neuron parser | the type or the parser |
  | `required` | a required field or relation is not set, or `null` is not accepted | the field |
  | `unknown_key` | a key that is neither a field nor a key the neuron may hold (DS-19.4, DS-8.7) | the key |
  | `no_conversion` | no key of `@from` reads the input (DS-19.5) | the form of the input |
  | `missing_definition` | a definition it needs is not in the copy or not valid | its id |
  | `check_failed` | a `@check` does not hold (DS-24.12) | its message |
  | `nothing_there` | a function path reaches nothing (DS-24.17) | the path |
  | `unknown_function` | a function path names no function, or one that does not run on what it reaches | the path |
  | `timed_out`, `cancelled` | an asynchronous step took too long, or a person ended it (DS-24.27) | the step |
  | `not_permitted` | no permission to reach outside (DS-24.29) | the definition |
  | `unavailable` | no node that offers a capability is online, or the one asked is not (`capabilities.md` CP-1.4) | the capability |
  | `needs_index` | a query would examine more than DS-25.12 allows | the paths to index |
  | `missing_target` | the target of a relation is not in the copy or does not fit its declaration (DS-12.8) | its id |
  | `too_deep` | more levels than DS-19.16 or DS-21.24 allow | the limit |
  | `too_many_steps` | out of the step budget (DS-19.17) | the limit |
  | `behind` | the write started from an older revision (DS-18.18) | the current revision |
  | `not_allowed` | another rule of this document forbids it | the id of the rule |
  | `integrity` | an integrity error (DS-19.14) | the definition and its key |

  A code never changes its meaning. A library version MAY add codes and values. A core UI writes the
  sentence, in the reader's language, and shows a general one for a code it does not know.

### Examples

With `person` and `crm_contact` from §17, where `person` also has `"core:image": ["<business_card>"]`
and a key for `business_card`, a definition with a `core:image` and a `core:inline-dictionary`
conversion:

| input to `person` | selected | result |
| --- | --- | --- |
| `"David"` | `core:string` | `{ "name": "David" }` |
| `{ "name": "David" }` | own form | `{ "name": "David" }` |
| `{ "nme": "David" }` | `core:inline-dictionary`, no case holds | refused |
| a stored `crm_contact` | its key | its `name` and `email` |
| a stored `lead`, with no key in `person`, whose `@to` has `person` | the `@to` of `lead` (DS-19.6) | what it gives |
| `{ "firstName": "David", "id": "7" }` | `core:inline-dictionary`, re-enters as `crm_contact` | `{ "name": "David ", "email": null }` |
| a picture | `core:image`, re-enters as `business_card` | the card's fields |
| `{ "type": "card", … }` | `core:inline-dictionary`, re-enters as `business_card` | the card's fields |
| a card's JSON, naming the kind `business_card` | `business_card` | the card's fields |
| `25` | none | refused |
| `null` | none, since `person` has no `core:null` key | refused |

Concept code, for illustration only:

```ts
// the core:null conversion of core:primitive
({ args, default: fallback, next }) => next(args['@use_default_on_null'] ? fallback : null)

// @min on core:string
({ input, args, next, reject }) =>
  args['@min'] !== null && input.length < args['@min'] ? reject('too_short') : next()

// @max on core:string
({ input, args, next, reject }) =>
  input.length > args['@max'] ? reject('too_long') : next()

// @slice on core:string
({ input, args, next }) =>
  args['@slice'] !== null ? next(input.slice(0, args['@slice'])) : next()
```

Also to cover: a parser returning a value without a callback (rejected, DS-19.25); a parser calling
`next` twice (rejected); `accept` with a number in a string primitive (refused, DS-19.28);
`"ab c"` with `@slice: 3` and `@trim: true` (stored as `"ab"`, the same after a second run,
DS-19.29); two neuron parsers that undo each other (refused, DS-19.32); a write with three bad
fields (three refusals reported, DS-19.33); two definitions that return each other
(integrity error, DS-19.15); a `core:null` conversion that gives `null` to `@self` (the result,
DS-19.13), or returns `core:string`, whose own conversion gives `@self` (DS-19.12); a string
that two unrelated primitive keys accept (the first by id, DS-19.8); a conversion whose result fits
no entry (integrity error, DS-19.14); a `reject` in a conversion with `core:null` in `@returns`
(refused, DS-19.14); a key whose definition has not arrived (own
form still accepted, anything else refused, DS-19.21); JSON with a `__proto__` key (refused,
DS-19.3); a request naming a kind whose JSON happens to have the target's own form (read as the
kind, DS-19.9).

### Rationale

- **DS-19.23** Comparing settings would need a meaning of "stricter" for every parameter. The
  nearest setting needs none.
- **DS-19.24, DS-19.25** Named callbacks say what the parser means. A return value would leave
  `null` ambiguous between a value and a refusal.
- **DS-19.28** A parser that accepts early skips the ones after it. The form and size of a value
  are guaranteed regardless.
- **DS-19.29** A result that changed on a second run would be stored and then judged invalid
  (DS-14.11).
- **DS-19.34** Code and AI agents can act on a code and its values. A sentence would tie the core to one
  language.
- **DS-19.33** An AI agent that sees every refusal at once can fix a write in one try.
- **DS-19.2** Parsing that cannot write can be used to preview a form, or to test an input, at no
  risk.
- **DS-19.4** In own form an unknown key is refused, so a typo is never dropped silently. A
  definition that reads a foreign format takes the keys it names and ignores the rest.
- **DS-19.20** A form that says `Ana` may mean a person who already exists. Creating one is a choice
  an author makes, not a side effect of reading.
- **DS-19.11** A primitive's own form would accept the value of the type before it untranslated, since
  both are often strings. Naming the key avoids it. What a result is gets decided once, before
  anything runs on it, so a later `reject` is an answer and not a reason to try something else.
- **DS-19.12** The core needs only the type of each result to know the next step, so a conversion never
  calls another one, and a chain is as readable as its keys.
- **DS-19.13, DS-19.14** `reject` says that the input is wrong, and `null` that there is nothing. Only the
  second can become something else. If every refusal went to `core:null`, which every primitive
  reads, a mistyped value would become `null` without a word. On read, what came through
  `core:null` stays stored (DS-14.21) until someone saves.
- **DS-19.15** A string and an email share a JSON form and mean different things, so they are two
  steps. A type that comes back adds nothing, and a definition that needs it to is a mistake its
  author should see. To finish, a conversion returns `@self`.
- **DS-19.18** What holds for a definition holds however a value arrived, so no conversion can be a
  way around it.
- **DS-19.7** If matching converted, a permissive primitive such as `core:boolean` would match
  every input. Only an entry of `@returns` or a named kind converts.
- **DS-19.8** The keys of an object have no order (DS-5.4), so their ids give one, the same on every
  core. An author who wants another gives one key an array (DS-17.12).
- **DS-19.6** A definition can become one that its author cannot change, such as a core type. Going along the
  chain lets whichever says something about the closest definition decide, and the one that receives
  the input goes first.
- **DS-19.9** A caller that receives data from outside names its kind, so a request cannot set
  fields of the target by imitating its own form.
- **DS-19.21** Skipping a key whose definition has not arrived would read one input two ways on
  two cores.

### Deferred

- More core parsers and conversions, added on demand (DS-10.7).

## §20 Keys of a neuron

`core:neuron` declares the keys every neuron may hold, and `core:def` those that only a definition
may hold (DS-8.7). This section lists them, gives their types, and says what deleting a neuron means.

### Every neuron

- **DS-20.1** `core:neuron` declares these fields:

  | key | type | default | specified in |
  | --- | --- | --- | --- |
  | `@extends` | `core:def-id` | `core:neuron` | DS-8.5, DS-10.8 |
  | `@fields` | `core:field-dictionary`, nullable | `null` | DS-8.9, §14, §15 |
  | `@to` | `core:representation-dictionary`, nullable | `null` | §16 |
  | `@functions` | `core:function-dictionary`, nullable | `null` | DS-24.5 |
  | `@indexed_by` | `core:member-path-list`, nullable | `null` | DS-20.24 |
  | `@created_at` | `core:timestamp` | generated | DS-20.2 |
  | `@deleted_at` | `core:timestamp`, nullable | `null` | DS-20.17 |
  | `@parent` | relation to `core:neuron`, nullable | empty | DS-20.12 |
  | `@position` | `core:position`, nullable | `null` | DS-20.14 |
  | `@logs` | relation to `core:log-list`, nullable | empty | DS-22.17 |

- **DS-20.2** `@created_at` is the time a core created the neuron, read once from its clock for this key
  and for the neuron's id (DS-11.3). It never changes. A neuron that saving creates (DS-18.10) is
  created when it is saved.
- **DS-20.3** Only the core sets `@created_at`, `@deleted_at`, `@position`, `@logs`, `@created_by` and `@updated_by`
  (DS-27.4). A core MUST refuse a
  local write in which an author gives one of them a value other than the stored one. Parsing leaves
  them out of its result. Core definitions hold none of them, nor `@parent`, and all read `null` on them.
- **DS-20.4** When a neuron was last written is the time in its revision id (`cluster.md` CL-5.1), not a key.
  A neuron instance (DS-18.1) gives it.

### Definitions

- **DS-20.5** `core:def` declares these fields. Each one is about the definition that holds it, and none
  is inherited as a value. How `@from` combines along a chain is said in DS-17.6. A primitive also holds `@default` and parameters, which are not fields
  (DS-14.6).

  | key | type | default | specified in |
  | --- | --- | --- | --- |
  | `@name` | `core:def-name`, nullable | `null` | DS-20.6 |
  | `@description` | `core:string`, nullable, at most 1,000 characters | `null` | DS-20.7 |
  | `@unique` | `core:boolean` | `false` | DS-20.8 |
  | `@from` | `core:from-dictionary`, nullable | `null` | DS-17.6 |

- **DS-20.6** `@name` is the label of a definition: one line, at most 100 characters, with at least one
  letter or digit. A character is a Unicode code point. The ones allowed are letters and marks
  (categories L and M) and digits (Nd) of Unicode 16.0, the space, and `-`, `_`, `.`, `,`, `'`, `&`,
  `(`, `)`, `/` and `+`. Parsing a string into `core:def-name`, in this order:
  1. replaces each run of white space, line breaks included, with one space;
  2. removes every other character that is not allowed;
  3. replaces each run of spaces with one, and removes those at both ends;
  4. normalizes it to NFC;
  5. refuses it if it is longer than 100 characters or no letter or digit is left.
  A name need not be unique. Neurons refer to a definition by its id, never by its name.
- **DS-20.7** `@description` says what a definition is for, as plain text for people and AI agents. It is
  information only: a core MUST NOT read it as an instruction (DS-6.2), and what hands it to an AI
  agent SHOULD mark it as data written by an author.
- **DS-20.8** A definition is a singleton definition (§2) when it holds `"@unique": true`. A definition
  that is inline (DS-8.13) and holds it is invalid.

### Types

- **DS-20.9** The types of ids are core primitives:
  - `core:neuron-id` extends `core:string` and takes any id of DS-8.2, and a local id (DS-29.12);
  - `core:def-id` extends it and takes `core:` and `def:` ids. `core:def-key` (DS-10.5) and
    `core:def-neuron-id` (DS-11.1) extend `core:def-id`, one for each form;
  - `core:data-neuron-id` (DS-11.1) extends `core:neuron-id`.
  - `core:local-neuron-id` extends `core:neuron-id`: a `local:` id (DS-29.12); `core:workspace-id`, the id of a
    workspace (DS-29.14), `core:tab-id`, the id of a tab (DS-29.15), and `core:pane-id`, the id of a pane (DS-29.16),
    extend it.
  A value of these types is a plain string. It is not a relation, and nothing checks that the neuron
  exists, other than the rules of the key that holds it.
- **DS-20.10** The types of the keys that hold declarations are core primitives that extend
  `core:inline-dictionary`:

  | type | keys | values |
  | --- | --- | --- |
  | `core:field-dictionary` | field names (DS-12.1) and type expressions (DS-14.8) | `core:field-declaration` (DS-14.8) |
  | `core:representation-dictionary` | ids (DS-16.2) | `core:representation-declaration`: a member path, a conversion (DS-16.2), an entry of a UI (DS-23.5) or an output template (DS-26.2) |
  | `core:from-dictionary` | `@self` and ids (DS-17.6) | `core:from-declaration`: an array of neuron parsers, or a conversion (DS-17.6) |
  | `core:function-dictionary` | function names (DS-12.1) | `core:function-declaration` (DS-24.5) |

  `core:field-declaration`, `core:representation-declaration` and `core:from-declaration` are core
  primitives that extend `core:primitive`. In the stored form of a core definition (DS-5.3), names may
  start with `@` (DS-14.5). Sizes: DS-21.4.
- **DS-20.11** `core:member-path` extends `core:string` and takes a member path (DS-16.16).
  `core:member-path-list` extends `core:inline-list`, its items are `core:member-path`, and none is
  repeated.

### Parents

- **DS-20.12** `@parent` is a relation that any neuron of the dataset MAY hold, a definition included. The
  neurons whose `@parent` names P are the **children** of P. What being a child means is said by what P
  is: in a list, its children are its items or its entries (§22). Nothing else follows from it. A child
  of a deleted parent stays, and its `@parent` dangles (DS-12.10).
- **DS-20.13** A core MUST refuse a local write after which following `@parent` from a neuron leads back to
  it. Copies apart MAY still make such a loop, and a core that follows parents MUST stop at a neuron it
  has already passed.
- **DS-20.14** `@position` places a neuron among the children of its parent. An author asks for a place,
  which is first, last, or right before or after another child, and the core sets the position. When a
  write gives a neuron another parent and asks for no place, it is the last one. When a write leaves it
  with no parent, `@position` becomes `null`. Moving a neuron writes that neuron only.
- **DS-20.15** Children are ordered by `@position`, compared by code point, and those with the same one by
  `_id`, compared the same way. Those that hold none come last, by `_id`.
- **DS-20.16** `core:position` extends `core:string`. It takes 1 to 256 characters, each one of `0` to `9` or
  `a` to `z`, and the last is not `0`. It is the fraction in base 36 whose digits after the point it
  writes, so text order is number order. The position of a neuron placed between two positions, counting
  only the children in the copy that hold one, is:
  - with none on either side: `i`;
  - with only A, before it: the lowest one of up to 8 characters above A;
  - with only B, after it: the highest one of up to 8 characters below B;
  - with both, or when the last two cases have none: the middle one, or the lower of the two in the
    middle, of those between them with the fewest characters, where a missing A counts as 0 and a
    missing B as 1.
  To be placed after a child whose position others share, a neuron goes after all that share it, and to
  be placed before one, before all of them. A position that would be longer than 256 characters is
  refused.

### Deleting

- **DS-20.17** **Deleting** a neuron is a write that sets its `@deleted_at` to the time, and **restoring** it
  one that clears it. Neither changes anything else in the neuron, besides DS-22.6: DS-14.14 and
  DS-14.21 do not apply to them, and a neuron need not be valid (DS-3.12). The entries that name the
  neuron follow it (DS-22.8, DS-22.9).
- **DS-20.18** A **deleted neuron** is still stored, replicated (DS-3.3) and unique by its id (DS-4.2,
  DS-11.7). Every other rule treats it as missing from the copy. Relations to it dangle, queries and
  reverse lookups leave it out, and a neuron that extends it is unresolved.
- **DS-20.19** A core MUST be able to list the deleted neurons of its copy, and to read one, saying that it
  is deleted. Being deleted is not a state (DS-3.9). A core MUST refuse an update to it.
- **DS-20.20** A core MUST refuse a local restore that leaves the neuron unresolved or breaks DS-2.2 or
  DS-2.3. A restored neuron MAY be invalid.
- **DS-20.21** **Purging** a deleted neuron removes its content from every copy for good, with the
  superseded writes to it kept until then (DS-3.5). It cannot be restored, and its id is never given
  to another neuron (DS-11.7). A core MUST refuse to purge a neuron that is not deleted, besides
  those DS-22.11 purges with it. DS-3.14 does not apply to purging.
- **DS-20.22** Deleting, restoring and purging are writes like any other: the first published wins
  (DS-3.5), and a write that a purge supersedes is kept as DS-3.5 says. A core MUST NOT do any of
  them on its own (DS-3.11), besides what follows from an author's one (DS-22.8, DS-22.9, DS-22.11).
- **DS-20.23** Deleting a neuron that breaks DS-5.4, DS-5.5 or DS-5.6 purges it.

### Indexes

- **DS-20.24** `@indexed_by` is a list of member paths. Each one adds the values it gives to the index.
  In a definition it applies to the data neurons that implement it, and in a data neuron to itself.
  Along a chain the lists add up, and a path in several of them counts once. An inline definition
  that holds it is invalid.
- **DS-20.25** The `@indexed_by` of `core:def` applies to the custom definitions of the dataset, in
  place of their chain's. It is `["@name"]`, so a core MUST be able to find custom definitions by
  name. Several MAY have the same one (DS-20.6). How a core finds core definitions is not specified.
- **DS-20.26** An indexed path reads one neuron: a relation MAY only be its last segment, with no index. On a local
  write that sets `@indexed_by`, every name MUST be a member that exists, every called id a key of `@to` that is not a UI definition (an id
  without a call reads the field it keys, DS-16.16), and a path that gives
  an inline dictionary is refused. A definition whose list breaks the first sentence is invalid.
- **DS-20.27** A neuron emits, for each path that applies to it, the search form (DS-20.28) of:
  - each item, when it is a field whose value is an inline list;
  - the id it holds, whether or not it dangles, when it is a relation;
  - its text without its marks, and each id it names, when it is a `core:neuron-string` (DS-21.27);
  - the value the path gives (DS-16.17), a default (DS-8.16) included, in any other case.
  Equal search forms for one path are one entry. An index stores search forms only.
- **DS-20.28** The **search form** of a text, which is a value of `core:string` or of a primitive that
  extends it, except an id type (DS-20.9), is what these steps give, with Unicode 16.0 and no language
  or locale:
  1. normalize it to NFKD;
  2. remove each nonspacing mark (category Mn) that follows a letter of the Latin script, with only
     such marks between them;
  3. apply full case folding;
  4. replace each character that is not a letter, a mark or a digit (categories L, M and Nd) with a
     space;
  5. replace each run of spaces with one, and remove those at both ends;
  6. normalize it to NFC, keep the first 128 characters, and remove the spaces at the end.
  The search form of any other value, such as an id, a number, a boolean or a timestamp, is the value
  itself.
- **DS-20.29** A path emits nothing when its result is `null` or an error, when its search form is empty, when the value is not valid
  for its field, or when evaluating it would read another data neuron, as a template with `${mother}`
  does, besides the parts of a row (DS-25.22), or theoretical content (DS-18.15). A core MUST report, on a local write, each path that emits
  nothing for one of those reasons other than `null` or an empty text. Unresolved and deleted neurons emit nothing,
  and invalid ones emit what can be read.
- **DS-20.30** Each copy keeps its own index, as a system record (DS-4.3). It is not replicated and never
  changes a neuron. Copies with the same neurons and core library version MUST give the same entries.
- **DS-20.31** Every update emits: a write to a neuron, local or received, replaces the entries of that
  neuron, and a write to a definition those of every neuron whose chain it is in. A lookup MUST NOT
  return a result that does not reflect the copy at that moment (DS-9.3).
- **DS-20.32** Given a definition, a path and a value, a core MUST be able to return from the index the
  neurons that implement the definition, directly or not, and emitted the search form of that value
  for that path. With `core:def` as the definition, they are the custom definitions (DS-20.25). An
  empty search form finds nothing. A lookup compares search forms only, so it MAY return values that
  are not equal. Ranges, prefixes and order: DS-25.10.

### Examples

```json
{ "_id": "core:neuron",
  "@fields": {
    "@extends": { "@extends": "core:def-id", "@default": "core:neuron" },
    "@fields": { "@extends": "core:field-dictionary", "@nullable": true },
    "@to": { "@extends": "core:representation-dictionary", "@nullable": true },
    "@functions": { "@extends": "core:function-dictionary", "@nullable": true },
    "@indexed_by": { "@extends": "core:member-path-list", "@nullable": true },
    "@created_at": "core:timestamp",
    "@deleted_at": { "@extends": "core:timestamp", "@nullable": true },
    "@parent": { "@extends": "core:neuron", "@nullable": true },
    "@position": { "@extends": "core:position", "@nullable": true },
    "@logs": { "@extends": "core:log-list", "@nullable": true },
    "@created_by": { "@extends": "core:author-id", "@nullable": true },
    "@updated_by": { "@extends": "core:author-id", "@nullable": true } },
  "@to": {
    "core:string": { "@reads": [] }, "core:neuron-id": { "@reads": [] },
    "core:def-id": { "@reads": [] }, "core:def-name": { "@reads": [] },
    "core:ui": "core:ui-form()",
    "core:ui-form": {}, "core:ui-tree": {}, "core:ui-table-row": {},
    "core:ui-grid-row": { "core:ui-text": { "@text": "${core:string()}" } } },
  "@functions": {
    "@set": "core:function-set()", "@create": "core:function-create()", "@delete": "core:function-delete()",
    "@restore": "core:function-restore()", "@log": "core:function-log()" },
  "@indexed_by": ["@created_at"] }
```
`core:neuron` in stored form (DS-5.3). It holds no `@extends`, and extends itself (DS-10.9). Its id under
`core:string` and `core:neuron-id`, and its definition's id and `@name` under `core:def-id` and
`core:def-name`, are given by code (DS-21.26), so the stored form shows them with `@reads` (DS-16.3). Its
`core:ui-tree-row`, the row with a child `id`, is left out here (DS-23.27). Its `@to` entries are DS-23.27, its functions DS-24.12, and its `@indexed_by` is
DS-25.11.

```json
{ "_id": "core:def", "@indexed_by": ["@name"],
  "@fields": {
    "@name": { "@extends": "core:def-name", "@nullable": true },
    "@description": { "@extends": "core:string", "@nullable": true, "@max": 1000,
                      "@multiline": true },
    "@unique": { "@extends": "core:boolean", "@default": false },
    "@from": { "@extends": "core:from-dictionary", "@nullable": true },
    "@written_by_roles": { "@extends": "core:inline-list", "@items_extend": "core:member-name",
                           "@max_items": 64, "@nullable": true },
    "@log_updates": { "@extends": "core:boolean", "@default": false } } }
```
`core:def` in stored form. `@written_by_roles` and `@log_updates` are DS-27.5 and DS-27.8.

```json
{ "_id": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d20", "@name": "Family settings", "@unique": true,
  "@description": "What every family widget shares, such as the year the tree starts.",
  "@fields": { "first_year": "core:string" } }
```
Valid: a custom singleton definition.

```json
{ "_id": "data:2b8f…", "@extends": "def:9a1e0c44-…", "@name": "David" }
```
Refused: `@name` belongs to definitions (DS-8.7). What a person is called comes from `person`'s text
(DS-16.11).

| name given | stored |
| --- | --- |
| `Mexican person` | `Mexican person` |
| `  Persona   física ` | `Persona física` |
| `Invoice <2026>: final` | `Invoice 2026 final` |
| `R&D (north) +1` | `R&D (north) +1` |
| `!!!` | refused: no letter or digit |

| step | result |
| --- | --- |
| delete Ana | `@deleted_at` set; her daughters' `mother` dangles; her list entries are deleted (DS-22.8); she leaves queries |
| restore Ana | `@deleted_at` cleared; `mother` works again; those entries are restored (DS-22.9) |
| delete `person` while Ana implements it | refused (DS-8.19) |
| delete Ana, then `person` | both deleted |
| restore Ana | refused: unresolved without `person` (DS-20.20) |
| restore `person`, then Ana | both back |
| an offline copy creates Luis from `person`, then receives its deletion | Luis is unresolved until `person` is restored |
| an offline copy edits Ana, then receives her deletion, published | the edit is superseded and kept (DS-3.5) |

```json
{ "_id": "def:9a1e0c44-…", "@name": "person",
  "@fields": { "first_name": "core:string", "last_name": "core:string",
               "mother": { "@extends": "def:9a1e0c44-…", "@nullable": true },
               "tags": { "@extends": "core:inline-list", "@items_extend": "core:string", "@max_items": 10 } },
  "@to": {
    "core:string": { "@extends": "core:to-string-template", "@expression": "${first_name} ${last_name}" } },
  "@indexed_by": ["core:string()", "last_name", "tags", "mother"] }
```

| what happens | entries |
| --- | --- |
| David Hdz, with tags `VIP`, `vip` and `New York` and mother `data:3c1d…`, is created | `core:string()` `david hdz`; `last_name` `hdz`; `tags` `vip` and `new york`; `mother` `data:3c1d…` |
| his `last_name` becomes `Hernández` | `core:string()` `david hernandez`; `last_name` `hernandez`; the old entries are gone |
| `person` changes its text to `${last_name}, ${first_name}` | every person emits `core:string()` again |
| `@indexed_by` gains `core:email()`, a key of `@to` | every person emits the search form of their email |
| his mother changes her name | nothing: his entries do not read her |
| David sets his own `core:string` to `${first_name}, ${mother}` | his `core:string()` emits nothing, and the write reports it (DS-20.29) |
| `@indexed_by` gains `mother.last_name` | refused (DS-20.26) |
| `person` itself | `@name` `person` (DS-20.25) |

| text | search form |
| --- | --- |
| `Hernández`, `HERNANDEZ`, ` hernandez ` | `hernandez` |
| `O'Brien-López` | `o brien lopez` |
| `año`, `ano` | `ano` |
| `Straße` | `strasse` |
| `!!!` | empty: emits nothing, finds nothing |

| placed | position |
| --- | --- |
| the first child of a parent | `i` |
| after `i`, and then after that one | `i0000001`, `i0000002` |
| before `i` | `hzzzzzzz` |
| between `a` and `c` | `b` |
| between `a` and `b` | `ai` |
| between `i` and `i0000001` | `i0000000i` |
| by two copies apart, each after `i` | both `i0000001`, ordered by `_id` |

### Rationale

- **DS-20.2** One reading of the clock keeps the key and the time inside the id from disagreeing.
- **DS-20.4** An `@updated_at` key would say again what the revision says, and could disagree with it.
- **DS-20.6** Without `:`, `$`, `{`, `}`, `@`, `<` and `>`, a name cannot be mistaken for an id, a template,
  a core key or markup. Fixing the Unicode version makes every runtime accept the same names.
- **DS-20.7** An AI agent choosing what to extend reads the purpose of a definition, and not only its
  shape. Any author of the dataset can write that text, so it must not be able to direct the agent.
- **DS-20.5** A singleton definition has no definitions below it (DS-2.3), and a name or description
  inherited by a sub-definition would be wrong about it.
- **DS-20.17, DS-20.18** Deleting is what authors regret most. As an ordinary write it needs no rules of its
  own between copies, and everything that pointed at the neuron recovers when it is restored.
- **DS-20.12** One key says what a neuron belongs to, and each use of it says what that means. A person is
  not deleted because their family was, so deleting a parent reaches no further.
- **DS-20.14, DS-20.16** Numbers in order would have to be written again for every neuron after the one that
  moved. With a position between any two, a move is one write, and two copies that move different
  neurons never conflict. A list that grows at its end keeps positions of 8 characters.
- **DS-20.21** A deleted neuron is not a singleton (DS-2.4), so the reason for DS-3.14 does not hold, and a
  deleted neuron whose definition is gone can still be removed.
- **DS-20.23** Setting a key would mean writing again a document that breaks the format.
- **DS-20.24** A name says what to find, and the core does the finding, so nothing is stored twice in a
  neuron.
- **DS-20.26, DS-20.29** A value read through a relation would change with no write to the neuron. Finding
  persons by a mother's name takes two lookups: the mother by name, and then her children (DS-15.8).
- **DS-20.28** People look things up without matching case or accents. Nobody reads an index, so it can keep
  the simplest form. Marks are removed after Latin letters only, since in other scripts they can be
  part of the letter.
- **DS-20.30** Written into neurons, an entry would go stale when a definition changes, and every copy that
  refreshed it would write the same neuron (DS-3.11).

### Deferred

- Other uses of `@parent`. → the core UI.
- Indexing a value read through a relation. Not planned.
- Purging automatically, such as after some time. Not planned.

## §21 Core primitives

The core's types for data inside a neuron. Each has one JSON form, a size limit and parameters.
Conversions and `@self` run as §17 and §19 say.

### Common rules

- **DS-21.1** The core primitives are these, the id types and `core:def-name` (DS-20.6, DS-20.9), `core:position`
  (DS-20.16), `core:neuron-log-event` (DS-22.18), the types of attributes (DS-23.25), of functions (DS-24.4) and of queries (DS-25.2, DS-25.8), the types of declarations and member paths (DS-20.10, DS-20.11), and `core:null` (DS-19.26):

  | type | extends | JSON form | `@default` |
  | --- | --- | --- | --- |
  | `core:primitive` | `core:inline` | any value but `null` | none |
  | `core:string` | `core:primitive` | string | none |
  | `core:email` | `core:string` | string | none |
  | `core:url` | `core:string` | string | none |
  | `core:boolean` | `core:primitive` | `true` or `false` | `false` |
  | `core:number` | `core:primitive` | number | none |
  | `core:integer` | `core:number` | number | none |
  | `core:small-int` | `core:integer` | number | none |
  | `core:decimal` | `core:primitive` | string | none |
  | `core:timestamp` | `core:primitive` | string | none |
  | `core:date` | `core:primitive` | string | none |
  | `core:year-date` | `core:primitive` | string | none |
  | `core:inline-list` | `core:primitive` | array | `[]` |
  | `core:inline-dictionary` | `core:primitive` | object | `{}` |
  | `core:uppercase`, `core:lowercase`, `core:json`, `core:base64` | `core:string` | string | none |
  | `core:time` | `core:string` | string | none |
  | `core:neuron-string` | `core:string` | string | none |
  | `core:year`, `core:month`, `core:day` | `core:integer` | number | none |
  | `core:count` | `core:integer` | number | none |
  | `core:color` | `core:string` | string | `"#808080"` |
  | `core:theme-color` | `core:string` | string | none |

  Text, numbers and decimals have no default: a field of one is required (DS-14.15) unless its declaration gives
  a `@default` or makes it nullable. A text, a number or a decimal that nobody wrote would look like one an author
  did.

- **DS-21.2** A **character** is a Unicode code point, and **white space** is the Unicode property
  White_Space, both of Unicode 16.0.
- **DS-21.3** A value that breaks a limit of its primitive is refused, never changed to fit. Only `@slice` on
  a string shortens a value, and only where it is set. A declaration or a primitive that
  leaves `@min` greater than `@max` is invalid.
- **DS-21.4** Declarations are limited too: at most 256 entries in each of `@fields` and
  `@functions`, 64 keys in each of `@from` and `@to`, and 32 paths in `@indexed_by`.
- **DS-21.5** `core:primitive` has the parameter `@use_default_on_null` (`core:boolean`, `false`), read by its
  `core:null` conversion (DS-19.26). A field of type `core:primitive` holds any JSON value but `null`, at
  most 100,000 bytes as UTF-8 and 4 levels deep (DS-21.24). No key in it starts with `@` (DS-5.8).

### Text

- **DS-21.6** `core:string` has these parameters:

  | parameter | type | default | effect |
  | --- | --- | --- | --- |
  | `@multiline` | `core:boolean` | `false` | whether line breaks stay |
  | `@remove_any_other_special_characters` | list of strings of one character, nullable | `null` | the special characters that stay; the others are removed |
  | `@trim` | `core:boolean` | `false` | removes white space at both ends |
  | `@slice` | `core:integer`, 0 or more, nullable | `null` | keeps that many characters, the first ones |
  | `@max` | `core:integer`, 0 to 100,000, nullable | `1000` | refuses a longer text; `null` sets no limit but the size of the neuron (DS-5.6) |
  | `@min` | `core:integer`, 0 or more, nullable | `null` | refuses a shorter text |
  | `@options` | list of strings, nullable | `null` | the only values accepted |

- **DS-21.7** Its `@self` runs in this order:
  1. line breaks (CR LF, or any of U+000A to U+000D, U+0085, U+2028, U+2029): each becomes U+000A when
     `@multiline` is `true`, and a space otherwise;
  2. `@remove_any_other_special_characters`, when not `null`: removes every character that is not a
     letter, a mark or a digit (categories L, M and Nd of Unicode 16.0), a space, U+000A, or in the list;
  3. `@trim`;
  4. `@slice`, when not `null`: keeps the first characters and, when `@trim` is `true`, removes white
     space at the end;
  5. `@max`, unless it is `null`, `@min` and `@options`, in that order: refuse. A value equals an option when every
     character is the same.
- **DS-21.8** `core:string` converts `core:boolean` to `true` or `false`, `core:number` to its text
  (DS-21.17), and `core:neuron` as DS-17.19 says.

- **DS-21.9** `core:email` is one email address. It sets `@trim` to `true` and `@max` to 254. After the parsers of `core:string`, it accepts what the HTML standard calls a valid email
  address, and writes the part after `@` in lowercase.
- **DS-21.10** `core:url` is an absolute URL. It sets `@trim` to `true` and `@max` to 2,000.
  After the parsers of `core:string`, it accepts:
  - `http` and `https` URLs as RFC 3986 writes them, with a host and no user information. It writes the
    scheme and the host in lowercase;
  - `mailto:` followed by a valid `core:email`. It writes the scheme in lowercase.
  Any other scheme is refused, `javascript` included.
- **DS-21.11** `core:def-name` sets `@max` to 100. A declaration or a primitive that sets `@slice` on an id type
  (DS-20.9), `core:position`, `core:member-path`, `core:email`, `core:url`, `core:color`, `core:theme-color` or
  `core:neuron-string` is invalid.

- **DS-21.12** These texts set `@multiline` to `true` and `@max` to 100,000. After the parsers of `core:string`:
  - `core:uppercase` and `core:lowercase` apply the full case mapping of Unicode 16.0, for no language;
  - `core:json` accepts JSON (RFC 8259) that follows DS-5.4 and DS-5.5, and writes it as RFC 8785 does;
  - `core:base64` accepts RFC 4648 §4 with padding.
  `core:time` accepts `HH:MM:SS`, from `00:00:00` to `23:59:59`. `@slice` is not valid on `core:json`,
  `core:base64` or `core:time`.

- **DS-21.13** `core:color` is a color in sRGB. It sets `@trim` to `true`. After the parsers of `core:string`, it
  accepts `#` and 3, 4, 6 or 8 hexadecimal digits: red, green, blue and, when there are 4 or 8, how opaque it is. It writes them
  in lowercase, each digit of a short form twice, and leaves out an opacity of `ff`: `#rrggbb` or
  `#rrggbbaa`. Any other text is refused, such as `red` or `rgb(0,0,0)`.
- **DS-21.14** `core:theme-color` is the name of a theme variable: a name (DS-12.1) or a core name (DS-12.2).
  Nothing checks that a theme has it (`core-ui.md` UI-2.4).
- **DS-21.27** `core:neuron-string` is text that names data neurons. It sets `@multiline` to `true` and `@max` to
  100,000. After the parsers of `core:string`, it accepts text in which each `{{` opens a **mark**: the id of a data
  neuron, then optionally `.` and the name or core name of one of its fields, then `}}`. `{{{{` writes `{{` as text.
  Any other `{{` is refused, and so are more than 256 marks. A mark names a neuron that may be deleted or not on this
  copy, and the text is valid all the same. A mark with no field reads the neuron's name (DS-29.10); with one, that
  field. Where its parts are counted, as `@mention` counts them (DS-24.31), each character of its text is one, `{{`
  written as `{{{{` two, and each mark one.

  ```json
  { "text": "Movies with {{data:2b41…}}, who wrote from {{data:2b41….email}}" }
  ```

### Booleans

- **DS-21.15** `core:boolean` reads every input:
  - `true` and `false` are themselves, and `0` (as `0`, `-0` or `0.0`) is `false`;
  - `null` is the field's default when `@use_default_on_null` is `true`, or else `null` when the field
    is nullable, and `false` when it is not. An absent input is `null` (DS-19.3);
  - any other JSON value is `true`, an empty text, list or object included.
  The first is its `@self` and its `core:primitive` conversion, the second its `core:null` conversion.
  A neuron instance is refused.

### Numbers

- **DS-21.16** A `core:number` is an IEEE 754 double, from −(2⁵³−1) to 2⁵³−1, and `-0` becomes `0`.
  `core:integer` takes only whole numbers, and never rounds. `core:small-int` takes −32,768 to 32,767.
  The parameters of `core:number` are `@min` and `@max` (`core:number`, nullable, `null`), both
  inclusive. `core:number` is not exact: `0.1 + 0.2` is not `0.3`.
- **DS-21.17** `core:number` converts `core:string`: white space at both ends is removed, and what is left
  MUST be a number as RFC 8259 writes it, such as `12`, `-0.5` or `1e3`. It gives the nearest double. Any
  other text, such as `1,200` or `+5`, is refused. The text of a number is the one ECMAScript's
  `Number::toString` gives in base 10.
- **DS-21.18** A `core:decimal` is an exact number: a string of digits with at most 40 of them, such as
  `"-12.5"`. Its `@self` accepts `^-?[0-9]+(\.[0-9]+)?$` with white space at both ends, and gives the one
  spelling of that number: no leading zeros but the one before the point, no zeros at the end of the
  fraction, no point without a fraction, and no `-0`. So `"12.50"` is stored as `"12.5"`.
  - `@decimals` (`core:integer`, 0 to 20, nullable, `null`): the most digits after the point. A value
    with more is refused, never rounded.
  - `@min`, `@max` (`core:decimal`, nullable, `null`): inclusive, compared as numbers.
  It converts `core:number` from its text, with an exponent written out.

### Time

- **DS-21.19** A `core:timestamp` is a moment in UTC: `YYYY-MM-DDTHH:MM:SS.mmmZ`, in the Gregorian calendar,
  years 0001 to 9999, seconds 00 to 59. Text order is time order. Its `@self` accepts that form and:
  - a space or `t` in place of `T`, `z` in place of `Z`, no seconds, no fraction, or a fraction of
    another length, of which it keeps 3 digits;
  - an offset `±HH:MM` in place of `Z`, converted to UTC.
  Any other text is refused, such as one without `Z` or an offset, which would depend on the device's
  time zone, or a day that does not exist.
- **DS-21.20** A `core:date` is a day of the Gregorian calendar with no time and no zone: `YYYY-MM-DD`, years
  0001 to 9999. Any other text is refused, a timestamp included.
- **DS-21.29** A `core:year-date` is a day of every year, a month and a day with no year, no time and no zone:
  `MM-DD`, a day that some year has, so `02-29` too. Any other text is refused, a date included; a date converts
  to it (DS-21.26). Text order is the order of the year.

  ```json
  "07-02"  →  "07-02"       "02-29"  →  "02-29"       "02-30", "7-2", "1990-07-02"  →  refused
  ```
- **DS-21.21** The three have `@min` and `@max` (their own type, nullable, `null`), inclusive.
- **DS-21.22** `core:year` goes from 1 to 9999, `core:month` from 1 to 12, `core:day` from 1 to 31 and
  `core:count` from 0.

### Places

- **DS-21.28** A `core:location` is a place on Earth: an object of `lat`, its latitude, from −90 to 90, and `lng`,
  its longitude, from −180 to 180, both numbers in degrees rounded to 6 decimals, about 11 cm, in that order and
  nothing more. It is the place of something, which holds its name. It converts `core:string`, what a person writes
  or pastes:
  - two numbers, by a comma, a semicolon or white space: `-12.046374, -77.042793`;
  - degrees, minutes and seconds, each with its hemisphere, N or S and E or W: `12°02'46.9"S 77°02'34.1"W`;
  - a Google Maps link, of any `google` host: the point of a place in its data (`!3d…!4d…`) before the map's centre
    in its path (`/@lat,lng`), before the parameter `query`, `q`, `ll`, `center` or `destination` holding two
    numbers.

  It refuses, with `reason`: `short_link`, a `goo.gl` link, which only opening it resolves, since parsing never
  reaches the network (DS-19.2); `no_coordinates`, a Google Maps link that names a place with no point; and
  `out_of_range` and `not_a_location`. It converts to `core:url`, the address that opens it in Google Maps, and to
  `core:string`, its two numbers by a comma. Places compare equal when both numbers are; they have no order.

  ```json
  "https://www.google.com/maps/place/Plaza+Mayor/@-12.04,-77.03,17z/data=!3d-12.046374!4d-77.042793"
    →  { "lat": -12.046374, "lng": -77.042793 }   →  core:url "https://www.google.com/maps/search/?api=1&query=-12.046374,-77.042793"
  ```

### Lists and dictionaries

- **DS-21.23** `core:inline-list` and `core:inline-dictionary` have these parameters:
  - `@max_items` (`core:integer`, 0 to 1,000), with no default, so it MUST be set (DS-14.4);
  - `@items_extend` in a list and `@values_extend` in a dictionary (`core:def-id`, default
    `core:primitive`): the primitive each item is parsed into, configured by its chain alone;
  - `@keys_extend` in a dictionary (`core:def-id`, default `core:string`): a primitive that implements
    `core:string`, which each key is, as written. A key that it refuses, or that parsing would change, refuses
    the value.
  A key of a dictionary has 1 to 128 characters. An item that is refused, or that becomes `null`,
  refuses the whole value. Order in a list is kept, and items MAY repeat.
- **DS-21.24** A value is at most 4 levels deep, where a list or an object inside another is one level more,
  and at most 1,000,000 bytes as UTF-8. The dictionaries of DS-20.10 follow DS-21.4 instead.
- **DS-21.25** When the item type is missing from the copy, the value makes its neuron unresolved, as text
  does in DS-14.25.

### What they convert to

- **DS-21.26** The core primitives, `core:list`, `core:neuron` and `core:def` hold these keys in `@to`,
  inherited along the chain (DS-9.6):

  | type | key | gives |
  | --- | --- | --- |
  | `core:primitive` | `core:string` | its text (DS-16.12) |
  | `core:primitive` | `core:json` | the value as RFC 8785 writes it |
  | `core:string` | `core:uppercase`, `core:lowercase` | the text, in capitals or in small letters |
  | `core:string` | `core:base64` | RFC 4648 §4 of its UTF-8, with padding |
  | `core:email` | `core:url` | `mailto:` and the address |
  | `core:timestamp` | `core:year`, `core:month`, `core:day`, `core:date`, `core:time` | that part of it, in UTC |
  | `core:date` | `core:year`, `core:month`, `core:day`, `core:year-date` | that part of it |
  | `core:year-date` | `core:month`, `core:day` | that part of it |
  | `core:inline-list` | `core:count` | how many items it has |
  | `core:inline-list` | `core:empty` | whether it has none |
  | `core:boolean` | `core:not` | its opposite |
  | `core:neuron` | `core:kinds` | the kinds it is: its chain, nearest first, but `core:neuron`, `core:widget` and `core:widget-preset` (DS-28.14) |
  | `core:field-kind` | `core:field-takes-target` | whether a field of the kind names what it holds: `relation` and `list` |
  | `core:field-kind` | `core:field-takes-value` | whether a field of the kind may be required, so given a value: all but `list` |
  | `core:def-id` | `core:library` | whether it names a definition of the library's, `core:…`, which is never written (DS-28.16) |
  | `core:list` | `core:count` | how many items it has |
  | `core:neuron` | `core:string`, `core:neuron-id` | its id |
  | `core:neuron` | `core:def-id` | the id of the definition it extends directly |
  | `core:neuron` | `core:def-name` | the `@name` of the nearest definition in its chain that has one, or `null` (DS-16.11) |
  | `core:def` | `core:string` | its `@name`, or its id (DS-16.11) |
  | `core:def` | `core:def-name` | its own `@name`, or `null` |
  | `core:neuron` | `core:icon` | its icon: a data neuron's own `@icon`, else the nearest `@default` of `@icon` in its chain, what a definition's data neurons have by default, or `null` (DS-23.58) |

  Their keys that are UI definitions are in DS-23.27.

### Examples

| path | of | gives |
| --- | --- | --- |
| `born_at.core:year()` | `"2026-11-13T20:00:00.000Z"` | `2026` |
| `born_at` | the same | `2026-11-13T20:00:00.000Z` |
| `tags`, as text | `["a", "b"]` | `a, b` |
| `tags[-1].core:uppercase()` | `["a", "b"]` | `B` |
| `email.core:url()` | `"ana@example.com"` | `mailto:ana@example.com` |
| `core:def-name()` | a person | `person` |

| type | input | result |
| --- | --- | --- |
| `core:string`, `@trim`, `@slice` 3 | `" ab c "` | `"ab"` |
| `core:string`, `@max` 3 | `"abcd"` | refused |
| `core:string` | two lines | one line, with a space between |
| `core:string`, `@remove_any_other_special_characters` `["-"]` | `"a-b_c!"` | `"a-bc"` |
| `core:string`, `@min` 3 | `"ab"` | refused |
| `core:string`, `@options` `["MX", "US"]` | `"mx"` | refused |
| `core:string` | `12` | `"12"` |
| `core:email` | `" Ana@Example.COM "` | `"Ana@example.com"` |
| `core:email` | `"ana"`, 255 characters | refused |
| `core:url` | `"HTTPS://Example.com/A"` | `"https://example.com/A"` |
| `core:url` | `"example.com"`, `"javascript:alert(1)"` | refused |
| `core:boolean` | `0`, `null`, an absent value | `false` |
| `core:boolean` | `1`, `""`, `"false"`, `[]` | `true` |
| `core:boolean`, nullable | `null` | `null` |
| `core:number` | `" 12 "` | `12` |
| `core:number` | `"1,200"`, `true` | refused |
| `core:integer` | `12.5`, `"12.5"` | refused |
| `core:small-int` | `40000` | refused |
| `core:decimal` | `"012.50"`, `12.5` | `"12.5"` |
| `core:decimal`, `@decimals` 2 | `"0.125"` | refused |
| `core:timestamp` | `"2026-11-13 14:00-06:00"` | `"2026-11-13T20:00:00.000Z"` |
| `core:timestamp` | `"2026-11-13 20:00:00"` | refused: no offset |
| `core:date` | `"2026-02-30"` | refused |
| `core:year-date` | `"02-29"` | `"02-29"` |
| `core:year-date` | `"02-30"`, `"1990-07-02"` | refused |
| `core:color` | `"#ABC"`, `"#aabbccff"` | `"#aabbcc"` |
| `core:color` | `"red"`, `"#12345"` | refused |
| `core:theme-color` | `"@accent"`, `"brand"` | the same |
| `core:theme-color` | `"#ff0000"`, `"@Accent"` | refused |
| `core:inline-list` of `core:number`, `@max_items` 3 | `["1", 2]` | `[1, 2]` |
| the same | `[1, 2, 3, 4]` | refused |

Also to cover: every result above parsed again gives itself (DS-14.11, DS-19.29); a text field changed to
`core:boolean`, where every stored text, `"no"` included, reads `true` (DS-14.19).

### Rationale

- **DS-21.3** A value changed to fit is one that nobody wrote. An author who prefers a shorter text to a
  refusal says so with `@slice`.
- **DS-21.9, DS-21.10** Part of an address or of a URL is another address or URL, so neither can be
  sliced. A URL
  that can run code must not be one click away from a reader (DS-6.1).
- **DS-21.16, DS-21.18** Money in doubles gains and loses cents. One spelling for each decimal makes equal
  numbers equal values.
- **DS-21.19** With one zone and one length, every runtime compares and sorts moments as text. How a moment is
  shown to a person is up to the core UI (DS-16.8).
- **DS-21.26** Text in UTC, with no language, is the same on every device, so it can be indexed and compared.
- **DS-21.20** A birthday is the same day everywhere. As a moment, it would fall on another day elsewhere.
- **DS-21.29** What comes back each year, an anniversary or a birthday whose year is not known, has no year to give;
  a date would make one up. February 29 is kept: it is a day some years have.
- **DS-21.28** People find a place on a map and share its link; a field that takes the link takes it as they have it.
  A name is the thing's, not its place's.
- **DS-21.17** Separators mean different things in different countries: `1,200` is one thousand or one point
  two.

### Deferred

- More core primitives (DS-10.7).
- Pictures and files. → `capabilities.md`. Formatted text → the core UI.
- More UI inputs, such as one for a date. → the core UI.
- Generated defaults in authors' fields. Not planned for now (DS-8.17).
- Other time formats, such as a number of seconds. A definition can add a conversion.
- Places near a point, within a distance: a condition, and an index that answers it.
- Short links to a map, resolved by a capability that may reach the network.

## §22 Lists

A list is a neuron that other neurons are put in. Neurons with a life of their own, such as persons, are
put in it by an entry each, so one person can be in many lists. A neuron that belongs to one list only
names it as its `@parent`. Adding an item never writes the list, so copies apart can add to the same list.

### Definitions

- **DS-22.1** The core definitions of lists are these, and declare these fields:

  | definition | extends | field | type | default |
  | --- | --- | --- | --- | --- |
  | `core:list` | `core:neuron` | `@items_extend` | `core:def-id` | `core:neuron` |
  | | | `@max_items` | `core:integer`, 0 or more, nullable | `null` |
  | `core:list-entry` | `core:neuron` | `@item` | relation to `core:neuron` | |
  | `core:log-list` | `core:list` | | | `@items_extend`: `core:neuron-log` |
  | `core:neuron-log` | `core:neuron` | DS-22.18 | | |

  Authors MAY extend `core:list` and `core:list-entry`, such as an entry that also says what a person
  does in a team.
- **DS-22.2** `@items_extend` names a definition that is not inline and is neither `core:def` nor
  implements `core:list-entry`. A list that breaks this is invalid, and one whose `@items_extend` is
  missing from the copy is unresolved.

### Items

- **DS-22.3** The **items** of a list are the data neurons in the copy that implement its `@items_extend` and
  - are named by the `@item` of a list entry whose `@parent` is the list; or
  - are children of the list, and not list entries.
  A neuron is in a list once. When it is there both ways, it counts as a child. Being in a list does not
  change the state of any neuron, and what a list's children leave out, such as an entry whose `@item`
  dangles, is not an item. A core MUST be able to list what is left out, and why.
- **DS-22.4** A **list entry** is a data neuron that implements `core:list-entry`. Its id is the one DS-11.5
  derives, so a list has one entry for each neuron. An entry that has no `@parent`, or whose id is not
  that one, is invalid, and a core MUST refuse an update that changes its `@parent` or its `@item`.
- **DS-22.5** A core MUST refuse a local write that adds a neuron to a list, as a child or through an entry,
  when:
  - the list is not valid, or the `@parent` of an entry is not a list;
  - the neuron does not implement the list's `@items_extend`, a definition included;
  - the neuron is already in the list;
  - the list has `@max_items` items or more.
  Another copy's write MAY break the last two. Neither makes the list, or a neuron in it, invalid.
- **DS-22.6** Adding a neuron whose entry is deleted restores the entry (DS-20.17) and gives it the place
  asked for, in one write.
- **DS-22.7** Changing `@items_extend` leaves out the items that no longer fit and changes none of them. A
  core MUST be able to list them before the update. A definition that implements `core:list-entry` or
  `core:log-list` and is a singleton definition is invalid, since its neurons' ids are already derived.

### Deleting

- **DS-22.8** Deleting a data neuron also deletes every list entry of the copy that names it as its `@item`,
  with the same `@deleted_at`, besides unresolved ones (DS-3.14). An entry that arrives later is left
  out (DS-22.3).
- **DS-22.9** Restoring a neuron also restores the entries that name it and hold the `@deleted_at` it held.
  A core MUST refuse to restore an entry whose `@item` dangles.
- **DS-22.10** Deleting a list deletes none of its items, and writes none of its entries. They are not read
  until it is restored. A neuron leaves a list when its entry is deleted or, for a child, when its
  `@parent` changes.
- **DS-22.11** Purging a neuron also purges, deleted or not, the list entries that name it as their `@item`
  or their `@parent`, and its log list with its log entries.
- **DS-22.12** A core MUST make all the writes of DS-22.8, DS-22.9 or DS-22.11 on its copy or none, and they are
  published together. When the one to the neuron is superseded (DS-3.5), so are the others.

- **DS-22.13** `core:list` reads `null` as an empty list: its `core:null` conversion gives an object without
  fields. So a neuron that requires a list, and is saved without one, gets one of its own.

### Reading

- **DS-22.14** The items of a list are in the order of the entries and children that put them there (DS-20.15),
  and what is left out takes no place.
- **DS-22.15** A core MUST be able to read a list in pages: up to a number of items, 1,000 at most, after or
  before a given entry or child, or from either end. An item added meanwhile does not shift what comes
  after it. A core MUST NOT need to read every item to read one page, one item (DS-16.17) or its `core:count`.
- **DS-22.16** Given a neuron, a core MUST be able to return the lists it is in (DS-15.8).

### Logs

- **DS-22.17** `@logs` is the log list of a neuron. The core creates it, with the id of DS-11.5, and sets
  `@logs`, in the write that adds the first log entry.
- **DS-22.18** A **log entry** is a data neuron that implements `core:neuron-log`, whose `@parent` is a log list.
  `core:neuron-log` declares these fields:

  | field | type |
  | --- | --- |
  | `@event_type` | `core:neuron-log-event`, which extends `core:string` and takes a member name (DS-12.1) or a core name (DS-12.2) |
  | `@message` | `core:string`, `@max` 299 |
  | `@triggered_by` | `core:user`, nullable (DS-27.9) |

  When it happened is its `@created_at`.
- **DS-22.19** Only functions (`@log`, DS-24.12) and updates of a definition that logs them (DS-27.8) write log entries.
  A core MUST refuse any other local write that creates one, and every update to one.

### Examples

```json
{ "_id": "data:4c…", "@extends": "core:list", "@items_extend": "def:9a1e0c44-…" }
```
A list of persons (DS-14.27).

```json
{ "_id": "data:7a…", "@extends": "core:list-entry",
  "@parent": "data:4c…", "@item": "data:2b…", "@position": "i0000001" }
```
Puts the person `data:2b…` in it. Its id is the UUIDv5 of both ids (DS-11.5).

```json
{ "_id": "data:8e…", "@extends": "core:neuron-log", "@parent": "data:51…", "@position": "i",
  "@event_type": "renamed", "@message": "Ana became Ana María" }
```
A log entry: it is in one list only, so it needs no list entry.

| what happens | the list |
| --- | --- |
| Ana is added twice on one copy | the second is refused (DS-22.5) |
| two copies apart add Ana | one entry: both wrote the same neuron (DS-3.5, DS-3.6) |
| Ana is removed and added again | her entry is restored, at the end (DS-22.6) |
| Ana is deleted | her entry is deleted too (DS-22.8) |
| Ana is deleted while another copy adds her | the entry dangles and is left out (DS-22.3) |
| Ana is restored | the entries deleted with her are back, and so is the one left out |
| a cat is added to the list of persons | refused (DS-22.5) |
| the list is deleted | the persons stay (DS-22.10) |
| the list is restored | it has its persons again |
| a new neuron with a required `person_list`, saved without one | a new empty list of persons, made in the same saving |
| the same, with `"person_list": {}` | the same: the draft takes `@items_extend` from the relation (DS-19.19) |

| path from a widget | result |
| --- | --- |
| `person_list[0]` | the first person |
| `person_list[-1].first_name` | the first name of the last one |
| `person_list[-1]`, with no persons | `null` |
| `person_list.core:count()` | `2` |
| `person_list[-1].mother` | the last person's mother |
| `tags[0].core:uppercase()` | the first tag, in capitals |
| `settings["color"]` | the value of `color` in an inline dictionary |
| `person_list["color"]`, `first_name[0]` | an error |

Also to cover: the last place of a list with `@max_items` taken on two copies apart (both stay,
DS-22.5); a neuron that is both a child and the item of an entry (counted once); two copies
writing the first log entry of one neuron (one log list, two log entries); deleting a neuron whose
deletion is superseded (its entries stay, DS-22.12).

### Rationale

- **DS-22.3** A list may be shared by many widgets and a person by many lists. An entry keeps the link out of
  both, so adding writes neither.
- **DS-22.4** One id for a list and an item makes a repeated item impossible, instead of something to
  clean up.
- **DS-22.8, DS-22.10** An entry says nothing without its item. An item says everything it did without the
  list.
- **DS-22.13** Most lists belong to one neuron. Without this, making that neuron would take two steps.
- **DS-22.15** A list has no limit, so nothing may have to read all of it.
- **DS-22.17** Two copies that log the first event of a neuron create the same log list.
- **DS-22.19** A log that anyone can write or change proves nothing. Logging every update by itself would
  double the writes; DS-27.8 lets a definition ask for it.

### Deferred

None.

## §23 UI

A UI is something that a neuron or a value can be converted to, as it can to an email or a year. `@to`
(§16) says which UI elements show it and how they meet its data. The result is never stored: a core works
it out, and a core UI draws it (`core-ui.md` §4).

### UI definitions

- **DS-23.1** `core:ui` is an inline definition (DS-8.13). A **UI definition** is one that implements it. Its
  parameters (DS-8.14) are its **attributes**, such as `@text`.
- **DS-23.2** An **element** is what converting to a UI definition gives: that definition, its attributes
  with a value each, its children, and the **thing** it shows, which is a neuron, a draft or a value.
- **DS-23.3** A `def:` UI definition is a **custom UI**. It sets attributes at its root, as a custom primitive
  sets parameters, and MAY hold `@children`, an object of children (DS-23.7), and a grid `@fixed_children`
  (DS-23.47). It holds no `@fields`, `@functions`, `@from`, `@indexed_by` or `@to`. A layout that changes with
  its space is several UIs, one extending another, chosen by area thresholds (DS-23.42). No UI definition is `@unique`, and no attribute
  is named like a key that `core:neuron` or `core:def` declares, `@children` or `@fixed_children`.
- **DS-23.4** The id of a UI definition is used only:
  - as a key of `@to`, and as a key or an `@extends` inside its entry (DS-23.5, DS-23.7);
  - in attributes that name a UI definition (DS-23.25);
  - as the last segment of a path that is a string entry (DS-23.6).
  A path or a template that reaches one anywhere else is an error. It is not a key of `@from`, an entry of
  `@returns`, a named kind (DS-19.1), an indexed path (DS-20.24) or the type of a field.

### Entries

- **DS-23.5** The value of a key of `@to` that is a UI definition is its **entry**. It is one of:
  - an object of attributes (DS-23.9) and children (DS-23.7), and for a grid, `@children` or `@fixed_children`
    (DS-23.34, DS-23.47). It MAY hold `@extends`, a UI definition that implements the key, and then gives an
    element of that one;
  - a path, as a string (DS-23.6);
  - `null`, which removes the entry inherited from the chain;
  - a definer value (DS-26.3), which gives an element of the UI definition it defines, with its output as the
    entry. That UI definition MUST implement the key, except for `core:define-ui-responsive`, whose output is an
    entry of the key where it stands (DS-26.11).
  DS-16.13 does not apply to it: an element is not parsed.
- **DS-23.6** A string entry is a path (DS-16.6) whose last segment is the id of a UI definition with a call, such
  as `"core:ui-grid-row()"` or `"mother.core:ui-grid-row()"`. It gives the element that the path gives, which MUST
  implement the key. Otherwise the evaluation returns an error. Converting to a UI takes two inputs, `width` and
  `height`, each a `core:size` or `null`: the space of the element (DS-23.40). A call that sets neither passes on
  the space where the entry stands, and one that sets one gives that length instead, such as
  `"core:ui-grid-row(width: 8)"`. Any other argument is an error.
- **DS-23.7** In an entry, a key that does not start with `@` is a **child**, an element inside the element:
  - the id of a UI definition, when the child is of that UI;
  - a name (DS-12.1), or the id of a definition that is no UI definition, which counts as a name, as in a form
    (DS-14.8, DS-23.28). The child then holds `@extends`, the id of its UI definition, or is a definer value
    whose output gives one (DS-26.3). A name is how an element holds several children of one UI.
  The value of a child is an object of attributes and children, or `null`, which removes an inherited child
  (DS-23.13). Child names are in no namespace (DS-9.7). In a grid, such a key is its content, and its children
  are in `@children` (DS-23.34).
- **DS-23.8** Children are in the order of their `@order`, then of their keys, compared by code point.

### Attributes

- **DS-23.9** The value of an attribute is one of:
  - a string, which is a template (DS-16.19). When it is exactly one `${path}`, and the type of the
    attribute does not implement `core:string`, it gives the result of the path, not its text;
  - an object that holds `@extends`: a conversion, as one of `@to` (DS-16.2);
  - any other JSON value, as it is.
  An attribute whose type is `core:source`, `core:event` or `core:branches` is never a template or a
  conversion (DS-23.25).
- **DS-23.10** The result is parsed into the declaration of the attribute. A nullable attribute whose value is
  exactly one path that reaches `null` is `null`, even one of a text type, which would otherwise read it as empty
  text: so `${favorite.core:icon()}` gives no icon for a neuron that has none. An attribute that nothing sets
  reads its default, found as DS-23.13 says. One that is neither nullable nor has a default is
  **required**: an element whose required attribute is missing or `null` is left out, and reported.
- **DS-23.11** An attribute that the UI definition of an element does not declare, or a child of an element
  that takes none, is left out, and reported. A core MUST refuse a local write of a neuron whose own `@to`
  or root holds one, when the definition is in the copy, or holds a value that is not a template, a path
  or a conversion and is not valid for its attribute.
- **DS-23.12** A refused value, or an error in one attribute, makes the core UI show the generic element with the error in
  place of that element (DS-13.9), and of no other.

### Layers

- **DS-23.13** An element takes its attributes and children from **layers**. From the nearest to the farthest:
  1. what is written for it: as a child, in each layer of the element that holds it; or as an entry that
     sets `@of` (DS-23.16), that entry, in each definition of the chain that has it;
  2. when it is asked of a thing (DS-23.17) or a thing is converted to it, the entries of that thing under
     the key: its own, then those of its chain (DS-9.6);
  3. the root of each UI definition in its chain, the nearest first (DS-23.3);
  4. the defaults that its attributes declare: the `@default` of each declaration, or `null` when it is
     nullable. The `@default` of an attribute's type is not one.
  The nearest layer that sets an attribute gives its value. Its children are those of every layer, and one
  key in several of them is one child, whose own layers are those values, in the same order. A layer
  that holds `null` for a child, a path for an entry, or an `@extends` unlike the nearest one that a named
  child holds, does not count, and neither does any farther one. A path counts only when no nearer entry
  of the same thing is an object, and layer 1 then goes over the element it gives (DS-23.17). A named child that holds no `@extends` in any layer is left out, and reported, except in a grid (DS-23.35).
- **DS-23.14** The path of an attribute starts at the neuron or value whose `@to`, own or inherited, gives its
  layer. In the root of a custom UI, it starts at the thing the element shows. A neuron can so be shown
  inside another, each reading its own data.
- **DS-23.15** An entry that a definition holds is inherited like any other (DS-9.6). With `core:ui-grid-row` in
  `person`, every `employee` and every `contact` has that row, whatever their definitions add to it, and
  whatever shows a `person` shows them.

### What an element shows

- **DS-23.16** `@of` names the thing that an element shows. Without it, an element shows the thing whose
  `@to` is being converted and is made of layers 1, 3 and 4 alone. A `@of` whose path stops before
  it reaches anything, such as at an empty relation, leaves the element out. An inline field that holds
  `null` is still a thing: its value is `null`.
- **DS-23.17** An element with `@of` keyed `core:ui` **asks** the thing for its own UI, what it is, such as the
  frame of an app or a router. An element with `@of` of any other UI definition does not ask: it draws the thing it
  reaches itself, its paths starting where its entry is written (DS-23.14). A table, a tree and a router ask as they
  say (DS-23.20, DS-23.21, DS-23.23, DS-23.32). Asking a thing for a key goes so: when neither
  the thing nor its chain has that key, it asks for the definition that one extends, and so on up to
  `core:ui`. A thing that has none of them shows nothing there (DS-23.27). When the element that answers is of another UI
  definition than the one asked, layer 1 sets only what that definition declares (DS-23.11), and nothing
  is reported. A **custom UI** needs no key: converting any thing to it, asked or not, gives an element
  of it, with the thing's entries under its id as layer 2 when there are some.
- **DS-23.18** A **context** is a UI definition that elements ask for, so that a definition can say how it
  is shown there: `core:ui` anywhere, `core:ui-grid-row` in a row, `core:ui-input` where it is edited. A key
  that is a context MAY hold a path to the element it gives, such as `"core:ui-input":
  "@.core:ui-checkbox()"`. DS-16.15 applies to each key that is asked for.
- **DS-23.19** An element whose UI implements `core:ui-input`, and whose `@value` is exactly one
  `${path}` that ends at an inline field, or `${@}` on a value that is in one (DS-18.2), edits that field. What a person
  enters is parsed into the field (DS-18.9). It does not edit a field that only the core sets (DS-20.3), or
  a neuron that is not valid. When edits are saved is up to the core UI.

### Lists and trees

- **DS-23.20** `core:ui-grid-list` shows the items of a thing that is a list, an inline list or the result of a query (DS-25.14), and so
  does `core:ui-table` (DS-23.21). A grid list holds one child, keyed by a UI definition (DS-23.7): the **item
  entry**. It draws every item, and its paths start at that item (DS-23.14): `${@}` is the item; with `@each`, they
  start where the entry is written, and the item is the name `@each` gives (DS-23.22). The item is not
  asked (DS-23.17), so its own entries do not change how it shows; a grid list with no item entry is an error in it.
  With `@dense`, a `core:boolean`, `false` by default, a core UI draws its items close together, little room around
  each.
  A table, and a tree, ask each item for the UI definition that `@items_ui` names, and their child under that key,
  if any, is layer 1 of every item. A list takes no other child (DS-23.11), and a tree takes `core:ui-expanded` too
  (DS-23.23). What goes around a list is in the element that holds it.
- **DS-23.21** `core:ui-table` shows the items of a list or of a query in rows, with their children in columns, a page at
  a time: it gives the core UI `@page_size` rows, and which page is shown is UI state. For a large set, its `@of` is a
  `core:query-table` (DS-25.3). A row MAY read through relations, and the rows of a composed definition
  (DS-25.19) bring neurons of several definitions into one table. Its columns are
  the children that the table's own layers hold under its `@items_ui`, in the order of DS-23.8. Their
  `@order` there MUST be a literal. A cell is in the column of its child key, and stays empty when the row
  leaves that child out. A child of a row that is no column is left out. `@headers` gives the text over each column, by its
  child key. A table without columns is left out, and reported.
- **DS-23.22** `@each` is a name for the item. In the values that the `@to` holding `@each` writes inside that
  element, a path MAY start with the name, which is then the item. It comes before a member of the
  same name, and an inner `@each` before an outer one.
- **DS-23.23** `core:ui-tree` shows nodes that can be opened. Its first nodes are the items of a thing that is
  a list, or else the thing itself. Nodes are asked for `@items_ui`, as items are, and `@each` names the node.
  `@branches` says which nodes a node holds:
  - `null`: its items when it is a list, and otherwise its children (DS-20.12);
  - a `core:source` that gives a list, whose items they are, or one neuron;
  - `{ "@inverse": name }`: the neurons that hold it in the relation of that name (DS-15.8), by
    `@position` when the name is `@parent` (DS-20.15) and otherwise by `_id`.
  An open node also shows `core:ui-expanded`, when the tree has a child under that key: the node's own
  `core:ui-expanded` with that child as its layer 1, or the child alone when the node has none. It MAY hold
  another tree.
- **DS-23.52** A list, a table or a tree with `@search` set to `true` is **searchable**: the core UI shows a box to
  write in with it. What a person writes there is UI state (DS-4.6), never a neuron, kept for that element on that
  device. A query in the element's `@of` (DS-25.14) reads it as the name `@search`, as a step reads `@now`
  (DS-24.9): `${@search}`, the text written, or `""` when there is none. A searchable element whose `@of` is no query
  shows the box, and nothing reads it.
- **DS-23.53** When the text of a searchable element changes, the core UI asks for its items again, from the first
  page (DS-22.15). A core reads `@search` nowhere else: an event, a template outside the query, and a step do not
  see it.
- **DS-23.54** A grid's `@padding` says on which axes it has the **standard padding** of the themes inside its
  edges: `none`, `x`, `y` or `both`. Across (`x`), it is `@padding_x` at its start and end; down (`y`), `@padding_y`
  at its top and bottom; in rem, fields of `core:theme` whose defaults are 1 and 0.75. Its children and its content
  are laid out in what is left (DS-23.40); its fixed children stay over its whole area (DS-23.47). The core lays out
  with these defaults, so a theme does not change them yet.
- **DS-23.55** `@align_x` and `@align_y` say where the children and the content of a grid stand in the cells they
  take: at the start, the center or the end of that axis, taking only the length they need, or stretched over all of
  it, the default. The space a child is laid out for is its cells' all the same (DS-23.40): it MAY take less, never
  more.
- **DS-23.64** A grid with `@max_width` is never wider than it, in rem: given more, it lays out its children and its
  content at that width, standing centered across the space it is given, as a page does in the middle of a wide
  window; given less, it takes what it is given. What it holds sees only its width, so area thresholds within it
  choose by it (DS-23.41). A null one sets no limit.
- **DS-23.56** Text has a size, `@font_size` in rem, 1 by default, and a weight, `@font_weight`: `normal`, the
  default, `medium` or `bold`. `core:ui-title` is text that is larger and bold: it sets them to 1.25 and `bold`, and
  an element of it MAY set either. A core UI draws a weight as 400, 500 or 700. Text MAY have `@tooltip`, a nullable
  `core:string`, which a core UI shows as plain text while the pointer is over it.
- **DS-23.57** `core:ui-title-input` is a title a person clicks to edit. It extends `core:ui-title`, and declares
  `@neuron`, a nullable `core:data-neuron-id`; `@field`, the key of a field, a `core:string`, `@name` by default;
  `@placeholder`, a nullable `core:string`; `@disabled`, a `core:boolean`, `false` by default; `@open`, a
  `core:boolean`, `false` by default, open to write in as soon as it shows, also when it takes the place of another
  title; `@enter`, a nullable `core:event` (DS-23.24) that pressing Enter in it runs once what was written is saved;
  and `@invalid`, a `core:boolean`, `false` by default: a name that must be given and was not, which a core UI marks
  with a red border while it is empty. Its `@text` is the text of that field of that neuron (DS-16.10), or
  empty when the field is null or there is no such neuron; what an element sets for it gives way. It edits that field
  as DS-23.19 says, when it is an inline field a person may edit and it is not `@disabled`; a neuron with no such field, as any but a widget
  has no `@name` (DS-28.1), shows it and edits nothing. While `@text` is empty it shows `@placeholder`,
  which is not the field's value and is never written; with none set, it is "Unnamed" for the name of a widget, any
  widget (DS-28.1), and for any other the neuron's `core:def-name` (DS-16.11), unless the field is the empty string,
  empty on purpose, which has none (DS-28.1). A core UI shows it as
  the title, an input in its place when a person clicks it; it saves the field when the person confirms or leaves,
  setting it to `null` when emptied, and leaves it as it was when the person cancels. It takes only the width of its
  text, and a click on it that edits does not reach what holds it, such as a row that opens on a click (DS-23.24).
- **DS-23.58** `core:icon` is one of the core UI's own pictures (its `@options`), of three kinds:
  - **Controls:** `check`, `times`, `plus`, `minus` and `menu`. A core UI draws them as lines in the color of the
    text.
  - **Emojis:** the icons of widgets (DS-28.1), each in a category that an icon selector searches by (DS-23.67):
    `widget`, `note`, `task`, `checklist`, `list`, `folder`, `brain` and `star`, of `widgets`; `cat`, `bird`, `dog`,
    `fish`, `rabbit`, `turtle` and `butterfly`, of `animals`; `laptop`, `phone` and `cluster`, of `technology`; `house`
    and `office`, of `buildings`; `person`, `people`, `child`, `elder`, `student`, `worker` and `family`, of `people`;
    `heart`, `thumbs-up`, `smile`, `sad` and `fire`, of `reactions`; `briefcase`, `calendar`, `pencil`, `paperclip`
    and `chart`, of `office`; and `tree`, `flower`, `leaf`, `mountain` and `wave`, of `nature`. A core UI draws them as emojis: minimalist colored pictures of an object or a concept, in their own
    colors, the same in every theme.
  - **UI icons:** `zoom-in`, `zoom-out`, `sun`, `moon`, `tab`, `pane`, `cloud`, `edit`, `trash` and `favorite`, a solid star, pictures of what a person does to
    the UI. A core UI draws them solid, in tones of one color, so they merge with the UI: the theme's `@icon` (DS-7.9),
    `@icon_hover` while the pointer is over the button that holds one, and `@icon_on` while that button is on
    (DS-23.66). Being under the pointer is UI state a core UI shows, never an event that runs a step or a value that
    is stored. `tab` is a square with an arrow out of its corner, as a link that opens elsewhere is drawn. A core UI MAY
    also give an emoji a UI form, which an icon button draws: the `widget` of `+ New`.

  One a core UI cannot draw shows its `@text`; a `core:ui-icon` with no `@icon` shows nothing. One with `@click` is a button of its picture alone, with no
  background, read as its `@text`, that runs it.
- **DS-23.59** A grid that sets `@resizable` lets a person drag the lines between its divided columns, and between
  its divided lines. A line runs only where no cell spans across it. The core lays the grid out as DS-23.43 says. How
  far each line was dragged is UI state (`core-ui.md` UI-4.5): a core UI keeps it for that grid on the device, never
  in the dataset. A line never leaves less than a tenth of the length to either side.
- **DS-23.60** `core:ui-text-area` extends `core:ui-input` and declares `@placeholder`, a nullable `core:string`. It is
  text of many lines that edits its field as DS-23.19 says:
  - **How it shows.** A box that shows where it is, as an input's (DS-23.61), a few lines tall at least, with no
    handle. It fills where it stands, and scrolls inside itself. While the field is empty it shows `@placeholder`,
    which is never written.
  - **Saving.** A core UI saves the field as a person writes, a moment after they stop and when they leave it, and
    sets it to `null` when emptied.

- **DS-23.61** Every `core:ui-input` declares `@placeholder`, a nullable `core:string`: what it shows while it is
  empty, never written. `core:ui-number-input` is a number to write in, `core:ui-date-input` a date to choose, `core:ui-year-date-input` a day of every year (DS-21.29), its month and
  its day chosen apart and saved once both are, and
  `core:ui-choice` one of its `@options`, a list of strings. A core UI draws a box to write in so it shows where it
  is: a border and a background, the border stronger in focus, and red while it is `@invalid` and empty (DS-23.73).
  A checkbox shows its placeholder beside it. Every one also declares `@bare`, a `core:boolean`, `false` by default:
  bare, it is drawn as its value alone, no border nor background, edited in place, a shade showing under the pointer
  and a line under it while it is written in, red while it is `@invalid` and empty; its placeholder in italics.
  - **A choice** also declares `@labels`, what each option reads as, in order; `@icons`, a `core:icon` for each, or
    null; `@kinds_of`, a nullable `core:def-id`; and `@buttons`, a `core:boolean`, `false` by default. With `@kinds_of`,
    the core gives as its options the ready-made kinds of that definition (DS-28.9): the definitions whose chain holds it
    but it, by `@name`, each its id, its name as its label and its icon. A core UI draws a choice as a list to open, or
    with `@buttons` as a row of buttons, on as many lines as they take, each its icon and label, the one chosen marked;
    a choice with a placeholder has one more, last, its placeholder, which chooses none.

  A core UI saves the field an input edits (DS-23.19) as a person goes:
  - **At once** for a check or a choice.
  - **A moment after they stop**, and when they leave the input, for what they write.
  - **Emptied**, a text is `null`.
  - **One after another:** the saves of one neuron wait for each other, whichever input makes them.
  - **What is stored comes in** as it changes, whenever nothing written in the input waits to be saved, also while it
    is in focus, so what another person saves shows as soon as theirs is published, and its own once it is stored; a
    caret stays where it was, at the end when it was at the end. While something written waits, the input keeps it.
    A save that ends shows nothing of what was stored before it, which is still all there is until the new value
    comes in; a refused one puts the stored value back.
  - **A local field** (§29) is set with `@set_local`, within the workspace the input stands in (DS-29.14), as it is
    written: the core gives its edits as local, with that workspace.
- **DS-23.62** `core:ui-neuron-picker` shows the neuron a field names, and lets a person choose it. It declares
  `@neuron`, a nullable `core:neuron-id`; `@field`, the key of a field, a `core:string`, one keyed by its type too
  (DS-14.8); `@implements`, a `core:def-id`, `core:neuron` by default; `@placeholder`; `@adds`, a `core:boolean`, `false` by default; `@compact`, a `core:boolean`, `false` by default; and `@target` and `@create`, which the
  core sets:
  - **What it names.** `@target` is the neuron that field of that neuron names, its id, its name (DS-29.10) and its
    icon (DS-23.58), or `null`. It edits that field as DS-23.19 says. The field is a relation, or an inline
    `core:data-neuron-id`, or a local field of either (§29), set with `@set_local()`.
  - **What it may name.** Its one child, `choices`, is a searchable `core:ui-grid-list` of the neurons that implement
    `@implements`. Each row shows a neuron's icon and name, and a click on it sets the field to it with `@set()`. With
    `@adds`, the field names a list (DS-22.1): a click adds the neuron to it with `@add_item()` (DS-24.33), and the
    picker names nothing itself.
  - **A new one.** `@create` is `@implements` when a name alone makes a neuron of it: it is a widget, which has a
    name, and each field of its own is nullable or has a default; else `null`.
  - **How it shows.** A core UI shows the target by its icon and name, which a click opens, and a way to empty it; and
    below it a searchable dropdown: a box to write in, which opens on focus a list of the choices, narrowed as a person
    writes, each a row to choose. The list stands over everything, under its box, or over it where there is more room
    above, so nothing of the layout hides it. While `@create` is a definition and something is written, its last option is
    Create, which makes a neuron of that definition named as written and chooses it, as a row would. A click outside it,
    or Escape, closes it. It shows nothing of the neuron it names but its icon and name.
  - **Compact.** With `@compact`, in place of the box a small button after the target opens the list, `Add` with
    `@adds`, else `Change` while it names one and `Choose` while it names none; the box to write in stands at the top
    of the list, in focus. The list is as wide as its button, 16 rem at least, and stays in the window.

- **DS-23.63** `core:ui-modal` holds its children over the whole panel of the workspace it stands in (DS-23.32),
  until a person closes it. It declares `@title`, a nullable `core:string`, and `@close`, a nullable `core:event`
  (DS-23.24):
  - **How it shows.** A core UI draws it over the workspace's panel, not in the cell where it is written: a header of
    its title and a close button, and below it what it holds, as tall as it takes, never pressed into the panel,
    which scrolls. A `core:ui-title-input` it holds is its
    title instead, in the header, open to write in when it opens; else it puts the first box to write in in focus.
  - **Closing.** The close button, or Escape, runs `@close`. What it closes is up to that event, such as a local
    value that hides it, and with none it has no close button.
  - **Where it is written.** It is shown while the element is: a `@hidden` cell, or one left out, shows no modal.

- **DS-23.65** `core:ui-neuron-text` extends `core:ui-input` and shows a `core:neuron-string` (DS-21.27), each mark
  a link, written in place. The core sets `@parts`, `@mention` and `@neuron_fields`:
  - **Its parts.** `@parts` is its value in order: a text as `{ "text" }`, and a mark as `{ "mark", "id", "name",
    "icon", "open" }`: the mark as written, the neuron it names, its name (DS-29.10), its icon (DS-23.58), and an event
    that opens it in a new tab of the pane in focus (`open_in_tab()`, DS-23.31). A mark of its name also has `fields`,
    those another mark of it may read: its fields by name (DS-12.1), not local ones, inline or relations, 64 at most,
    each `{ "name", "label", "value" }`, the value as text when it is one line, else `null`. A relation, or a
    `core:data-neuron-id`, names a neuron instead, and has `target`, that neuron, its name as `value`, and its `icon`;
    one that names no neuron on this copy is left out. A mark that reads a field
    has instead `field`, `label` (DS-26.21), and `value`, that field's text, or `null` when it has none. A neuron that is
    not on this copy, or is deleted, has `"name": null` and no event, and a core UI shows it as unknown, never by its
    id. They are read as the element is converted: a value changed later shows when the element is asked for again.
  - **Putting a mark.** Where it edits a field (DS-23.19), `@mention` is an event: the step `@mention()` (DS-24.31)
    for that field, which a core UI runs with `@target`, the neuron chosen, `@at`, where the person is, and `@reads`, the
    field chosen, if any. Its one
    child, `choices`, is a searchable `core:ui-grid-list` of the data neurons whose `@name` holds what is searched,
    besides the app, each a row of its icon and name. `@neuron_fields` lists the fields of the neuron it edits as a
    mark of its name lists them, `fields`, but the field it edits. Without edits, `@mention` and `@neuron_fields` are
    `null` and it has no child.
  - **How it shows.** A core UI shows each link of a name by its icon and name, and each link of a field as a
    reference: its value, highlighted, or where it reads from while it has none. A click opens the neuron. When the
    element is asked for again, it draws again each link whose part changed, also while a person writes in it,
    leaving the text and where they write as they are: a reference to a field of the same widget shows its new value
    as soon as that is saved. A dot that
    starts a word shows the choices below it at once, then those for what follows the dot, asked for a moment after
    the person stops typing; choosing one puts its mark in place of the dot and what follows it. A dot right
    after a link of a name shows that neuron's `fields` instead, those whose label or name holds what follows the dot,
    each with its value; choosing one puts a mark of that field in place of the link and the dot, and choosing one
    with a `target` puts a mark of that neuron's name there instead, so a dot after it lists its fields in turn, as far
    as relations go. A dot and `@` that start a word show `@neuron_fields` the same way, the neuron's own: choosing
    one puts a mark of that field of the neuron it edits in place of the dot and what follows it, so a contact's
    story that reads `.@email` holds `{{id.email}}` and shows the contact's email. Escape closes any of them.

  ```json
  [ { "text": "Write to " },
    { "mark": "{{data:9c…}}", "id": "data:9c…", "name": "Ana", "icon": "widget", "open": { "@run": "…" },
      "fields": [ { "name": "friend", "label": "Friend", "value": "Beto", "target": "data:2b…", "icon": "widget" },
                  { "name": "email", "label": "Email", "value": null } ] } ]
  ```
  A dot after Ana, then Friend: the link becomes Beto's; a dot after Beto lists his fields. In Ana's own story, `.@`
  lists hers, `@neuron_fields`:

  ```json
  [ { "name": "friend", "label": "Friend", "value": "Beto", "target": "data:2b…", "icon": "widget" },
    { "name": "email", "label": "Email", "value": "ana@example.com" } ]
  ```

  ```json
  { "core:ui-neuron-text": { "@value": "${text}", "@placeholder": "Write something…" } }
  ```

- **DS-23.66** `core:ui-icon-button` extends `core:ui-button` and is a button that is its icon: `@icon`, a nullable
  `core:icon` as a button's; `@text`, a short text before it, such as `+`, empty by default, and all it shows when it
  has no icon; `@label`, a nullable
  `core:string`, what it is read as and its tooltip; and `@on`, a `core:boolean`, `false` by default. It runs its
  `@click` as any button does (DS-23.24). A core UI draws it with no border and no background: its text, then its
  icon, a UI icon or a control (DS-23.58), in the theme's `@icon`, `@icon_hover` under the pointer, and `@icon_on` while it is on.
  The zoom buttons and the theme switch (`core-ui.md` UI-2.2, UI-5.2) are drawn as icon buttons, the switch on while
  the device is dark.

  ```json
  { "@extends": "core:ui-icon-button", "@icon": "tab", "@label": "Open in a new tab",
    "@click": { "@extends": "open_in_tab()", "neuron": "${favorite}" } }
  ```

- **DS-23.67** `core:ui-icon-selector` lets a person choose an emoji (DS-23.58). It declares `@title`, a nullable
  `core:string`; `@selected` and `@close`, nullable `core:event`s (DS-23.24); and `@icons`, which the core sets: each
  emoji, in the order of DS-23.58, as `{ "name", "category" }`. A core UI draws it over the whole panel of the
  workspace it stands in, as a modal (DS-23.63), as long as it is shown, under a header of its title and a close button: a box to search, in focus, and the emojis whose name or
  category holds what is written there, each its picture alone, with no background. A click on one runs `@selected`
  with the emoji's name as the input `icon`, which its step does not set; the close button, or Escape, runs `@close`.
  What choosing does is the element's: so any UI uses it, as a widget does for its own icon (DS-28.10).

  ```json
  { "core:ui-icon-selector": { "@title": "Icon", "@selected": { "@extends": "set_icon()" },
      "@close": { "@extends": "@set_local()", "@neuron": "${@}", "@values": { "@icon_selector_hidden": true } } } }
  ```

- **DS-23.68** `core:ui-readonly` shows one value of the dataset, read, never edited. The core sets `@value`, as
  text: how many neurons implement `@count_of`, or `1000+` past a thousand; else the field `@field` of `@neuron`, a
  relation as the text of the neuron it names, or that neuron's text with no `@field`; or `null`, for a neuron that is
  not there or a field it has not. A core UI shows `@label` small above it, and the value large, a dash for `null`.

  ```json
  { "core:ui-readonly": { "@label": "Nodes", "@count_of": "core:node" } }   →  "@value": "3"
  ```
- **DS-23.69** `core:ui-graph` shows neurons as a graph around a center. The core sets `@graph`: `center`, the neuron
  `@center`, and `nodes`, the neurons that implement `@nodes_of`, 64 at most, each `{ "id", "name", "icon" }` (DS-29.10,
  DS-23.58) and its `node_id` when it has one, or `null` for a center not there. A core UI draws the center in the
  middle and the nodes on a circle around it, each linked to it, each its icon and its whole name, which a click
  opens. The circle grows with the nodes, so each has the space it takes, in rem. It stands centered where it is
  drawn, which never scrolls: a person moves it freely there, holding the right button of a mouse, whose menu does not
  open on it, or two fingers on a touch screen, by the point between them, one finger scrolling the page as ever, no
  further than keeps its center inside. Where it was moved to is UI state
  of that view, never written. With `@presence`, a node with a
  `node_id` shows its status (`core-ui.md` UI-7.2).

  ```json
  "@graph": { "center": { "id": "data:…c1", "name": "Cluster", "icon": "cluster" },
              "nodes": [ { "id": "data:…n1", "name": "main", "node_id": "7fa1…" } ] }
  ```

- **DS-23.70** A grid that grows across (`@x_slots` 0) and sets `@fold` lays its children one after another while
  their `@width`s and its gaps fit the width it is given. Else, when its children that set `@fold_width`, a nullable
  `core:size`, fit at that width, it lays them across with those children that wide, and what they hold sees that
  width. Else it lays them one under another, one column, each as wide as it, in the same order, and a core UI draws a
  button there as wide as its column. Its answer holds on the same side of those widths (`core-ui.md` UI-5.7). This is the fallback design, mobile first: the narrowest space shows all of
  what the grid holds, and a wider one lays it out across. Folded, a grid that also sets `@fold_toggle`, a
  `core:boolean`, `false` by default, shows a chevron in place of its children, an icon button alone at the end of
  where it stands, closed at first. Open, its children stand one under another in a panel below it, aligned to its end,
  over what follows and within the window, each button as wide as the panel; the chevron, a click elsewhere, or Escape
  closes it. Whether it is open is UI state of that device, never written. Across, a core UI draws each button of a
  grid with `@fold_toggle` its own width, at the end of its cell, so the row stands at the end of its line.

  ```json
  { "@extends": "core:ui-grid", "@x_slots": 0, "@fold": true, "@gap": 0.5,
    "@children": { "user": { "@width": 7, "…": "…" }, "admin": { "@order": 1, "@width": 7, "…": "…" } } }
  ```
  14.5 rem or wider: side by side; narrower: one under the other.

- **DS-23.71** `core:ui-text-button` extends `core:ui-button`: a button that is its text alone. A core UI draws it in
  the accent color, bold, with no border and no background but a faint one under the pointer. A widget's options are
  text buttons: the checklist's `+ Task` (DS-28.4), and the invitations of the cluster widget (`core-ui.md` UI-7.3).

- **DS-23.72** `core:ui-flex` holds its children, in the order of DS-23.8, and stands in a cell of a grid, which gives
  it its size. The core places nothing in it, and gives it no layout: a core UI lays its children out, by the space it
  has (`core-ui.md` UI-6.7). Each child is as wide as it needs, up to `@item_max_width` rem, its text cut past it.
  With `@wrap`, they stand one after another on as many lines as that space takes, scrolling down past its height;
  without, on one line that grows across, scrolling across past its width. `@gap` is between them, and `@align` says
  where they stand on each line. A `core:ui-grid-list` among its children stands as its items, in its place, each a
  child of the flex as the others are (DS-23.20).

  ```json
  { "tags": { "@height": 4, "core:ui-flex": { "@item_max_width": 7, "@align": "end",
      "user": { "@extends": "core:ui-text-button", "@text": "+ User" },
      "node": { "@extends": "core:ui-text-button", "@order": 1, "@text": "+ Node" } } } }
  ```

- **DS-23.73** `core:ui-value-input` extends `core:ui-input`: a value of a kind of field (DS-24.30), to give. It
  declares `@kind`, a `core:field-kind`, `text` by default; `@neuron`, a nullable `core:neuron-id`, and `@field`, a
  nullable `core:string`, the field it gives a value to, a local one too (§29); `@implements`, a nullable
  `core:def-id`; and `@invalid`, a `core:boolean`, `false` by default. For a `relation`, it is a neuron to pick of
  `@implements`, or of any ready-made widget (DS-28.9) when it is null, as a picker picks it (DS-23.62), with its `@target`, `@create` and
  choices. For any other kind, a core UI draws the input of that kind: a box to write text or a number in, a box to
  check, or a date to choose. While it is `@invalid` and has no value, a core UI marks it with a red border.
- **DS-23.74** `core:ui-chips` shows the kinds a neuron is (DS-28.14). It declares `@neuron`, a nullable
  `core:neuron-id`; `@definitions`, a nullable list of definition ids, shown instead of the neuron's kinds; and
  `@chips`, which the core sets: each kind, nearest first, or each of `@definitions`, its id, its name and its icon, and
  for a preset (DS-28.16) `open`, the event that runs `open_preset` with it on the workspace the chip is shown in, or
  `edit_preset` on the app outside one. A core UI draws each as a small chip of its icon and name, on as many lines as
  they take, one with `open` a button that runs it.
- **DS-23.75** `core:ui-consolidation` shows the definition a widget is being consolidated as (DS-28.15). It declares
  `@neuron`, a nullable `core:neuron-id`, the widget, and the core sets, from its local fields:
  - **`@parents`:** each kind it is, nearest first, its id, name and icon, whether it is on, and `toggle`, the event
    that switches it: the first `@consolidation_off` are off; the nearest one on is switched off, and the farthest one
    off back on, one at a time; any other has none.
  - **`@groups`:** its fields by definition. First the new definition's, not locked: the widget's fields of its own and
    those of the kinds off, each its key, label, type ("Text", "Relation to Person", "List of Note"…), whether it is
    required, `require`, the event that switches it, and for one of its own whether it is removed and `remove`, the
    event that removes or restores it; a required one with no value is `invalid`. Then each kind on, locked, its
    fields with their type and whether they are required.
  A core UI draws the parents as chips, one that is off struck through, and each group under its name, a lock on one
  that is locked, its fields one under another, Required a box to check and Remove or Restore a button, red while
  invalid.
- **DS-23.76** `core:ui-favorite` says whether a neuron, `@neuron`, a nullable `core:neuron-id`, is among the app's
  favorites (DS-28.8), and adds it or takes it out. The core sets `@on`, whether an entry of the favorites' list names
  it; `@click`, the event of that list that runs `@remove` with it when it is on and `@add` when it is not (DS-22.1);
  `@label`, "Remove from favorites" or "Add to favorites"; and `@disabled`. Any favorite may be taken out, the folder
  the recommended template writes too (DS-28.6). A core UI draws it as an icon button (DS-23.66) of `@icon`, `favorite` by default,
  on while `@on`, read as `@label`.
- **DS-23.78** `core:ui-markdown` extends `core:ui-neuron-text` and edits a markdown text (§30): the core sets its
  `@parts`, `@mention` and `@neuron_fields`, and the neurons a mark may name, as for a neuron text (DS-23.65). A core UI
  draws the text as it reads, each line by its pieces (DS-30.5), and a person writes in the text as it is written, as
  `core-ui.md` §8 says. A field whose type is `core:markdown` is written in one in a widget's form (DS-26.21).
  A text kept in sections (DS-30.13) has no field to edit. It is given `@sections`, a nullable `core:data-neuron-id`,
  the list that holds them, and `@save`, a `core:event` of the widget it stands on, which a core UI runs given `text`,
  the whole text. The core sets its `@value` to the text of the sections, put back together (DS-30.8), and reads the
  fields a mark may read from that widget. `@fold_key` is the key its folds are kept under: the field it edits, or
  `@sections`.
  The core also sets how the text shows on this device, from the widget whose field it edits (DS-30.11):
  `@line_numbers`, a `core:boolean`, `false`; `@size`, a `core:number` from 0.75 to 2, `1`; and `@folds`, the lines of
  that field folded. It sets five events of that widget: `@toggle_line_numbers` switches line numbers; `@smaller` and
  `@larger` set the size 0.125 smaller or larger, and are null at the end of its range; `@fold` and `@unfold` run
  `@push_local` and `@remove_local` on `@markdown_folds` (DS-29.13), and the core UI gives `@value`, the field's key,
  a space and the line. A text that is no widget's shows as the defaults, and its events are null.
- **DS-23.77** `core:ui-definition-fields` shows the fields a definition, `@definition`, a nullable `core:def-id`, gives
  its neurons (DS-28.16). The core sets `@parents`, empty, and `@groups`, as DS-23.75 does: first the definition's own
  fields, under its name, then each definition it extends, nearest first, but `core:neuron`, `core:widget` and
  `core:widget-preset`, locked. Each of its own has `remove`, the event that runs `@remove_field` (DS-24.36), and, while
  required, `require`, the event that runs `@set_field_required` with `false` (DS-24.35): a field is made optional,
  never required, as DS-14.17 says. A definition of the library's is locked too, its fields with neither. A core UI
  draws it as DS-23.75 says.
- **DS-23.79** `core:ui-query-title` extends `core:ui-title` and titles what a table query gives, `@query`, a
  `core:source`. The core sets `@text`: `Table`, the name of the definition the query reads, and how many neurons it
  gives, `1000+` past a thousand, as DS-23.68 counts, joined by ` · ` and ending in `total`; `Table` alone for a query
  it cannot read.

  ```json
  { "core:ui-query-title": { "@query": { "@extends": "core:query-of-kind", "@from": "core:widget-note" } } }   →  "@text": "Table · Note · 12 total"
  ```

### Events

- **DS-23.24** An event is something a person does to an element. Its attribute, such as `@click`, holds one of:
  - a step (DS-24.6), whose paths start as DS-23.14 says. When its function has exactly one input that the step does
    not set, that input is the item of the innermost `@each` it is written inside (DS-23.22), or else the
    thing that the element shows;
  - `{ "@open": source }`: the core UI shows the neuron in a router, as `@navigate` does (DS-29.7). That is the
    workspace whose panel the element is in (DS-29.14), or else the one the pane in focus shows (DS-29.16). It writes no neuron, and opening the app neuron
    shows the start page again (DS-23.32).
  Only what a person does runs an event. Converting to a UI never runs a function. An event that an element says is
  run with what the person did, such as `@mention` (DS-23.65), takes those inputs too, each one its step does not set.

### The core's UI definitions

- **DS-23.25** Attributes use these core primitives:

  | type | extends | takes |
  | --- | --- | --- |
  | `core:source` | `core:primitive` | exactly one `${path}`, which gives what the path reaches; a query (DS-25.14); or the id of a data or local neuron (DS-29.12), which gives that neuron |
  | `core:event` | `core:primitive` | an event (DS-23.24) |
  | `core:branches` | `core:primitive` | DS-23.23 |
  | `core:member-name` | `core:string` | a name (DS-12.1) |
  | `core:ui-id` | `core:def-id` | the id of a UI definition |
  | `core:icon` | `core:string` | one of the core UI's own pictures (DS-23.58) |
  | `core:size` | `core:number` | a length in rem (`core-ui.md` UI-5.1): 0 to 256, a multiple of 0.25 |
  | `core:severity` | `core:string` | `neutral`, `info`, `success`, `warning` or `danger`; its `@default` is `neutral` |

- **DS-23.26** The core's UI definitions are these. Types marked `?` are nullable, with `null` as their default.

  | UI | extends | its own attributes | children | what it is |
  | --- | --- | --- | --- | --- |
  | `core:ui` | `core:inline` | `@of`: `core:source`?; `@order`: `core:number`, `0`; `@hidden`, `@grow`: `core:boolean`, `false`; `@color`, `@background`: `core:theme-color`? | | the context for anywhere |
  | `core:ui-grid` | `core:ui` | DS-23.36 | in `@children` and `@fixed_children`, or one as its content (DS-23.34) | a layout of grids, or one element |
  | `core:ui-grid-row` | `core:ui` | `@click`: `core:event`? | yes | children side by side |
  | `core:ui-row-fluid` | `core:ui-grid-row` | | yes | a row that continues on another line |
  | `core:ui-flex` | `core:ui` | `@item_max_width`: `core:size`, at most 64?; `@wrap`: `core:boolean`, `true`; `@gap`: `core:size`, at most 4, `0.5`; `@align`: `start`, `center` or `end`, `start` | yes | its children one after another, as a core UI lays them out (DS-23.72) |
  | `core:ui-tree-row` | `core:ui-grid-row` | | yes | a node of a tree |
  | `core:ui-row-options` | `core:ui` | | yes | what a person can do with a row |
  | `core:ui-expanded` | `core:ui` | | yes | the inside of an open node |
  | `core:ui-text` | `core:ui` | `@text`: `core:string`; `@font_size`: `core:size`, 0.5 to 4, `1`; `@font_weight`: `normal`, `medium` or `bold`, `normal` | no | text, of that size in rem and weight (DS-23.56) |
  | `core:ui-title` | `core:ui-text` | its `@font_size` is `1.25` and its `@font_weight` `bold` | no | a title (DS-23.56) |
  | `core:ui-breadcrumb` | `core:ui` | `@router`: `core:neuron-id`, nullable; `@crumbs`: `core:breadcrumb`, nullable, which the core sets; `@crumb_max_width`: `core:size`, 1 to 32, `10` | no | where a router has been, from its second crumb on (DS-29.10) |
  | `core:ui-title-input` | `core:ui-title` | `@neuron`: `core:data-neuron-id`, nullable; `@field`: `core:member-name`, `@name`; `@placeholder`: `core:string`, nullable; `@disabled`, `@open`, `@invalid`: `core:boolean`, `false`; `@enter`: `core:event`, nullable | no | a title a person clicks to edit, the field's text or its stand-in (DS-23.57) |
  | `core:ui-icon` | `core:ui` | `@icon`: `core:icon`; `@text`: `core:string`, what it is read as; `@click`: `core:event`? | no | a picture from the core UI's own set, a button with `@click` |
  | `core:ui-icon-selector` | `core:ui` | `@title`: `core:string`?; `@selected`, `@close`: `core:event`?; `@icons`, which the core sets | no | the emojis to choose one from, over its workspace (DS-23.67) |
  | `core:ui-flag` | `core:ui` | `@text`: `core:string`; `@severity`: `core:severity`, `neutral` | no | a short mark |
  | `core:ui-button` | `core:ui` | `@icon`: `core:icon`?, shown before its text; `@text`: `core:string`; `@click`: `core:event`; `@severity`: `core:severity`, `neutral`; `@disabled`: `core:boolean`, `false` | no | a button |
  | `core:ui-danger-button` | `core:ui-button` | `@severity` set to `danger` | no | a button that warns |
  | `core:ui-text-button` | `core:ui-button` | | no | a button that is its text alone, as a widget's options (DS-23.71) |
  | `core:ui-icon-button` | `core:ui-button` | `@icon`: `core:icon`?; `@text`: `core:string`, `""`; `@label`: `core:string`?; `@on`: `core:boolean`, `false` | no | a button that is its icon, on or off (DS-23.66) |
  | `core:ui-zoom` | `core:ui` | `@direction`: `core:string`, `in` or `out`, `in` | no | a button that makes the base size of this device a step larger or smaller (`core-ui.md` UI-5.2) |
  | `core:ui-theme-switch` | `core:ui` | none | no | a button that switches this device between light and dark (`core-ui.md` UI-2.2) |
  | `core:ui-cluster-switch` | `core:ui` | none | no | the cloud and a switch, on while the dataset is in a cluster; off, the way to start one (`core-ui.md` UI-7.1) |
  | `core:ui-storage` | `core:ui` | none | no | what this device keeps, and whether the browser may clear it (`core-ui.md` UI-9.1) |
  | `core:ui-install` | `core:ui` | none | no | the way to install the app, where it can be and is not yet (`core-ui.md` UI-9.2) |
  | `core:ui-node-status` | `core:ui` | `@node`: `core:data-neuron-id`?, a `core:node` | no | whether that node is online, since when, and whether it publishes, from the channel (`core-ui.md` UI-7.2) |
  | `core:ui-query-title` | `core:ui-title` | `@query`: `core:source`; `@text`, which the core sets | no | the title of what a table query gives: its definition and how many (DS-23.79) |
  | `core:ui-readonly` | `core:ui` | `@label`, `@field`: `core:string`?; `@neuron`: `core:data-neuron-id`?; `@count_of`: `core:def-id`?; `@value`, which the core sets | no | one value, read, never edited (DS-23.68) |
  | `core:ui-graph` | `core:ui` | `@center`: `core:data-neuron-id`?; `@nodes_of`: `core:def-id`?; `@presence`: `core:boolean`, `false`; `@graph`, which the core sets | no | neurons as a graph around a center (DS-23.69) |
  | `core:ui-invite` | `core:ui` | `@target`: `device`, `user`, `admin`, `dataset` or `node`, `user`; `@text`: `core:string`? | no | an invitation made through the orchestrator's API with the password of this node's user (`core-ui.md` UI-7.3) |
  | `core:ui-input` | `core:ui` | `@placeholder`: `core:string`, nullable (DS-23.61); `@value`: `core:primitive`?; `@disabled`: `core:boolean`, `false` | no | the context for editing |
  | `core:ui-text-input` | `core:ui-input` | | no | a box to write in |
  | `core:ui-text-area` | `core:ui-input` | | no | text of many lines, in a box, filling where it stands (DS-23.60) |
  | `core:ui-number-input` | `core:ui-input` | | no | a number to write in (DS-23.61) |
  | `core:ui-date-input` | `core:ui-input` | | no | a date to choose (DS-23.61) |
  | `core:ui-year-date-input` | `core:ui-input` | | no | a month and a day of it, with no year (DS-21.29, DS-23.61) |
  | `core:ui-location` | `core:ui-input` | `@href`: `core:url`? | no | a place to write or paste, and a link that opens it in a map (DS-21.28) |
  | `core:ui-choice` | `core:ui-input` | `@options`, `@labels`, `@icons`: lists, nullable; `@kinds_of`: `core:def-id`, nullable; `@buttons`: `core:boolean`, `false` | no | one of its options, to choose (DS-23.61) |
  | `core:ui-favorite` | `core:ui` | `@neuron`: `core:neuron-id`, nullable; `@icon`: `core:icon`, `favorite`; `@text`; `@on`, `@label`, `@click` and `@disabled`, which the core sets | no | whether a neuron is a favorite, a button that adds it or takes it out (DS-23.76) |
  | `core:ui-chips` | `core:ui` | `@neuron`: `core:neuron-id`, nullable; `@chips`, which the core sets | no | the kinds a neuron is, as chips (DS-23.74) |
  | `core:ui-consolidation` | `core:ui` | `@neuron`: `core:neuron-id`, nullable; `@parents` and `@groups`, which the core sets | no | a widget being consolidated: its parents and its fields by definition (DS-23.75) |
  | `core:ui-definition-fields` | `core:ui` | `@definition`: `core:def-id`, nullable; `@parents` and `@groups`, which the core sets | no | the fields a preset gives, by definition (DS-23.77) |
  | `core:ui-value-input` | `core:ui-input` | `@kind`: `core:field-kind`, `text`; `@neuron`, `@field`, `@implements`, nullable; `@invalid`: `core:boolean`, `false`; `@target`, `@create`, which the core sets | its choices, for a relation | a value of a kind of field, to give (DS-23.73) |
  | `core:ui-modal` | `core:ui` | `@title`: `core:string`, nullable; `@close`: `core:event`, nullable | yes | what it holds, over the whole workspace, until closed (DS-23.63) |
  | `core:ui-neuron-picker` | `core:ui` | `@neuron`: `core:neuron-id`, nullable; `@field`: `core:string`; `@implements`: `core:def-id`, `core:neuron`; `@placeholder`; `@adds`: `core:boolean`, `false`; `@target` and `@create`, which the core sets | its choices | the neuron a field names, and those it may name, to choose one (DS-23.62) |
  | `core:ui-neuron-text` | `core:ui-input` | `@parts`, `@mention` and `@neuron_fields`, which the core sets | its choices | a neuron string to write in, each mark a link (DS-23.65) |
  | `core:ui-markdown` | `core:ui-neuron-text` | those of a neuron text; `@sections`: `core:data-neuron-id`, nullable; `@save`: `core:event`, nullable; `@fold_key`: `core:string`, nullable, set by the core; `@line_numbers`: `core:boolean`, `false`; `@size`: `core:number`, `1`; `@folds`, `@toggle_line_numbers`, `@smaller`, `@larger`, `@fold`, `@unfold`: `core:primitive`, nullable, set by the core | its choices | a markdown text to write in, drawn as it reads (DS-23.78) |
  | `core:ui-checkbox` | `core:ui-input` | | no | a box to check |
  | `core:ui-form` | `core:ui` | | yes | the fields of a neuron, to edit |
  | `core:ui-table-row` | `core:ui-grid-row` | | yes | a row of a table |
  | `core:ui-start` | `core:ui-grid` | | yes | the app's start page, what a router shows with nothing open (DS-23.32) |
  | `core:ui-grid-list` | `core:ui` | `@each`: `core:member-name`?; `@search`: `core:boolean`, `false`; one child, its item entry | DS-23.20 | the items of a list, each drawn by its item entry |
  | `core:ui-table` | `core:ui` | `@each`: `core:member-name`?; `@items_ui`: `core:ui-id`, `core:ui-table-row`; `@headers`: dictionary of `core:string`, at most 64?; `@page_size`: `core:integer`, 1 to 1,000, `50`; `@search`: `core:boolean`, `false` | DS-23.21 | the items of a list or a query, in columns |
  | `core:ui-tree` | `core:ui` | `@each`: `core:member-name`?; `@items_ui`: `core:ui-id`, `core:ui-tree-row`; `@branches`: `core:branches`?; `@search`: `core:boolean`, `false` | DS-23.20 | nodes that open |
  | `core:ui-router` | `core:ui` | `@ui`: `core:ui-id`, `core:ui`; `@of` | no | the neuron its `@of` gives, an id, asked for `@ui` (DS-23.32) |

  `@color` is the color of the text and icons that an element draws, and `@background` what is behind them.
  They are not inherited by its children. A severity shows the variable of the same name.
  Every `@text` sets `@multiline` to `true`, `@max` to 100,000, and no default of its own: the text of an
  element is required. An element leaves out a child that is `@hidden`. How each one looks is up to the core UI (DS-6.4).
  A child of a row that sets `@grow` takes the width the others leave, its text cut past it; the others keep their
  own width, as a name before the buttons of a row of the sidebar (DS-23.31).
- **DS-23.27** The core gives no UI to a neuron or a value by the context it is shown in: widgets and the elements
  that show a thing say how it looks, and a thing with no entry under a key that is asked for shows nothing there
  (DS-16.15). The UI entries of core definitions are these, in `@to`, inherited along the chain (DS-9.6):

  | type | key | entry |
  | --- | --- | --- |
  | `core:neuron` | `core:ui-form` | `{}`: its form (DS-23.28), when a form is asked for |
  | `core:boolean` | `core:ui-icon` | `check` when it is `true` and `times` otherwise, read as its text, from code (DS-16.3) |
  | `core:composed` | `core:ui-table-row` | a child for each part, named as it, `{ "@extends": "core:ui-text", "@text": "${<part>}" }`, with the `@order` of its position in `@parts` |
  | `core:app` | `core:ui` | its frame, its panes (DS-23.31) |
  | `core:pane` | `core:ui` | its tabs and the workspace it shows (DS-29.16) |
  | `core:router` | `core:ui` | its panel: its breadcrumb and what it shows (DS-23.32) |
  | `core:widget` | `core:ui` | `core:define-ui-widget` (DS-26.19) |

- **DS-23.28** `core:ui-form` has a child for each author field in the shape of the thing, named as the
  field and shown with its label (DS-16.20), which the core gives with the element. Each is the element that fits the
  field's type, as in a widget's form (DS-26.21): an input that edits an inline field (DS-23.19), a picker for a
  relation (DS-23.62), the items of a list.
  These are its farthest layer, so an entry changes or removes each one by its name.

### Limits

- **DS-23.29** Converting to a UI follows DS-13.7, with a step budget (DS-13.8) of 10,000. Each element,
  each attribute, and each step of DS-16.9 is one step. An element is at most 16 children deep and an
  entry holds at most 256 children at each level, `@children` and `@fixed_children` included.
- **DS-23.30** Each item of a list, each node of a tree, what an open node holds, and the content of
  an app is evaluated by itself, with a budget of its own, and only when the core UI asks for it. Along
  them, up to the nearest node that a person opened, the same thing under the same key inside itself is
  an error (DS-13.7), and so are more than 32 of them inside one another. A core MUST NOT need to evaluate every item to give
  some of them (DS-22.15).

### The app

- **DS-23.31** `core:app` declares `@title`, a `core:string` of at most 100, `"Minderal"` by default, which it gives
  as its `core:string`; `core:widget-favorites`, keyed by its type (DS-14.8), a nullable relation to its **favorites**
  (DS-28.8);
  four local fields (§29): `core:pane-id[]`, the panes this device shows, in order, 1 to 4, `core:pane-id`, the pane
  in focus (DS-29.16), `core:workspace-id`, the **workspace in focus**, the one the pane in focus shows, else the first
  pane's, which the core keeps as it shows the app, and `@sidebar_hidden`, a `core:boolean`, `true` by default; and
  the nullable relations `@light_theme` and `@dark_theme`, to `core:theme` (DS-7.5).
  - **Opening a neuron.** Three functions of the app, each given `neuron`, a `core:data-neuron-id`: `open` navigates
    the workspace in focus to it (DS-29.7); `open_in_tab` runs `add_tab` on the pane in focus (DS-29.15) and navigates
    the new tab's workspace to it; `open_in_pane` runs `add_pane` (DS-29.16) and navigates the new pane's workspace to
    it, or the workspace in focus when there are 4. The workspace each opens it in is then the workspace in focus. Each
    makes that workspace's breadcrumb anew, traced down to the neuron from the outermost neuron that holds it
    (DS-29.11), whatever way the workspace went before: `open` first navigates it to `null`, which empties its
    breadcrumb, then to the neuron with `@trace`.
  - **Presets.** Two functions of the app, each given `preset`, a `core:def-id` (DS-28.16): `edit_preset` runs
    `open_preset` on the workspace in focus; `new_of_preset` makes a widget of the preset, of no folder, shaped, then
    runs `open` with it.
  - **The frame.** Its `core:ui` is `core:define-ui-panes` given `${core:pane-id[]}` (DS-26.18). It fills the
    window. From `md` (DS-23.38) it is a row: the sidebar, a column of 14 rem, and the main column, filling the rest;
    a closed sidebar takes no space (DS-23.35). Below `md` it is the main column alone, the sidebar over it. The main
    column holds `panes`, filling it, a grid each cell of which asks one pane for its `core:ui` (DS-23.17), and a
    button of the `menu` icon (DS-23.58) that sets `@sidebar_hidden` to `false`. From `md` that button is a fixed child
    of the main column (DS-23.47), `menu`, at its bottom left, in the cells from column 0 and line 11, 2 across and 1
    down, with the standard padding (DS-23.54), so scrolling never moves it. Below `md` it stands in a line of 2 rem on
    top, with the standard padding across, the panes below it:

    | panes | layout |
    | --- | --- |
    | 1 | one cell |
    | 2 | two side by side |
    | 3 | the first across the top, the others side by side below it |
    | 4 | two over two |

    With more than one, `panes` is `@resizable` (DS-23.59).
  - **The sidebar.** `@hidden` while `@sidebar_hidden`, with the background `@surface` and the standard padding: from
    `md` the first column of the frame, below `md` a fixed child over all of it (DS-23.47). On top, the settings of this device, a `core:ui-zoom` out and one in, a `core:ui-theme-switch`
    and a `core:ui-install` (`core-ui.md` UI-2.2, UI-5.2, UI-9.2), and at the end an icon button (`core:ui-icon-button`) of the `times` icon, labelled `Close`, that sets `@sidebar_hidden` to `true`.
    Below, one list that scrolls down as a whole, its sections one after another, each as tall as its items take and
    under its name, small (`@font_size` 0.5), bold and muted. First "FAVORITES" and the favorites, the
    items of `${core:widget-favorites.core:list}` with `@each` (DS-23.22), so their steps run on the app: each a row of
    its icon and its name, which grows (`@grow`) so the rest keep their own width, a click on which runs `open`; then
    its options together at its end, a `core:ui-row-options`: two icon buttons (DS-23.66), the `tab` icon, which runs
    `open_in_tab`, and `+` and the `pane` icon, which runs `open_in_pane`; and a `core:ui-favorite` (DS-23.76), on,
    which takes it out of the favorites. Where the sidebar lies over the whole frame, as below `md`, a core UI closes it once a favorite is
    opened from it (`core-ui.md` UI-4.11); beside the main column it stays open. Then "PRESETS" and every ready-made
    kind (DS-28.9), the empty one too, by name (DS-28.16): each a row of its icon and its name, which grows, a click on
    which runs `open_kind`, its table the root of the breadcrumb (DS-29.10), and at its end a `core:ui-row-options` of two icon buttons: the `edit` icon, labelled
    `Edit the kind`, which runs `edit_preset`, hidden for a preset of the library's (`core:library`), and `+` alone,
    labelled `New widget of it`, which runs `new_of_preset`: a widget of that preset, of no folder, shaped, opened in
    the workspace in focus, which its kind's table lists. Below them, Create preset (DS-28.18). `open_kind`, a function of
    the app given `kind`, a `core:def-id`, shows `core:query-of-kind` of it (DS-25.29) in the workspace in focus
    (DS-29.7): every widget of that kind, as a table (DS-26.23). At the bottom, a line of 1.75 rem holds a `core:ui-cluster-switch` (`core-ui.md`
    UI-7.1) and, at its end, a `core:ui-storage` (`core-ui.md` UI-9.1).

  ```json
  { "_id": "data:…app", "@extends": "core:app", "core:widget-favorites": "data:…favorites" }
  8b0c…/data:…app/core:pane-id[] → ["local:…p1", "local:…p2"]
  8b0c…/data:…app/core:pane-id → "local:…p2"
  8b0c…/data:…app/core:workspace-id → "local:…w2"
  { "@extends": "core:ui-grid", "@x_slots": 0, "@y_slots": 1, "@gap": 0, "@children": {
      "sidebar": { "@width": 16, "@hidden": "${@sidebar_hidden}", "@background": "@surface", "…": "…" },
      "main": { "@order": 1, "@x_size": 0, "@x_slots": 1, "@y_slots": 0, "@gap": 0, "@children": {
        "top": { "@height": 2, "@padding": "x", "@align_x": "start", "@align_y": "center",
          "open": { "@extends": "core:ui-button", "@icon": "menu", "@text": "", "@click": "…" } },
        "panes": { "@order": 1, "@y_size": 0, "@x_slots": 2, "@y_slots": 1, "@gap": 0, "@resizable": true,
          "@children": { "pane_0": { "@order": 0, "core:ui": { "@of": "local:…p1" } },
                         "pane_1": { "@order": 1, "core:ui": { "@of": "local:…p2" } } } } } } } }
  ```
- **DS-23.32** A **router** is a neuron of `core:router` that shows one neuron at a time, kept by a device as a local
  neuron (DS-29.12): a workspace is one (DS-29.14). It
  declares `core:data-neuron-id`, nullable, the neuron it shows; `@query`, a nullable `core:source`, a table query it
  shows the result of in its place, kept as its values were bound (DS-29.7); `core:ui-id`, `core:ui` by default, the
  UI it asks it for; `core:breadcrumb`, where it went (DS-29.10); and `@navigate_hides`, an inline list of names of its
  boolean local fields, `[]` by default, each set to `true` by every `@navigate` (DS-29.7). A workspace names
  `@preset_hidden` and `@preset_field_hidden`, so showing something else hides the preset editor over it (DS-28.16). All of them are primitives:
  - **What it shows.** What its query gives, while it has one (DS-26.23). Else the neuron `core:data-neuron-id`
    names; when that is null, or names a neuron no longer there, it reads as null, with an empty breadcrumb, and
    shows the **start page**.
  - **The start page.** The app neuron shown as `core:ui-start`, a UI definition that extends `core:ui-grid`: the
    app's own, in place of a page no neuron is. It has the standard padding across, and scrolls down. On top, the
    app's `@title`, 1.75 rem and bold, as tall as a widget's top bar (DS-26.19), so it stands where a widget's title
    does. Below, two sections, each its name, 0.75 rem, bold and muted, then its items, each a row of its icon and its
    name, 1 rem. "FAVORITES" lists the favorites (DS-28.8), a click on which runs `open`. "NEW" lists every ready-made
    kind (DS-28.9), by name, each row "New" and the kind's name, a click on which runs `new_of_preset` (DS-23.31). A
    tab on it is named by the app's `@title` (DS-29.15).
  - **Changing it.** A device changes what it shows with `@navigate` (DS-29.7), and `null` goes back to the start
    page. A core UI MAY open a neuron from its address in the workspace the pane in focus shows, with `@trace`
    (DS-29.11).
  - **Its panel.** Its `core:ui` is a grid. On top, its breadcrumb from the second crumb on (DS-29.10), its line
    hidden while the breadcrumb says no more than the title below it, `core:breadcrumb-quiet`, with the
    theme's standard padding across on each side, so the crumbs stand over the title below them. Below it, what it
    shows, filling the rest. What it shows lays itself out, its title, padding and scrolling included, as a widget does
    (DS-26.19), so the panel adds none. The panel is never wider than 48 rem, centered (DS-23.64), so its breadcrumb
    and what it shows stand in one column whatever the window, wide enough for a widget that lays out side by side
    from `md` (DS-23.38), such as the cluster's view (DS-28.13).

  ```json
  { "@extends": "core:ui-grid", "@x_slots": 1, "@y_slots": 0, "@gap": 0,
    "@children": {
      "crumbs":  { "@height": 1.5, "@hidden": "${core:breadcrumb.core:breadcrumb-quiet()}", "@x_slots": 0, "@y_slots": 1, "@gap": 0,
                   "@align_y": "end",
                   "@children": {
                     "start": { "@width": 1 },
                     "line":  { "@order": 1, "@x_size": 0, "@scroll_x": true, "@scrollbar_hidden": true,
                                "core:ui-breadcrumb": { "@router": "${core:neuron-id()}" } },
                     "end":   { "@order": 2, "@width": 1 } } },
      "content": { "@order": 1, "@y_size": 0,
                   "core:ui-router": { "@of": "${core:data-neuron-id}", "@ui": "${core:ui-id}" } } } }
  ```
  Each content is keyed by its UI definition (DS-23.7), so a layer reaches it by its kind, as
  `"crumbs": { "core:ui-breadcrumb": { "@color": "@accent" } }`.
- **DS-23.33** The frame belongs to `core:app`, so a new library version MAY change it wherever the app neuron
  does not. It is not part of the recommended template (DS-1.13), which MAY give the app neuron a
  `@title`, themes and an `@to` of its own.

### Grids

- **DS-23.34** A **grid** is an element of a UI definition that implements `core:ui-grid`. It holds one of:
  - `@children`, an object of children (DS-23.7) that are grids, which it lays out in its **cells** (DS-23.43);
  - **content**: one key that does not start with `@`, a child (DS-23.7) of a UI definition that is not a grid,
    which fills the grid. A grid with content is what other layouts call a slot;
  - neither: it shows nothing, and keeps its space.
  This holds in custom grids (DS-23.3) and in entries alike, at every depth. A grid that holds `@children` and
  content, or more than one content, is an error in that grid (DS-23.12). The content MAY be a grid, such as the UI
  of a thing it shows, which is a layout. A custom grid holds no content: it shows what it shows through
  `@children`. Any grid MAY also hold `@fixed_children` (DS-23.47).
- **DS-23.35** In `@children` and `@fixed_children`, a child that holds no `@extends` in any layer is a
  `core:ui-grid`, and a child MAY extend a custom grid. A child whose `@extends` is not a grid is left out, and
  reported, and so is a definer value there: what a grid reads of a child places it, before its space is known.
  A responsive child holds its definer value as its content. Each grid is one level of DS-23.29.
- **DS-23.36** `core:ui-grid` declares these attributes, to which the layers of DS-23.13 apply:

  | attribute | type | default | what it is |
  | --- | --- | --- | --- |
  | `@x_slots`, `@y_slots` | `core:integer`, 0 to 12 | `1` | the columns and the lines its area is divided into; 0 grows (DS-23.43) |
  | `@gap` | `core:size`, 0 to 4 | `1` | the space between two of its children, across and down; there is none at its edges |
  | `@padding` | `core:string`, `@options` `none`, `x`, `y`, `both` | `none` | on which axes it has the theme's standard padding inside its edges (DS-23.54) |
  | `@max_width` | `core:size`, nullable | `null` | the widest it is, in rem, centered across where it stands (DS-23.64) |
  | `@fold` | `core:boolean` | `false` | across, its children one after another while they fit, else one under another (DS-23.70) |
  | `@fold_toggle` | `core:boolean` | `false` | folded, its children behind a chevron that opens them, closed at first (DS-23.70) |
  | `@fold_width` | `core:size`, nullable | `null` | a child's width in a grid that folds, when the children do not fit at their widths (DS-23.70) |
  | `@align_x` | `core:string`: `start`, `center`, `end`, `stretch` | `stretch` | where its children and its content stand across their cells (DS-23.55) |
  | `@align_y` | `core:string`: `start`, `center`, `end`, `stretch` | `stretch` | where they stand down their cells (DS-23.55) |
  | `@invert_x_direction`, `@invert_y_direction` | `core:boolean` | `false` | place its children from the right, from the bottom (DS-23.45) |
  | `@scroll_x`, `@scroll_y` | `core:boolean` | `false` | scroll across, down, instead of clipping (DS-23.46) |
  | `@scrollbar_hidden` | `core:boolean` | `false` | it scrolls the same, with no scrollbar shown (DS-23.46) |
  | `@x_fixed_slots`, `@y_fixed_slots` | `core:integer`, 1 to 12 | `12` | the columns and the lines of its fixed children (DS-23.47) |

  It also declares these, which only the grid that holds it reads. A grid held by anything else, such as the
  `core:ui` of a neuron, ignores them and fills what it is given:

  | attribute | type | default | what it is |
  | --- | --- | --- | --- |
  | `@x_size`, `@y_size` | `core:integer`, 0 to 12 | `1` | the columns and the lines it takes; 0 takes the rest (DS-23.44) |
  | `@width`, `@height` | `core:size`? | `null` | its length on an axis that grows; `null` is the length of what it holds (DS-23.44) |
  | `@x`, `@y` | `core:integer`, 0 to 11 | `0` | the first column and line it takes, as a fixed child (DS-23.47) |

- **DS-23.37** Where a child of `@children` is drawn is never stored: no attribute holds its cells, and they are
  not UI state. The calculator gives them each time the grid is drawn, from its children (DS-23.48). The same
  children work at every size. Only fixed children have a place, which their author writes.

### The space and area thresholds

- **DS-23.38** `core:area-threshold` is an inline definition (DS-8.13) with four nullable parameters, each a
  `core:size` and `null` by default: `@min_width`, `@max_width`, `@min_height` and `@max_height`. A **threshold** is a
  definition that implements it, and is not a UI definition: nothing converts to it (DS-16.2). A custom threshold
  is a `def:` that extends a threshold and sets bounds at its root, as a custom primitive sets parameters. Each
  bound is the nearest that its chain sets. A threshold whose least bound on an axis is not below its greatest one
  is invalid.
- **DS-23.39** The core's thresholds are widths only, the usual breakpoints:

  | threshold | extends | `@min_width` | at a base size of 16 |
  | --- | --- | --- | --- |
  | `core:area-threshold` | `core:inline` | | any space |
  | `core:area-threshold-sm` | `core:area-threshold` | `20` | 320 px |
  | `core:area-threshold-md` | `core:area-threshold` | `37.5` | 600 px |
  | `core:area-threshold-lg` | `core:area-threshold` | `64` | 1,024 px |

- **DS-23.40** Every element is worked out for a **space**: a width and a height in rem (`core-ui.md` UI-5.4),
  each a number or `null`, which is no limit. A core UI gives the space of a part when it asks for one (`core-ui.md`
  UI-4.1), and a part asked for with none has no limit. Inside a part, each element has the space of where it
  stands:
  - a child of `@children`: on a divided axis, the cells it takes, less the gaps between them, of the grid's length,
    or of the visible length when the grid has no limit there (DS-23.46); on an axis that grows, its `@width` or
    `@height`, or `null`;
  - a child of `@fixed_children`: its share of the grid's width and height (DS-23.47);
  - the content of a grid: the grid's space, with `null` on an axis that scrolls (DS-23.46);
  - a child of any other element: its width, and a height of `null`;
  - an item of a list, a table or a tree: the width of the list, and a height of `null`;
  - an element that a string entry gives: what DS-23.6 says.
  What a grid holds never changes the cells it was given, so no space depends on itself. When either length of a
  part changes, a core UI MAY ask for it again, as `core-ui.md` UI-5.7 says.
- **DS-23.41** A space **fits** a threshold when each bound that it sets holds: `@min_width` is at most the width,
  and `@min_height` at most the height, which a length of `null` always meets; the width is below `@max_width`, and
  the height below `@max_height`, which a length of `null` never meets. A greatest bound is so exclusive, and two
  thresholds such as `"@max_width": 50` and `"@min_width": 50` meet without overlapping. Of the thresholds a space
  fits, the **best fit** is the one that asks for the most: the greatest sum of `@min_width` and `@min_height`, an
  unset bound counting as 0, which is the least slack where the space is known; then the one that sets more
  bounds; then the first id by code point. With least widths only, it is the largest `@min_width` the width
  reaches.
- **DS-23.42** `core:area-threshold-dictionary` is a core primitive: an object of 1 to 32 keys, each the id of a
  threshold, whose values are entries of a UI (DS-23.5), objects or string entries, never `null`. Its code chooses
  the entry of the best fit for a space. It is the one parameter of `core:define-ui-responsive` (DS-26.11), whose
  output is that entry, read where the definer value stands. A core MUST refuse a local write of a neuron whose
  own dictionary holds a key that is not a threshold, when its definition is in the copy, or a value that is no
  entry.

### Placement

- **DS-23.43** `@x_slots` and `@y_slots` divide the area of a grid, less its gaps, into columns and lines of equal
  length: its cells. An axis whose count is 0 **grows**: it has no length of its own, and holds as many columns or
  lines as its children need. A grid whose two counts are 0 is an error in that grid (DS-23.12).
- **DS-23.44** A child of `@children` takes `@x_size` columns and `@y_size` lines. A size larger than the count of
  its parent counts as that count, and a size of 0 takes the rest: on a divided axis, the free columns, or lines,
  from where it starts up to the edge or to the next one taken. On an axis that grows, a child takes one track,
  `@width` or `@height` long, and with `null`, as long as what it holds needs; a line, or a column, there is as long
  as its longest child. There a size of 0 takes the rest too: the first track that a child of size 0 is in **fills**,
  taking the grid's length on that axis less the other tracks and the gaps, when that length is known (the window,
  or a cell of a divided axis), and as long as what it holds otherwise. On a divided axis, `@width` and `@height` are ignored. A child that is
  `@hidden` takes no cell.
- **DS-23.45** Children are placed in the order of DS-23.8, each in the first free cells where it fits: the lines
  from the first, and in each line the columns from the first. When `@x_slots` is 0, the columns from the first,
  and in each column the lines from the first. The first column is on the left and the first line at the top;
  `@invert_x_direction` puts it on the right, and `@invert_y_direction` at the bottom. A child that does not fit in
  a grid with no axis that grows is left out, and reported. Cells that no child takes are empty.
- **DS-23.46** What a grid holds is clipped to its area. A grid that sets `@scroll_y` gives its content, or its
  children on an axis that grows, no limit down, and scrolls down; `@scroll_x` does the same across. On a divided
  axis of a grid with children, they change nothing. With `@scrollbar_hidden`, a core UI shows no scrollbar for it:
  it scrolls the same, by touch, wheel or keys. A child that sets `@scroll_y` and `@height`, on an axis that grows,
  is as tall as its `@height` and scrolls what is more. Where a grid is scrolled is UI state (`core-ui.md` UI-4.5),
  never stored. The window holds the grid of the app as a grid with `@scroll_y` does. A divided axis that is given
  no limit divides the visible length of the nearest grid that scrolls on that axis, or of the window:
  `"@y_slots": 12` there is twelfths of what one sees.
- **DS-23.47** `@fixed_children` holds grids as `@children` does (DS-23.35). They lie over the area that the grid
  shows, divided into `@x_fixed_slots` columns and `@y_fixed_slots` lines, with no gaps. Each takes the cells from
  column `@x` and line `@y`, counted from the left and the top: `@x_size` columns and `@y_size` lines, where 0
  takes the rest up to the edge, and a size is at most what is left. They take no space, do not move when the
  grid scrolls, and are drawn over what the grid holds, the lines a person drags between its children too
  (DS-23.59), in the order of DS-23.8, the later over the earlier.

### The calculator

- **DS-23.48** Each core has a **calculator**: the function that gives where the children of a grid are, in cells.
  A core runs it when it gives a grid element, and gives its output with the element (`core-ui.md` UI-4.1). A core
  UI never places children by itself.
- **DS-23.49** The input of the calculator is the grid after its layers (DS-23.13): its
  `@x_slots`, `@y_slots`, `@invert_x_direction`, `@invert_y_direction`, `@x_fixed_slots` and `@y_fixed_slots`, and in
  `@children` and `@fixed_children`, each child that is shown and is a grid, with its `@order`, `@x_size`, `@y_size`,
  `@width`, `@height`, `@x` and `@y`. An attribute that it does not hold reads its default (DS-23.36). It holds
  nothing else: no length, no content and no space.
- **DS-23.50** The output of the calculator is an object of:
  - `x_tracks` and `y_tracks`: for a divided axis, its count; for an axis that grows, an array with one entry for
    each column or line, from the first, which is `"fill"` for the track that fills (DS-23.44), and otherwise its
    least length in rem: the largest `@width` or `@height` that a child in it sets, or `0`;
  - `children` and `fixed`: for each child of `@children` that is placed, and each child of `@fixed_children`, an
    object of `x`, `y`, `x_span` and `y_span`: its first column and line, from 0, counted from the left and the top
    once inverting is done, and how many it takes;
  - `left_out`: for each child that is left out, its name, with `does_not_fit`.
  A grid that is an error (DS-23.12) has no output.
- **DS-23.51** The calculator gives the same output for the same input on every core. `grid-cases.json` holds its
  **cases**, each a name, the rules it shows, an input and its output, and every core MUST give each output from
  its input. A change to DS-23.43–23.50 changes the cases in the same edit.

### Examples

```json
{ "_id": "def:9a1e0c44-…", "@name": "person",
  "@fields": { "first_name": "core:string" },
  "@to": { "core:string": "first_name",
    "core:ui-grid-row": { "core:ui-text": { "@text": "${first_name}" } } } }
```
```json
{ "_id": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d41", "@extends": "def:9a1e0c44-…", "@name": "employee",
  "@fields": { "marked": { "@extends": "core:boolean", "@default": false } },
  "@to": { "core:ui-grid-row": { "core:ui-flag": { "@order": 1, "@text": "Status",
    "@severity": { "@extends": "core:to-choice",
      "@cases": [ { "@if": { "marked": true }, "@then": "danger" } ], "@else": "neutral" } } } } }
```
```json
{ "_id": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d42", "@extends": "def:9a1e0c44-…", "@name": "contact",
  "@fields": { "mail": "core:email" } }
```
Both have the row of `person`: a contact as it is, an employee with a flag after it (DS-23.15). Whatever asks a
person for its row gets its own.

```json
{ "_id": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d43", "@name": "staff desk",
  "@fields": {
    "employees": { "@extends": "core:list", "@items_extend": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d41" },
    "notifications": "core:list" },
  "@to": {
    "core:ui": "core:ui-grid-list()",
    "core:ui-grid-list": { "@of": "${employees}", "@each": "employee",
      "core:ui-grid-row": { "core:ui-text": { "@text": "${employee}" },
        "core:ui-row-options": { "@order": 2,
          "core:ui-danger-button": { "@text": "Mark", "@click": "mark()" } } } } } }
```
Each row is the desk's item entry: the employee's name and the options (DS-23.20). The desk says how its employees
show there, whatever their own rows hold. `mark` is a function of `staff desk` (§24), and receives the employee of the
row (DS-23.24). It marks the
employee and creates the notification. Marking an employee somewhere else creates none.

```json
{ "_id": "data:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d44", "@extends": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d43",
  "employees": "data:…", "notifications": "data:…",
  "@to": { "core:ui-grid-list": { "core:ui-grid-row": { "core:ui-row-options": {
    "core:ui-danger-button": { "@text": "Send notice" } } } } } }
```
One desk changes one text. Everything else still comes from the definitions, and follows their changes.

```json
{ "_id": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d45", "@extends": "core:ui-grid-row", "@name": "person card",
  "@children": { "core:ui-text": { "@text": "${core:string()}" },
                 "mail": { "@extends": "core:ui-text", "@order": 1, "@text": "${core:email()}" } } }
```
A custom UI. It reads its data through ids, so it fits any neuron that has them.

```json
{ "core:ui-tree": { "@of": "${projects}", "@each": "node", "@branches": { "@inverse": "project" },
    "core:ui-tree-row": { "core:ui-flag": { "@order": 1, "@text": "${node.core:def-name()}" } },
    "core:ui-expanded": { "members": { "@extends": "core:ui-tree", "@of": "${node.members}" } } } }
```
Part of an `@to`: a tree of any neurons, each with its text, its id and its definition. An open one
shows a tree of its members.

```json
{ "_id": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d63", "@extends": "core:ui-grid", "@name": "site layout",
  "@children": {
    "content": { "@scroll_y": true, "core:ui-router": { "@of": "${core:data-neuron-id}" } },
    "menu": { "@order": 1, "@hidden": true, "@scroll_y": true, "core:ui-grid-list": { "@of": "${menu}",
      "core:ui-grid-row": { "core:ui-text": { "@text": "${core:string()}" } } } } } }
```
```json
{ "_id": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d65", "@extends": "def:…63", "@name": "site layout, wide",
  "@x_slots": 12, "@children": { "content": { "@x_size": 9 }, "menu": { "@hidden": false, "@x_size": 3 } } }
```
```json
{ "_id": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d66", "@extends": "def:…65", "@name": "site layout, desktop", "@gap": 2 }
```
```json
{ "_id": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d68", "@extends": "core:neuron", "@name": "site",
  "@fields": { "core:data-neuron-id": { "@nullable": true }, "menu": "core:list" },
  "@to": { "core:ui": { "@extends": "core:define-ui-responsive", "core:area-threshold-dictionary": {
    "core:area-threshold": { "@extends": "def:…63" },
    "core:area-threshold-md": { "@extends": "def:…65" },
    "core:area-threshold-lg": { "@extends": "def:…66" } } } } }
```
```json
{ "_id": "data:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d62", "@extends": "def:…68",
  "core:data-neuron-id": "data:…61", "menu": "data:…" }
```
A site is shown by the layout that fits its space best (DS-26.11). Below `md`, it is one cell, the content: the neuron
it names. From `md` up, the content takes 9 columns and the menu the other 3, each scrolling by itself, and from
`lg` up with a gap of 2. Each wider layout extends the one before, and changes only what it sets.

```json
{ "_id": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d64", "@extends": "core:ui-grid", "@name": "countdown layout",
  "@y_slots": 4,
  "@children": {
    "title": { "@hidden": true, "core:ui-text": { "@text": "${title}" } },
    "time": { "@order": 1, "core:ui-text": { "@text": "${ends_at}", "@color": "${color}" } } } }
```
```json
{ "_id": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d67", "@extends": "def:…64", "@name": "countdown layout, wide",
  "@children": { "title": { "@hidden": false, "@y_size": 1 } } }
```
```json
{ "_id": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d60", "@extends": "core:neuron", "@name": "countdown",
  "@fields": { "title": "core:string", "ends_at": "core:timestamp", "color": "core:theme-color" },
  "@to": { "core:ui": { "@extends": "core:define-ui-responsive", "core:area-threshold-dictionary": {
    "core:area-threshold": { "@extends": "def:…64" }, "core:area-threshold-md": { "@extends": "def:…67" } } } } }
```
```json
{ "_id": "data:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d61", "@extends": "def:…60", "title": "Launch",
  "ends_at": "2026-12-31T23:59:59Z", "color": "danger" }
```
A countdown, shown on its own or as the content of the site. Below `md`, the time takes the four lines; from `md`
up, the title takes one and the time the other three.

| where | space in rem | the site | the countdown |
| --- | --- | --- | --- |
| a watch, 198 px at base 16 | 12.4 wide | the content alone | the time, in its color |
| a tablet, 800 px at base 16 | 50 wide | content in 9 columns, menu in 3 | title and time |
| a laptop window, 1,280 px at base 16 | 80 wide | content in 9 columns, menu in 3, gap 2 | title and time |
| a 70 inch television, 1,920 px, base set to 120 by a person | 16 wide | the content alone | the time alone, filling the screen |
| asked for with no size | no limit | content, menu, gap 2 | title and time: the fullest form |
| a grid that extends `def:…64` and sets `"@children": { "title": { "@hidden": true } }` at its root, in place of `def:…64` | any | — | no title at any width |
| `"@to": { "core:area-threshold-md": {} }` in `def:…64` | — | — | refused: a custom UI holds no `@to` (DS-23.3) |

```json
{ "_id": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d80", "@extends": "core:ui-grid", "@name": "titled list",
  "@y_slots": 12,
  "@children": {
    "title": { "@y_size": 2, "core:ui-text": { "@text": "${name}" } },
    "items": { "@order": 1, "@scroll_y": true, "core:ui-grid-list": { "@of": "${tasks}",
      "core:ui-grid-row": { "core:ui-text": { "@text": "${core:string()}" } } } } },
  "@fixed_children": {
    "add": { "@x": 11, "@y": 11, "core:ui-button": { "@text": "Add", "@click": "add_task()" } } } }
```
```json
{ "_id": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d83", "@extends": "def:…80", "@name": "titled list, wide",
  "@children": { "title": { "@y_size": 1 } } }
```
```json
{ "_id": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d82", "@extends": "core:neuron", "@name": "task list",
  "@fields": { "name": "core:string", "tasks": "core:list" },
  "@to": { "core:ui": { "@extends": "core:define-ui-responsive", "core:area-threshold-dictionary": {
    "core:area-threshold": { "@extends": "def:…80" }, "core:area-threshold-md": { "@extends": "def:…83" } } } } }
```
```json
{ "_id": "data:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d81", "@extends": "def:…82", "name": "Groceries", "tasks": "data:…" }
```
A list with its title, filling what holds it. The title takes two twelfths of the height, and one from `md` up;
the list takes the rest and scrolls. The button stays in the bottom right corner however far the list is
scrolled. `add_task` is a function of `task list` (§24).

```json
{ "_id": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d84", "@extends": "core:neuron", "@name": "project",
  "@fields": { "name": "core:string", "tasks": "core:list", "team": "core:list" },
  "@to": {
    "core:string": "name",
    "core:ui-grid-row": { "core:ui-text": { "@text": "${name}" } },
    "core:ui-button": { "@text": "${name}", "@click": { "@open": "${@}" } },
    "core:ui": { "@extends": "core:define-ui-responsive", "core:area-threshold-dictionary": {
      "core:area-threshold": "core:ui-button()",
      "def:…85": "core:ui-grid-row()",
      "def:…86": { "@extends": "def:…88" },
      "def:…87": { "@extends": "def:…89" } } } } }
```
```json
{ "_id": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d85", "@extends": "core:area-threshold", "@name": "line", "@min_width": 12, "@max_height": 8 }
{ "_id": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d86", "@extends": "core:area-threshold", "@name": "roomy", "@min_width": 30, "@min_height": 20 }
{ "_id": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d87", "@extends": "core:area-threshold", "@name": "wide", "@min_width": 50, "@min_height": 20 }
```
A project shown wherever it is held: `def:…89` is a board with its tasks beside its team, and `def:…88` extends it
with one above the other. Its row and its button are its own, for the smallest spaces.

| space | best fit | shown |
| --- | --- | --- |
| 80 × 45, a laptop window | `def:…87` | the board, tasks beside team |
| 40 × 45, half of a widget of 1 × 2 | `def:…86` | the board, tasks above team |
| 40 × 4, a strip | `def:…85` | the project's row |
| 40 × 8 | `core:area-threshold` | its button: a line is below 8 rem high |
| 8 × 6, a tile | `core:area-threshold` | its button, which opens it (DS-23.24) |

| case | result |
| --- | --- |
| `"@x_slots": 12, "@y_slots": 0`, then `a` with `"@x_size": 0` and `b` with `"@x_size": 3` | `a` takes the 12 columns of the first line, and `b` the first 3 of the next |
| `"@x_slots": 4`, set by a grid that extends one of 12, and a child with `"@x_size": 6` | it takes the 4 columns |
| `"@x_slots": 2, "@y_slots": 2` and five children | the fifth is left out, and reported |
| `"@x_slots": 0, "@y_slots": 3` and seven children | columns of three that grow to the right; the seventh starts the third |
| `"@y_slots": 0`, a child with `"@height": 12` beside one of text | the line is as tall as the longer of 12 rem and the text |
| `"@children": { "space": { "@x_size": 2 } }` | two empty columns |
| a child with `"@hidden": true` | it takes no cell, and the next takes its place |
| `"@x_slots": 0, "@y_slots": 0` | an error in that grid (DS-23.12) |
| a grid with `@children` and a `core:ui-text` | an error in that grid |
| a grid whose content is a thing whose UI is a grid | that grid fills the cell |
| a definer value in `@children` | left out, and reported: its content holds it (DS-23.35) |
| `"@children": { "x": { "@extends": "core:ui-text" } }` | `x` is left out, and reported: it is not a grid |
| `def:…80` as the content of the site, 50 rem high | lines a twelfth of 50 rem, less the gaps |
| a list longer than `items`, with `"@scroll_y": false` | its end is clipped |
| `"add": { "@x": 11, "@x_size": 4 }` | one column: a size is at most what is left |

```json
{ "core:ui-table": { "@of": "${employees}", "@each": "employee",
    "@headers": { "core:ui-text": "Name", "mother": "Mother" },
    "core:ui-table-row": {
      "core:ui-text": { "@text": "${employee}" },
      "mother": { "@extends": "core:ui-text", "@order": 1, "@text": { "@extends": "core:to-choice",
        "@cases": [ { "@if": { "employee.mother": null }, "@then": "none known" } ],
        "@else": { "@extends": "core:to-string-template", "@expression": "Ms. ${employee.mother.last_name}" } } } } } }
```
Part of an `@to`: a table with two columns. The flag in an employee's `core:ui-grid-row` adds no column,
since its `core:ui-table-row` is the empty one of `core:neuron`.

| case | what is shown |
| --- | --- |
| `core:ui-grid-row` of a person whose definition has none | the row of `core:neuron`: its text |
| `core:ui-input` of a `core:date` | the one of `core:primitive`: a box to write in |
| `core:ui-flag` with `@of` a boolean, which has no such key | its `core:ui`: an icon |
| `person card` with `@of` the mother, who has no such key | the card, of the mother |
| a child with `"@of": "${mother}"`, with no mother | nothing: it is left out |
| `"core:ui-flag": null` in the `core:ui-grid-row` of `manager`, which extends `employee` | the row without a flag |
| `employee` drops its flag, and one employee still sets its `@severity` | no flag: its `@text` is required |
| `"save"` with no `@extends` anywhere | nothing for it, reported |
| a person shows their spouse, who shows them | an error, at the second time |

Also to cover: a template with `<img onerror=x()>` as a `@text` (shown as text); a button whose `@click`
names no function (the run fails, `unknown_function`); a list of 100,000 items (read in pages); a tree
of persons by `mother` where copies made a loop (opens as far as a person opens it); a custom UI not yet arrived
(its key changes no state, DS-16.2; the rest of the neuron is shown).

### Rationale

- **DS-23.1** Nothing about a UI is stored apart from what it shows. There are no UI neurons to create,
  keep in step with a definition, or delete.
- **DS-23.7** Keys by UI make most overrides one line. Names are for what a UI alone does not tell apart.
- **DS-23.8** The order of keys in JSON carries no meaning (DS-5.4).
- **DS-23.10** When a definition drops a child, what neurons had set on it would come back as a broken piece
  of one.
- **DS-23.13** A neuron that changes one color keeps following its definition in everything else. Replacing
  whole entries would freeze each one at the first change.
- **DS-23.14** A row written in `person` reads the person, and the button a widget adds to it reads the
  widget. Neither has to know the other's names.
- **DS-23.17, DS-23.27** How a thing looks is said where it is shown: a widget for itself, a list for its items. A
  look the core gave by context would be one no author chose, and every author would undo it. A neuron that nothing
  says how to show still shows as its form (DS-1.7).
- **DS-23.21** Each definition has a row of its own. Columns that came from the items would change with each one.
- **DS-23.25** One base size scales a whole UI, as rem does on the web and in Tailwind: a person who needs it
  larger, or a wall screen, changes one number. Steps of a quarter keep spaces in one rhythm.
- **DS-23.34** One definition lays out everything: a slot is a grid of one cell, so nesting, empty space and reuse
  at any depth need nothing more. A cell that shows a thing shows it whole, a layout included.
- **DS-23.37** A stored position would be right for one size only.
- **DS-23.38, DS-23.39** A UI is shown in whatever holds it: a window, half of a widget, a strip, a tile. So a
  threshold bounds an area, not a device, and the web's breakpoints are only its widths.
- **DS-23.40** A UI is a space-aware representation of its neuron: how it shows depends on how it is held, and
  the same neuron is a board in a window and a button in a tile. The space comes from the cells a grid gives,
  which nothing inside them changes, so no choice depends on itself.
- **DS-23.41** Best fit lets authors and agents add a form for a new space without touching the others: the
  most demanding form that fits wins. Measured in rem, a space follows the base size: a person who makes
  everything larger gets the form of a smaller space, and a television seen from far away becomes a watch.
- **DS-23.42** Several whole UIs, one extending another, say what changes in one place each, and any UI can
  respond, not only grids. A neuron's own forms, such as its row and its button, are designed for it, where a
  reduced layout could only list its parts.
- **DS-23.48, DS-23.49** Placement needs no length: a divided axis is in cells, and on an axis that grows each child
  takes one line. So one pure function, the same on every core, gives it, and only drawing depends on the runtime.
- **DS-23.44** Sizes larger than the count shrink to it, so a layout that lowers a count does not break the
  children set for a larger one. On an axis that grows each child takes one line, so short children stack
  beside a tall one in a grid inside the cell next to it.
- **DS-23.22** A name chosen by the author is clear at any depth, where a fixed one such as "the item" would
  mean another thing inside each list.
- **DS-23.24** An app that reacted to changes by itself would run on every copy that received them, and repeat
  its writes (DS-24.14). Only one person clicks, on one device.
- **DS-23.30** Lists have no limit (DS-22.15) and relations can loop. Neither may reach a person as an app that
  does not open.
- **DS-23.33** A frame with a defect that could never be corrected would be worse than one that changes.
- A UI is part of its neuron, so two copies apart that change one neuron, one its layout and the other its
  data, keep only the first published write (DS-3.5).

### Deferred

- Scrolling to a place, and reading more of a list as one scrolls. With the pages of lists (DS-22.15).
- Inputs of a space other than its width and height, such as how a person points. Not yet specified.
- An element that shows a `core:color` that is data, such as that of a paint. Until then it is shown as text
  (`core-ui.md` UI-3.3).
- Reacting to a change that no person made. Not yet specified.
- Inputs for relations, dates and other types; showing a definition; how a form saves. → the core UI.
- Contexts beyond `core:ui`, `core:ui-grid-row`, `core:ui-tree-row` and `core:ui-input`, added on demand (DS-10.7).

## §24 Functions

A function is a named pipeline of steps that changes data. Each step is a function too: one of the core's, which
has code (DS-6.1), or one that authors put together. This section says how functions are
written, and what running one does.

### Function definitions

- **DS-24.1** `core:function` is an inline definition (DS-8.13). A **function definition** is one that implements it.
  A core one MAY have code. One whose chain includes `core:async-function`, which extends `core:function`,
  is **asynchronous** (DS-24.24), and any other is synchronous.
- **DS-24.2** The fields of a function definition are its parameters (DS-8.14). Those of the core start with `@`,
  and those of authors are its **inputs**. An input is declared like any field, and MAY be a relation: it
  then takes a neuron. Every function has these parameters:

  | parameter | type | default | what it does |
  | --- | --- | --- | --- |
  | `@runs_on` | `core:def-id` | `core:neuron` | what it runs on: neurons that implement it, or values of it |
  | `@steps` | `core:step-list`, nullable | `null` | DS-24.7 |
  | `@if` | `core:condition`, nullable | `null` | it runs only when this holds, and is skipped otherwise |
  | `@of`, `@each` | `core:source`, `core:member-name`, nullable | `null` | it runs once for each item of the list or query that `@of` gives, named as `@each` says |
  | `@result` | `core:member-name`, nullable | `null` | a name for its result, for the steps after it |
  | `@optional` | `core:boolean` | `false` | when it fails, it is skipped (DS-24.17) |
  | `@report` | `core:string`, nullable, `@max` 299 | `null` | what the report says when it ends well (DS-24.21) |

- **DS-24.3** A `def:` function definition is a **custom function**. It MAY set `@` parameters of its chain at
  its root, as a custom primitive does. When it extends
  `core:function` or `core:async-function` directly, it MUST hold `@steps`, and MAY declare inputs in
  `@fields`. Otherwise it holds no `@steps`, and its `@fields` holds only overrides, the defaults of the inputs it
  inherits (DS-14.13), such as `"country": { "@default": "MX" }`. It holds no `@from`, `@to`, `@functions` or `@indexed_by`, and is not `@unique`.
- **DS-24.4** The types of this section are core primitives: `core:condition` (DS-25.6); `core:step`, a step (DS-24.6), and `core:step-list`, an array of 1 to 64 of them;
  `core:value-dictionary`, an object from field names to values; and `core:function-declaration` (DS-24.5).

### Declaring and calling

- **DS-24.5** `@functions` is an object from names (DS-12.1) to declarations. Core primitives and any neuron that is not inline MAY
  hold it, and that of a data neuron applies to it alone (DS-8.9). A declaration is one of:
  - an object with `@steps`: a custom function in place, with its `@fields`, its parameters and, when it is
    asynchronous, `"@extends": "core:async-function"`. It means the same as a custom function with the same keys that a
    step calls, so an author MAY move it to one, and the other way around;
  - an array: the `@steps` of one with nothing else;
  - a step (DS-24.6). The function has the inputs that the step does not set.
- **DS-24.6** A **step** calls a function. It is a function path (DS-24.8), as a string, such as `"mark()"`, or an
  object with `@extends`, a function path, and the parameters and inputs it sets, each under its name.
- **DS-24.7** The steps of a function run in order, each when the one before it has ended. The result of a
  function with steps is that of its last step, or what `@return` gives.
- **DS-24.8** A **function path** is a member path whose last segment is the name of a function or the id of a
  function definition, with an empty call: `employee.@set()` (DS-16.16, DS-16.18). A function computes, so it is
  always called, and its inputs are set by key, never as arguments. What comes before gives what it runs on, and with nothing before, it is what the
  function holding the step runs on. The name is looked up in the namespace (DS-9.7) of what it runs on.
  A path that reaches a function anywhere else is an error (DS-13.9).
- **DS-24.9** In a step, a path MAY start with `@now` (DS-24.18), with an input of the function that holds the
  step, with the `@result` of a step before it, or with an `@each` it is inside. These come before
  a member of the same name, and the last to be named before the others. Any other path starts at what the function
  runs on. The inputs of one function are not seen by the functions it calls.
- **DS-24.10** The value that a step sets for a parameter or an input follows DS-23.9, and is parsed into its
  declaration (§19). A value of a `core:value-dictionary` follows DS-23.9 too. One of type `core:source`,
  `core:condition`, `core:step-list` or `core:def-id` is never a template, except that a `core:def-id` MAY be
  exactly one `${path}`, which gives the id of the definition that the path reaches, as a row of the widget
  selector does (DS-28.5). So may any neuron id, such as `"@neuron": "${item}"` (DS-29.7). An input that the step and the
  defaults leave without a value is `null` when nullable, and otherwise makes the step fail.
- **DS-24.11** A core MUST refuse a local write of a neuron whose own functions name a parameter or input that
  a function definition in the copy does not declare, or set one to a value that is not a template, a path or
  a conversion and is not valid for it, or hold an asynchronous step in a synchronous function. One that
  became so otherwise fails when it runs.

### The core's functions

- **DS-24.12** These core functions have code. The definition that each one runs on declares it in
  `@functions` under its name, besides the last two, which every function path MAY name on anything.

  | function | name | runs on | its own parameters | what it does | result |
  | --- | --- | --- | --- | --- | --- |
  | `core:function-set` | `@set` | `core:neuron` | `@values` | sets those fields, `null` to empty one | the neuron |
  | `core:function-add-field` | `@add_field` | `core:neuron` | `@name`: `core:string`, `@max` 100; `@kind`: one of DS-24.30, `text` | adds a field of its own to a data neuron (DS-24.30) | the neuron |
  | `core:function-set-new` | `@set_new` | `core:neuron` | `@field`: `core:member-name`; `@definition`: `core:def-id` | a new neuron of `@definition`, which `@field` then names (DS-24.32) | the new neuron |
  | `core:function-mention` | `@mention` | `core:neuron` | `@field`: `core:member-name`; `@target`: `core:data-neuron-id`; `@at`: `core:integer`, 0 to 100,000; `@reads`: `core:member-name`, nullable | puts a mark of `@target` in a neuron string (DS-24.31) | the neuron |
  | `core:function-create` | `@create` | `core:neuron` | `@definition`: `core:def-id`; `@values`, `{}`; `@local`: `core:boolean`, `false` | creates a data neuron of it, or with `@local` a local neuron (DS-29.12) | the new neuron |
  | `core:function-delete` | `@delete` | `core:neuron` | | deletes it (DS-20.17), or forgets a local neuron (DS-29.12) | `null` |
  | `core:function-restore` | `@restore` | `core:neuron` | `@id`: `core:data-neuron-id` | restores the deleted neuron with that id | the neuron |
  | `core:function-log` | `@log` | `core:neuron` | `@event_type`: `core:neuron-log-event`, nullable; `@message`: `core:string`, `@max` 299 | adds a log entry (DS-22.18). Without `@event_type`, it is the name of the function that runs it, or `@log` when that one has none | the entry |
  | `core:function-add` | `@add` | `core:list` | `@item`: a neuron; `@place`: `first` or `last`, `last` | puts it in the list, by an entry (DS-22.4) | the entry |
  | `core:function-add-new` | `@add_new` | `core:list` | `@definition`: `core:def-id`, nullable; `@values`, `{}`; `@own`: `core:boolean`, `false`; `@place` | creates a neuron of `@definition`, or of `@items_extend`, and puts it in the list: as a child when `@own`, else by an entry | the new neuron |
  | `core:function-remove` | `@remove` | `core:list` | `@item`: a neuron | takes it out: deletes its entry, or empties its `@parent` | the neuron |
  | `core:function-move` | `@move` | `core:list` | `@item`: a neuron; `@place`; `@before`, `@after`: a neuron, nullable | moves it there (DS-20.14) | the neuron |
  | `core:function-set-markdown` | `@set_markdown` | `core:list` | `@text`, `@base`: `core:markdown`, nullable | writes the text to the list's sections, only what changed, merged with what changed since `@base` (DS-30.12, DS-30.14) | the list |
  | `core:function-increment`, `core:function-decrement` | `@increment`, `@decrement` | `core:number` | `@by`: `core:number`, `1` | adds it to, or takes it from, the field | the new value |
  | `core:function-toggle` | `@toggle` | `core:boolean` | | turns the field to the other value | the new value |
  | `core:function-check` | `@check` | anything | `@that`: `core:condition`; `@message`: `core:string`, `@max` 299 | fails with the message unless `@that` holds | `null` |
  | `core:function-return` | `@return` | anything | `@value`: `core:primitive`, nullable | ends the function that holds the step, well, with that result | |

  `@values` is a `core:value-dictionary`, and MAY also hold `@parent`. It follows every rule of a
  write by an author, so it sets nothing that only the core sets (DS-20.3).
- **DS-24.13** A core function that changes a value runs on a field: its path MUST end at an inline field of a
  neuron. What it gives is parsed into the field.

### Running

- **DS-24.14** A function runs for a person, an AI agent, or a schedule that an author wrote. What it writes is a
  write by that author (DS-3.11). A core MUST NOT run one because of a read, an evaluation, or a write it made or
  received, and MUST offer authors to run any function of a neuron.
- **DS-24.15** A function runs on a valid neuron that is stored in the copy, at its current revision, or on a
  field of one. It does not see the edits of any instance, or run on a theoretical neuron. It sees what
  its own earlier steps wrote. A function does not know who runs it.
- **DS-24.16** A synchronous function writes as a whole. At its end, every neuron it wrote is checked (DS-8.15,
  DS-12.8), so a step MAY leave for a later one what a rule requires, such as two neurons that
  require each other. A core MUST store all of its writes on its copy or none, each neuron once, and publish them together,
  those that others relate to first. A step that calls a function adds to the writes of the one holding it.
- **DS-24.17** A step **fails** when its function does, when a value is refused, when what it runs on does not
  implement `@runs_on`, or when its function path reaches nothing, such as `person_list[-1].orphan()` on an
  empty list. A failure ends the function that holds the step, which fails too, and a function that
  fails writes nothing. A step with `@optional` is skipped instead, with what it wrote, and its result is `null`.
  With `@of`, each item fails or is skipped by itself, and the result is that of the last item.
- **DS-24.18** A run reads the clock once, as `@now`, a `core:timestamp`. A step after an asynchronous one
  reads it again. Synchronous code depends on nothing else but what DS-24.9 and the copy give, and the ids it generates.
- **DS-24.19** A function has at most 64 steps and calls others at most 8 deep. A run has a step budget
  (DS-13.8) of 10,000, where each step, each item of `@of` and each step of DS-16.9 counts as one, and
  writes at most 1,000 neurons. `@of` gives at most 1,000 items. Going over any of them, or a function that
  reaches itself on the same neuron (DS-13.7), fails.
- **DS-24.20** Each neuron a run wrote settles by itself (DS-3.5): one may be superseded and the others not. A
  core MUST report the run with what was superseded. DS-22.12 still holds for what it is about.
- **DS-24.21** A run gives a report: whether it ended well; its result and, when it did, the text of `@report`, a
  template evaluated at its end as in a step (DS-24.9);
  the neurons it wrote; and, when it did not, the step that failed, with a code of DS-19.34 and its values. Steps
  that were skipped are in it too.
- **DS-24.22** A function declared in `@functions` is never replaced (DS-9.5), and one that a core definition
  declares starts with `@`.
- **DS-24.23** `@increment` starts from the value in the copy. When copies apart both increment a field, one of
  the writes is superseded (DS-3.5). A total that must be exact is counted from neurons, such as
  `notifications.core:count()`.

### Asynchronous functions

- **DS-24.24** An asynchronous function MAY take time: its code MAY use the network, a file, or a
  capability of a node (`capabilities.md`). A step whose function is asynchronous is an **asynchronous step**,
  and only an asynchronous function holds one. The library has no core one yet besides the base (DS-10.7).
- **DS-24.25** Each asynchronous step divides its function. The steps before it, those after it, and those between two of them are
  each a **part**. A part writes as a whole (DS-24.16) when it ends, and before the asynchronous step starts. After that step, the next
  part starts from what the copy then holds. When a path of it reaches nothing, or its neuron is no longer valid, it
  fails as any step does.
- **DS-24.26** A failure in one part does not undo the parts before it. The report (DS-24.21) says which ones were written.
- **DS-24.27** An asynchronous step has `@timeout`, a parameter of `core:async-function`: `core:integer`, seconds,
  1 to 3,600, default `60`. A step that takes longer fails. A person MAY cancel a run while it waits, which fails the
  step that waits. Its code MUST stop what it was doing as far as it can.
- **DS-24.28** A run that waits lives on the device that started it, as a system record (DS-4.3), and is not
  replicated. When that core stops, the run is over: a core MUST report it as interrupted, at its step, when it
  starts again, and MUST NOT go on with it or repeat it by itself. State that others must see, such as "sending", is
  written to neurons by the function's steps.
- **DS-24.29** Code that reaches outside the device MUST run only with a permission that a person gave on that
  device, for that definition and what it reaches. Opening a dataset, or receiving one, gives none. What such
  code receives is an input like any other: it is parsed, and never run (DS-13.1).

- **DS-24.30** `core:function-add-field`, named `@add_field` and declared by `core:neuron`, adds a field of its own to
  the data neuron it runs on (DS-8). It takes `@name`, a `core:string` of at most 100, as a person writes it; `@kind`,
  a `core:field-kind`, one of `text`, `long_text`, `number`, `yes_no`, `date`, `year_date`, `location`, `relation` and `list`, `text` by
  default; `@target`, a nullable `core:def-id`, what a relation names or a list holds, any ready-made widget
  (`core:widget-preset`, DS-28.9) when null;
  `@required`, a `core:boolean`, `false` by default; `@value`, a nullable `core:primitive`; and `@definition`, a
  nullable `core:def-neuron-id`, a definition of the dataset to add it to instead of the neuron, where it is never
  required, having no value to give:
  - **Its key** is the name in lower case, its words joined by `_`: "Due date" is `due_date`. Its `@label` is the
    name as written, when that differs. With no name, `@name` null or empty, the field is **keyed by its type**
    (DS-14.8): `core:string` for a text, long or not, `core:number`, `core:boolean`, `core:date`, `core:year-date`, `core:location`, `@target` for a
    relation, and `@target` and `[]` for a list; its declaration then holds no `@extends`, nor what a list holds, the
    key giving them.
  - **Its declaration**, by kind: `core:string` of at most 1,000; `core:string` of at most 10,000, `@multiline`;
    `core:number`; `core:boolean`; `core:date`; `core:year-date`; `core:location`; a relation to `@target`; a relation to a `core:list` whose
    `@items_extend` is `@target`. It is nullable unless it is `@required`; a list never is, and starts empty.
  - **A required field** is given `@value` in the same write; a yes or no with none is `false`.
  - **Refused:** a name that gives no key, a key the neuron has a field of already, of its own or of a definition of
    its chain, the key of a type too, and a required field with no value.

  ```json
  { "@extends": "@add_field()", "@kind": "relation", "@target": "core:widget-note" }   →  "@fields": { "core:widget-note": { "@nullable": true } }
  ```

  ```json
  { "@extends": "@add_field()", "@name": "Shelf", "@kind": "relation", "@target": "core:widget-folder", "@required": true, "@value": "data:01b7…" }
  { "@fields": { "shelf": { "@extends": "core:widget-folder", "@label": "Shelf" } }, "shelf": "data:01b7…" }
  ```
- **DS-24.31** `core:function-mention`, named `@mention` and declared by `core:neuron`, puts a mark (DS-21.27) of
  `@target` in the field `@field` of the neuron it runs on, `@at` parts from its start, as DS-21.27 counts them. With
  `@reads`, the mark reads that field of `@target`; without, its name. It reads the field as it is when it runs, so
  what a person wrote is saved first (DS-24.15). Refused: a field that is no `core:neuron-string`, a place past its
  end, more than 256 marks, a `@target` that is not on this copy, and a `@reads` that is no field of it.

  ```json
  { "@extends": "@mention()", "@field": "text", "@target": "data:2b41…", "@at": 12, "@reads": "email" }
  ```

- **DS-24.32** `core:function-set-new`, named `@set_new` and declared by `core:neuron`, creates a data neuron of
  `@definition`, a `core:def-id`, with `@values`, as `@create` does (empty by default), and sets the field `@field`, a
  `core:member-name`, of the neuron it runs on to it.
  Its result is the new neuron. Refused: a field that is neither a relation nor an inline `core:data-neuron-id`, and,
  for a relation, a definition whose chain does not hold the relation's type.
- **DS-24.33** `core:function-add-item`, named `@add_item` and declared by `core:neuron`, adds `@item`, a
  `core:data-neuron-id`, to the list the field `@field`, the key of a field, of the neuron it runs on names. While the
  field names none, it first makes the list, of the `@items_extend` the field declares, and sets the field to it. Its
  item is added last (DS-22.6). Refused: a field that is no relation to a `core:list`.
- **DS-24.34** `core:function-consolidate`, named `@consolidate` and run on a `core:widget-preset` (DS-28.9), makes
  the widget a neuron of a new definition of the dataset. It takes `@name`, a `core:string` of at most 299, required;
  `@icon`, a nullable `core:icon`; `@off`, a `core:integer`, `0` by default, how many of the kinds it is (DS-28.14),
  nearest first, are left out; `@removed` and `@required`, inline lists of field keys:
  - **The definition** extends the nearest kind not left out, or `core:widget-preset`. Its `@name` is `@name`, its
    `@icon` defaults to `@icon`, and its fields are the widget's fields of its own but those removed, and the fields of
    the kinds left out; one in `@required` is not nullable.
  - **The widget** then extends it, keeping its id and its values; the fields removed stay its own.
  - **Its result** is the new definition.
  - **Refused:** no name, and a required field the widget has no value for.

  ```json
  { "@extends": "@consolidate()", "@name": "Person", "@icon": "person", "@required": ["email"] }
  { "_id": "def:…person", "@extends": "core:widget-note", "@name": "Person", "@fields": { "@icon": { "@default": "person" }, "email": { "@extends": "core:string", "@max": 1000, "@label": "Email" } } }
  { "_id": "data:…ana", "@extends": "def:…person", "@name": "Ana", "email": "ana@x.org" }
  ```

  ```json
  { "@extends": "@set_new()", "@field": "related", "@definition": "core:widget" }
  ```
- **DS-24.35** `core:function-set-field-required`, named `@set_field_required` and declared by `core:neuron`, sets
  whether a field a definition of the dataset declares of its own must be given. It takes `@definition`, a
  `core:def-neuron-id`; `@field`, a `core:member-name`; and `@required`, a `core:boolean`, `true` by default. Optional,
  the field is `@nullable`; required, it is not, which DS-14.17 refuses unless parsing `null` into it is accepted.
  Refused: a field the definition does not declare of its own.
- **DS-24.36** `core:function-remove-field`, named `@remove_field` and declared by `core:neuron`, takes away a field a
  definition of the dataset declares of its own: `@definition`, a `core:def-neuron-id`, and `@field`, a
  `core:member-name`. The neurons that have a value for it keep it, then invalid until it is taken away (DS-8.18).
  Refused: a field the definition does not declare of its own.

  ```json
  { "@extends": "@set_field_required()", "@definition": "def:…person", "@field": "email", "@required": false }
  { "@extends": "@remove_field()", "@definition": "def:…person", "@field": "nickname" }
  ```

### Examples

```json
{ "_id": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d43", "@name": "staff desk",
  "@fields": {
    "employees": { "@extends": "core:list", "@items_extend": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d41" },
    "notifications": { "@extends": "core:list", "@items_extend": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d46" } },
  "@functions": {
    "mark": {
      "@fields": { "employee": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d41" },
      "@report": "${employee} was marked",
      "@steps": [
        { "@extends": "@check()", "@that": { "employee.marked": false }, "@message": "Already marked" },
        { "@extends": "employee.@set()", "@values": { "marked": true } },
        { "@extends": "notifications.@add_new()", "@result": "note",
          "@values": { "text": "${employee} was marked", "at": "${@now}" } },
        { "@extends": "employee.@log()", "@message": "Notified in ${note}" } ] },
    "mark_all": [ { "@extends": "mark()", "@of": "${employees}", "@each": "one", "employee": "${one}", "@optional": true } ] } }
```
`mark` stops at an employee who is already marked, and then nothing is written. `mark_all` skips those.

```json
{ "_id": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d47", "@extends": "core:function", "@name": "mark an employee",
  "@runs_on": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d43",
  "@fields": { "employee": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d41" },
  "@steps": [ { "@extends": "employee.@set()", "@values": { "marked": true } } ] }
```
```json
{ "@functions": { "mark": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d47()" } }
```
The same kind of function as a custom function, and a declaration that uses it (DS-24.5).

```json
{ "_id": "def:9a1e0c44-…", "@name": "person",
  "@fields": { "mother": { "@extends": "def:9a1e0c44-…", "@nullable": true } },
  "@functions": { "orphan": { "@extends": "@set()", "@values": { "mother": null } } } }
```
```json
{ "@functions": { "orphan_last": [ "person_list[-1].orphan()", "total_orphaned.@increment()" ] } }
```
With an empty list, the first step fails and the total stays.

| case | what happens |
| --- | --- |
| a step sets `first_name` to a text over its `@max` | the run fails, `too_long`, nothing is written |
| two neurons created that require each other, the first then set | stored: they are checked at the end (DS-24.16) |
| `orphan` and then `total_orphaned.@increment`, at the limit of a `core:small-int` | `out_of_range`: the mother stays too |
| an offline run whose employee settles and whose list entry is superseded | the employee stays marked; reported (DS-24.20) |
| an asynchronous step in the `@steps` of a synchronous function | refused on writing (DS-24.11) |
| the app closes while an asynchronous step waits | the parts before it stay; reported as interrupted |
| a received dataset whose button runs a function that needs the network | a person is asked first (DS-24.29) |

Also to cover: a function that calls itself on the next neuron of a chain (8 deep, and then fails); `@each` with the
name of an input (the item); a `@return` inside a function that another calls (ends the inner one only); a report
whose template reads a neuron deleted by the function (empty); `@restore` of a purged id (fails).

### Rationale

- **DS-24.3, DS-24.5** One shape in place and as a definition makes sharing a function a move, and not a
  rewrite. `@extends` says what something is based on everywhere else, and a step is based on its function.
- **DS-24.14** A function run by a received write would run once on every copy, and repeat its writes.
- **DS-24.15** What a person has typed and not saved is not yet what they decided.
- **DS-24.16, DS-24.17** Half of a function leaves data that nobody meant.
- **DS-24.20** Undoing a whole run because its busiest neuron gave way would undo real work that nothing contradicts.
- **DS-24.25** Waiting with writes held back would keep what a person did off their screen, and store it against
  data that moved on meanwhile.
- **DS-24.28** Sending an email again because a device restarted is worse than saying that nobody knows.
- **DS-24.29** A dataset can come from anyone. Code that is safe inside a device could still send data out of it.

### Deferred

- Schedules: how an author writes one, and how exactly one copy runs each time of it. Until then nothing
  runs by schedule.
- Core asynchronous functions, such as reading a file or asking an AI agent, and permissions. → `capabilities.md`.
- Creating a definition from a data neuron (DS-8.23) as a core function. Added on demand (DS-10.7).
- Running a superseded run again. Not yet specified.

## §25 Queries

A query says which neurons to take, under what conditions, in which order and how many. It reads a list, or
every neuron of a definition. Small sets live in lists, and large ones are found by their definition through
its indexes. A composed definition puts neurons of several definitions that relate into rows, and indexes them
as one.

### The query

- **DS-25.1** `core:query` is an inline definition (DS-8.13) that declares what every query has, and is never used by
  itself. Two kinds extend it, and each reads in its own way:
  - `core:query-list`, a **list query**, reads the items of a list, all of them, in memory;
  - `core:query-table`, a **table query**, reads the neurons of a definition through its index, as a database reads
    a table.

  A **query** is a value of one of them, written as an object with `"@extends"` set to it, or with the id of a **custom
  query**: a `def:` that extends one of them, sets parameters at its root as a custom function does (DS-24.3), and
  MAY declare inputs in `@fields`, set where it is used. Where a query is expected, either kind fits. The `@from` of a
  query is its source, never conversions (DS-17.7).
- **DS-25.2** Its parameters:

  | parameter | type | default | what it does |
  | --- | --- | --- | --- |
  | `@from` | in a list query a `core:source` that gives a list, in a table query a `core:def-id`, or one `${path}` that gives one, read as its inputs and where it is written are | required | where candidates come from |
  | `@where` | `core:condition`, nullable | `null` | what each neuron must meet |
  | `@order_by` | `core:order-list`, nullable | `null` | their order (DS-25.7) |
  | `@limit` | `core:integer`, 1 to 10,000, nullable | `null` | how many it gives at most |
  | `@offset` | `core:integer`, 0 to 100,000, and in a list query to 10,000 | `0` | how many it skips first, after ordering |

- **DS-25.3** The **candidates** of each kind:
  - of a list query, the items of its list (DS-22.14). It reads all of them first, at most 10,000, and a list with
    more makes it an error. It meets `@where` and orders in memory, and uses no index;
  - of a table query, the data neurons that implement its definition, directly or not, the definitions from
    `core:def` (DS-25.26), and the rows of a composed definition (DS-25.20). It reads them through the index
    (DS-25.10 to DS-25.13), and MUST NOT read every candidate where the index rules some out.
- **DS-25.4** Deleted, invalid and unresolved neurons are never candidates, and theoretical content is not seen
  (DS-18.15). An outdated value counts as what it reads (DS-14.19).
- **DS-25.5** A query gives the candidates that meet `@where`, in order, after skipping `@offset` of them, and at
  most `@limit`. Without `@limit`, more than 10,000 is an error. Given the same copy, a query gives the same
  result on every core.

- **DS-25.26** The candidates of a table query from `core:def` are every definition its copy holds: the custom
  definitions of the dataset and the core definitions of the library its core runs (DS-6.1), each as its stored
  form. A core finds core definitions in memory, with no index; DS-25.12 counts only the custom ones. A core
  definition read by its id reads as that same stored form, so a query gives it whether or not it was read before.
- **DS-25.27** `core:neuron` has the key `core:chain` in `@to`, given by code: an inline list of the definitions
  in a neuron's chain (DS-8.4), from the one it extends up to `core:neuron`, and for a definition from itself. With
  it, a condition finds what implements a definition: `{ "core:chain()": { "@contains": "core:widget" } }`.
- **DS-25.28** `core:neuron` has the key `core:representation-keys` in `@to`, given by code: an inline list of the keys
  of `@to` that a neuron has through its chain, each once, by code point. A data neuron's own `@to` counts too. With
  it, a condition finds what has a representation: `{ "core:representation-keys()": { "@contains": "core:ui" } }` is
  every definition, or neuron, that has a `core:ui`.

### Conditions

- **DS-25.6** A `core:condition` is an object, and holds when every entry does. An entry is one of:
  - a path and a value that is not an object: the result of the path is that value (`@is`);
  - a path and an object of operators, all of which must hold;
  - `@any` or `@none` and an array of conditions: one of them holds, or none does.

  | operator | holds when the result of the path |
  | --- | --- |
  | `@is`, `@not` | is the value, or is not |
  | `@one_of` | is one of the values in an array |
  | `@under`, `@over`, `@at_least`, `@at_most` | is less than, more than, at least, at most the value |
  | `@matches`, `@starts_with` | has the search form (DS-20.28) of the value, or one that starts with it |
  | `@contains` | is a text whose search form holds that of the value, or an inline list with an item that is the value |

  A path that reaches a neuron gives its id. Values are equal when they are the same JSON value, and two numbers or
  decimals when they are the same number. Order operators compare numbers and decimals as numbers, and texts by
  code point, timestamps and dates included, and hold for nothing else: a `null`, or two types that differ, never
  holds. An empty array or object is not a condition.
- **DS-25.7** In a query, the paths of `@where` and `@order_by` start at each candidate. In `@if` and `@that`
  (DS-24.2, DS-24.12) they start as the paths around them do, and in DS-17.21 and DS-17.22 they are the paths of
  the conversion. In a query, an attribute or a step, a value follows DS-23.9, starting where it is written, so
  `{ "country": "${country}" }` compares each candidate with the field of the neuron that holds the query.
  Elsewhere a value is JSON as it is.

### Order

- **DS-25.8** `core:order-list` is an array of 1 to 8 entries: a member path, or an object with `@path` and
  `@descending`, a boolean, `false` when absent. Candidates are ordered by the first entry, then by the next, and
  last by `_id`, compared by code point, which for a row is the ids of its parts, one after another. Numbers and decimals are ordered as numbers, booleans `false` first, texts
  by their search form and then by code point, and any other value by its JSON text. `null` comes last, in either
  direction, and so do values of a type unlike the first type found.
- **DS-25.9** Without `@order_by`, the items of a list keep its order, and the neurons of a definition, and rows, are ordered
  by `_id` (DS-25.8), which for ids a core generates is roughly the order in which they were created (DS-11.3).

### Indexes

- **DS-25.10** A core SHOULD answer a table query from the index (§20) wherever it can, and MUST give the same result as
  without it. For each path that a definition indexes, a core MUST be able to return, from the index and in order,
  the neurons whose entries are equal to a value, lie in a range, or start with a text.
- **DS-25.11** The `@indexed_by` of `core:neuron` is `["@created_at"]`, so every data neuron can be ordered and found
  by when it was created. Authors SHOULD index the fields that queries order or compare by.
- **DS-25.12** A table query examines at most 100,000 candidates that the index did not rule out, and orders at most that many. Past
  that, it is an error with the code `needs_index`, which names its paths that no index of the definition holds.
- **DS-25.13** An outdated value emits what it reads (DS-14.19), unless reading it reads another neuron (DS-14.20).
  Such a value emits nothing for that path, and a core MUST report on reading a query that it may have missed it.

- **DS-25.29** `core:query-of-kind` is a custom query of the library: a table query of every neuron of the definition
  its `@from` names, set where it is used, the newest first, by `@created_at` (DS-25.11).

  ```json
  { "@extends": "core:query-of-kind", "@from": "core:widget-note" }   →  every note, the newest first
  ```
### Using queries

- **DS-25.14** `core:source` (DS-23.25) also takes a query, so a query MAY go wherever a list does: the `@of` of a list,
  a table, a tree, a step (DS-24.2) or `core:to-total`. An attribute of type `core:source` keeps a query as written,
  never read as a conversion (DS-16.2). Its result is read in pages (DS-22.15). A core UI MUST show when
  a query says it may have missed neurons (DS-25.13) or be behind (DS-25.24).
- **DS-25.15** `core:function-find`, named `@find` and called on anything, has the parameter `@query`. Its result is
  the first neuron, or row, that the query gives. With none, it fails with `nothing_there`.
- **DS-25.16** `core:live-list` extends `core:list` and declares `@query`. Its items are the result of the query,
  read when the list is, and its `@items_extend` MUST be the `@from` of the query, or a definition it extends, when
  that is a definition. Its query MUST NOT read its own items, nor come from a composed definition. A core MUST refuse a write that adds an item to it,
  moves one or takes one out (DS-24.12).
- **DS-25.17** `core:to-total` is a conversion kind with the parameters `@of`, a `core:source`, `@path`, a member path
  from each item, and `@operation`: `sum`, `min`, `max` or `average`. It reads at most 10,000 items, and more is an
  error. It gives `null` for no items. A `sum` of `core:decimal` values is exact, and an `average` is a `core:decimal`
  with up to 20 decimals, rounded half to even. Values that are `null` or not numbers are left out.
- **DS-25.18** Parsing never finds a neuron (DS-19.2). A function finds one with `@find` and creates it when
  there is none.

### Composed definitions

- **DS-25.19** A **composed definition** is a custom definition that extends `core:composed`, which extends
  `core:neuron`, directly. It holds `@parts`, an array of 2 to 4 objects, each with `@name`, a `core:member-name`
  that no other part has, and `@from`. The `@from` of the first part is the id of a definition that is neither inline
  nor composed. That of each other part is a `core:source` whose path starts with the name of an earlier part, reads
  that neuron alone (DS-20.26), and ends at a relation or at a list. It MUST NOT declare `@fields`, and its `@to`
  MAY hold only UI definitions and `core:string`. A definition whose `@parts` breaks this is invalid.
- **DS-25.20** Its **rows** are every combination of its parts: for each data neuron that implements the
  definition of the first part, directly or not, each neuron that the next part reaches from it, the target of
  the relation or each item of the list, and so on. A combination where a part reaches nothing, or a neuron that
  is deleted, invalid or unresolved, is no row. One neuron of the first part gives at most 1,000 rows. Those after
  them, in the order of the lists, are left out, and a core MUST report it.
- **DS-25.21** A row is read as a data neuron of the composed definition whose only fields are its parts, as
  relations, and that holds no other key. It is not stored, not replicated, and never a candidate of a query
  from another definition, nor found by a reverse lookup (DS-15.8). Its `core:string`, unless the composed
  definition gives one, is the texts of its parts, in order, joined by ` · `.
- **DS-25.22** The `@indexed_by` of a composed definition is all that applies to its rows: that of `core:neuron`
  does not. Each path starts with the name of a part, and the rest reads that part as DS-20.26 says. A part alone
  emits its id. Authors SHOULD index the parts and the values that queries look for or order by, such as
  `course.title`.
- **DS-25.23** A core MUST keep the entries of rows in step with the copy: when a composed definition is written,
  and when a write changes a neuron that is a part of a row, a value that a path of `@indexed_by` reads, or a
  list or relation that a part follows, it emits again the rows that write concerns. It finds them by reverse
  lookups (DS-15.8, DS-22.16). Copies with the same neurons MUST give the same rows and entries (DS-20.30).
- **DS-25.24** A core MAY emit rows after the write that calls for it, in the background, and MUST NOT block the
  write on them. Until it has, a query from the composed definition MUST say that it may be **behind**, and gives
  what the entries hold. This is the one exception to DS-20.31.
- **DS-25.25** No neuron extends a composed definition, and a core MUST refuse a write that would, as `@create`
  does (`not_allowed`). A row changes only through its parts, with paths such as `row.course.title`. A function
  path that ends at a row itself reaches nothing (DS-24.17).

### Examples

```json
{ "@extends": "core:query-table", "@from": "def:9a1e0c44-…", "@where": { "country": "MX" } }
```
Every person whose `country` is `MX`.

```json
{ "@extends": "core:query-table", "@from": "def:9a1e0c44-…", "@where": { "first_name": { "@starts_with": "Dav" } },
  "@order_by": [ "first_name" ] }
```
Every person whose first name starts with `Dav`, `dav` or `Dáv`: David, Davina.

```json
{ "@extends": "core:query-table", "@from": "def:9a1e0c44-…",
  "@order_by": [ { "@path": "@created_at", "@descending": true } ], "@limit": 50, "@offset": 100 }
```
The third page of 50 persons, the newest first, from the index of `@created_at` alone.

```json
{ "_id": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d48", "@extends": "core:query-table", "@name": "people of a country",
  "@fields": { "country": "core:string" }, "@from": "def:9a1e0c44-…", "@where": { "country": "${country}" } }
```
A custom query, used as `{ "@extends": "def:…48", "country": "MX" }`.

```json
{ "orphan_first": [
    { "@extends": "@find()", "@result": "found",
      "@query": { "@extends": "core:query-list", "@from": "${person_list}", "@where": { "mother": { "@not": null } } } },
    "found.orphan()", "total_orphaned.@increment()" ] }
```
The orphanator: the first person in the list with a mother, found in memory.

```json
{ "_id": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d50", "@extends": "core:composed", "@name": "courses by student",
  "@parts": [ { "@name": "student", "@from": "def:5c2e7a10-…" }, { "@name": "course", "@from": "${student.courses}" } ],
  "@indexed_by": [ "student", "course", "course.title" ] }
```
A student holds `courses`, a list of courses. There is a row for each student and each of their courses.

```json
{ "core:ui-table": { "@each": "row", "@page_size": 20,
    "@of": { "@extends": "core:query-table", "@from": "def:…50", "@where": { "student": "${core:neuron-id()}" },
      "@order_by": [ "course.title" ] },
    "@headers": { "course": "Course", "teacher": "Teacher" },
    "core:ui-table-row": { "course": { "@order": 0 },
      "teacher": { "@extends": "core:ui-text", "@order": 1, "@text": "${row.course.teacher}" } } } }
```
Part of a student's `@to`: their courses by title, 20 at a time, from the index alone. The `course` column takes its
text from the row of `core:composed` (DS-23.27). The teacher is read through the course, and is not indexed. From a
course, `{ "course": "${core:neuron-id()}" }` gives its students from the same index.

| case | result |
| --- | --- |
| `{ "born_at": { "@at_least": "2000-01-01" } }` | moments from that day on, compared as text (DS-21.19) |
| `{ "@any": [ { "country": "MX" }, { "country": "US" } ] }` | the same as `{ "country": { "@one_of": ["MX", "US"] } }` |
| `{ "age": { "@over": "18" } }` on numbers | nothing: a number and a text never compare |
| `{ "mother": "${core:neuron-id()}" }`, from a person | her children, by the reverse lookup (DS-15.8) |
| a list of 20,000 people as the `@from` of a list query | an error: a table query from their definition is the way (DS-25.3) |
| ordering 300,000 persons by `last_name`, not indexed | `needs_index`, naming `last_name` |
| a course with 50,000 students is renamed | its rows are emitted again, maybe after the write; meanwhile the query says it may be behind |
| a student with no courses | no rows |
| `@create` with `def:…50` | refused, `not_allowed` (DS-25.25) |
| `{ "course.teacher.name": "Ruiz" }` in `@indexed_by` | the definition is invalid: the path reads two neurons; make `teacher` a part |

Also to cover: a query whose `@offset` is past its end (empty); two persons with the same name (ordered by `_id`); a
person deleted between two pages (the next page starts one later); a query reading through `mother.country` (allowed,
never from the index).

### Rationale

- **DS-25.2** `FROM`, `WHERE`, `ORDER BY`, `LIMIT` and `OFFSET` are what people and AI agents already know.
- **DS-25.1, DS-25.3** A list is read item by item through its entries, which suits a set that people put together
  by hand. What grows by itself, such as every invoice, belongs to a definition, where the index finds it. The two
  are not read the same way, so each kind keeps its own limits, errors and what a core must build, and the query
  says which one it is.
- **DS-25.6** Comparing a number with a text by guessing would give results that differ by language and by core.
- **DS-25.11** Almost every app shows the newest first. Indexing it everywhere costs one entry for each neuron.
- **DS-25.12** A query that works with a hundred persons and stalls with a million is a bug found too late. An
  error that names the path tells an author, or an agent, what to index.
- **DS-25.19** A composed definition is a view in the sense of CouchDB, whose map emits keys from related
  documents. Here it is declared, not written as code (DS-13.1), so every core gives the same rows.
- **DS-25.22** An ordinary index cannot read through a relation (DS-20.29): a change to a course would have to
  find every neuron that read it. A composed definition names in advance which relations to follow, so a core
  knows which rows a write concerns.
- **DS-25.24** Renaming one course can concern 50,000 rows. Holding the write until they are emitted again would
  make a small edit slow.
- **DS-25.18** Whether `Ana` is a person who already exists is a decision. A function makes it visibly, and can
  ask first.

### Deferred

- Grouping, and totals for each group. On demand (DS-10.7).
- Conditions on a part, such as only the active enrollments. Until then, a query's `@where`.
- A part reached backwards, such as the students of a course that holds no relation to them. Until then, the
  first part is the one that holds the relation.

## §26 Definers

A definer makes a definition from a few parameters: a grid with four cells, from the cells. A neuron MAY keep the
definer, and follow it when it changes, or copy what it gives once and own it. UI is the first use, and nothing
here is about UI alone.

### Definers

- **DS-26.1** `core:define` is an inline definition (DS-8.13). A **definer** is a definition that implements it. Its
  `@fields` are its parameters (DS-8.14), declared and parsed as any field (§14, §19), with their defaults. The
  ids of core definers start with `core:define-`, and no other core definition's id does. After it comes what the
  definer defines, without `core:`, and then its own name: `core:define-ui-grid-stack` defines `core:ui-grid`.
- **DS-26.2** A definer holds `@to`, whose keys are the inline definitions that it **defines**, such as
  `core:ui-grid`. The value of each is its **output template**: a value of that definition, written as it would be
  written by hand, and for a UI definition an entry (DS-23.5). In it, `${@params.<name>}` reads a parameter of the
  definer. A core definer MAY give its output from code instead (DS-6.1).
- **DS-26.3** A **definer value** is an object with `@extends`, the id of a definer, and the parameters it sets,
  as a query or a step is written. It MAY stand wherever a value of an inline definition T is written: an entry or
  a child of a UI, a field declaration, a step, a query or a conversion. The definer MUST define T, or one
  definition that implements T. With none, or with several and not T, it is an error (DS-13.9).
- **DS-26.4** A definer value means its **output**: its output template, where a string that is exactly one
  `${@params.<name>}` gives the value of that parameter, whatever its JSON form, and a longer one holds its text. A
  parameter set to exactly one `${path}` is not parsed into its declaration: the path is kept in the output, and read
  where the output stands, as a router passes its local values (DS-23.32).
  Every other part is kept as written, and read where the output stands, as if an author had written it there.
  A parameter that is not set reads as its default.
- **DS-26.5** The output MUST be valid where it stands. One that is not is an integrity error (DS-19.14), shown as
  any error there, such as DS-23.12 for a UI. An output MAY hold definer values, at most 8 inside one another, and a
  definer that reaches itself is an error (DS-13.7). Evaluating one counts in the step budget of what holds it
  (DS-13.8).

### Keeping or copying

- **DS-26.6** A neuron that holds a definer value **keeps** it: its output is evaluated each time it is read, and
  never stored. A definer that changes, a core one in a new library version included, changes what every neuron
  that keeps it shows.
- **DS-26.7** On a local write that sets a definer value, when the neuron is created or later, an author MAY
  **copy** it instead: a core evaluates it and stores in its place its output, with `@extends` set to the definition that it defines. The neuron then holds the definition itself, which authors
  edit as any other, and which no later change of the definer touches. Copying is a choice of the author, offered
  by the core UI (`core-ui.md` UI-4.9), and never made by a core by itself. An author who later sets another
  definer value in the same place, such as another `core:define-*` for the grid, has it evaluated again, and its
  output replaces the stored definition, with the edits made to it. A definer that reads the space (DS-26.11) is
  never copied: its output holds for one space only.
- **DS-26.8** In `@fields` and `@from`, a definer value is always copied: a local write that sets one there
  stores its output (DS-26.7), and a neuron that holds one there is invalid. A field declaration and a parser
  say what stored values mean, so nothing changes them but a write to the neuron that holds them, which
  DS-14.17 checks.

### Custom definers

- **DS-26.9** A **custom definer** is a `def:` that extends a definer. When it extends `core:define` directly, it
  declares its parameters in `@fields` and MUST hold `@to`. When it extends another definer, its `@fields` holds
  overrides (DS-14.13), its own defaults, and new parameters only when it holds a `@to` of its own, whose keys
  replace those it inherits (DS-9.6). It holds no code (DS-13.1), and no `@from`, `@functions` or `@indexed_by`,
  and is not `@unique`.

### The core's definers

- **DS-26.10** `core:define-ui-grid-two-by-two` defines `core:ui-grid`. Its parameters are the attributes of
  `core:ui-grid` (DS-23.36) other than `@x_slots` and `@y_slots`, with their defaults, and `@cells`, an object of 1
  to 4 grids (DS-23.35). Its output is a grid with `@x_slots` 2 and `@y_slots` 2 that holds the cells in
  `@children`, each with `@x_size` 1, `@y_size` 1 and `@order` 0 to 3 in the order of DS-23.8, and the attributes it
  was given.

- **DS-26.11** `core:define-ui-responsive` defines `core:ui`, and stands as the entry of any UI key, or as a
  named child (DS-23.7), its output being an entry of that key or that child. Its one parameter is a
  `core:area-threshold-dictionary` (DS-23.42), keyed by its type (DS-14.8), and it reads the **space** where it
  stands (DS-23.40), which no author sets. Its output is the entry of the best fit (DS-23.41), from code. When no
  threshold of the dictionary fits, it has no output, and the element is left out, and reported as
  `does_not_fit`. A custom definer that extends it MAY give its dictionary a default (DS-26.9). In
  `@children` and `@fixed_children` it is no grid (DS-23.35).
- **DS-26.12** `core:define-ui-grid-stack` defines `core:ui-grid`: its children one after another along an axis.
  Its parameters are `@items`, an array of up to 64 grids or elements; `@direction`, `x` or `y`, `x` by default;
  `@gap`, as DS-23.36; `@align`, `start` or `end`, `start` by default; and `@item_width`, a nullable `core:size` of at
  most 64. Its output is a grid that grows along that axis and has one slot across it (DS-23.43), whose `@children`
  are the items in their order, each taking the length of what it holds, an item that is no grid as the content of a
  grid of its own (DS-23.34), and with `end` the direction inverted along the axis (DS-23.45). Across, with
  `@item_width`, each item is that wide, and the grid folds behind a chevron (`@fold` and `@fold_toggle`, DS-23.70):
  a row of buttons shows them all one under another in the narrowest space, mobile first, once a person opens them.
- **DS-26.17** `core:define-ui-router` defines `core:ui`: the element that shows a neuron as a UI, or what a query
  gives. It implements `core:define-reading` (DS-26.18). Its parameters are `core:data-neuron-id`, nullable;
  `core:ui-id`, `core:ui` by default; and `@query`, a nullable `core:source`. Given a query, its output is what
  `core:define-ui-query` makes of it (DS-26.23). Else it is a `core:ui-router` that shows that neuron, asked for that
  UI, filling where it stands; with none, it shows the app neuron as `core:ui-start`, the start page; a neuron that
  is not there shows nothing, and keeps its space. A router's panel shows what it shows through it (DS-23.32).

  ```json
  { "@extends": "core:ui-router", "@of": "data:…note", "@ui": "core:ui" }
  { "@extends": "core:ui-router", "@of": "data:…app", "@ui": "core:ui-start" }
  ```
  A router showing a note, and one with nothing open.
- **DS-26.18** A definer that implements `core:define-reading` reads where it stands. Each of its parameters set to
  exactly one `${path}` is read from the thing whose `@to` holds it, a neuron as its id, before its output is made, so
  its output depends on what it read. A part that shows it is asked for again when what it read changes (DS-29.5).
  `core:define-ui-panes` is one: its parameter `core:pane-id[]` gives the panes of the app, and its output is the
  layout of DS-23.31. `core:define-ui-tabbed` is another: its parameters `core:workspace-id` and `core:tab-id[]` give
  the workspace a pane shows and its tabs, and its output is the pane of DS-29.16.
- **DS-26.19** `core:define-ui-widget` defines `core:ui`: a widget as a UI. It is the `core:ui` of `core:widget`
  (DS-28.1), so each widget has one, and its output is laid out for the space it stands in (DS-26.11):
  - **Its parameters.** `@actions`, a `core:element-list`, `[]` by default; `@content`, a nullable `core:element`,
    `core:define-ui-widget-form` (DS-26.21) when it has none; `@aside`, a nullable `core:element`; and
    `@scroll_y`, a `core:boolean`, `true` by default, since a list grows and a note may be long; and `@add_field`, a
    `core:boolean`, `true` by default, whether it offers Add field below its content and the field editor over it
    (DS-28.7); `@add_field_hidden`, a `core:boolean`, `false` by default, whether Add field is hidden for now;
    `@consolidate`, a `core:boolean`, `false` by default, whether it offers Consolidate (DS-28.15); `@deletable`, a
    `core:boolean`, `true` by default, whether it offers Delete (DS-28.19); and
    `@title`, a nullable `core:element`,
    the title input of its name in place of the plain one, such as one `@open` to write in. A content of its own
    has the fields a person added below it, as a form of those only, each taking only the height it needs, one after
    another: those the dataset's definitions it is declare, which consolidating made of fields added (DS-24.34), and
    those it declares of its own (DS-28.7). A content that is itself a form shows them already.
  - **On top.** Its `@icon` as a `core:ui-icon` (DS-23.58), read as "Change icon", whose click opens its icon
    selector (DS-28.10), then its name as a `core:ui-title-input` (DS-23.57), or `@title`, of `@font_size` 1.75, larger
    than any field so it stands apart from them,
    with the theme's standard padding on both axes (DS-23.54), and its actions, its options, a `core:ui-flex` (DS-23.72)
    of `@item_max_width` 10 aligned at its `end`, each its own width, its text cut past 10 rem: first a
    `core:ui-favorite` of it (DS-23.76), then `@actions`, then Consolidate when it offers it (DS-28.15), then Delete
    when it offers it (DS-28.19). The line is
    3.5 rem at least and folds (DS-23.70): the title, 10 rem at least, its name cut past what it gets, and the options
    at its end while the title and the options, 2.5 rem for one that is an icon alone and for any other 0.55 rem a
    character and 1.5 more, rounded up, 10 at most, with
    their gaps, fit; else the options on a line of their own under the
    title, where the flex wraps them on as many lines as they take. So the narrowest space shows every option, mobile
    first.
  - **Below.** The content, with the standard padding across only, so what it shows reaches its top and bottom edges
    as it scrolls, filling the rest and scrolling down unless `@scroll_y` is `false`. From `md` the aside stands beside it, a third of the width; below `md` it comes under it.

  Each kind of widget sets what it changes of it, or gives a definer of its own that extends it, to show itself
  otherwise in the spaces it stands in.
- **DS-26.20** Definer values along a chain combine. Under one key of `@to`, a definer value and the farther ones of
  its chain that are values of the same definer, or of one its definer extends, are one value: the nearer give the
  parameters they set, and the farther the rest. So a definition sets only what it changes of the UI its chain gives:
  ```json
  { "_id": "core:widget", "@to": { "core:ui": { "@extends": "core:define-ui-widget" } } }
  { "_id": "core:widget-folder", "@extends": "core:widget-preset",
    "@to": { "core:ui": { "@extends": "core:define-ui-widget", "@actions": ["…+ New…"], "@content": "…" } } }
  ```

- **DS-26.21** `core:define-ui-widget-form` defines `core:ui`: the form of a widget, the content `core:define-ui-widget`
  gives by default (DS-26.19). It implements `core:define-reading` (DS-26.18). Its parameters are `core:def-id`, the
  widget's definition (what it stands on when not given); `own_fields`, the `@fields` the widget declares of its own
  (DS-24.30), read where it stands when not given; `added_only`, a `core:boolean`, `false` by default, to show only
  the fields a person added: those that definitions of the dataset declare, not the library's, and its own; and
  `inputs`, a `core:cell-dictionary` of the cells to show some fields in instead, 1 to 4.
  - **Which fields.** Each field the widget's author declared, in the order declared, then those it declares of its
    own, 1 rem apart. Core-reserved and local fields are not shown (DS-20.3, §29).
  - **Each field under its label.** Each field's cell holds its label above the element that fits it, small, bold
    and in the theme's `@neutral`, a step less visible than the value: the field's `@label`, else its name in words, `due_date` reading "Due date",
    and for one keyed by its type, that type as DS-28.7 reads it, `Text` or `Relation to Note`. Its `@tooltip` (DS-23.56) is
    its type, as DS-28.7 reads it, and where it is defined: `Text - defined on Person`, and for one the widget
    declares of its own `defined on this widget`. A checkbox has its label beside it,
    as its `@placeholder`, instead. The element's paths start at the widget.

    Each input of the table is `@bare`, its `@placeholder` `No value yet` (DS-23.61).

    | field | element |
    | --- | --- |
    | `core:boolean` | `core:ui-checkbox` |
    | `core:number` | `core:ui-number-input` |
    | `core:date` | `core:ui-date-input` |
    | `core:year-date` | `core:ui-year-date-input` |
    | `core:location` | `core:ui-location`, its `@href` its `core:url` (DS-21.28) |
    | a string with `@options` | `core:ui-choice` |
    | `core:neuron-string` | `core:ui-neuron-text` (DS-23.65) |
    | `core:string`, `@multiline` | `core:ui-text-area` (DS-23.60) |
    | any other `core:string` | `core:ui-text-input` |
    | `core:data-neuron-id` | `core:ui-neuron-picker` of any neuron, `@compact` (DS-23.62) |
    | a relation to a `core:list` | a `core:ui-grid-list`, `@dense`, of its items, each a row of its icon and name that opens it; below them a `core:ui-neuron-picker` with `@adds` and `@compact` of what the list holds (DS-23.62), a small Add button |
    | a relation to any other neuron, a widget too | a `core:ui-neuron-picker` of its definition, `@compact`: its target and a small Change button |
    | any other inline value | its text, not edited |

  - **Its own way.** A widget gives a field the cell to show it in instead through `inputs`, so it says how its
    nested widgets show: a checklist's tasks are each a task's own row (DS-28.4). A cell that is `@hidden` shows no
    field. A core UI draws these inputs as boxes that show where they are (DS-23.61).
- **DS-26.22** `core:define-ui-view` defines `core:ui`: any neuron laid out as a widget is, its parts read, never
  edited. Its parameters are `@icon` and `@title`, nullable texts; `@actions`, a `core:element-list`, `[]`; `@content`
  and `@aside`, nullable elements; and `@scroll_y`, a `core:boolean`, `true`. On top, its icon and its title, a
  `core:ui-title`, and its options at the end of that line, as DS-26.19 lays out a widget's; below, its content, and
  from `md` its aside beside it. `core:define-ui-widget` lays a widget out the same way, its name a
  `core:ui-title-input` and its icon opening the icon selector (DS-28.10), with Add field below its content (DS-28.7).
  A definer that extends it gives a kind of neuron its own view with the defaults of its parameters, such as:
  ```json
  { "_id": "core:define-ui-user", "@extends": "core:define-ui-view",
    "@fields": { "@icon": { "@default": "${core:icon()}" }, "@title": { "@default": "${username}" },
      "@content": { "@default": "…its roles, and the nodes it owns…" } } }
  ```

- **DS-26.23** `core:define-ui-query` defines `core:ui`: what a table query gives, as a view, with no neuron to hold
  it. It implements `core:define-reading`; its parameter is `@query`, a nullable `core:source`. It is laid out as
  DS-26.22 lays out a view: the icon of the definition the query reads, or `list`, and its title, a
  `core:ui-query-title` (DS-23.79); below, a `core:ui-grid-list` of the query, each row its icon and its name, a click
  on which opens it (DS-23.24). With no query, an empty grid. For a query of a kind of widget, its options are `New`
  and the kind's name, which runs the workspace's `new_of_kind`, given `kind`: a widget of it, of no folder, shaped,
  opened there; and, for a kind that is `@consolidable`, Create subpreset (DS-28.18).

  ```json
  { "@extends": "core:define-ui-query", "@query": { "@extends": "core:query-of-kind", "@from": "core:widget-note" } }
  ```
### Examples

```json
{ "_id": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d70", "@extends": "core:define", "@name": "titled grid",
  "@fields": { "heading": "core:string", "spacing": { "@extends": "core:size", "@default": 1 } },
  "@to": { "core:ui-grid": { "@gap": "${@params.spacing}", "@y_slots": 0,
    "@children": {
      "heading": { "core:ui-text": { "@text": "${@params.heading}" } },
      "body": { "@order": 1, "core:ui-text": { "@text": "${description}" } } } } } }
```
A custom definer. `${@params.heading}` reads its parameter, and `${description}` is kept for where its output
stands.

```json
{ "_id": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d71", "@extends": "core:neuron", "@name": "notice",
  "@fields": { "description": "core:string" },
  "@to": { "core:ui": { "@extends": "def:…70", "heading": "Notice", "spacing": 2 } } }
```
```json
{ "_id": "data:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d72", "@extends": "def:…71", "description": "Closed on Monday" }
```
A notice keeps the definer: it is shown as a grid with a gap of 2, the heading `Notice`, and `Closed on Monday`.

```json
{ "_id": "data:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d73", "@extends": "core:neuron",
  "@to": { "core:ui": { "@extends": "core:define-ui-grid-two-by-two", "@gap": 0.5,
    "@cells": { "time": { "core:ui-text": { "@text": "${ends_at}" } },
                "title": { "core:ui-text": { "@text": "${title}" } } } } } }
```
A widget written with the core's definer: its time and its title on the first line, and the second empty. Copied
when it was created (DS-26.7), it is stored as:
```json
{ "_id": "data:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d73", "@extends": "core:neuron",
  "@to": { "core:ui": { "@extends": "core:ui-grid", "@x_slots": 2, "@y_slots": 2, "@gap": 0.5,
    "@children": {
      "time": { "@x_size": 1, "@y_size": 1, "core:ui-text": { "@text": "${ends_at}" } },
      "title": { "@order": 1, "@x_size": 1, "@y_size": 1, "core:ui-text": { "@text": "${title}" } } } } } }
```

| case | result |
| --- | --- |
| `{ "@extends": "def:…70" }` with no `heading` | `heading` is required: the definer value is refused when written (DS-14.15) |
| `"spacing": 9` | accepted as a `core:size`, but `@gap` takes 0 to 4: the output is invalid where it stands, an integrity error (DS-26.5) |
| `def:…70` shows its heading as a `core:ui-flag` instead | every notice that keeps it follows; a neuron that copied it does not |
| a definer value in a `core:ui-grid-row` entry, from a definer that defines only `core:ui-grid` | an error: a grid does not implement `core:ui-grid-row` (DS-23.5) |
| the widget `data:…73` above, later set to `{ "@extends": "def:…70", "heading": "Launch" }` and copied | the new output replaces its grid; the edits made to the old one are gone |
| `{ "@extends": "def:…74" }`, whose `@to` holds `{ "@extends": "def:…74" }` | an error: a definer that reaches itself (DS-26.5) |
| `"@fields": { "price": { "@extends": "def:…76" } }` in a definition, where `def:…76` defines `core:number` | stored as its output, `{ "@extends": "core:number", … }`; a later change of `def:…76` does not touch it (DS-26.8) |
| a definer value received in `@fields` from another copy | the neuron is invalid (DS-26.8) |

### Rationale

- **DS-26.2** `${@params.…}` keeps what the definer reads apart from what its output reads where it stands, so
  `${description}` needs no escaping.
- **DS-26.3** A layout written once is used in one line, by people and by AI agents alike.
- **DS-26.23** A list of everything of a kind is asked for often and kept by no one: a stored widget for each would
  be written, synced and cleaned up for nothing. Shown from a query the device holds, it costs nothing until it is
  looked at, and any query can be shown the same way.
- **DS-26.8** A kept definer in a field declaration would change the type of stored values on a library update,
  or on an edit to the definer, past the checks of DS-14.17.
- **DS-26.6, DS-26.7** Keeping a definer follows its improvements. Copying one makes the result the neuron's own
  data, edited freely and the same on every library version (DS-1.13).

### Deferred

- Conditions and repetition in an output template, such as one child for each item of a parameter, maybe as
  `core:to-choice` reading `@params`. Until then, core definers with code.
- Inputs of definers other than the space (DS-26.11), and calls with arguments in templates beyond it. Not yet
  specified.
- More core definers. On demand (DS-10.7).

## §27 Identity and authorship

Who writes a dataset. A dataset whose cluster has users (`cluster.md`) knows who made each write, and lets a definition
say which of them may write its neurons. Logging in, passwords and tokens are `capabilities.md` (`acl@1`) and
`cli.md`.

### Users and authors

- **DS-27.1** A **user** is an author (DS-1.6) known to a dataset: a data neuron of `core:user`, with a `username`
  (`core:member-name`, unique in the dataset) and `roles`, a list of role names (`core:member-name`). An AI agent acts as
  a user. `admin` is the one role the core knows (`cluster.md`).
- **DS-27.2** **`system`** is the author of what the cluster writes about itself (DS-27.6). It is no neuron, and only a
  trusted node (`cluster.md` CL-1.6) writes as it.
- **DS-27.3** A core acts for one author at a time: the user logged in on it, or the user who owns the node, or
  `system` on a trusted node writing what the cluster asks. A dataset with no `core:user` neuron has no users: its writes
  have no author.

### Authorship

- **DS-27.4** Every write gives `@updated_by` the author who makes it: a user's id, `system`, or `null` when there is
  none (DS-27.3). The write that creates a neuron also gives `@created_by` the same value, which never changes. Only
  the core sets them (DS-20.3). A neuron written before its dataset had users keeps `null`.

### Who may write

- **DS-27.5** A definition MAY hold `@written_by_roles`, an inline list of role names (`core:member-name`, at most 64).
  A neuron whose nearest definition in its chain that holds it names some roles MAY be written only by a user with one
  of them, or by `system`. A definition whose list is empty is written by `system` alone. Without it, every author
  writes. Deleting, restoring and purging are writes.
- **DS-27.6** `core:cluster`, `core:node`, `core:capability`, `core:user` and `core:secret` hold `@written_by_roles`
  `[]`: only `system` writes their neurons (`cluster.md` CL-1.8).
- **DS-27.7** A core MUST refuse a local write that its author may not make (DS-27.5), with `not_permitted`, offline as
  well (DS-3.8). The publisher refuses it on arrival (`cluster.md` CL-6.8).
- **DS-27.8** A definition MAY hold `@log_updates` (`core:boolean`, `false`). When it is `true`, each update of a
  neuron that implements it also adds a log entry (DS-22.18) with `@event_type` `updated` and `@triggered_by` the
  author of the update, in the same group (`cluster.md` CL-8.1).
- **DS-27.9** `@triggered_by`, a field of `core:neuron-log` (`core:user`, nullable), is the user whose write or run
  added the entry; `null` for `system` or no author.

### Views

- **DS-27.10** `core:user`, `core:node`, `core:capability` and `core:cluster` each show as a view of their own
  (DS-26.22), one neuron with no widget of it, read, never edited, as only `system` writes them (DS-27.6). A
  user, a node and a capability are named by their `core:string`, their username, name and id; `core:cluster`, which
  has none, has the `@name` `Cluster`, which names it wherever it is listed, as among the favorites (DS-23.57). Each
  has an `@icon` field, a `core:icon`
  (DS-23.58), whose default the definition gives: `person` for a user, `laptop` for
  a node, `star` for a capability and `cluster` for the cluster. The main node gives a node the icon of what its device
  is, by the OS it says it runs: `phone` for Android and iOS, and `laptop` for any other (`cli.md` CLI-5.5). Their views, each its icon and its name on top:
  - `core:define-ui-user`: its roles, and the `core:node` neurons it owns, each a row of its icon and its name;
  - `core:define-ui-node`: its runtime, its owner, whether it is trusted and its node id, and its capabilities;
  - `core:define-ui-capability`: whether it is enabled, and the roles that may use it;
  - `core:define-ui-cluster`: the cluster (DS-28.13).
  Each value is a `core:ui-readonly` (DS-23.68), its label above it.
- **DS-27.11** `core:user` has `@you`, a local, device-wide `core:boolean` (DS-29.1, DS-29.14), `false`: whether the user is the one who owns
  this device's node (`cluster.md` CL-1.8). The core keeps it, as soon as it knows who that is and whenever that changes:
  `true` on that user's neuron, and no longer on the one before. Nothing else writes it, and no other device sees it.

### Examples

```json
{ "_id": "def:…invoice", "@extends": "core:neuron", "@name": "invoice", "@written_by_roles": ["accounting"],
  "@log_updates": true, "@fields": { "total": "core:decimal" } }
```
Only users with the role `accounting`, and `system`, write invoices; each update adds a log entry.

```json
{ "_id": "data:…inv1", "@extends": "def:…invoice", "total": "120.00",
  "@created_by": "data:…ana", "@updated_by": "data:…luis" }
```
Ana created it; Luis made the last update. Luis has the role `accounting`.

```json
{ "_id": "data:…inv1", "@extends": "def:…invoice", "total": "0.00", "@updated_by": "data:…pau" }
```
Refused: Pau has no role `accounting` (DS-27.5). His core refuses it, and so does the publisher if a core sent it
anyway.

```json
{ "_id": "data:…ana", "@extends": "core:user", "username": "ana", "roles": ["admin"],
  "@created_by": "system", "@updated_by": "system" }
```
A user, written by `system`. Her password is not here (`capabilities.md`).

### Rationale

- **DS-27.2** The cluster's own records must change only as the cluster decides, never because one user wrote them.
- **DS-27.4** A write that says who made it can be checked where it is published, and shown to people.
- **DS-27.5** Roles on definitions say who writes a kind of thing in one place; widgets stay free to read and
  write everything else (DS-1.5).
- **DS-27.7** A core that refuses locally keeps an honest device from making a write that would be refused later; the
  publisher's check is what holds against a device that is not honest.
- **DS-27.11** Who "you" are differs on each device of a dataset, so it cannot be written to a neuron, which would
  replicate it to all of them; a local value says it for this device alone, and a UI reads it as it reads any field.

### Deferred

- Who may read a neuron. Every author reads everything (DS-1.5).
- Signing revisions, so a trusted node cannot claim another author.
- Per-user state (§6).


## §28 Widgets

The small things a person keeps in a dataset from its first day: a note, a task, a checklist, and the list that
holds them. They are core definitions (DS-10.7), shaped by the definers of §26, and a dataset's own definitions MAY
extend them.

### Widgets and the widget list

- **DS-28.1** `core:widget` extends `core:neuron` and is named "Widget". Its `core:ui` is `core:define-ui-widget`
  (DS-26.19), which shows the form of its fields unless a widget sets its content. It declares `@name`,
  a nullable `core:string` of at most 299, what a person calls it, which it gives under `core:string` when it is not
  empty, and its id otherwise (DS-16.11); and `@icon`, a `core:icon` (DS-23.58), `widget` by default, which each core
  widget overrides (DS-14.13): `note`, `task`, `checklist` and, for a folder, `folder`. A
  **widget** is a data neuron that implements it: something a person uses in an app, grouping what belongs
  together. Only a widget holds `@name`: any other data neuron that holds it is invalid (DS-8.7). A `@name` that is the
  empty string is no name on purpose: wherever a widget is named, by its title (DS-23.57), a crumb (DS-29.10) or a tab
  (DS-29.15), it shows its icon alone, with no stand-in. A `null` one is no name yet: the widget reads "Unnamed",
  whatever its kind, in its title, its crumbs, its tabs and wherever it is listed, its icon saying what it is. A widget is a leaf: no core widget is a list, and one that holds other neurons does so through a
  relation to a list (DS-28.4).
- **DS-28.2** What holds a widget says how it shows there: a widget list draws each of its widgets with its own
  item entry (DS-23.20, DS-28.5), whatever entries the widget has.
- **DS-28.3** The core's widgets:

  | widget | fields | its row |
  | --- | --- | --- |
  | `core:widget-note` | `text`: `core:markdown` (DS-30.10); `@indexed_by` `["text"]`, so the notes that name a neuron are found (DS-20.27) | the text, to edit, as a `core:ui-markdown` (DS-23.78); opened, its form, its text as tall as what is written, so the fields after it stand right below, the placeholder "Write something…", the widget scrolling down as it grows (DS-26.19) |
  | `core:widget-task` | `title`: `core:string`, at most 299; `done`: `core:boolean`, `false` | a checkbox for `done`, and the title to edit, its placeholder "Title"; opened, its form (DS-26.21) |
  | `core:widget-checklist` | `title`: `core:string`, at most 299; `tasks`: a relation to a `core:list` whose items extend `core:widget-task`, nullable | opened, `+ Task` (DS-28.4) and its form, its tasks each as a task's own row (DS-26.21) |
  | `core:widget-markdown` | `core:list`: a relation to a `core:list` of `core:markdown-section`, nullable (DS-30.13) | opened, its text in a `core:ui-markdown`, no + Field |

  Their texts are nullable, and `done` is `false` by default: a widget is created empty, as `+ New` makes it
  (DS-28.5), and its person writes it. Each definition has a `@name`, by which the selector of a widget list finds it
  (DS-28.5).
- **DS-28.4** `core:widget-checklist` declares the function `add_task`: when `tasks` is `null`, it creates the list
  and sets it; then it adds a new `core:widget-task` to it (DS-24.12). Its `core:ui` has the action `+ Task`, a text button (DS-23.71), which runs
  it, and its form shows `tasks` as a `core:ui-table` of the tasks' own rows, a column for `done` and one for `title`
  (DS-23.21, DS-26.21).
- **DS-28.5** `core:widget-folder`, named `Folder`, its `@icon` `folder`, is a ready-made widget (DS-28.9) that holds
  widgets: it declares `core:list`, keyed by its type, a nullable relation to the list neuron that holds them, whose
  items extend `core:widget`, any widget. Its function `add_widget` makes that list the first time, so that a folder
  added to another takes widgets at once; adds to it a new `core:widget-preset` whose `@shaped` is `false`; opens it in
  the workspace the person added it from, with `@navigate` (DS-29.7); and gives it. Its `core:ui` is
  `core:define-ui-widget` (DS-26.19, DS-26.20). Its one action is `+ New`, an icon button (DS-23.66) of `+` and the
  `widget` icon, read as "New widget", which calls `add_widget`: the widget exists at once, and the person names it
  and shapes it where it is open (DS-28.9). Its content is a grid of two cells, one under the other: `items`, a
  `core:ui-grid-list` of its list, whose item entry is a `core:ui-grid-row` that opens the widget on a click and shows
  its `@icon`, and its `@name` as a `@disabled` `core:ui-title-input` (DS-23.57) of text size and weight, "Unnamed"
  while it has none; and `new`, `+ New` again below them, a `core:ui-text-button` that calls `add_widget`. A widget is
  not renamed there: a person renames it where it is open, in its title.

- **DS-28.7** A widget has **Add field**, a `core:ui-text-button` its `core:define-ui-widget` gives below its
  content (DS-26.19), so a person adds fields to it as they go. A list sets `@add_field` to `false`, so what it holds is
  not confused with fields of its own: the folder and the checklist offer none. A widget offers no button to add a
  widget inside it; one that holds others does so through a list (DS-28.1). What Add field uses and does:
  - **Its local fields** (§29), declared by `core:widget`, the field being added: `@field_form_hidden`, `true` by
    default; `@new_field_name`, a nullable `core:string` of at most 100; `@new_field_kind`, a `core:field-kind`,
    `text`; `@new_field_target`, a nullable `core:def-id`; `@new_field_required`, a `core:boolean`, `false`;
    `@new_field_value`, a nullable `core:primitive`; and `@new_field_invalid`, a `core:boolean`, `false`.
  - **The field editor.** Add field sets `@field_form_hidden` to `false`, which shows a `core:ui-modal` (DS-23.63),
    a fixed child of the widget over its workspace, titled "New field": its title is a `core:ui-title-input` of
    `@new_field_name`, "Field name" while empty, open to write in, and `@invalid` while `@new_field_invalid`; Enter in
    it adds the field. Below, one under another: its kind, a `core:ui-choice` of buttons (DS-23.61) of each kind of
    DS-24.30, read as Text, Long text, Number, Yes / no, Date, Day and month, Location, Relation to and List; for a kind that
    `core:field-takes-target`, "Of" and a choice of buttons of the ready-made kinds of `core:widget-preset` (DS-28.9),
    and "Anything" last, which chooses none: any ready-made widget; for a kind that `core:field-takes-value`, a box to check, "Required";
    while it is required, "Value" and a `core:ui-value-input` (DS-23.73) of `@new_field_value`, of that kind and of
    what it names, `@invalid` while `@new_field_invalid`; and Cancel and Add, at the end.
  - **`add_field`**, a function of `core:widget`: while a required value but a yes or no is missing, it sets
    `@new_field_invalid` and adds nothing; else it runs `@add_field` with the name, the kind, what it names,
    whether it is required and its value, then `close_field_form`. With no name, the field is keyed by its type
    (DS-24.30). The new field shows in the form.
  - **`close_field_form`**, which Cancel, the close button and Escape run, hides the editor and forgets the field
    being added, its local fields back to their defaults.

  ```json
  { "_id": "local:…", "@new_field_name": "Shelf", "@new_field_kind": "relation", "@new_field_target": "core:widget-folder",
    "@new_field_required": true, "@new_field_value": "data:01b7…" }
  ```
- **DS-28.8** `core:widget-favorites` extends `core:widget`, never a kind a person makes, so it is no ready-made
  widget: the neurons a person keeps at hand, any of them, named `Favorites`, its `@icon` `star`.
  It declares `core:list`, nullable, as a folder does (DS-28.5). Its list is stored, so every copy holds the same
  favorites, each a reference to a neuron of the dataset (DS-22.3). The app's sidebar shows them (DS-23.31). The app
  keeps it, so its view offers no Delete (DS-28.19).
- **DS-28.9** `core:widget-preset` extends `core:widget`, named `Empty widget`: a **ready-made** widget. It is the
  empty one, and each kind a person makes from it extends it: `core:widget-note` and `core:widget-folder`, and the
  dataset's own. It declares `@shaped`, a `core:boolean`, `true` by default; only a new widget a folder adds is
  `false`, **not shaped yet**. Its `core:ui` is `core:define-ui-widget`:
  - **Its title** is its name, open to write in (`@open`) while it is not shaped, `${@shaped.core:not()}`, "Unnamed"
    with the `widget` icon while it has none; its `@enter` sets `@shaped` to `true`, so it stays the empty widget.
  - **No Add field** while it is not shaped (`@add_field_hidden`, DS-28.7): it may yet become a kind of its own.
    Shaped, the empty widget offers it, to be built field by field.
  - **Its content**, hidden once it is shaped, is the text "What is?" and a `core:ui-flex` (DS-23.72): `Skip`, a button
    that sets `@shaped` to `true`, and then a `core:ui-grid-list` of the definitions whose chain holds
    `core:widget-preset` but it, by `@name`, the dataset's own too (DS-25.27, DS-25.28), each a `core:ui-button` of its
    icon and name that sets its `@extends` to that definition and `@shaped` to `true`.
  Its id stays, so it stays where it is open and in the folder that holds it, now of that kind, and a core UI then puts
  its first field in focus, a note's text. Every other kind of widget becomes ready-made one at a time, as it is given
  a `core:ui` of its own.

  ```json
  { "_id": "data:01a3…", "@extends": "core:widget-preset", "@shaped": false }
  { "@extends": "@set()", "@values": { "@extends": "core:widget-note", "@shaped": true } }
  { "_id": "data:01a3…", "@extends": "core:widget-note", "@shaped": true, "@name": "Groceries" }
  ```
- **DS-28.10** Every widget chooses its own icon. `core:widget` declares `@icon_selector_hidden`, a local
  `core:boolean` (§29), `true` by default, and the function `set_icon`, given `icon`, a `core:icon`, which sets its
  `@icon` to it and `@icon_selector_hidden` to `true`. Its `core:define-ui-widget` (DS-26.19) gives every widget a
  fixed child over all of it (DS-23.47), hidden by `@icon_selector_hidden`, holding a `core:ui-icon-selector`
  (DS-23.67) titled "Icon", whose `@selected` is `set_icon()` and whose `@close` sets `@icon_selector_hidden` to
  `true`; a click on its icon sets it to `false`, within its workspace (DS-29.14).

  ```json
  { "@extends": "set_icon()", "icon": "cat" }
  ```
- **DS-28.11** `core:widget-readonly`, named `Read-only value`, shows one value to read, its name what it is: its
  fields `of`, a nullable relation, `field`, a nullable `core:string`, and `count_of`, a nullable `core:def-id`, are those
  of its `core:ui-readonly` (DS-23.68). Its `core:ui` is `core:define-ui-widget` with no Add field.
- **DS-28.12** `core:widget-graph`, named `Graph`, its `@icon` `cluster`: its fields `center`, a nullable relation,
  `nodes_of`, a nullable `core:def-id`, and `presence`, a `core:boolean`, `false`, are those of its `core:ui-graph`
  (DS-23.69), which fills its content.
- **DS-28.13** The cluster of the dataset shows as its `core:cluster` neuron's own view (DS-27.10), with no widget of
  it: `core:define-ui-cluster`, its title `Cluster` and its icon `cluster`. Its options are five `core:ui-invite`s:
  `+ Device`, shown to any user who owns this node, and `+ User`, `+ Admin`, `+ Dataset` and `+ Node`, shown only where
  that user is an admin (`core-ui.md` UI-7.3). Its content, below `md`, is its graph, 16 rem
  tall, then its cards and then its users, one under another; from `md`, its cards, its graph, twice as wide, and its
  users side by side. Its graph is a `core:ui-graph` (DS-23.69) with the cluster at its center and the `core:node`
  neurons around it, with `@presence`. Its cards are `core:ui-readonly` values (DS-23.68): `Orchestrator`,
  `Main node` and `Max nodes per user` read the cluster's fields, and `Nodes` and `Users` count the neurons of
  `core:node` and `core:user`. Its users are a `core:ui-grid-list` of the `core:user` neurons by `username`, each a
  row of its icon, its username, `(You)` where it is this device's user (DS-27.11), small and muted, and its roles. It is no favorite: the cloud in the sidebar opens it
  (`core-ui.md` UI-7.1).

- **DS-28.14** A widget shows the kinds it is as small chips below its name (DS-26.19, DS-23.74): its chain but
  `core:neuron`, `core:widget` and `core:widget-preset`, which every one is, nearest first, under `core:kinds`; a note
  shows [Note], a person of the dataset's own [Person] [Note]. One of no kind but those shows none, and takes no room.
  In its form, each field's label says on hover the definition that declares it (DS-26.21).
- **DS-28.15** A ready-made widget (DS-28.9) is **consolidated** as a definition of its own: **Consolidate**, an option
  `core:define-ui-widget` gives it with `@consolidate`, hidden while Add field is (DS-28.7) and while it is not
  `@consolidable`, opens the consolidation editor over its workspace, a `core:ui-modal`. `core:widget-preset` declares
  `@consolidable`, a `core:boolean`, `true` by default; a kind may set it, and `core:widget-folder` sets it to `false`,
  what it holds being its own, so a folder offers no Consolidate (`@consolidate` `false`). A ready-made widget offers it
  with no fields of its own too: a kind of note with no field more is still a note, wherever notes are picked.
  - **Its local fields** (§29), declared by `core:widget-preset`: `@consolidation_open`, a nullable `core:boolean`,
    `${@draft}` by default (DS-29.9), so a draft opens with it open (DS-28.18); `@consolidation_name`, a nullable
    `core:string`; `@consolidation_icon`, a nullable `core:icon`, `${@icon}` by default;
    `@consolidation_off`, a `core:integer`, `0`; `@consolidation_removed` and `@consolidation_required`, inline lists of
    field keys, `[]`; and `@consolidation_invalid`, a `core:boolean`, `false`.
  - **The editor.** Its title is the name of the new definition, "Definition name" while empty, open to write in, and
    `@invalid` while `@consolidation_invalid`. Below: its icon, a choice of buttons of every emoji (DS-23.58), the
    widget's own at first, 10 rem tall and scrolling down (DS-23.46); its parents and fields, a `core:ui-consolidation` (DS-23.75); Add field, where the widget has
    the field editor (DS-28.7), which opens it over the consolidation editor, the field added the widget's own, so the
    new definition's; and Cancel and Consolidate.
  - **`open_consolidation`** opens it afresh, its icon the widget's; **`close_consolidation`**, which Cancel, the close
    button and Escape run, hides it, and deletes a draft (DS-28.18).
  - **`consolidate`**: with no name, it sets `@consolidation_invalid` and makes nothing; else it runs `@consolidate`
    (DS-24.34) with what the editor holds, a draft's showing the new definition's table where the draft stood
    (DS-26.23), then closes it. The new definition is a ready-made kind at once (DS-28.9).
- **DS-28.16** Every ready-made kind (DS-28.9) is a **preset**, listed in the sidebar (DS-23.31), and edited in the
  **preset editor**, a `core:ui-modal` over the workspace in focus, which the workspace's panel holds as a fixed child
  (DS-23.32). A preset of the library's, `core:…` (`core:library`), is shown as it is, never written.
  - **Its fields**, declared by `core:workspace`, which the device keeps with the rest of it (DS-29.12): `@preset`, a
    nullable `core:def-id`; `@preset_hidden`, `true` by default; and for its field editor `@preset_field_hidden`,
    `true`, `@preset_field_name`, a nullable `core:string`, `@preset_field_kind`, `text`, `@preset_field_target`, a
    nullable `core:def-id`, and `@preset_field_invalid`, `false`.
  - **The editor.** Its title is the preset's `@name`, open to edit; below, its fields by definition, a
    `core:ui-definition-fields` (DS-23.77); and Add field, hidden for a preset of the library's, which opens the
    field editor of DS-28.7 over it, with no Required nor value: it runs `@add_field` with `@definition` (DS-24.30).
  - **Its functions**, of the workspace: `open_preset`, given `preset`, opens it on that preset; `close_preset`, which
    the close button and Escape run, hides it; `open_preset_field` and `close_preset_field` open and close the field
    editor; `add_preset_field` adds the field, keyed by its type with no name (DS-24.30).
  - **A widget of it.** `core:widget-folder` declares `add_of`, given `preset`: it adds a new widget of that preset to
    its list, made the first time, shaped already, its result the widget.

  ```json
  8b0c…/local:…w1/@preset → "def:…person"
  { "_id": "def:…person", "@extends": "core:widget-note", "@name": "Person",
    "@fields": { "email": { "@extends": "core:string", "@max": 1000, "@label": "Email", "@nullable": true } } }
  { "_id": "data:…", "@extends": "def:…person", "@shaped": true }
  ```
- **DS-28.17** What **another app shares** becomes a note. The app neuron declares `share`, given `title`, a nullable
  `core:string`, and `text`, a nullable `core:markdown`: it makes a `core:widget-note` of no folder, shaped already,
  its `@name` the title and its `text` the text, each left unset when not given or empty, and opens it in the
  workspace in focus (`app.md` APP-12.6). Its kind's table lists it (DS-26.23).

  ```json
  { "@extends": "share()", "title": "Trip ideas", "text": "Lima in May\nhttps://example.com/lima" }
  { "_id": "data:…", "@extends": "core:widget-note", "@shaped": true, "@name": "Trip ideas", "text": "Lima in May\nhttps://example.com/lima" }
  ```
- **DS-28.18** A preset is also made **from scratch**, through a **draft**: a widget whose `@draft`, a `core:boolean`
  that `core:widget-preset` declares, `false` by default, is `true`, made to be consolidated (DS-28.15) and then
  gone. Its consolidation editor is open from the start, and closing it, by Cancel or once it consolidated, deletes
  it.
  - **Create preset**, a text button with the `plus` icon below the sidebar's presets (DS-23.31), runs the app's `create_preset`: a draft
    of `core:widget-preset`, opened in the workspace in focus, so the new preset extends the empty widget.
  - **Create subpreset**, an option of a kind's table (DS-26.23) for a kind that is `@consolidable`, runs the
    workspace's `create_subpreset`, given `kind`: a draft of that kind, opened there, so the new preset extends it.

  ```json
  { "_id": "data:…", "@extends": "core:widget-note", "@shaped": true, "@draft": true }   →  Consolidate as Recipe
  { "_id": "def:…recipe", "@extends": "core:widget-note", "@name": "Recipe" }   and the draft deleted
  ```
- **DS-28.19** A widget is **deleted** from its view: **Delete**, its last option, an icon button with the `trash`
  icon, labelled "Delete" (DS-26.19), unless its view sets `@deletable` to `false`, as the favorites' does (DS-28.8).
  `core:widget` declares `@delete_hidden`, a local `core:boolean`, `true`, and the functions:
  - `open_delete`, which Delete runs: `@delete_hidden` to `false`, opening its confirmation over its workspace, a
    `core:ui-modal` titled "Delete" (DS-23.63): its name, then "leaves its folders and the favorites. What it
    relates to, and what it holds, stay.", and Cancel and a `core:ui-danger-button` Delete;
  - `close_delete`, which Cancel and the close button run: `@delete_hidden` to `true`;
  - `delete_widget`, which Delete in it runs: `close_delete`, then `@delete()` on the widget, then `@navigate()` with
    `@back` (DS-29.7), optional, so the workspace goes back to where it was before it, or to the start page.

  It deletes the widget alone (DS-20.17): it leaves every folder and the favorites, as its entries go with it (DS-22.8),
  and its kind's table no longer lists it (DS-20.18, DS-26.23). What it relates to, what relates to it, and what it
  holds stay: a relation to it dangles (DS-12.10), and what a folder or a checklist held is of no folder, which its
  kind's table lists (DS-22.10). Another workspace that shows it shows the start page (DS-23.32).

  ```json
  { "@extends": "delete_widget()" }
  data:…milk  →  { "@deleted_at": "2026-12-14T10:00:00.000Z" },  its entry in Home deleted too,  local:…w1 back on Home
  ```

### The recommended template

- **DS-28.6** The recommended template (DS-1.13) of this library version writes:
  - the app neuron (DS-23.31);
  - **Home**, a `core:widget-folder` whose `@name` is `Home`, with no `@icon` of its own: it shows a folder's
    (DS-23.58). It is a place to start, a folder like any other: nothing refers to it but the favorites;
  - the empty `core:list` of widgets Home holds;
  - the app's favorites, a `core:widget-favorites` (DS-28.8), whose list holds Home, positioned as an entry added to
    a list is (DS-22.6), so a favorite added later comes after it.

  It writes no pane, tab or workspace, since each device makes its own (DS-29.16), and no theme.

### Examples

```json
{ "_id": "data:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4e01", "@extends": "core:widget-folder", "@name": "Home",
  "core:list": "data:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4e02" }
{ "_id": "data:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4e02", "@extends": "core:list", "@items_extend": "core:widget" }
```
Home in a new dataset. Its UI shows the folder icon, `Home` and `+ New`, and no widget yet; `+ New` opens the selector
of every widget definition, to search.

```json
{ "_id": "data:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4e04", "@extends": "core:widget-task",
  "@parent": "data:…4e02", "title": "Call the plumber", "done": false }
```
A task its person added to Home with `+ New`, an item of Home's list.

```json
{ "_id": "def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4e03", "@extends": "core:widget-preset", "@name": "Recipe",
  "@fields": { "dish": "core:string", "minutes": "core:count" },
  "@to": { "core:ui-grid-row": { "dish": { "@extends": "core:ui-text-input", "@value": "${dish}" } } } }
```
A ready-made widget of the dataset's own. A new widget offers it as a kind (DS-28.9), and it shows the form of its
fields, the `core:ui` that `core:widget` gives (DS-26.19).

```json
{ "core:ui": { "@extends": "core:define-ui-widget",
    "@actions": [{ "@extends": "core:ui-icon-button", "@icon": "widget", "@text": "+", "@label": "New widget",
      "@click": { "@extends": "add_widget()" } }],
    "@content": { "@extends": "core:ui-grid", "@y_slots": 0, "@children": {
      "items": { "core:ui-grid-list": { "@of": "${core:list}", "core:ui-grid-row": { "@click": { "@open": "${@}" },
        "core:ui-icon": { "@icon": "${@icon}", "@text": "" } } } } } } } }
```
A shortened `core:ui` of `core:widget-folder`: the definer of every widget, given its action and its content.

### Rationale

- **DS-28.1** A widget that is a list would carry the machinery of a list it rarely needs, and a definition has one
  chain. Holding other neurons is what the definitions that need it say, by a relation.
- **DS-28.5** The widget list, not each widget, says how its widgets show: what shapes a neuron is what holds it.
  The list neuron is apart from the widget so that it pages and searches like any list.
- **DS-28.6** A dataset that opens on an empty folder with something to add is one a person can use at once. Home
  is a folder like any other, not the app's, so nothing a person organizes is special: it may be renamed, taken out of
  the favorites, or left aside for widgets of no folder.
- **DS-28.18** A preset is a definition, but people think of one by what its widgets hold: making it through a
  widget-shaped draft gives the consolidation editor's fields, parents and required ones with nothing to learn.
- **DS-28.19** A deleted widget is kept and could be restored, but nothing shows it yet: asking first keeps a slip from
  losing it. Deleting only what was chosen keeps what a person organized elsewhere; going back to where they came from
  leaves them where they were working.

### Deferred

- More core widgets, such as a link, a counter or a heading. On demand (DS-10.7).
- Moving a widget from one list to another by hand.

## §29 Local values

What one device keeps for one neuron, such as a panel left open: a field whose value never leaves the device. And
neurons that only one device keeps, such as the app's workspaces, each with local values of its own.

### Local fields

- **DS-29.1** `core:primitive` declares `@local`, a `core:boolean`, `false` by default. A **local field** is an inline
  field whose declaration sets it to `true`. A relation is never local. It also declares `@device_wide`, a
  `core:boolean`, `false`, which makes a local field the device's in every workspace (DS-29.14).
- **DS-29.2** The value of a local field is a **local value**: kept by the device, never in the neuron. It is never
  replicated, never part of a revision, never judged by the publisher, never indexed, and never seen by a query
  (§25). A core MUST refuse a local write of a neuron that holds a key of a local field, with `not_allowed`.
- **DS-29.3** A device keeps its local values in a store of its own, beside the datasets it holds, under the key
  `{dataset}/{neuron id}/{field}`, or `{dataset}/{workspace}/{neuron id}/{field}` within a workspace (DS-29.14). A core without a copy (DS-3.1) keeps them as one with a copy does. Forgetting a
  dataset forgets them.

### Reading

- **DS-29.4** A local field reads as its local value, parsed into the field (§19), or as its default when the device
  has none, or when the one it has is not valid for the field, which is reported with the reading. The state of a
  neuron never depends on a local value (DS-3.9).
- **DS-29.5** Paths and templates read a local field as any field. A part that read a local value is asked for again
  when it changes (`core-ui.md` UI-4.4).

### Writing

- **DS-29.6** `core:function-set-local`, named `@set_local` and called on anything (DS-24.12), sets local values:
  `@neuron`, a `core:neuron-id`, and `@values`, a `core:value-dictionary` of its local fields, or of any inline field
  of a local neuron (DS-29.12). A local write
  writes no neuron and is applied when its step runs, outside the writes of the run (DS-24.16): a later failure of the
  run does not undo it.
- **DS-29.7** `core:function-navigate`, named `@navigate` and called on anything, sets what a router shows (DS-23.32):
  `@router`, a nullable `core:neuron-id`, a router a device keeps, such as a workspace (DS-23.32), by default the
  workspace the run was started in (DS-29.14), and with neither nothing is navigated; `@neuron`, a nullable `core:data-neuron-id`, `null` for the
  start page (DS-23.32);
  `@query`, a nullable `core:source`, a table query to show in place of a neuron (DS-26.23), its `@from`, its inputs
  and the values of its `@where` bound where the step stands (DS-25.7), so the router reads it the same later, a list
  query refused; `@ui`, a `core:ui-id`, `core:ui` by default; `@trace`, a `core:boolean`, `false` by default; and
  `@root`, a `core:boolean`, `false` by default, which makes what it shows the root of the breadcrumb (DS-29.10); and
  `@back`, a `core:boolean`, `false` by default, which goes back to the crumb before the one it shows, the nearest
  still there, a neuron or a query, cutting the breadcrumb there, or to the start page with none, reading the
  breadcrumb as the router keeps it, even when what it shows is no longer there (DS-28.19).
  Given a query, the router shows it and no neuron; given a neuron or none, no query. It sets each field the router
  names in `@navigate_hides` to `true`, hiding what stood over what it showed (DS-23.32), and the router's breadcrumb
  too (DS-29.10), traced with `@trace` (DS-29.11).

  ```json
  { "@extends": "@navigate()", "@query": { "@extends": "core:query-of-kind", "@from": "${kind}" } }
  local:…w1  →  { "@query": { "@extends": "core:query-of-kind", "@from": "core:widget-note" }, "core:data-neuron-id": null }
  ```
- **DS-29.8** They are fault tolerant: a neuron that is not there, a key that is no local field of it, or a value
  that is not valid for one, is left as it was and reported among what the run skipped (DS-24.21). They never fail a
  run.
- **DS-29.9** The `@default` of a local field MAY be exactly one `${name}`, the name of a field of the same neuron
  that is not local: until the device sets a value, the field reads the value that field has, from `default`.
- **DS-29.10** A router's **breadcrumb** is where it went, not where its neurons sit: moving a neuron among relations
  leaves it as it is. `core:breadcrumb` is a field of `core:router` (DS-23.32), of type
  `core:breadcrumb`: an inline list of at most 64 `core:crumb`, each an inline dictionary of `id`, the neuron, and
  `name`, what it was called then, at most 299 characters. It holds the neurons it went through, in order, the one
  shown last. Each `@navigate` sets it:
  - to `null`: `[]`;
  - to a neuron it holds: cut after that neuron, which is last again;
  - to any other: that neuron added last, called by its `@name`, else the name of its kind (DS-16.11), else its text;
    past 64, the oldest gives way;
  - to a query: cut after it when it holds it, else added last, a crumb of `query`, the query as its JSON text, and
    `name`, the name of the definition it reads and `Table`, as `Note Table`. A router that shows a query keeps
    its breadcrumb;
  - with `@root`: that neuron or query alone, its crumb marked `root`, `"true"`. A breadcrumb whose first crumb is a
    root shows even with that crumb alone.

  The device keeps the workspace, so an app opened again resumes at its page and its breadcrumb. When the neuron a
  router shows is no longer there, it shows the start page, with no breadcrumb (DS-23.32). `core:ui-breadcrumb` shows
  the breadcrumb of `@router`, a `core:neuron-id`: the core sets `@crumbs`, each also with its neuron's `icon` when it
  has one (DS-23.58), to each neuron of the breadcrumb still there, each with what it is called now, and leaves it out
  with fewer than two, unless the first is a root: one crumb alone says what the title says. A core UI shows each crumb's icon before its name, and the icon alone for a name that is
  empty on purpose (DS-28.1). It declares `@crumb_max_width`, a `core:size` from 1 to 32, `10` by default. A core UI
  shows the crumbs on one line, each cut to `@crumb_max_width` rem, every crumb but the last going to its neuron
  with `@navigate`. The line is never narrower than its crumbs: it does not squeeze them, and on a narrow window the
  grid that holds it scrolls across, with no scrollbar shown, keeping the last crumb in view. A workspace's panel shows
  it above the title, from the second crumb on, small, in a line of 1.5 rem, in a cell that sets `@scroll_x` and `@scrollbar_hidden`, hidden by
  `${core:breadcrumb.core:breadcrumb-quiet()}` so that it takes no room until then (DS-23.32): `core:breadcrumb-quiet`,
  a `core:boolean` that `core:breadcrumb` converts to, is `true` for no crumb, or one crumb that is no root.

- **DS-29.11** A neuron opened with no way there, such as from an address, is opened with `@trace`. When the
  breadcrumb holds it, it is cut there as DS-29.10 says. Otherwise the breadcrumb is **traced**: the neurons from the
  outermost that holds it down to it, the neuron last, each named as DS-29.10 says. The trace goes up from the
  neuron, breadth first, through what holds each one (DS-15.8): a neuron with a relation to it, or to a list it is an
  item of (DS-22.16), so a widget is reached through the list that holds it and the widget list that holds that list.
  The app neuron and its favorites (DS-28.8) hold what they hold for the sidebar, never as a place, so the trace does
  not go through them. The first way that reaches a neuron nothing else holds is taken, so the way is one of the
  shortest. A list is a way through, never a crumb. When nothing holds the neuron, or no way ends within 64 steps and
  1,000 neurons, the breadcrumb is the neuron alone. A core UI that opens a neuron from its address, such as
  `?neuron=<id>`, MAY then leave it out of the address, so that opening it again resumes where the person went
  (DS-29.10).

### Local neurons

- **DS-29.12** A **local neuron** is a data neuron that one device keeps in its store of local values (DS-29.3), never
  in the copy. Its id is `local:` followed by a UUIDv7 (`core:local-neuron-id`), and it is kept as one document:
  - **What it holds.** Its definition's fields, besides those of `core:neuron`, are all inline: a definition with a
    relation has no local neurons. Since the whole neuron is local, its fields need no `@local`, and `@set_local`
    writes any of them (DS-29.6).
  - **How it reads.** It is read and judged as any neuron, and paths, UIs and functions reach it by its id. Like a
    local value, it is never replicated, published, indexed, queried or held: no query, lookup or trace finds it.
  - **Making and forgetting.** `@create()` with `@local` set to `true` makes one, its values parsed into its
    fields, and gives it. `@delete()` on one forgets it. Both apply at once, outside the writes of the run, as a
    local write does (DS-29.6).
  - **Watching.** A part that read one is asked for again when it changes (DS-29.5).
- **DS-29.13** `core:function-push-local`, named `@push_local`, `core:function-pop-local`, named `@pop_local`, and
  `core:function-remove-local`, named `@remove_local`, are called on anything. They change an inline list that is a local field, or a field of a local neuron, as
  `@set_local` writes:
  - **Their inputs.** `@neuron`, a `core:neuron-id`, and `@field`, the field's name.
  - **`@push_local`** adds `@value` last.
  - **`@pop_local`** takes the last item away and gives it: a neuron when it is the id of one, so a later step may
    run on it. An empty list is skipped (DS-29.8).
  - **`core:function-remove-local`**, named `@remove_local`, takes away the first item that is `@value` and gives it
    as `@pop_local` does. A value the list does not hold is skipped.

### Workspaces

- **DS-29.14** A **workspace** is a local neuron of `core:workspace`, which extends `core:router` (DS-23.32): a place
  of the app on a device, with its own router, breadcrumb and local values. Each tab shows one (DS-29.15), and its
  `core:ui` is the panel of DS-23.32.
  - **Local values within it.** What a workspace shows is read within it: a local field of any neuron, other than the
    app and the local neurons, reads the value kept under `{dataset}/{workspace}/{neuron id}/{field}`. So reading one
    needs the workspace, the neuron and the field. Two workspaces that show the same neuron each keep their own, such
    as a selector left open in one only.
  - **The app's own.** The app is a singleton, so its local values are the device's, under
    `{dataset}/{app id}/{field}` in any workspace, as its panes and the one in focus are.
  - **Device-wide.** A local field whose declaration sets `@device_wide` is the device's too, under
    `{dataset}/{neuron id}/{field}`, read and set the same in every workspace, as `@you` is (DS-27.11).
  - **Outside any workspace.** A reading or a run in no workspace reads and writes the values kept outside any.
  - **Runs.** An event made inside a workspace's panel carries it as `@workspace`, and its run reads and writes the
    local values of that workspace; a run MAY be given one too. Each part reads within the workspace it stands in,
    however it is asked for.
  - **Forgetting.** Forgetting a workspace (DS-29.12) forgets every value kept within it.

### Tabs

- **DS-29.15** A **tab** is a local neuron of `core:tab`, which declares `core:workspace-id`, the workspace it shows.
  A pane holds its tabs, and the workspace it shows (DS-29.16):
  - **Choosing.** Setting the pane's `core:workspace-id` to a tab's workspace shows it.
  - **`add_tab`**, a function of `core:pane`, opens a tab on a new workspace, which shows the start page (DS-23.32),
    adds it last and shows it, up to 32. **`close_tab`**, given `tab`, a `core:tab-id`, takes it out and forgets it
    and its workspace, with the local values kept within it (DS-29.14), down to 1. When it was the one shown, the
    first tab is. Both are steps with `@create()`, `@push_local()`, `@remove_local()`, `@set_local()` and `@delete()`
    (DS-29.12, DS-29.13), so a core UI only runs them.
  - **The tab bar.** `core:ui-tabs` shows the tabs of `@pane`, a `core:neuron-id`. The core sets its `@tabs`: for each
    tab, in order, its id, its workspace, the name and the `icon` of what that workspace shows (DS-29.10, DS-23.58),
    the app's `@title` for the start page, for a query, as a kind's table (DS-26.23), the name of its crumb, "Note
    Table", and the icon of the definition it reads, and whether it is the one shown. It declares `@tab_max_width`, a `core:size` from 1 to 32, `10` by default. A core UI shows the tabs on one
    line, each name cut to `@tab_max_width` rem, the one shown marked. A click on one shows it; each has a close button
    that runs `close_tab`, and on a pane's only tab, which shows only while the app has more than one pane, runs the
    app's `close_pane` for the pane instead; a `+` at the end runs `add_tab`. Each puts the pane in focus. The line is never
    narrower than its tabs: on a narrow window it scrolls across, with no scrollbar shown, keeping the one shown in
    view.
- **DS-29.16** A **pane** is a local neuron of `core:pane`, which declares `core:tab-id[]`, its tabs, in order, at
  most 32, `core:workspace-id`, the workspace it shows, and `@tab_bar`, a `core:boolean`, `false` by default. The
  app holds its panes in its local `core:pane-id[]`,
  and the one in focus in its local `core:pane-id` (DS-23.31):
  - **Something to show.** When the core shows the app, it drops the panes, tabs and workspaces this device no
    longer keeps. A pane with no tab left gets one on a new workspace, which shows the start page, and with no pane left the
    app gets one, so there is always one of each. A shown workspace that is no tab's is the pane's first tab's, and a
    focus that is no pane's is the first pane. Each pane's `@tab_bar` is `true` while the app has more than one pane.
  - **Its UI.** Its `core:ui` is `core:define-ui-tabbed` given `${core:workspace-id}`, `${core:tab-id[]}`
    and `${@tab_bar}` (DS-26.18): its tab bar on top, 2 rem, when it has more than one tab or `@tab_bar` is `true`,
    and below it the workspace it shows, asked for its `core:ui` (DS-23.17), filling the rest. So every pane shows its
    tabs while there are several, and the one pane of an app, with one tab, shows none.
  - **`add_pane`**, a function of the app, makes a pane with a tab on the start page, adds it last and puts it in focus, up
    to 4. **`close_pane`**, given `pane`, a `core:pane-id`, takes it away and forgets it, with its tabs and their
    workspaces, down to 1; when it was in focus, the first pane is. **`remove_pane`** does so to the last.
  - **Focus.** Opening a neuron from outside any panel, as from an address, goes to the workspace the pane in focus
    shows (DS-23.24, DS-29.11).

  ```json
  8b0c…/local:…p1/@document → { "_id": "local:…p1", "@extends": "core:pane",
    "core:tab-id[]": ["local:…t1", "local:…t2"], "core:workspace-id": "local:…w2" }
  { "@extends": "core:ui-grid", "@x_slots": 1, "@y_slots": 0, "@gap": 0,
    "@children": { "tabs": { "@height": 2, "core:ui-tabs": { "@pane": "${core:neuron-id()}" } },
                   "workspace": { "@order": 1, "@y_size": 0, "core:ui": { "@of": "local:…w2" } } } }
  ```

### Examples

```json
{ "_id": "core:router", "@fields": {
    "core:data-neuron-id": { "@nullable": true },
    "core:ui-id": { "@default": "core:ui" },
    "core:breadcrumb": {} },
  "@to": { "core:ui": "…its panel (DS-23.32)…" } }
```
The router: primitives only, so a device may keep one as a local neuron.

```json
8b0c…/data:…app/core:pane-id[] → ["local:01a23d12-…"]
8b0c…/local:01a23d12-…/@document → { "_id": "local:01a23d12-…", "@extends": "core:pane",
  "core:tab-id[]": ["local:01a23d11-…"], "core:workspace-id": "local:01a23d10-…" }
8b0c…/local:01a23d11-…/@document → { "_id": "local:01a23d11-…", "@extends": "core:tab", "core:workspace-id": "local:01a23d10-…" }
8b0c…/local:01a23d10-…/@document → { "_id": "local:01a23d10-…", "@extends": "core:workspace",
  "core:data-neuron-id": "data:…notes", "core:breadcrumb": [{ "id": "data:…notes", "name": "Notes" }] }
8b0c…/local:01a23d10-…/data:…notes/@field_form_hidden → false
```
One device's app: its one pane, with one tab and the workspace it shows, which went to Notes, and a local value of
Notes kept within that workspace.

```json
"close_tab": { "@fields": { "tab": "core:tab-id" }, "@steps": [
  { "@if": { "core:tab-id[].core:count()": { "@over": 1 } }, "@extends": "@remove_local()",
    "@neuron": "${core:neuron-id()}", "@field": "core:tab-id[]", "@value": "${tab}", "@result": "gone" },
  { "@if": { "gone": { "@not": null } }, "@extends": "gone.core:workspace-id.@delete()" },
  { "@if": { "gone": { "@not": null } }, "@extends": "gone.@delete()" } ] }
```
A local neuron taken out of a local list and forgotten, with the workspace it names, as a pane closes a tab.

```json
"@click": { "@extends": "@navigate()", "@router": "${router}", "@neuron": "${item}" }
```
A button that shows an item in a router that its neuron names in a field `router`.

### Rationale

- **DS-29.1** What a device shows is UI state (DS-4.6), but some of it belongs to one neuron, such as a router's
  route or a panel left open. A local field says so in the definition, where every core reads it the same way.
- **DS-29.6** A navigation is no change to the dataset: undoing it with a failed run would lose where a person went.
- **DS-29.7** An editor left open over a workspace would hide what a person just opened in it, and their click would
  seem to do nothing.
- **DS-29.8** A link to something deleted on another device should not stop a person.
- **DS-29.12** Some device state is a whole neuron, not a value of one: a workspace per panel, which each device
  opens and closes on its own.
- **DS-29.14** Two workspaces that show the same neuron are two places a person works in: what is open in one should
  not open in the other.
- **DS-29.15** Tabs keep many places at hand while one fills a pane, and each device opens and closes its own.
- **DS-29.16** Panes show places side by side, each with its own tabs, as an editor shows groups of files. Keeping it as a neuron lets definitions, UIs and functions reach it as any other.

## §30 Markdown

A markdown text is text a person writes and reads as it is drawn: headings, lists, emphasis, links and code, each
marked with a few characters that stay where they are written. How a text reads is the same in the core and in every
core UI: `core/src/parsing/markdown` reads it, and exports it.

### Lines

- **DS-30.1** A markdown text is its lines, split at U+000A. What a line is, and what is inside it, depends on that
  line alone, and on the code block it is in (DS-30.3). Positions in it count UTF-16 code units, as an editor's do.
- **DS-30.2** A line outside code is one of:
  - a **heading**: one to three `#`, then one space or more; its level is the number of `#`;
  - a **list item**: an indent of spaces, then a marker, `-`, `*`, `+`, or 1 to 4 digits and `.` or `)`, then one
    space or more, or the end of the line. Its level is its indent divided by 2, rounded down. An item is never more
    than one level below the line above it, an item, or 0 below any other line, and never past 8;
  - **blank**, when it is empty;
  - **text**, any other.
- **DS-30.3** A line whose first characters but spaces are three backticks is a **fence**. A fence opens a **code
  block**, and the next fence closes it. A block holds the lines between its fences, taken as written: a `#` there
  is no heading, and nothing inside them is read (DS-30.4). An opening fence names the block's language: what follows
  its backticks, in lower case, `js` for ` ```js `. A block that is not closed runs to the end of the text.

### Inside a line

- **DS-30.4** Inside a heading after its marker, a list item after its marker, and a line of text, from the first
  character on:
  - `**…**` and `__…__` are **bold**, and `*…*` and `_…_` are **italic**, what they hold starting and ending with a
    character that is not a space. `__` and `_` do not mark next to a letter, a digit or `_` outside them, so
    `snake_case` is text. Bold and italic nest two deep; deeper, what they hold is text;
  - one backtick or more, then what they hold, then as many backticks, is **code**: what it holds is taken as written;
  - a **link** is `http://` or `https://` and what follows up to a space, `localhost` and what follows, or a host
    name or an IPv4 address with `:` and a port, starting a line or after a space, `(` or `[`. The punctuation at its
    end, `.,;:!?)]'"`, is not part of it. Where it goes is what is written, with `http://` before it when it names
    no scheme;
  - a **mark** of a neuron string (DS-21.27) is as written; `{{{{` is a `{{` that is text.
- **DS-30.5** A line is read into **pieces** in order: text, a marker, bold, italic, code, a link, a mark, a list
  item's bullet, and a word of code (DS-30.6). Every piece keeps its characters, markers included, so the pieces of a
  line put together are the line: a core UI draws them over the text a person types, each character where it is
  written, and draws the markers dimmed.

  ```json
  "- see **this** at localhost:5173"
  [ { "kind": "bullet", "text": "-" }, { "kind": "text", "text": " see " },
    { "kind": "marker", "text": "**" }, { "kind": "bold", "text": "this", "pieces": [ { "kind": "text", "text": "this" } ] },
    { "kind": "marker", "text": "**" }, { "kind": "text", "text": " at " },
    { "kind": "link", "text": "localhost:5173", "href": "http://localhost:5173" } ]
  ```
- **DS-30.6** In a code block of `js`, `javascript`, `jsx`, `mjs`, `cjs`, `ts`, `typescript`, `tsx` or `json`, each
  word of a line is a piece of what it is: a keyword, a string, a comment, a number, a literal (`true`, `null`,
  `this`…), or a call, a name before `(`; the rest is text. A `/* … */` comment or a template string that does not
  end on its line goes on to the next.

### Sections

- **DS-30.7** A heading opens a **section** that runs to the next heading of its level or a higher one, so a `##`
  section is inside the `#` one above it. A section **folds**: it shows its heading, and keeps the lines below it
  aside. A code block folds too, from its opening fence to its closing one. A heading that nothing follows before
  the next one does not fold.
- **DS-30.8** A text is **split** into sections at every heading outside code, of any level, and the lines before
  the first heading are one of their own when there are any; put back together, joined with U+000A, they are the
  text. Given the sections a text was and the ones it is now, each new section takes the place of an old one: those
  that are the same at the start and at the end first; then, in between, one whose first line is the same, wherever
  it moved; then the one at its place, its first line edited. A new section that takes none is new, and an old one
  that none takes is gone.

  ```json
  "Packing\n- passport\n# Day 1\nfly\n## Morning"
  [ "Packing\n- passport", "# Day 1\nfly", "## Morning" ]
  ```

### The type

- **DS-30.10** `core:markdown` extends `core:neuron-string` (DS-21.27) and sets `@max` to `null`: a markdown text has
  no limit but the size of the neuron it is in (DS-5.6), and its marks name neurons as a neuron string's do. Any
  widget gives itself a markdown text by declaring a field of it, which its form writes in a `core:ui-markdown`
  (DS-23.78); a note's `text` is one (DS-28.3).

  ```json
  { "_id": "core:markdown", "@extends": "core:neuron-string", "@max": null }
  { "@fields": { "minutes": { "@extends": "core:markdown", "@nullable": true } } }
  ```

### Folds and how a text shows

- **DS-30.11** What a line **folds** (DS-30.7) is taken out of the lines a person edits and kept with that line, with
  its own folds, so a section folded inside one stays folded when that one opens again. The text is always the
  lines shown with every fold put back, so folding never changes it. A folded fence opens a block that ends at once.
  After an edit, each fold goes with its line: to the same line wherever it moved, or to the line in its place that
  was edited while the count of lines stays. A fold whose line is gone comes back as lines, right after what changed,
  so no text is lost. A line shown has the number it has in the text, counting the lines folds hold.

  `core:widget` keeps how its markdown shows on each device, in local fields (DS-29.6):

  | field | type | default | what it is |
  | --- | --- | --- | --- |
  | `@markdown_line_numbers` | `core:boolean` | `false` | whether line numbers show |
  | `@markdown_size` | `core:number`, 0.75 to 2 | `1` | the size of the text, times the editor's own |
  | `@markdown_folds` | `core:inline-list` of `core:string`, at most 256 | `[]` | the lines folded |

  A fold is the key of its field, a space and the line, as `"text ## Day 1"`. A field's key has no space (DS-12.1),
  so the first space ends it. Two lines that read the same fold together.

### A text kept in sections

- **DS-30.12** `core:markdown-section` extends `core:neuron` and holds a part of a text, from a heading to the next, or
  the lines before the first one, in its `core:markdown`. The sections of a text are the own children of a
  `core:list` (DS-22.3), in order. `core:function-set-markdown`, named `@set_markdown`, runs on that list and writes a
  text to it in one run, so it is saved whole or not at all (DS-24.19):
  - given `@base`, the text written is merged with what the list holds now first (DS-30.14);
  - the text is split into sections (DS-30.8), none for an empty one, and each is matched to a section the list had;
  - one matched whose text changed is written, and one that did not is left as it is;
  - one matched that comes before a section it came after is moved after the one before it now;
  - one that is new is created in its place;
  - one that no section matched is deleted.

  ```json
  { "_id": "data:…list", "@extends": "core:list", "@items_extend": "core:markdown-section" }
  { "_id": "data:…s1", "@extends": "core:markdown-section", "@parent": "data:…list", "core:markdown": "Packing\n- passport" }
  { "_id": "data:…s2", "@extends": "core:markdown-section", "@parent": "data:…list", "core:markdown": "# Day 1\nfly" }
  ```
- **DS-30.13** `core:widget-markdown` extends `core:widget-preset` and is named "Markdown", its icon `pencil`. Its
  `core:list` is the list of its sections, made the first time its text is written. Its function `set_markdown`,
  given `text` and `base`, makes that list when it has none, then runs `@set_markdown` on it with both. Its
  `core:ui` is a `core:ui-markdown` with `@sections` its list and `@save` that function (DS-23.78), and no + Field.

  ```json
  { "_id": "data:…md", "@extends": "core:widget-markdown", "@name": "Trip plan", "core:list": "data:…list" }
  ```
- **DS-30.14** A text written from `@base`, the text it was written from, is **merged** with what is stored now, line
  by line, each an edit of `@base`:
  - lines only one of them changed take its change, so two people who change different lines keep both changes, in one
    section or in several;
  - lines both changed the same way are taken once;
  - lines both changed differently, or lines both added at the same place, are kept twice: what is stored first, then
    what is written. No one's words are lost.

  Lines changed next to each other merge, as long as no line is changed by both. With no `@base`, the text written is
  the text.

  ```json
  { "@extends": "core:list.@set_markdown()", "@text": "# Day 1\nfly at 9\n# Day 2\nrest", "@base": "# Day 1\nfly\n# Day 2\nrest" }
  ```

  With `"# Day 1\nfly\n# Day 2\nsleep"` stored, the list holds `"# Day 1\nfly at 9"` and `"# Day 2\nsleep"`.

### Editing

- **DS-30.9** What an editor of a markdown text does as a person types, each an edit from the text and the selection:
  - **Enter** on a list item past its marker starts an item at the same level, a number one more; on an item with no
    text, the item goes and the line is left empty. In code, and on any other line, it is a line break;
  - **Backspace** inside an empty pair takes both away; right after a list item's marker, a nested item goes up one
    level, and one at the top loses its marker;
  - **a character that opens a pair**, `(`, `[`, `{`, `'`, `"`, `*`, `_` or a backtick, adds its closer after the
    caret, or wraps the selection, which stays selected. It does not open right before a letter or a digit, and `'`,
    `"`, `*`, `_` and a backtick not right after one. A closer typed in front of the same one steps over it; inside an
    empty `*|*`, `_|_` or pair of backticks, another nests. The third backtick at the start of a line opens a code
    block, its closing fence on the line below;
  - **Tab** and **Shift+Tab** indent and outdent the lines the selection touches one step, two spaces (DS-30.2): each
    gains two in front, or loses as many as it has up to two; a list item goes no deeper than the deepest level, and
    of several lines an empty one stays as it is;
  - **moving a line** up or down goes past the lines that are deeper than it, to the last place at its own level of
    the block it reaches; **moving it into** the line beside it swaps them, and a list item takes the level of the item
    it meets;
  - **duplicating** copies the lines the selection touches below them, the selection on the copy, or above them;
    **deleting** them leaves the caret on the next line, or on the one above at the end of the text;
  - **Home** goes to the first character of the line that is not a space, then to its start; **End** to its end; to
    the start or the end of the text, or growing the selection, as a core UI binds them.

### Rationale

- **DS-30.1** One reading of a text, in the core, lets the core and every core UI agree on what a person wrote: its
  headings, its links, the sections it is split into.
- **DS-30.5** Markers that stay where they are written keep every character in its place, so a person edits the text
  itself, with the caret, selection, undo and input methods of a plain text box, and sees it drawn as it reads.
- **DS-30.8** A text stored whole is one neuron, and two people who write in it at once conflict (DS-4.2). Split at
  its headings, each section is a neuron of its own, and two people who write in different sections never conflict.
- **DS-30.11** Folds and the size belong to the person reading on a device, not to the text: kept locally, they never
  conflict and never travel. Kept by the line, as written, they survive the text changing around them.
- **DS-30.12** Only the sections that changed are written, so a person who writes under one heading never conflicts
  with one who writes under another; one run keeps a text from being saved half.
- **DS-30.14** An editor saves the whole text it shows. Without its base, a section another person changed meanwhile
  would read as changed by this one, and be written back as it was. Merging by lines keeps both people's work, and
  keeping both of two lines that clash, rather than picking one, leaves the choice to a person who can read them.

