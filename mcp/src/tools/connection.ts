import type { Core } from '@minderal/core'
import { APP_ID } from '@minderal/kit'
import * as z from 'zod'
import { orchestratorUrl } from '../config.js'
import type { Context } from '../context.js'
import { ToolError } from '../errors.js'
import { authored } from '../output.js'
import { datasetArg, orchestratorArg, tool, type AnyTool } from './define.js'

export const connectionTools: AnyTool[] = [
  tool({
    name: 'orchestrators_list',
    title: 'Orchestrators',
    description: 'The orchestrators this server knows (configured, logged in to, or connected through), with the clusters it holds a session or renewal token for. Shows no token.',
    kind: 'read',
    network: false,
    input: {},
    async run(_args, ctx) {
      const urls = [...new Set([...(ctx.config.orchestrator === null ? [] : [orchestratorUrl(ctx.config.orchestrator)]), ...ctx.store.orchestrators.map((one) => one.url), ...ctx.store.connections.map((one) => one.orchestrator)])]
      return {
        orchestrators: urls.map((url) => {
          const control = ctx.control(url)
          return { url, username: control.user, operator: control.hasOperator, clusters_with_session: control.knownClusters(), connections: ctx.store.connections.filter((one) => one.orchestrator === url).map((one) => one.name) }
        }),
      }
    },
  }),

  tool({
    name: 'orchestrator_login',
    title: 'Log in',
    description:
      'Logs in to an orchestrator with a username and password (POST /login), giving a session for each cluster where they are valid. Prefer the server environment (MINDERAL_USERNAME, MINDERAL_PASSWORD): a password passed here goes through the conversation. The password is kept in memory only; a renewal token (30 days) is kept on disk, readable only by its owner.',
    kind: 'local',
    input: {
      orchestrator: orchestratorArg,
      username: z.string().optional().describe('Defaults to MINDERAL_USERNAME'),
      password: z.string().optional().describe('Defaults to MINDERAL_PASSWORD. Avoid passing it here when the environment can hold it.'),
    },
    async run(args, ctx) {
      const control = ctx.control(args.orchestrator)
      const username = args.username ?? ctx.config.username ?? control.user
      const password = args.password ?? ctx.config.password
      if (username === null || username === undefined || password === null || password === undefined) throw new ToolError('credentials_needed', 'Give a username and password, or set MINDERAL_USERNAME and MINDERAL_PASSWORD for the server.')
      const sessions = await control.login(username, password)
      await ctx.store.saveProfile({ url: control.url, username })
      return { orchestrator: control.url, username, clusters: sessions.map((one) => ({ cluster: one.cluster, roles: one.roles, session_expires_at: one.expires_at })) }
    },
  }),

  tool({
    name: 'clusters_list',
    title: 'Clusters',
    description: 'The clusters (one per dataset) of an orchestrator open to the logged-in user, or all of them for the operator: endpoint, rules, the caller\'s roles, and whether this server is connected to it.',
    kind: 'read',
    input: { orchestrator: orchestratorArg },
    async run(args, ctx) {
      const control = ctx.control(args.orchestrator)
      const ids = await control.clusters()
      const clusters = []
      for (const id of ids) {
        const info = await control.cluster(id).catch((error: unknown) => ({ error: (error as Error).message }))
        const connection = ctx.store.connections.find((one) => one.orchestrator === control.url && one.cluster === id)
        clusters.push({ cluster: id, ...info, connection: connection?.name ?? null })
      }
      return { orchestrator: control.url, clusters }
    },
  }),

  tool({
    name: 'cluster_info',
    title: 'Cluster',
    description: 'One cluster: its endpoint, rules, when it was made, and the caller\'s user and roles (GET /clusters/<id>).',
    kind: 'read',
    input: { dataset: datasetArg, cluster: z.string().optional(), orchestrator: orchestratorArg },
    async run(args, ctx) {
      const { control, cluster } = ctx.target(args)
      return control.cluster(cluster)
    },
  }),

  tool({
    name: 'datasets_list',
    title: 'Connected datasets',
    description: 'The datasets this server joined, with which is current, whether each keeps a copy, and whether it is open now.',
    kind: 'read',
    network: false,
    input: {},
    async run(_args, ctx) {
      return {
        current: ctx.store.current,
        datasets: ctx.connections.list().map((one) => ({ name: one.name, orchestrator: one.orchestrator, cluster: one.cluster, copy: one.copy, author: one.author, node: one.nodeId, joined_at: one.joined_at, open: ctx.connections.isOpen(one.name) })),
      }
    },
  }),

  tool({
    name: 'dataset_connect',
    title: 'Connect to a dataset',
    description:
      'Joins a cluster as a node of the logged-in user (one of their max_nodes_per_user, 5 by default), or opens one joined before (no new node). Either pass a device link the user made in the app and pasted (?link=…), or a cluster to make one with the session. Without copy, reads and writes go through the cluster\'s publisher and queries scan the dataset over the network; with copy: true this node keeps an indexed local replica (better for large datasets and offline work).',
    kind: 'local',
    input: {
      link: z.string().optional().describe('A device link URL (<base>/<orchestrator id>?link=<token>), from the user'),
      orchestrator: orchestratorArg,
      cluster: z.string().optional().describe('The cluster to join (see clusters_list); needed when the user has more than one'),
      copy: z.boolean().optional().describe('Keep a local copy (default false: client mode)'),
      name: z.string().optional().describe('What to call the connection (default: the first 8 characters of the cluster id)'),
    },
    async run(args, ctx) {
      const opened = await ctx.connections.connect(args)
      return { joined: opened.joined, connection: opened.connection, ...(await statusOf(opened.core)) }
    },
  }),

  tool({
    name: 'dataset_create',
    title: 'Create a dataset',
    description:
      'Makes a new dataset with the recommended template and attaches it to the orchestrator (cli.md §6), with the operator token (MINDERAL_OPERATOR_TOKEN) or a dataset invitation (?add=…). The admin named becomes the cluster\'s first admin and owns this server\'s node, which keeps a copy.',
    kind: 'write',
    input: {
      orchestrator: orchestratorArg,
      invitation: z.string().optional().describe('A dataset invitation URL (?add=…); the operator token makes one otherwise'),
      admin_username: z.string().optional().describe('The first admin (default MINDERAL_USERNAME)'),
      admin_password: z.string().optional().describe('Their password (default MINDERAL_PASSWORD)'),
      name: z.string().optional(),
    },
    async run(args, ctx) {
      const username = args.admin_username ?? ctx.config.username
      const password = args.admin_password ?? ctx.config.password
      if (username === null || username === undefined || password === null || password === undefined) throw new ToolError('credentials_needed', 'Name the first admin: admin_username and admin_password, or MINDERAL_USERNAME and MINDERAL_PASSWORD.')
      const opened = await ctx.connections.create({ ...(args.orchestrator === undefined ? {} : { orchestrator: args.orchestrator }), ...(args.invitation === undefined ? {} : { invitation: args.invitation }), ...(args.name === undefined ? {} : { name: args.name }), admin: { username, password } })
      await ctx.store.saveProfile({ url: opened.connection.orchestrator, username })
      return { connection: opened.connection, ...(await statusOf(opened.core)) }
    },
  }),

  tool({
    name: 'dataset_status',
    title: 'Dataset status',
    description: 'A connected dataset as this node sees it: its nodes and who is online, the publisher, the author it writes as, and what needs attention (superseded writes, refused or forbidden received writes, interrupted runs).',
    kind: 'read',
    input: { dataset: datasetArg },
    async run(args, ctx) {
      const { connection, core } = await ctx.connections.core(args.dataset)
      return { connection: connection.name, ...(await statusOf(core)) }
    },
  }),

  tool({
    name: 'dataset_sync',
    title: 'Sync',
    description: 'Pushes and pulls this node\'s changes now (for a node with a copy), and says how many went each way.',
    kind: 'local',
    input: { dataset: datasetArg },
    async run(args, ctx) {
      const { connection, core } = await ctx.connections.core(args.dataset)
      return { connection: connection.name, ...(await core.sync()) }
    },
  }),

  tool({
    name: 'dataset_disconnect',
    title: 'Disconnect',
    description: 'Closes a connection; it is opened again by the next tool that uses it. With leave: true this node leaves the cluster for good (CL-12.2), freeing one of the user\'s nodes; that needs confirm.',
    kind: 'destructive',
    input: { dataset: datasetArg, leave: z.boolean().optional().describe('Leave the cluster for good') },
    needsConfirm: (args) => args.leave === true,
    confirmText: () => 'This node leaves the cluster for good',
    async run(args, ctx) {
      const connection = await ctx.connections.disconnect(args.dataset, args.leave === true)
      return { connection: connection.name, left: args.leave === true }
    },
  }),
]

/** What a connected core looks like now. */
export async function statusOf(core: Core): Promise<Record<string, unknown>> {
  const view = core.cluster
  const self = view.self
  const app = await core.dataset.read(APP_ID).catch(() => undefined)
  const [superseded, forbidden, refused, interrupted] = await Promise.all([
    core.superseded().then((all) => all.length).catch(() => null),
    core.forbiddenWrites().then((all) => all.length).catch(() => null),
    core.refusedReceived().then((all) => all.length).catch(() => null),
    core.interruptedRuns().then((all) => all.length).catch(() => null),
  ])
  return {
    dataset: core.datasetId,
    ...authored({ app_name: app?.text ?? null }),
    author: core.author,
    node: self === undefined ? null : { id: self.id, role: self.role, trusted: self.trusted === true, owner: self.owner ?? null },
    publisher: view.publisher === undefined ? null : { id: view.publisher.id, name: view.publisher.name, online: view.publisher.id === self?.id || view.isOnline(view.publisher.id) },
    nodes: view.nodes.length,
    online: view.nodes.filter((node) => node.id === self?.id || view.isOnline(node.id)).length,
    needs_attention: { superseded, forbidden_writes: forbidden, refused_received: refused, interrupted_runs: interrupted },
  }
}
