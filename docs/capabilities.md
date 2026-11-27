# Capabilities specification

What a node can do beyond holding a copy of a dataset, and how other nodes use it. Rule ids use
the prefix `CP-`. Document conventions follow `dataset.md` §0.

This document has no rules yet.

## Scope

- **disk**: storing binary content (files) referenced by neurons (DS-4.5). Intended for desktop,
  CLI and server nodes.
- What asynchronous functions (`dataset.md` DS-24.24) reach, and the permissions they need (DS-24.29).
- How a node announces a capability, and how a node without it uses another node's.

The current implementation in `../core` (`fetch`, `serve`, `database`) is reference material for
this document, not a constraint on it.
