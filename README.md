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
kit/      the authoring kit for agents: catalog, rules, bundle compiler and dry run (kit/README.md)
mcp/      `minderal-mcp`: an MCP server for AI agents on datasets of an orchestrator (mcp/README.md)
plugin/   the Claude Code plugin: the MCP server bundled, and five skills
```

The specifications, and how to build widgets and features on them, are in `docs/` (docs/README.md).

## AI agents

`minderal-mcp` connects agents to datasets hosted on a `minderal orchestrator`: they log in or take a device link
the user pastes, join a cluster as a node of that user, then query, write, build apps with checked bundles and
administer the cluster. Writes go through the core's rules like any other.

In Claude Code, add this repository as a marketplace and install the plugin:

```
/plugin marketplace add <path or git URL of this repository>
/plugin install minderal@minderal
```

Set `MINDERAL_ORCHESTRATOR`, and `MINDERAL_USERNAME` with `MINDERAL_PASSWORD`, in the environment Claude Code
starts from (or give the agent a device link made in the app). Skills: `minderal-connect`, `minderal-query`,
`minderal-data`, `minderal-author`, `minderal-admin`. To try it without installing: `claude --plugin-dir ./plugin`.
Working on the server itself, the repository's `.mcp.json` runs it from the sources (`minderal-dev`). Details:
`mcp/README.md`.

## Status

v5 is a rewrite of the core library from scratch, on the branch `v5-rework`. The point is
to set the architecture first — the two abstraction layers, the self-describing
definition model, the portability contract — and let features follow from it, reusing
what the previous four attempts proved and dropping what they did not.
