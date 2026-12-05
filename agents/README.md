# Agents

What lets AI agents work on Minderal datasets hosted on a `minderal orchestrator` (`docs/cli.md`):

```
kit/       @minderal/kit: the authoring kit of docs/agents.md (Phase A): catalog, rule index, guide,
           bundle compiler, dry run in a scratch copy, cookbook (kit/README.md)
mcp/       @minderal/mcp: `minderal-mcp`, the MCP server agents use (mcp/README.md)
plugin/    the Claude Code plugin: the server bundled in one file, and four skills
.mcp.json  the server from the sources, for Claude Code started in this folder (`minderal-dev`)
```

The kit uses only the public API of `@minderal/core`; the server uses the kit and the core; the plugin's server is
built from `mcp/` (`npm run build:plugin` there). The marketplace that lists the plugin stays at the repository's
root, in `.claude-plugin/marketplace.json`, where Claude Code looks for one.

Agents log in, or take a device link the user pastes, and join a cluster as a node of that user. Then they query,
write with the `rev` they read, run functions and build apps with bundles checked in a scratch copy first. Every
write goes through the core's rules like any other. No tool administers a cluster (users and roles, nodes,
invitations, secrets, rules): that stays with people, in the app.

## Use it in Claude Code

1. Build, from the repository's root (once; the kit and the server build against `core/dist`):

   ```sh
   cd core && npm install && npm run build
   cd ../agents/kit && npm install && npm run build
   cd ../mcp && npm install
   cd ../plugin && npm ci --ignore-scripts
   ```

2. Start an orchestrator, from the repository's root: `cd cli && npm install && npm run minderal -- orchestrator
   --data ./minderal-data --port 7700`. It prints its `url` and, on its first start, a dataset invitation
   (`add a dataset`, `?add=`); `minderal orchestrator invite`, run while the orchestrator is stopped, makes another.

3. Set, in the shell Claude Code starts from: `MINDERAL_ORCHESTRATOR` (the `url`), and `MINDERAL_USERNAME` with
   `MINDERAL_PASSWORD` (the user to log in as, or the first admin of a dataset the agent creates). To have the agent
   create a dataset, give it the `?add=` invitation.

4. Then one of:
   - `claude --plugin-dir ./agents/plugin`, from the repository's root, to try it without installing;
   - `/plugin marketplace add <path or git URL of this repository>`, then `/plugin install minderal@minderal`;
   - working on the server itself: start Claude Code in `agents/` and approve `minderal-dev`, which runs
     `mcp/src/main.ts` with tsx and keeps its state in `~/.minderal-mcp-dev`.

Skills: `minderal-connect`, `minderal-query`, `minderal-data`, `minderal-author`.

## Test

```sh
cd agents/kit && npm test    # needs nothing running
cd agents/mcp && npm test    # needs cli/ installed: starts real orchestrators from it
```
