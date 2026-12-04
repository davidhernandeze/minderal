# minderal

The program that hosts orchestrators and runs nodes with server capabilities. Its rules are `docs/cli.md`.

```
npm install
npm run minderal -- orchestrator --data ./orch          # from source, with tsx
npm run build && node dist/main.js orchestrator …       # compiled
```

## An orchestrator

```
$ minderal orchestrator --data ./orch --port 7000
orchestrator id  q3v7kd2m5x9fjh4tn6pa8wc0rz
url              http://127.0.0.1:7000/q3v7kd2m5x9fjh4tn6pa8wc0rz
operator token   (shown once) 0f9Y…
add a dataset    http://127.0.0.1:7000/q3v7kd2m5x9fjh4tn6pa8wc0rz?add=Hk2…
```

A core attaches the dataset it made with that URL, and becomes a member its admin owns:

```ts
const own = await createDataset()
const member = await attachDataset(own, addUrl, { admin: { username: 'ana', password: '…' } })
```

The orchestrator spawns the cluster's main node (`acl@1`, a copy, the publisher). Then:

| | |
| --- | --- |
| `POST /login` `{username, password}` | sessions, one per cluster where they are valid |
| `POST /clusters/<id>/users/invite` | an admin's `?invite=` URL; `POST /clusters/<id>/users` with it makes the user |
| `POST /clusters/<id>/link` | a `?link=` URL to join a device as the caller's node: `joinDataset(endpoint, { token })` |
| `POST /clusters/<id>/trusted-nodes/invite` | an admin's `?trust=` URL, for `minderal node` alone |
| `POST /clusters/<id>/nodes` | an admin spawns a local node |
| `PUT /rules`, `PUT /clusters/<id>/rules` | the operator's rules, the cluster's rules |

`minderal orchestrator invite` makes another dataset invitation, and `minderal orchestrator token --reset` another
operator token, while the orchestrator is stopped.

## A node

```
minderal node --orchestrator <url> --cluster <id> --token=<invitation> --capabilities database@1,fetch@1 --data ./node
```

It keeps the node token it is given; started again, it needs no `--token`. Give tokens after `=`: one may start with `-`.

## Tests

`npm test` runs the command as a person does, in child processes; `npm run typecheck`.
