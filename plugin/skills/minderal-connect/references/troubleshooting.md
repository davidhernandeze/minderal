# Connection errors

Every failing minderal tool answers `{ "error": <code>, "message": ..., ... }`. What each code means here:

| error | meaning | do |
| --- | --- | --- |
| `login_needed` | no session for that cluster, and no renewal token or password to make one | `orchestrator_login`, or ask the user to set `MINDERAL_USERNAME` / `MINDERAL_PASSWORD` for the server |
| `credentials_needed` | a login or dataset creation without a username and password | as above |
| `not_connected` | the tool reads a dataset, and none is connected | `clusters_list`, then `dataset_connect` |
| `which_dataset` / `which_cluster` | several are possible | pass `dataset` (or `cluster`) by name |
| `not_a_device_link` | the pasted URL is an invitation of another kind | `?invite=`: the person accepts it in the app first, then makes a device link; `?add=`: use `dataset_create`; `?trust=`: for `minderal node` only |
| `already_connected` | a connection with the other mode exists | keep using it, or leave it first (destructive) |
| `unavailable` | the publisher (or the node holding what was asked) is offline | `dataset_status`; wait, or ask the user to start the dataset's main node |
| `home_locked` | another minderal-mcp process uses the same home (LevelDB allows one) | stop the other process, give each its own `MINDERAL_MCP_HOME`, or share one server over `--http` |
| `not_permitted` | the user's roles do not allow it | ask an admin of the dataset |
| `operator_needed` | `dataset_create` without the operator token or an `?add=` invitation | ask the user for an `?add=` invitation, or to set `MINDERAL_OPERATOR_TOKEN` in the server environment |
| `network` | the orchestrator or cluster could not be reached | check the URL and that the orchestrator runs |
| `closed`, `not_found` (a dataset) | the connection was closed, or is not in this server's home | `dataset_connect` again |

Errors from the orchestrator itself carry its own code with `status` and `route`: 401, the session ended (log in
again); 403, the user lacks the role (`cluster_info` shows roles); 404, no such cluster, user, node or invitation
(check the id with the list tools). A `hint` says what to do when the server knows.

## Node limit reached

Joining answers a refusal mentioning `max_nodes_per_user`: the user already owns that many nodes. Ask them to
remove an old device in the app (Devices), or an admin of the dataset to raise the limit.
Never remove nodes yourself without the user's explicit agreement.

## Sessions

Sessions last an hour and renew on their own from the renewal token (30 days). After that, or when the token
was revoked, the server needs the password again (`login_needed`).
