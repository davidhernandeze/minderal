# Cluster specification

How copies of a dataset find each other and exchange writes, and how a write is published. Rule ids use the
prefix `CL-`. Document conventions follow `dataset.md` §0.

This document satisfies the guarantees `dataset.md` places on copies: DS-3.1 to DS-3.6, DS-18.12, DS-20.4,
DS-20.18 to DS-20.22, DS-22.12 and DS-24.20.

## Terms

| term | meaning | defined in |
| --- | --- | --- |
| node | a running core that takes part in a dataset | §1 |
| orchestrator | the one node that admits the others and keeps the cluster document | §1 |
| member | any other node | §1 |
| holder | a node that holds a copy (DS-3.1) | §1 |
| cluster document | the record of the nodes of a dataset, and of its publisher | §1 |
| channel | a long-lived response through which the orchestrator reaches a node that accepts no connections | §3 |
| change notice | a message saying that a copy changed, and where its changes feed is | §4 |
| publisher | the one copy that publishes writes | §6 |
| leaf | a revision of a neuron that no other revision in the copy follows | §5 |
| ending a branch | writing a deletion on top of a leaf, so that it no longer competes to be current | §6 |
| group | writes that are published together, or not at all | §8 |
| system document | a system record (DS-4.3) that replicates with the neurons | §1 |

## §1 Nodes

- **CL-1.1** A **node** is a running core that takes part in a dataset. Each node has a node id, given when it
  joins and never given to another node of the dataset.
- **CL-1.2** A dataset has exactly one **orchestrator**, at first the node that created it. Every other node is a
  **member**.
- **CL-1.3** A node is a **holder** when it holds a copy of the dataset, and otherwise holds none (DS-3.1). The
  orchestrator MAY hold none: it then holds only the cluster document, and relays (CL-3.3).
- **CL-1.4** The **cluster document** records, for each node: its id, its role, the name a person gave it, its
  runtime, its core version, the capabilities it can perform for others, where other nodes reach it when it
  serves, when it joined and when it last announced itself. It also records the publisher (CL-6.1). Only the
  orchestrator writes it.
- **CL-1.5** A **system document** is a system record (DS-4.3) that replicates with the neurons, to every holder.
  The cluster document, group records (CL-8.2) and purge records (CL-9.1) are system documents. Their ids start
  with `_design/` or `sys:`, so no neuron id is ever one of them (DS-8.4). No read of neurons returns them.

## §2 Joining

- **CL-2.1** A node joins a dataset by asking its orchestrator. The orchestrator admits it, gives it a node id,
  records it in the cluster document, and answers with the dataset's id and the cluster document.
- **CL-2.2** A node that joins as a holder copies the whole dataset from the publisher, or, when the
  publisher cannot be reached, from another holder, before it serves a read (DS-3.1).
- **CL-2.3** A node tells the orchestrator when what CL-1.4 records about it changes, such as its name or where it
  is reached. The orchestrator records it, and tells every node (CL-3.2).

## §3 Reaching nodes

- **CL-3.1** A node that **serves** accepts connections, and other nodes reach it directly where the cluster
  document says. A node that does not, such as a browser, keeps a **channel** open to the orchestrator: a
  long-lived response that carries presence (§11), changes to the cluster document, change notices (§4) and the
  requests relayed to it. It answers with plain requests.
- **CL-3.2** The orchestrator tells every node through its channel, or its endpoint, when the cluster document
  changes.
- **CL-3.3** The orchestrator **relays** a request to a node by its node id, to its endpoint or down its channel,
  and the answer back. A node reaches every other node directly, or through the orchestrator.
- **CL-3.4** A core without a copy (DS-3.1) sends each read and write to a holder that is online, the publisher
  first. A holder that makes a write for it makes it as its own (§6).

## §4 Exchanging writes

- **CL-4.1** Holders exchange writes with the replication protocol of CouchDB 3: revision trees, `_revs_diff`,
  `_bulk_docs` with `new_edits` false, `_changes` and `_bulk_get`. A revision keeps its id wherever it goes (CL-5.3).
- **CL-4.2** Each holder pushes its own writes to the publisher as it makes them, and pulls from the publisher.
  While the publisher cannot be reached, holders MAY exchange writes with each other directly (CL-6.6).
- **CL-4.3** A holder that applied writes to its copy, its own or pulled ones, sends a **change notice**: the ids
  of the neurons that changed, and the position of its changes feed. It is sent by that holder alone, never by one
  that relays it, so each change is told once by each copy that applies it. A notice MAY name no neuron, to say
  only where a copy is.
- **CL-4.4** A holder that receives a change notice pulls from the copy that sent it, and every pull resumes from
  where the last one from that copy ended.
- **CL-4.5** A holder that was offline pushes what it wrote and then pulls, before it sends a change notice
  (DS-3.2).

## §5 Revisions and write time

- **CL-5.1** A **revision id** is `<generation>-<time><hash>`:
  - `generation`: 1 for a neuron's first revision, and the generation of the revision it follows plus one;
  - `time`: 12 lowercase hexadecimal digits, the milliseconds since 1970-01-01T00:00:00Z at which the core
    wrote it (CL-5.2);
  - `hash`: 24 lowercase hexadecimal digits, the first 96 bits of the SHA-256 of the revision it follows (empty for
    the first), a newline, `1` for a deletion or `0` otherwise, a newline, and the canonical JSON of the content.

  With 36 digits after the generation, such an id is never one of the 32 that CouchDB and PouchDB make.
- **CL-5.2** The time of a write is the clock of the core that wrote it, but never earlier than one millisecond
  after the time of the revision it follows. That time is when the neuron was last written (DS-20.4), and a neuron
  instance gives it.
- **CL-5.3** A core stores a revision received from another copy with the id it has (CL-4.1). A revision id of
  another form, such as one CouchDB made before this document, has no time: DS-20.4 gives `null` for it.
- **CL-5.4** A **leaf** is a revision of a neuron that no other revision in the copy follows. A leaf that is a
  deletion ending a branch (CL-6.3) does not compete to be current.

## §6 Publishing

- **CL-6.1** The **publisher** is one copy: the orchestrator's when it holds one, and otherwise the holder the
  orchestrator names in the cluster document. The orchestrator MAY name another holder only once that holder has
  pulled every write the publisher published.
- **CL-6.2** A write is **published** (DS-3.4) when the publisher stores it as the current revision of its neuron,
  and published writes are in the order it stores them. A write that a holder receives from the publisher is
  published.
- **CL-6.3** When the publisher receives a revision of a neuron that neither follows nor precedes the neuron's
  current published revision, it MUST **end its branch**: write a deletion on top of that revision's leaf, in the
  same request that stores it. The ending replicates like any write, so the published revision stays current on
  every copy. Every write of the ended branch since the last revision it shares with the published one is
  superseded (DS-3.5).
- **CL-6.4** When revisions of a neuron that do not know of each other, none of them published, reach the publisher
  in one request, it publishes the oldest (DS-3.6): the earliest time, and, at the same time, the smaller revision
  id compared by code point. It ends the branches of the others. A revision without a time (CL-5.3) comes after
  every one that has one.
- **CL-6.5** A copy that holds several leaves of a neuron that compete (CL-5.4) reads as current the one it
  received from the publisher, and, when it received none of them from it, the one CL-6.4 would publish.
- **CL-6.6** Holders that exchange writes while the publisher cannot be reached settle what they hold by CL-6.5,
  and end no branch. What they settle is not published until it reaches the publisher, which applies CL-6.3 and
  CL-6.4.
- **CL-6.7** Only the publisher publishes, so two groups of copies apart never both publish. A wrong clock changes
  only which of two unpublished writes is published first (CL-6.4), never the order of published ones.

## §7 Superseded writes

- **CL-7.1** A core learns that a write it made is **superseded** (DS-3.5) when the publisher ends its branch, or
  when a revision received from the publisher that does not follow it becomes current (CL-6.5).
- **CL-7.2** The copy that made the write MUST then keep it as a system record, outside the neurons and on that
  copy alone: the neuron's id, the superseded revision's id, the id of the revision it followed, its time, its
  content, the id of the revision that superseded it, and when it learned it. A write made for a core without a
  copy (CL-3.4) is kept by the holder that made it.
- **CL-7.3** A core MUST report each superseded write when it learns of it, and MUST be able to list the ones it
  keeps. A run reports what of it was superseded (DS-24.20).
- **CL-7.4** An author **merges** a superseded write by updating the neuron's current revision. A core MUST give,
  for each superseded write it keeps, its content, the current content, and the content of the revision they both
  follow. It keeps the record until an author dismisses it, or until the neuron is purged (DS-20.21).

## §8 Groups

- **CL-8.1** The writes that DS-18.12 and DS-22.12 publish together form a **group**. A core makes the writes of a
  group on its copy in one storage request, all with the same time, or none of them.
- **CL-8.2** A group is recorded by a **group record**, a system document `sys:group:<uuid>` that lists the neuron id
  and revision id of each of its writes, in the order DS-18.12 gives them. A core stores it just before its writes, in
  a request of its own, so every copy stores it first. A record whose writes never come holds nothing back.
- **CL-8.3** The publisher publishes the writes of a group only once it stores all of them, and then all
  together. While it lacks some, it publishes none of them, and their neurons read as their published revisions. When
  any of them would be superseded, it ends the branches of all of them (CL-6.3).
- **CL-8.4** The publisher drops a group record once it publishes or supersedes the group, and every holder drops
  it when that reaches it.

## §9 Purging

- **CL-9.1** Purging a neuron (DS-20.21) writes a **purge record**, a system document `sys:purge:<neuron id>`, in
  the same group as the deletions that end the neuron's branches on the copy. The publisher publishes a purge by
  writing its record again with `"published": true`. Purge records are never removed.
- **CL-9.2** The publisher publishes a purge only when the neuron's current published revision is a deletion
  (DS-20.21). Otherwise it ends the purge record's branch, and the purge is superseded (DS-20.22): the copy that
  purged reads the neuron again as the publisher published it, and keeps no superseded write for a purge.
- **CL-9.3** A holder that stores a purge record marked published removes every revision of the neuron, superseded
  writes included, and from then on refuses every revision of that neuron it receives (§10). A record not marked
  is not yet published, though a pull from the publisher may show it. A copy that was away
  for any time receives the purge record before, or with, any revision of the neuron, so none brings it back.

## §10 Received writes

- **CL-10.1** A holder MUST refuse a received document that holds a key DS-5.5 forbids, where it enters and before
  anything stores or copies it, and MUST record its id and revision as refused (DS-13.6). It answers a push of it
  with an error for that document alone.
- **CL-10.2** A holder MUST refuse a received revision of a neuron that it holds a published purge record for.
- **CL-10.3** A refused document is not stored, so the copy does not hold its revision. A holder MAY pull it again,
  and refuses it again.

## §11 Presence

- **CL-11.1** A node is **online** while its lease holds: it sends the orchestrator a heartbeat at least every
  10 seconds, and its lease lasts 30 seconds after the last one. The orchestrator is online while it answers.
- **CL-11.2** The orchestrator tells every node, through its channel or its endpoint, which nodes are online, each
  with when it came online, and whether the orchestrator holds a copy.
- **CL-11.3** A core reports a capability unavailable when no node that can perform it is online (CL-3.4).

## Examples

Shortened revision ids keep the time and drop most of the hash. Times are in hexadecimal milliseconds.

```json
{ "_id": "data:…lamp", "_rev": "2-0193a7c20000-aa…", "@extends": "def:…item", "price": 12 }
```
The lamp as published. The desk is the publisher; Ana's phone is offline.

```json
{ "_id": "data:…lamp", "_rev": "3-0193a7c3e000-b1…", "price": 14 }
{ "_id": "data:…lamp", "_rev": "3-0193a7c2f000-c7…", "price": 13 }
```
The desk publishes the first; the phone writes the second offline, earlier. When the phone pushes, the desk ends
the second's branch (CL-6.3), though it is older: the first published wins (DS-3.5). The phone keeps its write:

```json
{ "neuron": "data:…lamp", "rev": "3-0193a7c2f000-c7…", "follows": "2-0193a7c20000-aa…",
  "time": "2026-11-28T10:12:03.000Z", "content": { "@extends": "def:…item", "price": 13 },
  "superseded_by": "3-0193a7c3e000-b1…", "learned_at": "2026-11-28T11:40:00.000Z" }
```
A system record on the phone alone (CL-7.2), until Ana merges it or dismisses it.

Two phones, both away from the desk, each change the lamp and then sync with each other (CL-6.6): both read the
older write as current, and end no branch. When either reaches the desk, the desk publishes the older one, unless
it published another meanwhile (CL-6.4, CL-6.3).

```json
{ "_id": "sys:group:7c1e…", "writes": [
  { "id": "data:…address", "rev": "1-0193a7c40000-d2…" },
  { "id": "data:…person", "rev": "5-0193a7c40000-e9…" } ] }
```
A saving that created an address and set it on a person (DS-18.12). The desk publishes both once it holds both.
When the person's write is superseded, so is the address's.

```json
{ "_id": "sys:purge:data:…lamp", "published": true }
```
The lamp was deleted and then purged, and the desk published the purge. A tablet that was away for a year pulls this record, removes the lamp, and
refuses the revision of it that it would have pushed (CL-9.3, CL-10.2).

## Rationale

- **CL-1.2, CL-6.1** One orchestrator and one publisher keep publication a matter of one copy's order, which every
  other copy can learn by pulling from it. A dataset that outgrows one publisher is a later concern.
- **CL-4.1** The CouchDB protocol already carries revision trees, conflicts and checkpoints, and runs in browsers
  and servers alike.
- **CL-5.1** A time inside the revision id travels wherever the revision does, and needs no record of its own. With
  the generation first and the time next, comparing ids of one generation by code point compares their times.
- **CL-5.2** A clock that runs behind never makes a write older than what it changes.
- **CL-6.3** Ending a branch is how CouchDB resolves a conflict, and it replicates: every copy sees the same leaf
  current without deciding anything.
- **CL-6.6** Copies that meet away from the publisher still agree on what to show, and leave the decision to it.
- **CL-7.2** The writer is the one who can merge. Keeping its writes on its own copy replicates nothing new.
- **CL-8.3** A saving read half published could be invalid (DS-18.12): a person pointing at an address not yet
  there.
- **CL-9.1** Removing a neuron's revisions replicates nothing; the record is what reaches the copies that were away.

## Deferred

- Who MAY join a dataset, and what a node MAY do: identity, not yet specified.
- Removing a node from a dataset, and a node that never comes back.
- Losing the publisher for good, without a holder that pulled everything it published.
- Compacting revision history, and how long ended branches are kept.
- Encryption between nodes.

## Open questions

None.
