# Workshop ledger

Points of `../datasets_a_human_perspective.md`, discussed one at a time. The next point opens
only when the current one is `resolved`, `removed`, `skipped` or `merged`.

Statuses: `open` · `in review` (written into `dataset.md`, awaiting agreement) · `resolved` ·
`removed` · `skipped` · `merged` (covered by another point).

## Datasets

| # | point | status | dataset.md |
| --- | --- | --- | --- |
| 1 | an app that allows creating subapps sharing the same dataset | resolved | §1, §2, Terms |
| 2 | core objective: distributedly manage the dataset under its own rules and definitions | resolved | §3, Terms; cluster.md scope; amended in 19: DS-3.14–3.16 |
| 3 | datasets store neurons as their main source of information | resolved | §4, Terms; capabilities.md scope |
| 4 | neurons are JSON documents and code objects with a specific format and rules | resolved | §5, Terms; DS-3.6 amended |
| 5 | app shape, behavior and data interaction are defined on dataset neurons | resolved | §6, Terms |
| 6 | neurons are visualized on a core UI | resolved | §7, Terms; core-ui.md §1–2 |
| 7 | definitions shape, validate and give defaults to neurons | resolved | §8, Terms; DS-2.3, DS-2.7, DS-3.6 amended; amended in 19: `core:def`, `core:inline`, DS-8.23 |
| 8 | definitions are parsed into JS objects handling actions, validations and fields | resolved | §9, Terms; DS-3.6 amended |
| 9 | core definitions live in the core codebase, key ids, base neuron extends `reality` | resolved | §10, Terms; DS-2.7, DS-8.3, DS-8.5, DS-9.4 amended |
| 10 | custom definitions are stored in the dataset with uuids | resolved | §11; DS-2.7, DS-8.3 amended |
| 11 | neuron relations under `has`, core `_` prefix vs custom names | resolved | §12, Terms; DS-5.7, DS-8.18, DS-8.19, DS-9.9 amended; amended in 19: relations are fields, `@relates` and `@has` removed |
| 12 | core definitions may include code, dataset definitions may not | resolved | §13, Terms; DS-12.1 amended; core-ui.md §3 |
| 13 | core definition ids are prefixed by a group | resolved | DS-10.5 amended: `core:` is the only group; §2 Deferred cleaned |
| 14 | fields: primitives stored at the neuron root, parser pipeline | resolved | §14, Terms; DS-7.7, DS-7.8 added; DS-8.13, DS-8.14 amended; amended in 19: field type changes, `@was` (DS-14.19–14.27); amended before 24: overrides (`@fields.x.@default`) replace `@defaults` (DS-7.8, DS-8.10, DS-8.13, DS-14.8, DS-14.12, DS-14.13, DS-20.5, DS-20.9, DS-21.4, DS-23.3, DS-24.3) |
| 15 | neuron relations live under `has` on definitions (declaring a relation: target, nullable, options) | resolved | §15, Terms; DS-12.6, DS-12.7, DS-12.9 amended; DS-14.18 added; amended in 19: declared in `@fields` |
| 16 | representations live under `as`, `_default` | resolved | §16, Terms; DS-8.19, DS-9.6, DS-14.7–14.9, DS-15.1, DS-15.4 amended |

## Base neuron on JSON

| # | point | status | dataset.md |
| --- | --- | --- | --- |
| 17 | parser functions are added only by developers | resolved | §17, Terms; DS-14.7 amended |
| 18 | an instance is created whenever a definition uses the parser pipeline | resolved | §18, Terms; DS-17.1 amended, DS-17.9–17.14 added; DS-8.12, DS-8.19, DS-9.1 amended; amended in 19: theoretical content and saving (DS-18.9–18.16) |
| 19 | the parser pipeline can return early; `pipe` with `input`, `next()`, `args`; parsing from different inputs | resolved | §17 and §19 rewritten around `@from` keyed by definition id; DS-8.20, DS-8.21, DS-12.11 added; `@parameters` merged into `@fields`; DS-9.1, DS-13.10, DS-14.5–14.7, DS-14.10–14.13, DS-14.15, DS-14.18, DS-16.2, DS-16.12 amended; relations merged into fields; custom primitives hold conversions; conversions return other definitions and re-enter: DS-17.28, 17.29, 17.30, 17.31, 19.26–19.32 added, DS-19.20 removed; theoretical content and saving: DS-18.9–18.19 added; first published write wins: DS-3.14–3.16 added |
| 20 | concept code: `core:neuron` and the core definitions (list, dictionaries, primitives, widget, ui…) | resolved | 20e: DS-7.9, DS-7.10, DS-21.25, DS-21.26, UI-2.5–2.7 added; DS-7.4–7.7, DS-21.1, DS-21.21, DS-23.25, DS-23.30, DS-23.32, UI-2.1, UI-2.2, UI-2.4 amended. 20d: §23 and core-ui.md §4; DS-16.22, DS-17.32 added; DS-1.3, DS-1.7, DS-1.9, DS-1.11, DS-1.13, DS-1.14, DS-4.4, DS-6.3, DS-6.7, DS-8.7, DS-8.20, DS-8.21, DS-9.6, DS-13.10, DS-14.7, DS-14.13, DS-16.4, DS-16.10, DS-20.9, DS-20.20, DS-21.1, UI-1.1, UI-1.3 amended. `@to` refactor: §16 rewritten (DS-16.2 removed, DS-16.17–16.21 added), DS-19.35, DS-21.23, DS-21.24 added; DS-8.20, DS-9.1, DS-9.6, DS-9.9, DS-12.11, DS-14.5, DS-14.6, DS-14.19, DS-17.8, DS-17.18, DS-17.19, DS-17.22, DS-17.23, DS-17.26, DS-17.28, DS-19.13, DS-19.14, DS-19.17, DS-19.18, DS-19.21, DS-19.24, DS-19.33, DS-20.9, DS-20.20, DS-20.27, DS-21.1, DS-21.4, DS-21.22, DS-22.14 amended. 20c: §22; DS-11.8, DS-20.28–20.32 added; DS-11.3, DS-11.6, DS-12.5, DS-14.16, DS-14.17, DS-15.8, DS-16.2, DS-16.4, DS-16.9–16.12, DS-16.16, DS-18.12, DS-20.1, DS-20.3, DS-20.10, DS-20.14, DS-20.20, DS-21.1, DS-21.21, DS-21.22 amended. 20b: §21; `@parse` renamed `@from` and `@as` renamed `@to` everywhere; DS-10.10, DS-14.28, DS-16.15, DS-16.16, DS-19.33, DS-19.34 added; DS-8.7, DS-8.12, DS-8.13, DS-8.14, DS-8.21, DS-14.6, DS-14.7, DS-14.13, DS-14.19–14.21, DS-17.1, DS-18.10, DS-18.11, DS-19.2, DS-19.22, DS-14.4, DS-17.2, DS-19.5, DS-19.6, DS-19.15, DS-20.9, DS-20.27 amended. 20a: §20 (`@indexed_by`: DS-20.18–20.27), Terms; DS-16.14 added; DS-0.4, DS-2.1, DS-2.10, DS-3.10, DS-3.13, DS-8.7, DS-8.16, DS-11.6, DS-12.10, DS-13.6, DS-14.4, DS-16.7, DS-18.8 amended |
| 21 | JSON examples: person definition, data neuron, list, orphanator widget and its implementation | resolved: no example document; four gaps it uncovered are closed | DS-22.19, DS-23.33 added; DS-17.32, DS-18.10, DS-19.22, DS-19.24, DS-23.20, DS-23.25, DS-23.26 amended |
| 22 | concept code: function, query function, ui-list-with-actions, small-int | resolved: 22a functions (§24), 22b queries (§25) | 22b: §25 added, with two kinds, `core:query-list` and `core:query-table`, and composed definitions (DS-25.19–25.25); the list of a query renamed `core:live-list`; DS-8.7, DS-8.20, DS-17.31, DS-17.32, DS-19.25, DS-19.34, DS-20.22, DS-20.26, DS-21.1, DS-23.20, DS-23.24, DS-23.25, DS-23.26, DS-23.33, DS-24.2, DS-24.4 amended. 22a: §24 added; `@items_as` renamed `@items_ui`, `@as` of `core:ui-content` renamed `@ui`; `@functions` moved from `core:def` to `core:neuron`; DS-3.8, DS-8.7, DS-8.19, DS-8.20, DS-8.21, DS-14.13, DS-16.11, DS-19.34, DS-20.1, DS-20.5, DS-20.9, DS-21.1, DS-22.18, DS-23.23, UI-4.7 amended |

## Grid UI system

| # | point | status | dataset.md |
| --- | --- | --- | --- |
| 23 | layout: settings and blocks | resolved | rewritten as a whole: every child of a grid is a grid, and a slot is a grid with content (DS-23.34–23.37); screens, and screen layers in the `@to` of any grid (DS-23.38–23.42); placement, scroll and fixed children (DS-23.43–23.47); `core:size` in DS-23.24; core-ui.md §5 Sizes (UI-5.1–5.7); DS-8.7, DS-8.20, DS-23.3, DS-23.7, DS-23.13, DS-23.25, DS-23.28, DS-26.9, UI-4.1, UI-4.5 amended |
| 24 | rows | merged | into 23: lines of a grid (DS-23.43–23.45) |
| 25 | width | merged | into 23: `@x_slots`, `@x_size` (DS-23.36, DS-23.44) |
| 26 | height | merged | into 23: `@y_slots`, `@y_size`, `@height` (DS-23.36, DS-23.44) |
| 27 | placement | merged | into 23: DS-23.45 |
| 28 | responsive behaviour | merged | into 23: screens and screen layers (DS-23.38–23.42); sizes clamped instead of automatic widening (DS-23.44) |
| 29 | nesting | merged | into 23: a grid of grids (DS-23.34) |
| 30 | how it is built: calculator and renderers | resolved | the calculator: DS-23.48–23.51 and `grid-cases.json` (23 cases, from a reference calculator); core-ui.md §6 Grids (UI-6.1–6.6); DS-23.37, UI-4.1 amended |

## Refactors

Changes asked between points, which cut across several sections.

| refactor | status | dataset.md |
| --- | --- | --- |
| overrides replace `@defaults` | resolved | see row 14 |
| definers (`core:define-*`): a definition made from parameters, kept or copied | resolved | §26 added; DS-8.7, DS-8.20, DS-16.4, DS-23.5 (an entry MAY hold `@extends`), DS-23.7 amended; core-ui.md UI-4.9 |
| redaction: the spec reads as written once, with no former concepts | in review | the 9 `Removed:` stubs deleted (DS-11.7, DS-12.8, DS-14.18, DS-15.1, DS-16.2, DS-17.4, DS-17.5, DS-18.17, DS-19.20), DS-0.7 amended; references to the human document and to workshop points rewritten or dropped; deferred items already specified dropped; placeholders replaced, §2 cases written as a table |

## Renumbering

On 2026-11-26 the rules of `dataset.md` were renumbered in the order they appear, with no gaps.
The ids in the rows above are those from before; this maps them, section by section, old → new.
Retired ids, with no new number: DS-11.7, DS-12.8, DS-14.18, DS-15.1, DS-16.2, DS-17.4, DS-17.5, DS-18.17, DS-19.20.

- §1: 13 → 8, 14 → 9, 8 → 10, 9 → 11, 10 → 12, 11 → 13, 12 → 14
- §3: 14 → 4, 15 → 5, 16 → 6, 4 → 7, 5 → 8, 6 → 9, 7 → 10, 8 → 11, 9 → 12, 10 → 13, 11 → 14, 12 → 15, 13 → 16
- §8: 22 → 8, 8 → 9, 9 → 10, 10 → 11, 11 → 12, 20 → 13, 21 → 14, 12 → 15, 13 → 16, 14 → 17, 15 → 18, 16 → 19, 17 → 20, 23 → 21, 18 → 22, 19 → 23
- §9: 9 → 7, 7 → 8, 8 → 9
- §10: 10 → 7, 7 → 8, 8 → 9, 9 → 10
- §11: 8 → 5, 5 → 6, 6 → 7
- §12: 11 → 5, 5 → 6, 6 → 7, 7 → 8
- §14: 28 → 15, 15 → 16, 19 → 17, 20 → 18, 21 → 19, 22 → 20, 23 → 21, 24 → 22, 25 → 23, 26 → 24, 27 → 25, 16 → 26, 17 → 27
- §15: 2 → 1, 3 → 2, 4 → 3, 5 → 4, 6 → 5, 7 → 6, 8 → 7, 9 → 8, 10 → 9
- §16: 4 → 2, 5 → 4, 14 → 5, 19 → 6, 20 → 7, 15 → 8, 16 → 9, 6 → 10, 7 → 11, 8 → 12, 17 → 13, 22 → 14, 18 → 15, 9 → 16, 10 → 17, 11 → 18, 12 → 19, 13 → 20
- §17: 6 → 4, 7 → 5, 15 → 6, 16 → 7, 17 → 8, 8 → 9, 18 → 10, 19 → 11, 28 → 12, 30 → 13, 29 → 14, 25 → 15, 20 → 16, 21 → 17, 22 → 18, 26 → 19, 27 → 20, 31 → 21, 32 → 22, 9 → 25, 10 → 26, 11 → 27, 12 → 28, 13 → 29, 14 → 30
- §18: 9 → 7, 10 → 8, 11 → 9, 12 → 10, 18 → 11, 19 → 12, 7 → 17, 8 → 18
- §19: 13 → 1, 14 → 2, 15 → 3, 16 → 4, 17 → 5, 35 → 6, 18 → 7, 19 → 8, 21 → 9, 22 → 10, 26 → 11, 32 → 12, 28 → 13, 31 → 14, 29 → 15, 30 → 16, 33 → 17, 27 → 18, 24 → 19, 25 → 20, 23 → 21, 1 → 22, 2 → 23, 3 → 24, 4 → 25, 5 → 26, 6 → 27, 7 → 28, 8 → 29, 9 → 30, 10 → 31, 11 → 32, 12 → 33
- §20: 17 → 7, 7 → 8, 8 → 9, 9 → 10, 25 → 11, 28 → 12, 29 → 13, 30 → 14, 31 → 15, 32 → 16, 10 → 17, 11 → 18, 12 → 19, 13 → 20, 14 → 21, 15 → 22, 16 → 23, 18 → 24, 19 → 25, 20 → 26, 21 → 27, 27 → 28, 22 → 29, 23 → 30, 24 → 31, 26 → 32
- §21: 19 → 9, 20 → 10, 21 → 11, 23 → 12, 25 → 13, 26 → 14, 9 → 15, 10 → 16, 11 → 17, 12 → 18, 13 → 19, 14 → 20, 15 → 21, 24 → 22, 16 → 23, 17 → 24, 18 → 25, 22 → 26
- §22: 19 → 13, 13 → 14, 14 → 15, 15 → 16, 16 → 17, 17 → 18, 18 → 19
- §23: 33 → 21, 21 → 22, 22 → 23, 23 → 24, 24 → 25, 25 → 26, 26 → 27, 27 → 28, 28 → 29, 29 → 30, 30 → 31, 31 → 32, 32 → 33
- §24: 26 → 25, 27 → 26, 28 → 27, 29 → 28, 30 → 29
- §26: 10 → 8, 8 → 9, 9 → 10
