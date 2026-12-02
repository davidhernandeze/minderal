# App specification

The Minderal app: a core UI in the browser (`core-ui.md`) that makes, opens and shows datasets, and takes a person
through every flow of a cluster: attaching a dataset, joining from an invitation, and managing an orchestrator, its
invitations, its clusters and their users. Rule ids use the prefix `APP-`. Document conventions follow `dataset.md`
§0.

What a dataset shows is the dataset's own (`dataset.md` §23); this document says what the app adds around it. Nodes,
trust and publishing are `cluster.md`; tokens, invitations and the control API are `cli.md`; users and secrets are
`capabilities.md`.

## Terms

| term | meaning | defined in |
| --- | --- | --- |
| shell | the app's own screens around a dataset | §1 |
| kit | the components every screen and the renderer are built from | §2 |
| device datasets | the datasets this browser holds or reaches | §3 |
| orchestrator entry | an orchestrator the app knows: its URL, and the operator token when given | §5 |
| join link | an invitation URL built to point at the app (`cli.md` CLI-5.1) | §7 |

## §1 The app

- **APP-1.1** The app is a single-page web app for current browsers, built on `@minderal/core` and Vue. It holds
  every dataset through the core, and stores nothing of a dataset itself (DS-3.1).
- **APP-1.2** It has two parts: the **renderer**, which draws what a dataset's elements are (`core-ui.md`), and the
  **shell**, its own screens: the device datasets, orchestrators, joining, and the management of a cluster. The
  shell reads the dataset's meta neurons live (`cluster.md` CL-1.8) and acts through the control API (`cli.md`
  §3), since its actions are not neuron writes.
- **APP-1.3** Its state is in its address, `#/<screen>…`, so a reload or a link opens the same screen: the open
  dataset, the open neuron within it (UI state, DS-4.6) and the screen of the shell.
- **APP-1.4** Every screen works from 320 px wide up, by the space it has (DS-23.40), and with a keyboard alone.

## §2 The kit

- **APP-2.1** The shell and the renderer are built from one **kit** of components: buttons, inputs, lists, tables,
  forms, dialogs, menus, flags, toasts and the layout of a screen. The renderer draws each core UI definition with
  the component of its kind, and the shell uses the same ones.
- **APP-2.2** The kit takes every color from the theme variables of the open dataset (DS-9, `core-ui.md` UI-5),
  and its lengths from the base size (`core-ui.md` UI-5.1). With no dataset open, it uses the core's own themes, light
  or dark as the device prefers.
- **APP-2.3** The app uses no component library: the kit is the app's own.

## §3 Datasets on this device

- **APP-3.1** The first screen lists the **device datasets**: each dataset this browser holds or reaches through a
  cluster, with its name (the text of its app neuron), whether it holds a copy, its cluster when it has one, and
  whether this node left it (CL-12.2). The core gives the list (`listDatasets`).
- **APP-3.2** **Creating** a dataset makes it in this browser (`createDataset`), with the recommended template
  (DS-28.6), and opens it. Its one node is trusted until it is attached (CL-1.6).
- **APP-3.3** **Forgetting** a dataset removes it from this browser after the person confirms, saying what is lost:
  for a dataset that is not attached, all of it. A member that leaves first (`core.leave()`) is offered.
- **APP-3.4** Opening a dataset shows its app neuron (DS-23.31), and the shell's menu beside it: the dataset's
  cluster screens (§8 to §10) once it has a cluster, and **Attach** while it has none (§6).

## §4 Sessions

- **APP-4.1** The person logs in to an orchestrator with a username and password (`POST /login`), and gets a
  session for each cluster there where they are valid. The app keeps each session token and renewal token for the
  tab's session, and in local storage only when the person chooses "remember on this device".
- **APP-4.2** The app renews a session before it expires (`POST /sessions/renew`), and logs out on request
  (`POST /logout`), forgetting both tokens. A session that is refused sends the person to log in again, and keeps
  the screen they were on.
- **APP-4.3** The shell shows who is logged in to the open dataset's cluster, with their roles, and shows the
  actions of the cluster screens by those roles: an action the person may not take is not shown, and one the
  orchestrator refuses all the same says so.

## §5 Orchestrators

- **APP-5.1** An **orchestrator entry** is an orchestrator's URL (`<base>/<orchestrator id>`) that the person added
  to the app, with its operator token when the person is its operator. Entries are kept as sessions are (APP-4.1).
- **APP-5.2** With the operator token, the app shows the orchestrator's rules, to change them (`PUT /rules`), its
  clusters (`GET /clusters`), and makes dataset invitations (`POST /invitations`), each shown once as a link to copy.
- **APP-5.3** Without one, an entry is where the person logs in (§4) and attaches datasets (§6).

## §6 Attaching a dataset

- **APP-6.1** **Attach** takes a dataset invitation, as a URL or a join link, the first admin's username and
  password, typed twice, and whether the main node holds a copy, and calls `attachDataset` (`cli.md` §6). The app
  says that the browser must stay open until the main node has the copy (CLI-6.4), and shows when it does.
- **APP-6.2** Once attached, the person is logged in as the admin, and the dataset's cluster screens appear.

## §7 Joining from an invitation

- **APP-7.1** A **join link**, `#/join?orchestrator=<url>&<kind>=<token>`, opens the join screen, and so does an
  invitation URL the person pastes there. The app asks the orchestrator what the invitation is for
  (`POST /invitations/<token>`) before anything else, and says when it is used or expired.
- **APP-7.2** A **user invitation** (`invite`) asks for a username and a password, typed twice, and creates the user
  (`POST /clusters/<id>/users`). The app then logs in, makes a device link for this browser, and joins with it, so
  the person ends on their dataset in one flow.
- **APP-7.3** A **device link** (`link`) joins this browser as a node of the user who made it (`joinDataset`), keeping
  a copy unless the person chooses client mode.
- **APP-7.4** A **trusted-node invitation** (`trust`) cannot be used by a browser (CLI-5.4): the app shows the
  `minderal node` command that uses it, to copy.
- **APP-7.5** A **dataset invitation** (`add`) opens Attach (§6), with a dataset to choose from the device datasets
  that are not attached, or a new one.

## §8 Invitations

- **APP-8.1** The **Invitations** screen of a cluster lists its live invitations (`GET /clusters/<id>/invitations`):
  an admin sees all of them, and a user their own device links. Each shows its kind, its maker, and when it expires,
  and can be ended (`DELETE`).
- **APP-8.2** A user makes a device link; an admin also makes user invitations, with the roles they give, and
  trusted-node invitations. Each new invitation is shown once, as its join link to copy and as a QR code (CLI-5.3).

## §9 The cluster

- **APP-9.1** The **Cluster** screen shows its nodes from the `core:node` neurons and the cluster view: each with its
  name, runtime, owner, whether it is trusted, the publisher and the main node, whether it is online and since when,
  and its capabilities with whether each is enabled and who uses it (CL-1.9, CP-2.3).
- **APP-9.2** An admin enables or disables a node's capabilities and sets their roles, approves a `secrets@1` node
  (CP-5.4), removes a node, spawns one on the orchestrator (`spawn@1`), and names another publisher once the one
  before is gone (CL-12.5). A user removes the nodes they own. This node can leave (`core.leave()`).
- **APP-9.3** An admin sees the nodes revoked and why (CL-12.3), the cluster's rules, to change them, and its
  secrets by name and description, to set or remove (CP-5.3). A secret's value is written once, and never shown.

## §10 Users

- **APP-10.1** The **Users** screen lists the `core:user` neurons: each user's username and roles, and the nodes they
  own.
- **APP-10.2** An admin invites a user (§8), changes a user's roles, and removes a user after confirming that their
  nodes are removed with them (CL-12.4). Every user changes their own password, typing the new one twice.

## §11 The inspector

- **APP-11.1** The **inspector** is the app's screen for development: the neurons of the open dataset as stored, their
  states, paths, conversions, parsing and runs, and the cluster as this node sees it. It is reached from the shell's
  menu, and changes nothing the shell or the renderer does.

## Examples

```
http://localhost:5173/#/join?orchestrator=http://127.0.0.1:7000/q3v7kd2m5x9fjh4tn6pa8wc0rz&invite=Hk2…
```
A join link from an orchestrator started with `--app-url http://localhost:5173`. Luis opens it, chooses `luis` and a
password, and ends on the dataset, as a node of his.

```
#/datasets/8b0c…/cluster
```
The Cluster screen of a dataset, which a reload opens again.

## Rationale

- **APP-1.2** Neurons hold what a dataset is; the control API holds what an orchestrator does. The shell shows the
  first and calls the second, and the renderer stays a core UI like any other.
- **APP-2.1** One kit keeps the shell and the dataset alike, and each component is written once.
- **APP-7.2** A person invited to a dataset wants to be in it, not to learn that an account and a device are two
  steps.

## Deferred

- Other runtimes of the app (desktop, mobile), and offline installation.
- Translations of the shell.

## Open questions

None.
