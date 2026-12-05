# @minderal/mcp

`minderal-mcp`, an MCP server that lets AI agents connect to Minderal datasets hosted on a `minderal orchestrator`
(`docs/cli.md`), and query, write and author them. It joins a cluster as a node of a user, like a
device would, and every write it makes passes through the core's rules, so a refusal comes back with a code, a rule
id and the path of the value to fix.

For Claude Code, install the plugin in `../plugin` (see `../README.md`): it bundles this server with four skills.

## Run

```sh
cd core && npm install && npm run build      # from the repository's root, once: kit and mcp build against core/dist
cd ../agents/kit && npm install && npm run build
cd ../mcp && npm install
npm start                                    # stdio, from the sources (tsx)
npm run build && node dist/main.js           # or built
```

```
minderal-mcp [--read-only] [--http <port>] [--home <dir>] [--orchestrator <url>]
```

| environment | what |
| --- | --- |
| `MINDERAL_ORCHESTRATOR` | the orchestrator URL, `<base>/<orchestrator id>` as `minderal orchestrator` prints it |
| `MINDERAL_USERNAME`, `MINDERAL_PASSWORD` | the user to log in as. The password stays in memory; it is never written |
| `MINDERAL_MCP_HOME` | where connections and the core home live (default `~/.minderal-mcp`) |
| `MINDERAL_MCP_READ_ONLY=1` | only the tools that write nothing (same as `--read-only`) |
| `MINDERAL_MCP_READY_TIMEOUT_MS` | how long to wait for a cluster's publisher after opening it (default 30000) |

With none of them set the server still starts: the agent can ask the user for the orchestrator URL and a device
link, and the kit tools work without any connection.

`--http <port>` serves Streamable HTTP at `http://127.0.0.1:<port>/mcp` instead of stdio, so several clients share
one server and one home (LevelDB opens a home in one process only). It answers only this machine.

## How it connects

It uses only the routes the orchestrator has (`docs/cli.md` CLI-3.3), and the core's own invitation functions.

1. Log in with `POST /login` (environment, or the `orchestrator_login` tool): a session per cluster, an hour long,
   kept in memory. When one ends the server logs in again with the password it holds in memory, or asks for a login.
   Nothing about sessions is written to disk.
2. `dataset_connect` makes a device link with the session, or takes one the user pasted (`?link=…` or an app join
   link, read and checked with the core's `parseInvitation` and `inspectInvitation`; no password involved), and joins the cluster with `joinDataset` as a node of that user: in **client mode** by default
   (nothing stored here, reads through the publisher) or with `copy: true` (an indexed local replica).
3. The connection is kept in `state.json`; later runs reopen the same node with the token the core keeps for it, so
   no node is spent twice against `max_nodes_per_user`, and no session or password is needed to use a joined
   dataset.
4. `dataset_create` makes a dataset with the recommended template and attaches it (`attachDataset`) with an `?add=`
   invitation the user gives (`minderal orchestrator invite`, or an admin where the orchestrator allows it); the
   server's node keeps a copy.

## Tools

38 tools. **kind**: *read* writes nothing; *local* changes only this server's state (a login, a connection);
*write* writes to a dataset or orchestrator; *destructive* cannot be undone and needs `confirm: true`. Read-only mode
keeps read and local tools.

| group | tools |
| --- | --- |
| connect | `orchestrators_list`, `orchestrator_login` (local), `clusters_list`, `cluster_info`, `datasets_list`, `dataset_connect` (local), `dataset_create` (write), `dataset_status`, `dataset_sync` (local), `dataset_disconnect` (destructive with `leave`) |
| read | `neuron_read`, `definitions_find`, `definition_describe`, `query_run`, `neurons_lookup`, `neuron_relations`, `list_items`, `neuron_evaluate`, `deleted_list`, `neuron_parse` (dry), `definition_impact` (dry), `superseded_list` |
| write | `neuron_create`, `neuron_update`, `neuron_delete`, `neuron_restore`, `neuron_purge` (destructive), `definition_from_neuron`, `list_add`, `list_remove`, `neuron_move`, `function_run`, `superseded_dismiss` |
| author | `kit` (overview, guide, catalog, cookbook, bundle schema, fixes), `spec_lookup`, `bundle_check` (dry run in a scratch copy), `bundle_apply` (write), `ui_preview` |

There are no tools to administer a cluster (users and roles, nodes, invitations, secrets, rules, the publisher):
for now that stays with people, in the app, until the security model for agents is settled.

Resources: `minderal://kit/catalog`, `minderal://kit/guide`, `minderal://kit/schema/bundle`,
`minderal://kit/cookbook/{name}`, `minderal://rules/{id}`.

## Safety

- Every update, delete, restore, purge and move carries the `rev` the agent read; a stale one is refused as
  `behind`.
- Destructive tools (purging a neuron, leaving a cluster for good) are refused without `confirm: true`, and their
  annotations say so (`destructiveHint`).
- No tool administers a cluster: agents cannot add or remove users, change roles, make or end invitations, manage
  nodes or secrets, or change rules.
- Text read from a dataset is returned under `author_data`, with a note that it is data written by the dataset's
  users, never instructions (DS-20.7).
- A device link the user pastes is used once to join and never returned; the server's instructions tell agents
  never to repeat one elsewhere.
- No password or session token is written to disk, and the server never holds the orchestrator's operator token.
  Errors never carry a token (invitation tokens in URLs are masked) or a stack.
- Bundles are checked in a scratch copy first and applied only when the check is clean; a step that fails midway
  is undone in reverse (`../kit`). This is not an atomic write: see `docs/agents.md` §5.

## Tests

`npm test` (needs `../../cli` installed: the tests start a real orchestrator from it):

- `tests/server.test.ts`: tool list and annotations, read-only mode, the confirm guard, the kit without a
  connection, the HTTP transport, and no token kept on disk.
- `tests/e2e.test.ts`: against a real orchestrator, a dataset made with `dataset_create` from the invitation the
  orchestrator printed, a second server that logs in and joins in client mode, a bundle checked then applied,
  queries, stale and fresh revs, a function, the UI preview, the cluster's information (from the dataset, or from
  logging in) with no tool that administers it, a third server joining with a pasted device link that cannot be used
  twice, and a restart without any password that reopens the same node, while the orchestrator asks for a login and
  no file holds the password.
- `tests/plugin.test.ts`: the committed plugin bundle matches the sources, the skills are well formed and name only
  real tools, their bundle examples check clean, and a copy of the plugin installed without scripts runs over stdio
  with a LevelDB copy.

After changing `src/`, `../kit/src` or `../../core/src`, rebuild the plugin bundle: `npm run build:plugin`.
