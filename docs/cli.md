# CLI specification

`minderal`, the program that hosts orchestrators and runs nodes with server capabilities, its control API, its
invitations and tokens, and how it keeps its state. Rule ids use the prefix `CLI-`. Document conventions follow
`dataset.md` §0.

Nodes, trust and publishing are `cluster.md`; what nodes do for others is `capabilities.md`; who writes what is
`dataset.md` §27.

## Terms

| term | meaning | defined in |
| --- | --- | --- |
| operator | whoever runs an orchestrator; manages the service, not the data of its clusters | §2 |
| orchestrator id | 128 random bits that name an orchestrator in its URL | §2 |
| control API | the REST API of an orchestrator | §3 |
| token | a random secret a request carries to say who makes it | §4 |
| invitation | a single-use token in a URL: to add a dataset, a user, a device or a trusted node | §5 |
| attaching | handing a dataset to an orchestrator, which makes its cluster | §6 |

## §1 The program

- **CLI-1.1** `minderal` is an npm package with a command of that name, for Node.js 22 or later on Linux, macOS and
  Windows. It uses Node.js and its packages alone: no CouchDB, no container runtime and no process manager.
- **CLI-1.2** It runs in one of two **modes**: `minderal orchestrator`, which hosts orchestrators (§2), and
  `minderal node`, which runs one node of one cluster (§7).
- **CLI-1.3** Every process keeps its state under the directory `--data` names, `./minderal-data` by default, and logs
  to a file there, one per node.

## §2 The orchestrator

- **CLI-2.1** An orchestrator process has an **orchestrator id**: 128 random bits, written as 26 lowercase base32
  characters, made when it first starts and kept from then on. The id is not a credential: every call of the control
  API needs a token (§4).
- **CLI-2.2** On its first start an orchestrator holds no cluster. It makes the **operator token**, and a dataset
  invitation (§5), and prints both once. `minderal orchestrator token --reset` makes a new operator token, and
  `minderal orchestrator invite` a new dataset invitation.
- **CLI-2.3** An orchestrator MAY host several clusters, each with its own main node (CL-1.7).
- **CLI-2.4** An orchestrator holds no copy of a dataset (CL-1.3). For each cluster it keeps the cluster document
  (CL-1.4), relays (CL-3.3) and spawns local nodes (`spawn@1`).
- **CLI-2.5** Its **rules**, which only the operator changes: whether it accepts datasets, whether a main node MAY hold
  a copy, the most clusters, the default `max_nodes_per_user` of a new cluster (CL-1.8), and whether the admins of its
  clusters make dataset invitations too (`admins_invite_datasets`, `false` by default). A request that breaks one
  is refused with `not_permitted`.

## §3 URLs and the control API

- **CLI-3.1** Every route of an orchestrator is under `<base>/<orchestrator id>/`, where `<base>` is where it is
  reached (`--public-url`, or the address it binds). Beyond `localhost`, `<base>` MUST be `https`.
- **CLI-3.4** `--app-url` names where people use the app (`app.md`). An orchestrator never serves the app and
  never redirects to it: it only builds the URLs it gives out to point there (CLI-5.1).
- **CLI-3.2** The **control API** is JSON over HTTP. It allows every origin: tokens travel in the `Authorization`
  header, never in cookies. It answers a request's own origin, with `Access-Control-Allow-Credentials: true`, as a
  browser's database requests come with credentials; the orchestrator sets no cookie, so that gives nothing away.
- **CLI-3.3** Its routes, each with who may call it:

  | route | caller | does |
  | --- | --- | --- |
  | `GET /` | anyone | that the orchestrator exists; nothing about its clusters |
  | `POST /invitations/<token>` | anyone | what an invitation is for, and to which cluster, without using it |
  | `POST /invitations` | the operator | a dataset invitation (CLI-2.2) |
  | `POST /datasets` | a dataset invitation | attaches a dataset (§6) |
  | `POST /login` | anyone | sessions for the clusters where the username and password are valid (`acl@1`) |
  | `POST /sessions/renew` | a renewal token | a new session and renewal token for its cluster (CP-4.2) |
  | `POST /logout` | a session | ends that session and its renewal token |
  | `GET /clusters` | the operator, or a session | the clusters it may see |
  | `GET /clusters/<id>` | the operator, or a session of it | the cluster: its endpoint, its rules, when it was made, and the caller's user and roles |
  | `PUT /rules` | the operator | changes its rules (CLI-2.5) |
  | `POST /clusters/<id>/users/invite` | an admin | a user invitation |
  | `POST /clusters/<id>/users` | a user invitation | creates the user (`acl@1`) |
  | `PATCH`, `DELETE /clusters/<id>/users/<user>` | an admin, or the user for their password | changes or removes a user |
  | `POST /clusters/<id>/link` | a session | a device link, for a node of that user |
  | `GET /clusters/<id>/invitations` | a session | the live invitations of the cluster an admin sees, or the caller's own device links: each by its id, kind, maker, and when it was made and expires, never its token |
  | `DELETE /clusters/<id>/invitations/<invitation>` | an admin, or the user who made it | ends an invitation before it is used |
  | `POST /clusters/<id>/datasets/invite` | an admin, where `admins_invite_datasets` is `true` | a dataset invitation (CLI-2.5) |
  | `POST /clusters/<id>/trusted-nodes/invite` | an admin | a trusted-node invitation |
  | `POST /clusters/<id>/nodes` | an admin | spawns a local node with capabilities (`spawn@1`) |
  | `PATCH /clusters/<id>/nodes/<node>` | an admin | enables or disables a node's capabilities, approves a `secrets@1` node |
  | `DELETE /clusters/<id>/nodes/<node>` | an admin, or the node's owner | removes the node (CL-12.1) |
  | `PUT`, `DELETE /clusters/<id>/secrets/<name>` | an admin | sets or removes a secret (`secrets@1`) |
  | `PUT /clusters/<id>/rules` | an admin | the cluster's rules (CL-1.8) |
  | `GET /clusters/<id>/revoked` | an admin | each node revoked, and why (CL-12.3) |
  | `PUT /clusters/<id>/publisher` | an admin | another trusted holder as the publisher, once the one before is gone (CL-12.5) |

  The routes of `cluster.md` (joining, channels, relays, the CouchDB API) are under `/clusters/<id>/` too, and need a
  node's token.

## §4 Tokens

- **CLI-4.1** A request says who makes it with a **token** in `Authorization: Bearer <token>`: the operator's token, a
  user's session token (`acl@1`, CP-4.2), a node's token, or an invitation (§5). Each is 32 random bytes in base64url,
  kept only as its SHA-256.
- **CLI-4.2** A node's **token** is given when it joins (CL-2.4) and lasts until the node leaves or is removed
  (CL-12.1). Every request of the cluster protocol carries it.
- **CLI-4.3** A user's session reaches the orchestrator as a session token, which it checks with the cluster's
  `acl@1` node (CP-4.4). A password is sent only to `POST /login` and to the routes that set one, and never kept by the
  orchestrator.

## §5 Invitations

- **CLI-5.1** An **invitation** is a single-use token in a URL, `<base>/<orchestrator id>?<kind>=<token>`, or, with
  `--app-url`, `<app-url>#/join?orchestrator=<base>/<orchestrator id>&<kind>=<token>` (CLI-3.4). It lasts 24 hours
  unless its maker gives another time, and is used up by the first request that succeeds with it. Its **id** is the
  first 16 hexadecimal digits of its hash, which names it without giving it.
- **CLI-5.2** There are four kinds, made by different callers, each for one thing:

  | kind | URL | made by | used for |
  | --- | --- | --- | --- |
  | dataset invitation | `?add=` | the operator (CLI-2.2), or an admin where the operator lets admins (CLI-2.5) | attaching a dataset (§6) |
  | user invitation | `?invite=` | an admin | creating a user, with a username and a password the invited person chooses |
  | device link | `?link=` | any user, for themselves | joining a device as a node that user owns, never trusted |
  | trusted-node invitation | `?trust=` | an admin | joining one CLI node as trusted (CL-1.6) |

- **CLI-5.3** A device link is refused once the user owns `max_nodes_per_user` nodes (CL-1.8). It MAY be shown as a
  QR code.
- **CLI-5.4** A trusted-node invitation is used only by `minderal node`, from a runtime that serves; a browser that
  opens it is refused. The node is trusted once it joins, and a `secrets@1` node receives values only after an admin
  approves it (CP-5.4).
- **CLI-5.5** The orchestrator names a node a user owns when it admits it: the user's username, a space, and what
  the device is, by the OS the node says it runs (CL-1.4): `android`, `ios`, `macos`, `pc` for Windows, `chromeos`
  or `linux`; with none of these, `browser` for a browser and `pc` for any other. So a device link Ana made joins
  as `ana android`, and the core that attached as the first admin's, such as `ana macos` (CLI-6.3). A node that no
  user owns keeps the name it announced, such as `main`.

## §6 Attaching a dataset

- **CLI-6.1** A core that holds a dataset and is its own orchestrator (`createDataset`) **attaches** it with a
  dataset invitation: it sends the token, the dataset's id, the first admin's username and password, whether the
  main node holds a copy, and its own node, as joining does (CL-2.1). The orchestrator refuses a dataset it already
  hosts.
- **CLI-6.2** The orchestrator then creates the cluster, whose id is the dataset's id, and spawns its main node, which
  creates the cluster's key (CP-4.1), the admin user, and, once a trusted node holds a copy, the meta neurons (CL-1.8).
- **CLI-6.3** The core that attached becomes a member, owned by the admin, with a node token; the orchestrator's
  cluster document replaces its own. Its copy stays the dataset's only one until a trusted node holds one: the main
  node, which copies it at once, or else the first trusted CLI node to join (CL-6.1).
- **CLI-6.4** Until a trusted node holds a copy, no write is published (CL-11.4): the core that attached SHOULD stay
  online until one does.

## §7 Nodes and processes

- **CLI-7.1** `minderal node '<url>?cluster=<id>&token=<invitation>' [--data <dir>]` runs one node. Its one argument
  is the orchestrator's URL with two parameters, `cluster` and `token`; its one option is `--data` (CLI-1.3). On its first start it joins
  with the invitation and keeps the node token it gets; afterwards it rejoins with that token, and the invitation in
  the URL, used already, is ignored, as is one left out. It holds a copy, with every capability its runtime
  implements but `acl@1` and `secrets@1`, which only a node its orchestrator spawns is given (CLI-7.2).
- **CLI-7.2** An orchestrator spawns its local nodes as child processes of its own, each with `minderal node` and its
  URL (CLI-7.1) and `--data`, its own data directory under the orchestrator's `--data`, and in the environment
  variable `MINDERAL_NODE` a JSON object of what that node is: `name`; `capabilities`; and `copy`, whether it holds one. It restarts a node that stops, after 1 second and then twice as long each time, up to 60 seconds,
  back to 1 second once the node has run for 5 minutes. Stopping the orchestrator stops its nodes, each given 10
  seconds to close.
- **CLI-7.3** A host that keeps the orchestrator itself running (systemd, Docker, a process manager) is the host's to
  choose.

## §8 Persistence

- **CLI-8.1** An orchestrator keeps, under its `--data`: its id, the operator token's hash, its rules, each cluster
  with its cluster document and its local nodes, the hashes of live invitations and node tokens, and why each node was
  revoked (CL-12.3). It uses LevelDB.
- **CLI-8.2** After a restart an orchestrator serves the same clusters at the same URLs, spawns its local nodes again,
  and nodes reconnect with their tokens. Nothing a person did is lost but invitations that expired meanwhile.

## Examples

```
$ minderal orchestrator --data ./orch --public-url https://minderal.example.org
orchestrator id  q3v7kd2m5x9fjh4tn6pa8wc0rz
operator token   (shown once) 0f9Y…
add a dataset    https://minderal.example.org/q3v7kd2m5x9fjh4tn6pa8wc0rz?add=Hk2…
```
A fresh orchestrator (CLI-2.2).

```json
POST https://minderal.example.org/q3v7kd2m5x9fjh4tn6pa8wc0rz/datasets
Authorization: Bearer Hk2…
{ "dataset": "8b0c…", "admin": { "username": "ana", "password": "…" }, "main_node_copy": true,
  "node": { "name": "Chrome on macOS", "runtime": "browser", "capabilities": ["database@1"], … } }
```
Ana's browser attaches her dataset (§6). The main node copies it, and her browser becomes a member she owns.

```
$ minderal node 'https://minderal.example.org/q3v7kd2m5x9fjh4tn6pa8wc0rz?cluster=8b0c…&token=Zt8…'
```
A CLI node joining with a trusted-node invitation (`?trust=Zt8…`), which Ana made as an admin and copied from the
app's `+ Node` (`core-ui.md` UI-7.3). It holds a copy and is trusted.

## Rationale

- **CLI-1.1** One program on any desktop or server, with nothing else to install, is what a proof of concept needs.
- **CLI-2.1** A URL is shared; a token is not. An id that is hard to guess keeps an orchestrator from being found, and
  tokens keep it from being used.
- **CLI-4.1** Tokens kept as hashes are of no use to whoever reads the orchestrator's data.
- **CLI-5.2** Each invitation gives one thing, to whoever its maker may give it to: an operator adds datasets, an
  admin adds users and trusted nodes, a user adds their own devices.
- **CLI-7.2** A node that keeps failing is retried more and more slowly, and one that recovered is treated as new.

## Deferred

- A single executable, once its native dependencies allow it.
- Subdomain URLs (`<orchestrator id>.minderal.com`), with wildcard DNS and certificates.
- Moving a cluster from one orchestrator to another.
- Detaching a dataset from its orchestrator.
- A main node without a copy (CLI-6.1): its admin and meta neurons would wait for the first trusted CLI node with a
  copy. Until then an orchestrator refuses `main_node_copy: false` with `not_available`, and `main_node_copies` is true
  by default (CLI-2.5).

## Open questions

None.
