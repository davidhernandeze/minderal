# Minderal

A distributed document database manager. Each database follows strict, self-describing
standards that define its data and its functionality; the core library enforces them
across every environment it runs in — server, browser, mobile and desktop.

Objectives: a general distributed data solution, open source with DIY options, maximum
portability.

## Repository layout

```
core/     v5 core library — the active work. Start here: core/README.md
web/      Minderal in a browser: one dataset kept on the device, and the web renderer (web/README.md)
cli/      `minderal`: hosts orchestrators and runs nodes with server capabilities (docs/cli.md)
agents/   what AI agents use: the authoring kit, the `minderal-mcp` server and the Claude Code plugin (agents/README.md)
```

The specifications, and how to build widgets and features on them, are in `docs/` (docs/README.md).

## AI agents

`minderal-mcp` connects agents to datasets hosted on a `minderal orchestrator`: they log in or take a device link
the user pastes, join a cluster as a node of that user, then query, write and build apps with checked bundles.
Writes go through the core's rules like any other. Administering a cluster stays in the app.

In Claude Code, add this repository as a marketplace and install the plugin:

```
/plugin marketplace add <path or git URL of this repository>
/plugin install minderal@minderal
```

Set `MINDERAL_ORCHESTRATOR`, and `MINDERAL_USERNAME` with `MINDERAL_PASSWORD`, in the environment Claude Code
starts from (or give the agent a device link made in the app). To try it without installing:
`claude --plugin-dir ./agents/plugin`. Building, testing and working on the server: `agents/README.md`.

## Status

v5 is a rewrite of the core library from scratch, on the branch `v5-rework`. The point is
to set the architecture first — the two abstraction layers, the self-describing
definition model, the portability contract — and let features follow from it, reusing
what the previous four attempts proved and dropping what they did not.
