# Nodes and neurons

2018-12-08 to 2019-05-31 · GitLab · 9 commits · 179 to 689 lines ·
[screenshots](minderal-story.html#first-neurons)

The first idea was a node with typed attributes. It became a neuron that synced with CouchDB.

## Milestones

- 2018-12-08 [`8bdfa96`](https://gitlab.com/coworg/minderal/-/commit/8bdfa96c970a4c9c4e31ac53aee0504a7c926830) The project starts as a Vue 2 app.
- 2018-12-21 [`52ba5a5`](https://gitlab.com/coworg/minderal/-/commit/52ba5a520d15a8cfe25d14a8d95e550b96b0609d) First node. It has a name, parents, children and attributes. The sample uses
  three attribute types: `text`, `boolean` and `nodeRef`, a pointer to another node.
- 2019-05-25 [`dc69ef4`](https://gitlab.com/coworg/minderal/-/commit/dc69ef4a68b1c55a45d4a9829112722b2890c86f) PouchDB and CouchDB sync, and the first `Neuron.vue`.
- 2019-05-31 [`32c8e98`](https://gitlab.com/coworg/minderal/-/commit/32c8e982c9cd327180d22fecd2ee7e99cbe91006) A neuron stores `attributes` as a list of names and values.

## What lasted

- Sync through PouchDB and CouchDB, used up to the last commit on `main`.
- Attributes, which returned in 2026 with a similar set of kinds: string, boolean and object.
