# Capabilities specification

What a node can do for others beyond holding a copy of a dataset, how a capability is defined, offered and asked for,
and the capabilities of the core library. Rule ids use the prefix `CP-`. Document conventions follow `dataset.md` §0.

Nodes, trust and who writes the cluster's records are `cluster.md`; how a node is started and given capabilities is
`cli.md`; who may write what is `dataset.md` §27.

## Terms

| term | meaning | defined in |
| --- | --- | --- |
| capability | something a node does for others, named by a versioned id such as `fetch@1` | §1 |
| contract | what a capability takes, gives and fails with, fixed for its id | §1 |
| implementation | the code of a runtime that performs a contract | §1 |
| target | the node a capability is asked of, named by its `core:node` neuron | §2 |
| session | a user's login on a node, held by a token | §4 |
| secret | a `core:secret` neuron, whose value only `secrets@1` nodes hold | §5 |

## §1 Contracts

- **CP-1.1** A **capability** is named by an id `<name>@<major>`, such as `fetch@1`. Its **contract** says what it
  takes, what it gives, the errors it fails with, and the core definitions it adds. A contract never changes once
  published: a different contract is a new major, which a node MAY offer beside the old one.
- **CP-1.2** Contracts are part of the core library (DS-10.2). An **implementation** is code of a runtime, such as the
  browser or the CLI, that comes with that runtime's release. A core MUST NOT load an implementation from a dataset, a
  peer or the network (DS-13.1, DS-13.2): a capability is extended by a new contract or major, in a release.
- **CP-1.3** A node offers a capability only when its runtime implements it, its operator enabled it (`cli.md`), and its
  `core:node` neuron enables it (`cluster.md` CL-1.9). `acl@1` and `secrets@1` are offered only by trusted nodes
  (CL-1.6).
- **CP-1.4** Every call of a capability ends in one of: its result; an error of its contract; `unavailable`, when no
  node that offers it is online or the target is not (CL-11.3); `timeout`, when it takes longer than its caller
  allowed (DS-24.27); or `not_permitted` (§2). A failure inside an implementation ends that call alone, never the node,
  and its error says nothing of a secret (§5).
- **CP-1.5** A contract's arguments and results are JSON, with bytes as a stream after it (the current wire), and are
  checked on arrival: a call whose arguments break its contract fails with `not_valid`, and nothing of it runs.

## §2 Asking a capability

- **CP-2.1** `core:function-ask` is an asynchronous core function (DS-24.24) with the parameters `@capability`
  (`core:capability-id`, such as `fetch@1`), `@on` (a `core:node`, nullable) and `@args` (`core:primitive`, the
  capability's arguments). Its result is the capability's result, read as a value (DS-24.9).
- **CP-2.2** With `@on`, the call goes to that node, directly or through the orchestrator's relay (CL-3.3). Without it,
  it goes to a node that offers the capability, the publisher first, then by how well each answered before.
- **CP-2.3** A call is **permitted** when the author running it has a role that the target's `core:capability`
  neuron lists in `@used_by_roles`, or the list is absent; otherwise it fails with `not_permitted`. That neuron, which an
  admin's choices write (`system`), is the permission DS-24.29 asks for: the target's operator and the cluster's admin
  gave it. The author is the calling node's owner, as the orchestrator knows that node by its token; only a trusted
  node names another author (CL-6.8).
- **CP-2.4** The step's paths and templates are evaluated where the step runs, before the call, except what the
  contract says its node evaluates: a secret's value (§5) is put in by the target.

## §3 The core's capabilities

- **CP-3.1** The core library defines these contracts:

  | id | what it does | who offers it |
  | --- | --- | --- |
  | `database@1` | answers the CouchDB API of a copy (CL-4.1) | holders |
  | `serve@1` | accepts connections on an endpoint (CL-3.1) | the CLI |
  | `fetch@1` | makes an HTTP request, and gives its response as it arrives | the CLI |
  | `spawn@1` | starts a node process of the CLI for a cluster (`cli.md`) | CLI orchestrators |
  | `acl@1` | users, passwords and sessions (§4) | trusted nodes |
  | `secrets@1` | secret values (§5) | trusted nodes |
  | `storage@1` | binary content of neurons (DS-4.5) | deferred |
  | `scheduling@1` | runs a function at its times, on one node (DS-24, deferred) | deferred |

## §4 acl@1

- **CP-4.1** An `acl@1` node keeps a **hash** of each user's password as a system record on that node alone, never in
  the `core:user` neuron and never replicated: scrypt, with N 2^15, r 8 and p 1, a random salt of 16 bytes per user,
  and the cluster's **key** as a pepper. The key is 32 random bytes made when the cluster is created, a secret (§5)
  that only `acl@1` and `secrets@1` nodes hold.
- **CP-4.2** `login(username, password)` gives a **session token** (32 random bytes, base64url) that lasts one hour and
  a renewal token that lasts 30 days, or fails with `not_permitted` after a fixed wait, the same for a wrong username or
  a wrong password. Tokens are kept hashed (SHA-256). `renew(renewal)` gives a new pair for a live renewal token and
  ends it; `logout(token)` ends a session and the renewal token given with it.
- **CP-4.3** `create_user`, `remove_user`, `set_password` and `set_roles` change users. Only an admin calls them, but a
  user calls `set_password` for themselves. Each has `system` write the `core:user` neuron (CL-1.8); removing a user
  ends their sessions and removes their nodes (CL-12.4).
- **CP-4.4** `check(token)` gives the user of a live session token, for the orchestrator and for other nodes to accept
  a request (`cli.md`).
- **CP-4.5** Hashes and sessions are copied between `acl@1` nodes over their own calls, never through the dataset. A
  cluster has at least one `acl@1` node: its main node (CL-1.7).

## §5 secrets@1

- **CP-5.1** A **secret** is a `core:secret` neuron, with a `name` and a `description`, written by `system`
  (DS-27.6). It replicates, so flows can name it. Its **value** is a system record on `secrets@1` nodes alone, encrypted
  at rest with AES-256-GCM under a key of that node, and never written to a neuron, a log, an error or a report.
- **CP-5.2** `core:secret` converts to `core:secret-value`, a key of its `@to` given by code, which only a node offering
  `secrets@1` evaluates; anywhere else the conversion fails with `not_permitted`. A step that needs a value runs on such
  a node (CP-2.1, `@on`).
- **CP-5.3** `set_secret(name, value)` and `remove_secret(name)` are called only by an admin. No call gives a value back.
- **CP-5.4** A new `secrets@1` node receives the values from another only after an admin approves it, over their own
  call, encrypted in transit for that node's own key (X25519, then AES-256-GCM), so the orchestrator that relays them
  cannot read them; until then it holds none.

## Examples

```json
{ "@fields": { "cluster": "core:cluster", "api_key": "core:secret", "items": "core:integer" },
  "@functions": { "sync": { "@extends": "core:async-function", "@steps": [
    { "@extends": "core:function-ask()", "@capability": "fetch@1", "@on": "${cluster.main_node}",
      "@args": { "url": "https://api.example.com/v1/items",
                 "headers": { "Authorization": "Bearer ${api_key.core:secret-value()}" } },
      "@result": "answer" },
    { "@extends": "@set()", "@values": { "items": "${answer[\"json\"][\"items\"]}" } } ] } } }
```
A function that asks the main node to fetch, with a secret it puts in itself (CP-2.4, CP-5.2), and keeps what came
back: a result is read as a value, `fetch@1`'s as its `status`, `headers`, `body` and, when the body is JSON, `json`.
Run on a phone, a step that tried to read the value there fails with `not_permitted`.

```json
{ "_id": "data:…fetch-main", "@extends": "core:capability", "id": "fetch@1", "enabled": true,
  "@used_by_roles": ["admin", "integrations"], "@created_by": "system", "@updated_by": "system" }
```
The main node's `fetch@1`: users with the roles `admin` or `integrations` may ask it (CP-2.3).

```json
{ "_id": "data:…example-key", "@extends": "core:secret", "name": "example_key",
  "description": "API key of example.com", "@created_by": "system", "@updated_by": "system" }
```
A secret as every copy holds it: no value.

## Rationale

- **CP-1.2** Code that arrives with data is code nobody reviewed (DS-13.1). A release is reviewed once, and every node
  of it does the same.
- **CP-1.4** A capability fails in a known way, so a function can say why, and one bad call takes nothing else down.
- **CP-2.3** A capability may reach outside every device of the cluster; the people who answer for that are the
  target's operator and the cluster's admin.
- **CP-4.1** A hash on every device could be attacked on any of them; on trusted nodes alone it is where its operator
  keeps it.
- **CP-5.2** A value that never leaves its node cannot leak from a device that only names it.

## Deferred

- `storage@1`: where binary content is kept, and how a neuron reaches it (DS-4.5).
- `scheduling@1`: how an author writes a schedule, and how one node runs each time of it.
- Push notifications.
- Login with something other than a password.

## Open questions

None.
