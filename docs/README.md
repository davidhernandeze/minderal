# Minderal documentation

Specifications precise enough that any implementation written from them behaves the same.
Each document owns one subject and cites the others by rule id.

| document | owns | rule ids | status |
| --- | --- | --- | --- |
| `dataset.md` | what a dataset is, the rules every neuron follows, what every copy guarantees | `DS-` | in progress |
| `core-ui.md` | the engine that shows a dataset on one runtime: themes, safe rendering, drawing, sizes and grids | `UI-` | in progress |
| `cluster.md` | how copies of a dataset find each other, exchange writes, and publish them | `CL-` | in progress |
| `capabilities.md` | what a node can do beyond holding a copy, such as storing files | `CP-` | in progress |
| `cli.md` | `minderal`, the program that hosts orchestrators and runs nodes with server capabilities | `CLI-` | in progress |
| `app.md` | the app around a dataset: making and opening datasets, attaching, joining, managing a cluster | `APP-` | next |
| `grid-cases.json` | the cases every core's grid calculator gives (`dataset.md` DS-23.51) | none | binding |
| `widgets-and-features.md` | how to build widgets and new features: the ideas behind §26, §28 and §29 | none | guide |
| `agents.md` | agents that write apps as neurons the core accepts | none | proposal |
| `history/` | how Minderal got here, from its commits | none | record |

## Rules shared by every document

The rules in `dataset.md` §0 apply to every specification here: RFC 2119 words, stable rule ids
with the document's prefix, the section layout (rules, Examples, Rationale, Deferred, Open
questions), evolution under its own rules with coherence checked across all documents, and ids
never reused.

## Where each part runs

- `../core`, the core library: every rule of `dataset.md`, `cluster.md`, `capabilities.md` and the core's part of
  `core-ui.md`, in Node.js and in the browser.
- `../web`, Minderal in a browser: one dataset kept on the device, drawn by the web renderer (`core-ui.md`). It is
  the renderer's home and its tests.
- `../cli`, the program of `cli.md`.
- `../agents`, what AI agents use: the authoring kit of `agents.md` (Phase A, `kit/`), and its MCP server for agents
  on datasets of an orchestrator (`mcp/`), packaged with skills as a Claude Code plugin (`plugin/`).

## Next

The web app works on one device. What comes next takes it across devices:

- **Cluster features in the app**: a dataset of the web app joining a cluster, attaching, invitations and the
  screens of `app.md`, on the rules `cluster.md` and `cli.md` already give the core and the CLI.
- **End-to-end tests**: the app driven in a browser against a running CLI orchestrator and its nodes, each flow of
  `app.md` from a person's first click to what every copy holds.
- **Agents, Phase B's benchmark** (`agents.md` §6): fifteen requests with deterministic acceptance checks, run
  through `../agents/mcp`, to set the numbers Phases C to E improve on.
- **The installed app on real devices** (`app.md` §12): install it on Android, iOS and a desktop, and check the safe
  areas around a notch and a home bar, the New note shortcut, sharing from another app, the install button and its
  hints, and that the browser keeps storage for good once installed. Then host it: HTTPS, and `index.html` for any
  path, `/new` and `/share` included, on a first visit before the service worker holds them. What comes after is in
  `app.md`'s Deferred.
- **The control routes of CLI-3.3 the orchestrator does not have yet**: `POST /invitations`, `POST /sessions/renew`,
  `GET /clusters/<id>`, `GET` and `DELETE /clusters/<id>/invitations`, and `POST /logout`, which needs an `acl@2`
  contract with a logout operation, since contracts do not change.

## Coverage

`npm run rules` in `../core` counts the rules the tests cite; `npm run rules -- --missing` lists those no test cites,
but the ones below.

### Deferred

- Formatted text (UI-3.5, UI-3.6), waiting until it is specified.
- Binary content (DS-4.5) waits for `storage@1`, and schedules for `scheduling@1`, both deferred in
  `capabilities.md`.
- Dataset references, and runtimes other than the browser and the CLI (UI-5.5).
- The app's own URL, CLI-3.4, with the cluster features of the app (see Next).

### Checked by review, not by a test

These rules are about the documents, or are design statements that the rest of the specification makes concrete.
Code cannot follow or break them on its own.

- DS-0.1, DS-0.4, DS-0.5, DS-0.6, DS-0.8: how the documents are read and changed. DS-0.2, DS-0.3 and DS-0.7 are
  checked on the documents by `core/tests/spec/document.nodejs.test.ts`.
- DS-1.4, DS-6.3, DS-6.4, DS-6.6, DS-6.7: what a dataset holds and what a core UI decides. Their concrete forms are
  tested where they are rules: §13, §18, §23, DS-4.6 and `core-ui.md`.
