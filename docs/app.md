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
| installed app | the app opened from its own icon, in a window of its own | §12 |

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

- **APP-3.1** The **device datasets** are each dataset this browser holds or reaches through a cluster. The core's
  `DatasetManager` keeps them, and which of them are **open**, in order, with the one **in front**: the device's own
  state, kept beside its registry and never replicated (`dataset.md` DS-29.3), so a reload opens the same ones, the
  same one in front. Each open dataset is its own core, and its app its own view, so several run at once; only the
  one in front shows. While more than one is open, a small bar on top holds a tab for each, named by its app's title,
  with the start of its id where two read the same; a tab puts its dataset in front. With one open there is no bar.

  ```json
  _local/device-state → { "open": ["8b0c…", "41fe…"], "active": "41fe…" }
  ```
- **APP-3.2** On a device that holds none, the first visit **creates** one in this browser (`createDataset`), with the
  recommended template (DS-28.6), and opens it: the onboarding. Its one node is trusted until it is attached (CL-1.6).
  Another dataset comes to the device by joining one from an invitation (§7).
- **APP-3.3** **Forgetting** a dataset removes it from this browser after the person confirms, saying what is lost:
  for a dataset that is not attached, all of it. A member that leaves first (`core.leave()`) is offered.
- **APP-3.4** Opening a dataset shows its app neuron (DS-23.31). Its cloud switch attaches it to an orchestrator
  (`core-ui.md` UI-7.1), and the member the manager gives takes its place, in the same tab.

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

- **APP-7.1** A **join link**, `#/join?orchestrator=<url>&<kind>=<token>`, opens the join screen, the app's own, over
  the app, once the device's datasets are open (a first visit makes its dataset as always, APP-3.2). The app gives its
  invitations out as join links of its own address, and reads an orchestrator's invitation URL alike. It asks the
  orchestrator what the invitation is for (`POST /invitations/<token>`) before anything else, and says when it is used
  or expired. When this device already has a node of that cluster, it goes back to the app's address, `/`, and does
  nothing else. Done or cancelled, the address is the app's own again. The core's `DatasetManager` joins (`join`).

  ```
  https://app.example.org/#/join?orchestrator=https%3A%2F%2Forch.example.org%2Fabc123&invite=Zq…
  ```
- **APP-7.2** A **user invitation** (`invite`) asks for a username and a password, typed twice, and creates the user
  (`POST /clusters/<id>/users`). The app then logs in once, makes a device link for this browser, and joins with it,
  so this device is a node the new user owns and the person ends on their dataset, in a tab of its own beside the
  others, in one flow.
- **APP-7.3** A **device link** (`link`) asks for nothing, and joins this browser as a node of the user who made it
  (`joinDataset`), keeping a copy.
- **APP-7.4** A **trusted-node invitation** (`trust`) cannot be used by a browser (CLI-5.4): the app says so.
- **APP-7.5** A **dataset invitation** (`add`) asks for the first admin's username and password, makes a new dataset
  of the template in this browser, and attaches it (§6), in a tab of its own.

## §8 Invitations

- **APP-8.1** The **Invitations** screen of a cluster lists its live invitations (`GET /clusters/<id>/invitations`):
  an admin sees all of them, and a user their own device links. Each shows its kind, its maker, and when it expires,
  and can be ended (`DELETE`).
- **APP-8.2** A user makes a device link; an admin also makes user and admin invitations, dataset invitations where
  the operator lets admins (CLI-2.5), and trusted-node invitations. Each is made through the orchestrator's API alone,
  with the password of the user who owns this node, asked each time (`core-ui.md` UI-7.3, `makeInvitation`), and is
  shown once, never written to the dataset: as this app's join link to copy, or for a trusted node as the command that
  starts it with the CLI (`nodeCommand`, CLI-7.1).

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

## §12 Installing

- **APP-12.1** The app can be **installed**: its manifest names it Minderal, opens it at its start in a window of its
  own, and gives its icon, the nodes of its mark in its green, as SVG for any size, as PNG at 192 and 512 px, as a
  512 px one a launcher may cut to its own shape, the mark inside the circle that always shows, and at 180 px on an
  opaque background for iOS.

  ```json
  { "id": "/", "name": "Minderal", "start_url": "/", "scope": "/", "display": "standalone",
    "icons": [{ "src": "icons/icon.svg", "sizes": "any" }, { "src": "icons/maskable-512.png", "sizes": "512x512", "purpose": "maskable" }] }
  ```
- **APP-12.2** Installed or not, the app is drawn to the edges of the screen, and keeps what it shows clear of a notch,
  rounded corners and a home bar. The window around it, a title bar or a phone's status bar, takes the background of
  the theme shown, and the system's light or dark one until a theme is shown. Pulling past the top of the app neither
  reloads it nor shows what is behind it.
- **APP-12.3** The app is **kept on the device**: once built, every file of a build is cached the first time it opens,
  so it opens without a network, at any of its addresses, with the datasets the device holds (DS-3.2). Only its own
  files are kept: what a dataset reaches, a cluster or an orchestrator, always goes to the network.
- **APP-12.4** A **new build** is looked for each time the app is shown again, and every hour while it runs. One found
  is kept beside the running one and waits; the app says `A new version is ready`, with **Reload**, which saves what
  waits to be saved (`core-ui.md` UI-4.7), then reloads into it, the build before it gone. It never takes over by
  itself, and a first visit, which has no build before it, says nothing.
- **APP-12.5** The app asks the browser to keep what it stores **for good**, never clearing it to make room: once, at
  the first click or key in it, so a browser that asks the person asks while they are there. What the browser answers
  is what the sidebar shows (`core-ui.md` UI-9.1). Installing the app (APP-12.7) is what makes most browsers keep it.
- **APP-12.6** The app has two **routes**, which it runs once on its app neuron when opened at them, the address then
  going back to `/`:
  - `/new?preset=<def id>` runs `new_of_preset` (DS-28.16). The manifest's shortcut **New note**, held on the app's
    icon, opens `/new?preset=core:widget-note`;
  - `/share?title&text&url` runs `share` (DS-28.17): the manifest makes the app a target of what other apps share,
    which opens it there. The title is the note's name; its text is the text, with the address on a line below unless
    the text holds it already. What is empty is not given.

  ```json
  "shortcuts": [{ "name": "New note", "url": "/new?preset=core:widget-note" }],
  "share_target": { "action": "/share", "method": "GET", "params": { "title": "title", "text": "text", "url": "url" } }
  ```
- **APP-12.7** The app offers to be **installed** from within it, by the sidebar's install button (`core-ui.md` UI-9.2),
  where the browser can install it and it is not installed yet: where the browser has a prompt to install, as
  Chromium does, the button shows it, the browser's own way of offering it kept back until then; Safari has none, and
  the button says how by hand: on iOS and iPadOS `Tap Share, then Add to Home Screen.`, on macOS `In the menu bar,
  choose File, then Add to Dock.` Running installed, once installed, or in a browser that cannot install it, there is
  no button.

## Examples

```
http://localhost:5180/#/join?orchestrator=http://127.0.0.1:7000/q3v7kd2m5x9fjh4tn6pa8wc0rz&invite=Hk2…
```
A join link from an orchestrator started with `--app-url http://localhost:5180`. Luis opens it, chooses `luis` and a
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
- **APP-12.1** A dataset is kept on the device it is used on; an app installed there opens like any other, from its
  own icon, without a browser around it.
- **APP-12.2** A window in the colors of the app reads as part of it.
- **APP-12.3** A dataset already works offline (DS-3.2); an app that needs a network to open would undo that.
- **APP-12.4** A build swapped in under a running page would run one build's code with another's, and could lose what a
  person was writing. Waiting for them keeps both whole.
- **APP-12.5** Until a dataset is in a cluster, the browser's storage is its only copy. Storage the browser may clear
  to make room could take a person's work without a word.
- **APP-12.6** What a person meets in another app is caught where they will look for it, in one step, and a note is
  the kind that holds anything. The Note table lists every note, wherever a person filed it, or none.
- **APP-12.7** A browser hides installing in a menu few people open; the app that warns its storage may be cleared
  (UI-9.1) offers the way to keep it.

## Deferred

- Other runtimes of the app (desktop, mobile).
- Translations of the shell.
- More of the installed app (§12), each where its browsers support it:
  - join links opening the installed app (`handle_links`, or a `web+minderal:` protocol), Chromium only;
  - opening `.md` files with the app (`file_handlers`), each into a `core:widget-markdown`, desktop Chromium only;
  - sharing a note out to other apps (`navigator.share`);
  - screenshots and a description in the manifest, for the richer install dialog of Chromium;
  - an app badge (`setAppBadge`), once there is something to count;
  - push notifications, which wait for a push service and its capability (`capabilities.md`);
  - syncing in the background, while the app is closed (Background Sync), Chromium only and limited; a copy syncs
    while the app is open (`cluster.md` CL-4.5);
  - files and pictures shared in, which wait for `storage@1` (DS-4.5).

## Open questions

None.
