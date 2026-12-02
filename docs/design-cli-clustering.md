# Design note: the CLI, capabilities and clustering

Refines the user's initial spec (2026-12-01) into a plan with no gaps. Each gap is listed with a recommendation and
what the user decided. When every gap is decided, this note becomes rules in `cluster.md`,
`capabilities.md`, a new `cli.md`, and a few changes to `dataset.md`, and then phases of `implementation.md`.

## 1. What the user asked for

- Capabilities designed to be **extendable** and **fail-safe**.
- A **CLI**: a distributable, multi-platform program that hosts orchestrators and spawns local nodes with server
  capabilities. Node.js technologies only for the proof of concept, no CouchDB.
- A CLI process runs as an **orchestrator** or as a **node** (the user's "slave node"; below, *member node*), which joins
  a cluster by orchestrator URL and cluster id, with the capabilities it is allowed.
- The orchestrator has a REST API (clusters, rules, nodes, users), persists its own state, and starts with no
  clusters. It has a unique id, the first security measure; its URL is shared in trusted environments.
- **Trusted nodes** hold secrets; without an online trusted node the cluster is down. The **main node** is the first
  trusted node, always with `acl` and `secrets`.
- Datasets come to an orchestrator only by **invitation**: a single-use token in a URL. Users and nodes join the same
  way.
- Cluster metadata (cluster, nodes, capabilities, users) are **neurons** of core definitions, written by a `system`
  author; a new **authorization layer** lets only some nodes or users write them, enforced offline by every core and on
  replication, where a forbidden write gets its node removed.
- **Capability targets**: a node is referenced as a neuron, and a capability is asked of it.
- **Secrets**: neurons that replicate, with values that never leave the nodes that hold them.
- **ACL**: users, password hashing with a key made when the dataset is clusterized, endpoints to manage them.

## 2. Where it meets the current specs

| asked | current rule | what changes |
| --- | --- | --- |
| cluster meta as neurons | CL-1.4, CL-1.5: a `_design/cluster` system document only the orchestrator writes | core definitions `core:cluster`, `core:node`, `core:capability`; presence stays out of neurons |
| some neurons writable only by some | DS-1.5: every neuron readable and writable by every widget | DS-1.5 is about widgets; a new identity rule says which *authors* may write what (open: G4) |
| authors | DS-1.6, DS-3.11: authors are users and agents; identity "not yet specified" (DS-24.29, §22 deferred) | identity is specified: users, roles, the `system` author (G3) |
| the orchestrator rejects forbidden writes on replication | CL-6: the publisher's copy settles writes; the orchestrator relays | the check runs where writes are published (G5) |
| secrets do not replicate | DS-3.1, DS-3.3: every copy holds every neuron | the secret *neuron* replicates; its *value* is a system record on trusted nodes (G9) |
| capabilities are extendable | DS-13.1, DS-13.2: no code from a dataset, a peer or the network; no runtime plugins | extendable means versioned capability contracts in the core library, implemented by runtimes shipped as releases (G11) |
| a cluster is down without a trusted node | DS-3.2: a copy works offline | "down" means no joins, logins, secrets or publishing; copies still read and write (G7) |
| a local dataset is uploaded by invitation | `createDataset` makes the creating core its own orchestrator | a core hands its dataset to a remote orchestrator (G13) |
| orchestrator without a copy | CL-1.3, CL-6.1: the publisher is the orchestrator's copy, or a holder it names | the publisher is the main node's copy (G6) |

## 3. Architecture

```
            control API (REST, tokens)              data (CouchDB protocol, channels, relays)
  person ─────────────────────────────▶ ORCHESTRATOR (CLI) ◀──────────────────────────────▶ member nodes
  (browser,                               │ state: clusters, invitations, node tokens,        (CLI, browser,
   minderal.com)                          │ rules; no dataset copy                              desktop)
                                          │ spawns ▼
                                     MAIN NODE (CLI child process, trusted)
                                     acl + secrets (+ fetch, scheduling, …), and, when it holds a
                                     copy, publisher; otherwise a trusted CLI node that joins first
                                     holds the copy and publishes (G6b). Browsers are never trusted.
```

- **CLI**: one program, `minderal`, two modes: `minderal orchestrator` and `minderal node --orchestrator <url>
  --cluster <id> --capabilities …`. The orchestrator spawns and supervises local node processes (the main node, and
  others asked for), and restarts them with backoff.
- **Core** stays the library: datasets, rules, clustering protocol, capability contracts. The CLI is a runtime of it,
  as the browser is.
- **Two kinds of identity**: the *operator* of an orchestrator (manages the service: invitations to add datasets,
  rules, limits), and *users* of a cluster (neurons of the dataset, checked by the main node's `acl`).

## 4. Data model, as neurons

Core definitions, each with a data neuron per thing (examples in §7):

| definition | holds | written by |
| --- | --- | --- |
| `core:cluster` | the dataset's cluster: orchestrator URL, rules (`@max_nodes_per_user`, who may invite) | `system` |
| `core:node` | a node: name, runtime, owner (a user), whether trusted, its capabilities | `system` |
| `core:capability` | a capability a node offers: id (`fetch@1`), enabled by whom | `system` |
| `core:user` | a user: username, roles (names, such as `admin`); **no password hash** (G8) | `system` |
| `core:secret` | a secret's name and description; its value is elsewhere (G9) | `system`, through the API |

Presence, invitations, tokens, password hashes and secret values are **not** neurons: they are system records on the
orchestrator or on trusted nodes.

## 5. Flows

1. **A fresh orchestrator.** `minderal orchestrator --data <dir>` creates its id (128 random bits, base32) and an
   operator invitation, printed once: `https://<host>/<orchestrator id>?add=<token>`. State persists in `<dir>`; a
   restart keeps it.
2. **A dataset comes by invitation.** A core holding a dataset opens the URL (a form in the app, or the CLI): it sends
   the token, the first admin's username and password, and whether the main node holds a copy (G6, G6b). The orchestrator
   checks the token (single use) and its rules (may refuse; may refuse copies), creates the cluster with id = dataset id,
   spawns the main node, which creates the hashing key, the `system` author, the admin user and the meta neurons, and
   syncs the dataset from the uploading core. The uploading core becomes a member (G13).
3. **Logging in.** A person, on minderal.com or any app, gives the orchestrator URL and a username and password. The
   orchestrator forwards them to the cluster's `acl` node, which answers with a session token. Every later request
   carries the token, never the password (G2).
4. **Inviting a user.** An admin calls `POST /<orchestrator id>/clusters/<cluster id>/users/invite` and gets a
   single-use URL `…?invite=<token>`. The invited person opens it, the app checks the token, shows a form for a
   username, a password and whether to keep a local copy; the `acl` node creates the user.
5. **Linking a device.** A logged-in user calls `POST …/clusters/<cluster id>/link` and gets a single-use URL, shown as a
   QR code. The new device opens it, joins as a node owned by that user, within `@max_nodes_per_user`.
5b. **Adding a trusted node** differs from linking a device. Only an admin asks for it:
   `POST …/clusters/<cluster id>/trusted-nodes/invite` gives a single-use token for one CLI node. The node starts with
   `minderal node --orchestrator <url> --cluster <id> --token <token> --capabilities acl,secrets,…`; the orchestrator
   accepts it only from a runtime that serves (never a browser), records it as trusted, and the trusted node that holds
   the cluster's secrets copies their values to it once an admin approves it (G9). A device linked by a user (5) is
   never trusted, whatever capabilities it offers.
6. **A write.** A core checks locally that its author may write the neuron (offline too), and stamps the author (G10).
   The publisher (main node) checks it again when the write arrives; a forbidden write is refused, its branch ended
   (CL-6.3), and the node that sent it is revoked (G5).
7. **Using a secret.** A flow names a `core:secret` neuron; the step that uses it runs on a node with `secrets`
   (capability target, G12), which puts the value in and returns only the result.

## 6. Gaps, each with a recommendation

- **G1 · The URL and the orchestrator id.** *Recommended:* the id is 128 random bits, but it is no credential: every API
  call needs a token. For the proof of concept, path-based URLs (`http://host:port/<id>/…`); subdomains
  (`<id>.minderal.com`) need wildcard DNS and TLS, for the hosted service later. TLS is required beyond `localhost`. **Accepted** (2026-12-01), pending the user's review.
- **G2 · Credentials on each request.** Asking for the admin password on each call is not common; it spreads the
  password. *Recommended:* credentials are exchanged once for tokens: a user's session token (short-lived, renewable),
  a node's token (given at join, revocable), the operator's token (from the operator invitation). `Authorization:
  Bearer` headers, so CORS may allow every origin without cookies. **Accepted** (2026-12-01), pending the user's review.
- **G3 · Identity.** *Recommended:* `core:user` neurons; the `system` author, which only trusted nodes write as; the
  operator outside any dataset. `@triggered_by` (§22) and "who ran a function" (§24) become user ids. **Accepted** (2026-12-01), pending the user's review.
- **G4 · What a user may write.** DS-1.5 says no widget owns a neuron. *Recommended:* keep DS-1.5 for widgets, and add a
  rule for authors: a definition MAY say which roles write its neurons (`@written_by_roles`), the `system` author
  writes `core:cluster`, `core:node`, `core:capability`, `core:user`, `core:role` and `core:secret`, and everything
  else is writable by every user, as today. **Decided** (2026-12-01): roles on definitions, as recommended.
- **G5 · Where forbidden writes are refused.** The orchestrator holds no copy, so it cannot judge a write.
  *Recommended:* every core refuses locally (DS-3.8), and the publisher (the main node) refuses on arrival with the same
  rules, as a step of its settling (CL-6), through a middleware pipe of checks compiled into the core: authorship,
  roles, the cluster's rules. A node whose write is refused as forbidden (not merely superseded) is revoked by the
  orchestrator at the main node's request. **Decided** (2026-12-01): every core, and the publisher, as recommended.
- **G6 · Does the main node always hold a copy?** The publisher must hold a copy (CL-6.1), and so must whoever checks
  writes. *Recommended:* yes, always. **Decided** (2026-12-01): optional, as the user's outline says. A cluster whose
  main node holds no copy needs another trusted node that holds one, to publish and check writes (G6b).
- **G6b · Who publishes when the main node holds no copy.** **Decided** (2026-12-01): to create a cluster without a
  copy on the main node, the first node to join is another CLI node with server capabilities, as a trusted node; it
  holds the copy, publishes and checks writes. A browser node is never a trusted node. What a cluster can do depends on
  which of its nodes are online: without an online trusted node that holds a copy, writes stay unpublished (CL-6.6),
  and without an online `acl` or `secrets` node, logins and secrets wait (G7).
- **G7 · "The cluster is down."** *Recommended:* without an online trusted node, there are no joins, logins, user or
  node changes, secrets, or publishing: writes stay unpublished (CL-6.6) and copies still work offline (DS-3.2). **Accepted** (2026-12-01), pending the user's review.
- **G8 · Password hashes.** Replicating them to every node would let any device try passwords offline.
  *Recommended:* hashes are system records on `acl` nodes only; `core:user` neurons hold no hash. scrypt (built into
  Node.js, no native code) with a per-user salt and the cluster's key as a pepper. **Decided** (2026-12-01): as
  recommended.
- **G9 · Secrets.** *Recommended:* the `core:secret` neuron replicates (so flows can name it); its value is a system
  record on `secrets` nodes, encrypted at rest with a key on that node; trusted nodes copy values among themselves over
  their own channel, and a new `secrets` node needs an admin's approval before it receives them. **Accepted** (2026-12-01), pending the user's review.
- **G10 · Authorship of each write.** To check who wrote a revision, it must say so. **Decided** (2026-12-01): core-set
  keys, like `@created_at` (DS-20.3): `@created_by`, the user who created the neuron, and a record of who made each
  update (G10b). The publisher checks that the node's owner may write as that user. Signing revisions is later.
- **G10b · Who made each update.** **Decided** (2026-12-01): every revision carries a core-set `@updated_by`, the user
  who made that write, which the publisher checks; revision history keeps older authors until compaction. A
  definition MAY ask for a durable history (`@log_updates`): then each update also writes a log entry (DS-22.18) whose
  `@triggered_by` is that user.
- **G11 · Extendable capabilities, without plugins.** DS-13.1 and DS-13.2 forbid code from a dataset, a peer or the
  network, and runtime plugins. *Recommended:* a capability is a versioned contract in the core library (`fetch@1`,
  `secrets@1`): its id, arguments, results, errors and the definitions it adds. A runtime implements it, and the CLI
  ships implementations in its releases. Extending means a new contract or version, in a release. *Fail-safe:* every
  call has a timeout (DS-24.27), typed errors, and a clear "unavailable" (CL-11.3); a node offers only what its
  operator enabled, and sensitive ones (`secrets`, `acl`) need an admin. **Accepted** (2026-12-01), pending the user's review.
- **G12 · Capability targets.** *Recommended:* an asynchronous step names a capability and, optionally, a `core:node`
  neuron (`@on: "${main_node}"`); the core sends it through the orchestrator's relay (CL-3.3) and the result is the
  step's result. Without a node, any node that offers it serves. **Accepted** (2026-12-01), pending the user's review.
- **G13 · Bringing a local dataset.** A dataset made with `createDataset` has its own core as orchestrator.
  *Recommended:* "attaching" makes the remote orchestrator the dataset's orchestrator, the main node its publisher, and
  the local core a member; a dataset may be attached once, and moving it between orchestrators later is deferred. **Accepted** (2026-12-01), pending the user's review.
- **G14 · Several clusters per orchestrator.** Already possible (one endpoint, several datasets). *Recommended:* yes,
  each with its own main node process. **Accepted** (2026-12-01), pending the user's review.
- **G15 · Process management.** pm2, podman and bun each add a dependency or a runtime. *Recommended:* the CLI forks its
  node processes itself (`child_process`), supervises them (restart with backoff, logs per node), and the CLI itself
  runs under whatever the host uses (systemd, Docker, pm2), documented, not required. **Accepted** (2026-12-01), pending the user's review.
- **G16 · Distribution.** *Recommended:* an npm package (`npx minderal`, Node.js 22) for the proof of concept; a single
  executable later (Node.js SEA or `bun build --compile`), once native dependencies (LevelDB) allow it. **Accepted** (2026-12-01), pending the user's review.
- **G17 · The orchestrator's persistence.** *Recommended:* its own small store in `<dir>`: clusters, invitations
  (hashed), tokens (hashed), node registry, rules; LevelDB, already a dependency. **Accepted** (2026-12-01), pending the user's review.
- **G18 · The control API and data channels.** *Recommended:* keep the current data path (CouchDB protocol over HTTP,
  NDJSON channels, relays); the control API is REST under `/<orchestrator id>/…`. WebSockets later, if needed. **Accepted** (2026-12-01), pending the user's review.
- **G19 · Removing nodes and users, and losing the main node.** Deferred in `cluster.md` today. *Recommended:* in scope:
  revoking a node or a user ends their tokens; a second trusted node may take over as publisher (CL-6.1) when the main
  node is lost; losing every trusted node for good is a restore from a backup. **Accepted** (2026-12-01), pending the user's review.
- **G20 · The other capabilities.** `dataset-copy` is `database@1`; `storage` is the `disk` of DS-4.5; `fetch` exists;
  `scheduling` gives DS-24's deferred schedules a single node that runs each time; push notifications later.
  *Recommended order:* acl, secrets, fetch through targets, storage, scheduling. **Accepted** (2026-12-01), pending the user's review.

## 7. Examples

```json
{ "_id": "core:node", "@extends": "core:neuron", "@fields": {
    "@name": "core:string", "runtime": "core:string", "owner": { "@extends": "core:user", "@nullable": true },
    "trusted": { "@extends": "core:boolean", "@default": false },
    "capabilities": { "@extends": "core:list", "@items_extend": "core:capability" } } }
{ "_id": "data:…main", "@extends": "core:node", "@name": "Main node", "runtime": "nodejs", "owner": null,
  "trusted": true, "capabilities": "data:…caps", "@created_by": "system", "@updated_by": "system" }
```
The main node as a neuron. Only `system` writes it (G4), and a write by anyone else is refused by every core and by
the publisher (G5).

```json
{ "_id": "data:…ana", "@extends": "core:user", "username": "ana", "roles": ["admin"], "@created_by": "system",
  "@updated_by": "system" }
```
A user. No password hash: that is a system record on `acl` nodes (G8).

```json
{ "@extends": "core:fetch()", "@on": "${cluster.main_node}", "@url": "https://api.example.com/v1/items",
  "@headers": { "Authorization": "Bearer ${cluster.example_key.core:secret-value()}" } }
```
An asynchronous step that runs on the main node, which puts the secret in (G9, G12).

## 7b. Choices made while writing the rules

- Roles are names on a user (`roles: ["admin"]`), not neurons: `@written_by_roles` lists names. `admin` is the one the
  core knows.
- A secret's value is reached through a conversion of its neuron, `${…api_key.core:secret-value()}`, which only a node
  offering `secrets@1` evaluates; anywhere else it is `not_permitted`. A step that needs it runs on such a node (G12).
- The cluster document (CL-1.4) stays the orchestrator's record for routing; the meta neurons are the dataset's view of
  the cluster, for rules and for UIs, written by `system` on a trusted node that holds a copy.

## 8. Plan, once decided

1. **Spec:** `dataset.md` identity and authorship (G3, G4, G10); `cluster.md` meta neurons, trusted nodes, the
   publisher as main node, revocation (G5–G7, G19); `capabilities.md` contracts, targets, acl, secrets (G8, G9, G11,
   G12); `cli.md` modes, API, invitations, persistence, processes (G1, G2, G13–G18).
2. **Core:** meta definitions and authorship; authorization checks locally and at the publisher; capability contracts
   and targets.
3. **CLI** (`cli/`, a new package): orchestrator mode, persistence, control API, invitations, spawning the main node.
4. **acl** and **secrets** capabilities; login and tokens.
5. The app: attach a dataset by invitation, log in, invite users, link devices (with the UI track).
6. **fetch** through targets, **storage**, **scheduling**.
