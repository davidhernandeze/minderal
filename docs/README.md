# Minderal documentation

Specifications precise enough that any implementation written from them behaves the same.
Each document owns one subject and cites the others by rule id.

| document | owns | rule ids | status |
| --- | --- | --- | --- |
| `dataset.md` | what a dataset is, the rules every neuron follows, what every copy guarantees | `DS-` | in progress |
| `cluster.md` | how copies of a dataset find each other, exchange writes, and publish them | `CL-` | in progress |
| `core-ui.md` | the engine that shows a dataset on one runtime: themes, safe rendering, drawing, sizes and grids | `UI-` | in progress |
| `grid-cases.json` | the cases every core's grid calculator gives (`dataset.md` DS-23.51) | none | binding |
| `capabilities.md` | what a node can do beyond holding a copy, such as storing files | `CP-` | scope only |
| `workshop.md` | progress through `../datasets_a_human_perspective.md`, point by point | none | working ledger |
| `implementation.md` | the phases that turn these specifications into `../core` and the web renderer in `../app` | none | working ledger |

Source of intent: `../datasets_a_human_perspective.md`, written by a human and left unchanged.

## Rules shared by every document

The rules in `dataset.md` §0 apply to every specification here: RFC 2119 words, stable rule ids
with the document's prefix, the section layout (rules, Examples, Rationale, Deferred, Open
questions), evolution under its own rules with coherence checked across all documents, and ids
never reused.
