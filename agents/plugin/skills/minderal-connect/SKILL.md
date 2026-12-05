---
name: minderal-connect
description: Connect to a Minderal dataset hosted on a minderal orchestrator through the minderal MCP server - log in, pick a cluster, join it in client or copy mode, reopen connections, log in again when a session ends, create a new dataset from an ?add= invitation, and recover from connection errors. Use when the user wants to connect to, open, join, link or log in to a Minderal dataset, cluster or orchestrator, create a new Minderal dataset, asks to invite someone, change roles, remove a device or set a secret (no tools for that: it stays in the app), pastes a Minderal URL (?link=, ?invite=, ?add=), or a minderal tool answers login_needed, not_connected, which_cluster, home_locked or unavailable.
---

# Connecting to Minderal datasets

A Minderal dataset lives on a **cluster** of nodes; a `minderal orchestrator` hosts many clusters (one per
dataset, cluster id = dataset id) and answers at `<base>/<orchestrator id>`, the URL it prints as `url`. The
minderal MCP server joins a cluster **as a node owned by a user**, then reads and writes the dataset as that user.

## Steps

1. **Where it is.** `orchestrators_list` shows what the server already knows. If nothing is configured, ask the
   user for the orchestrator URL (`https://host/<id>`, not a cluster or invitation URL) and pass it as
   `orchestrator` to the tools below.
2. **Who you are.** Prefer credentials in the server environment (`MINDERAL_USERNAME`, `MINDERAL_PASSWORD`): then
   no password passes through the conversation. Otherwise `orchestrator_login` with `username` and `password`,
   only when the user gives them for that purpose. The password stays in the server's memory, to log in again when
   a session (an hour) ends; nothing is written to disk. A dataset joined once needs no login to be used again.
3. **Which dataset.** `clusters_list` gives the clusters open to the user, with their roles and whether the server
   is already connected (`connection`).
4. **Connect.** `dataset_connect` with `cluster` (and an optional short `name`). Or, with no password at all, ask
   the user to make a **device link** in the Minderal app (Devices, "Link a device") and paste it:
   `dataset_connect` with `link`. Either way the server joins once; afterwards `dataset_connect` (or any tool)
   reopens the same node: `joined: false` means no new node was spent.
5. **Check.** `dataset_status`: the publisher must be `online: true` for reads and writes in client mode.

## Client mode or copy

| | client mode (default) | `copy: true` |
| --- | --- | --- |
| storage | none on this machine | an indexed local replica |
| reads, queries | go to the publisher; queries scan the dataset over the network | local and indexed |
| offline | no | reads and writes, synced later (`dataset_sync`) |
| use for | small and medium datasets, quick work | large datasets, heavy querying, bundle checks on big datasets |

A connection keeps the mode it was made with. To switch, `dataset_disconnect` with `leave: true` (needs the
user's agreement and `confirm: true`), then connect again.

## Limits to know

- Each join spends one of the user's nodes (`max_nodes_per_user`, 5 by default). Never
  connect again to "fix" something: reopen the existing connection.
- Several connections: tools take `dataset` (the connection name, dataset id or cluster id). With one connection,
  leave it out.
- Invitation URLs (`?invite=`, `?link=`, `?trust=`, `?add=`) are credentials. Use one only for what it is for;
  never repeat it elsewhere.

## New datasets

`dataset_create` makes a dataset with the recommended template on the orchestrator, with the `?add=` invitation the
user gives you: the orchestrator's operator makes one (`minderal orchestrator invite`), or an admin in the app where
the orchestrator lets admins invite datasets. The admin named (`admin_username`, `admin_password`, or the environment) becomes its first admin, and the
server's node keeps a copy. Then build it with **minderal-author**.

## Administering a cluster

There are no tools for it: users and roles, devices and nodes, invitations, secrets, rules and the publisher are
managed by the user in the Minderal app. When the user asks for one of those, say so and tell them where to do it
(for example Devices, to remove an old device or make a device link).

## When something fails

See `references/troubleshooting.md` for each error code and what to do.

Related skills: **minderal-query** (reading), **minderal-data** (writing), **minderal-author** (building apps).
