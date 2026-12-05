---
name: minderal-admin
description: Administer a Minderal cluster through the minderal MCP server - users and roles, invitations and device links, nodes and their capability grants, secrets, cluster and orchestrator rules, the publisher, revoked nodes, and creating new datasets on an orchestrator. Use when the user asks to invite someone, give or take a role, list or remove users or devices, spawn or configure a node, set or remove a secret, change node limits, end an invitation, or create a new Minderal dataset.
---

# Administering a Minderal cluster

Most of this needs the **admin** role on the cluster (`cluster_info` shows the caller's roles); orchestrator-wide
actions need the operator token (`MINDERAL_OPERATOR_TOKEN` in the server environment, never in the conversation).
Tools take `dataset` (a connection) or `cluster` + `orchestrator`.

## Safety first

- **Destructive tools** (`user_remove`, `node_remove`, `invitation_revoke`, `secret_remove`, `neuron_purge`,
  `dataset_disconnect` with `leave`) need `confirm: true`. Set it only after the user agreed to that exact action
  in this conversation; say what it will do first (removing a user removes every node they own).
- **Invitation URLs are credentials.** `invitation_create` answers `credential: true`: give the URL to the user,
  for the person it is for, once. Never paste it into a dataset, a file, a commit, an issue or another tool.
- **Secrets**: prefer the user sets values in the app. `secret_set` sends the value through this conversation;
  values are never shown back (`secrets_list` gives names and descriptions only).
- Passwords: `user_update` with `password` also passes through the conversation; prefer the person changes it.

## Users and roles

- `users_list`: usernames, roles, the nodes each owns.
- `invitation_create` kind `invite` with `roles`: a single-use URL (24 h) for a new user, who picks their password.
- `user_update` with `roles` (replaces the list). Roles are names; definitions' `@written_by_roles` say what each
  may write. `admin` administers the cluster.
- `user_remove`: destructive.

## Devices and nodes

- `nodes_list`: every node with owner, trusted, online, link quality, capabilities and grants.
- `invitation_create` kind `link`: a device link for the logged-in user (for their phone, or for another agent:
  `dataset_connect` with `link`).
- `node_spawn` (admin): a server-side node with capabilities such as `database@1`, `fetch@1`.
- `node_update`: enable or disable a capability and who may use it, e.g.
  `{ "fetch@1": { "enabled": true, "used_by_roles": ["admin"] } }`; `approve_secrets` for a trusted
  `secrets@1` node.
- `node_remove`: destructive; the node's token ends and it is revoked (`revoked_list`).
- `publisher_set`: name another trusted holder of the data as publisher, once the old one is gone.

## Invitations

`invitations_list` shows live ones by id (never by token): kind, maker, expiry. `invitation_revoke` ends one
(destructive). Kind `trust` makes a URL for `minderal node` (a trusted CLI node); kind `add` lets someone
attach a new dataset: made with the operator token, or by an admin of the cluster where the orchestrator's
`admins_invite_datasets` rule is on (otherwise refused as `not_permitted`).

## Rules

- `rules_set` scope `cluster` (admin): `{ "max_nodes_per_user": 8 }`.
- `rules_set` scope `orchestrator` (operator): `accept_datasets`, `main_node_copies`, `max_clusters`,
  `max_nodes_per_user` for new clusters, `admins_invite_datasets`. Without `rules` it shows the current ones.

## New datasets

`dataset_create` makes a dataset with the recommended template on the orchestrator, with the operator token or an
`?add=` invitation the user gives you. The admin named (`admin_username`, `admin_password`, or the environment)
becomes its first admin; the server's node keeps a copy. Then author it with **minderal-author**.
