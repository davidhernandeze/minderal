# Cluster specification

How copies of a dataset find each other and exchange writes. Rule ids use the prefix `CL-`.
Document conventions follow `dataset.md` §0.

This document has no rules yet. It must satisfy the guarantees `dataset.md` places on copies:

- DS-3.1: a core holds a full copy or none, never part of a dataset.
- DS-3.2: a core holding a copy works offline and sends its writes later.
- DS-3.3: copies that have received the same writes hold the same neurons and winning revisions.
- DS-3.14, DS-3.15: the first published write to a neuron wins, and a copy that reconnects adapts to
  what was published meanwhile.
- DS-3.16: between two writes that are not published, the oldest wins. A wrong clock, and two groups
  of copies that each published while apart, must settle the same way on every copy.
- DS-18.19: the writes of one saving are published together.
- DS-22.12: so are deleting, restoring or purging a neuron and its list entries.
- DS-20.11, DS-20.14: deleted neurons replicate like any other. A purge reaches every copy, however
  long it was away, and none brings the neuron back.

## Scope

- Nodes, their roles, and how a node joins a dataset.
- How writes travel between copies, and how a core without a copy reads and writes through one
  that has it.
- Conflicts between copies: how a write is published and which is first, how superseded writes are
  kept and reported.
- Presence and reachability.

The current implementation in `../core` is reference material for this document, not a
constraint on it.
