# Connection errors

Every failing minderal tool answers `{ "error": <code>, "message": ..., ... }`. What each code means here:

| error | meaning | do |
| --- | --- | --- |
| `login_needed` | no session for that cluster, and no password in memory to make one | `orchestrator_login`, or ask the user to set `MINDERAL_USERNAME` / `MINDERAL_PASSWORD` for the server |
| `credentials_needed` | a login or dataset creation without a username and password | as above |
| `not_connected` | the tool reads a dataset, and none is connected | `clusters_list`, then `dataset_connect` |
| `which_dataset` / `which_cluster` | several are possible | pass `dataset` (or `cluster`) by name |
| `not_a_device_link` | the pasted URL is an invitation of another kind | `?invite=`: the person accepts it in the app first, then makes a device link; `?add=`: use `dataset_create`; `?trust=`: for `minderal node` only |
| `already_connected` | a connection with the other mode exists | keep using it, or leave it first (destructive) |
| `unavailable` | the publisher (or the node holding what was asked) is offline | `dataset_status`; wait, or ask the user to start the dataset's main node |
| `home_locked` | another minderal-mcp process uses the same home (LevelDB allows one) | stop the other process, give each its own `MINDERAL_MCP_HOME`, or share one server over `--http` |
| `not_permitted` | the user's roles do not allow it | ask an admin of the dataset |
| `not_a_dataset_invitation` | `dataset_create` with a URL that is not a dataset invitation (`?add=`) | ask the user for one: the orchestrator prints one on its first start, and `minderal orchestrator invite` (with the orchestrator stopped) makes another |
| `invitation_used` | the device link or invitation was used, or expired (24 hours) | ask the user for a new one |
| `network` | the orchestrator or cluster could not be reached | check the URL and that the orchestrator runs |
| `closed`, `not_found` (a dataset) | the connection was closed, or is not in this server's home | `dataset_connect` again |

Errors from the orchestrator itself carry its own code with `status` and `route`: 401, the session ended (log in
again); 403, the user lacks the role (`cluster_info` shows roles); 404, no such cluster or invitation (check the
cluster id with `clusters_list`). A `hint` says what to do when the server knows.

## Node limit reached

Joining answers a refusal mentioning `max_nodes_per_user`: the user already owns that many nodes. Ask them to
remove an old device in the app (Devices), or an admin of the dataset to raise the limit.
Never remove nodes yourself without the user's explicit agreement.

## Sessions

Sessions last an hour and live in the server's memory only. When one ends, the server logs in again with the password
it holds (from `MINDERAL_PASSWORD` or `orchestrator_login`); after a restart without the password in its environment,
listing clusters or joining a new one answers `login_needed`. Datasets already joined keep working without a login:
they reopen with their node token.
