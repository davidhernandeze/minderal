import type { Core, JsonObject } from '@minderal/core'
import * as z from 'zod'
import type { Context } from '../context.js'
import { ToolError } from '../errors.js'
import { authored, CREDENTIAL_NOTE } from '../output.js'
import { clusterArg, datasetArg, orchestratorArg, tool, type AnyTool } from './define.js'

const where = { dataset: datasetArg, cluster: clusterArg, orchestrator: orchestratorArg }

/** Neurons of a core identity definition (`core:user`, `core:secret`), read like any other (CL-1.8). */
async function neuronsOf(core: Core, definition: string): Promise<{ id: string; stored: JsonObject }[]> {
  let ids: readonly string[]
  try {
    ids = (await core.dataset.query({ '@extends': 'core:query-table', '@from': definition, '@limit': 1000 })).ids
  } catch {
    ids = (await core.dataset.readAll()).filter((neuron) => neuron.extends === definition && !neuron.deleted).map((neuron) => neuron.id)
  }
  const found = []
  for (const id of ids) {
    const neuron = await core.dataset.read(id)
    if (neuron !== undefined && !neuron.deleted) found.push({ id, stored: neuron.stored as JsonObject })
  }
  return found
}

/** The connected core of a cluster, when this server is connected to it. */
async function coreOf(ctx: Context, args: { dataset?: string | undefined; cluster?: string | undefined }): Promise<Core> {
  const name = args.cluster !== undefined ? ctx.connections.list().find((one) => one.cluster === args.cluster)?.name : args.dataset
  if (args.cluster !== undefined && name === undefined) throw new ToolError('not_connected', `This reads the dataset itself: connect to cluster ${args.cluster} first (dataset_connect).`)
  return (await ctx.connections.core(name)).core
}

export const adminTools: AnyTool[] = [
  tool({
    name: 'users_list',
    title: 'Users',
    description: 'The users of the dataset (core:user neurons): username, roles, and the nodes each owns.',
    kind: 'read',
    input: { dataset: datasetArg, cluster: clusterArg },
    async run(args, ctx) {
      const core = await coreOf(ctx, args)
      const users = await neuronsOf(core, 'core:user')
      return {
        users: users.map((user) => ({
          id: user.id,
          username: user.stored['username'] ?? null,
          roles: user.stored['roles'] ?? [],
          nodes: core.cluster.nodes.filter((node) => node.owner === user.id).map((node) => ({ id: node.id, name: node.name, online: core.cluster.isOnline(node.id) || node.id === core.cluster.self?.id })),
        })),
      }
    },
  }),

  tool({
    name: 'user_update',
    title: 'Change a user',
    description: 'Changes a user\'s roles (an admin), or a password (an admin, or the user for their own). Roles are names such as "admin"; @written_by_roles of definitions say what each may write (DS-27.5).',
    kind: 'write',
    input: { ...where, username: z.string(), roles: z.array(z.string()).optional(), password: z.string().optional().describe('A new password: it goes through the conversation, so prefer the user changes it in the app') },
    async run(args, ctx) {
      if (args.roles === undefined && args.password === undefined) throw new ToolError('nothing_to_change', 'Give roles or a password.')
      const { control, cluster } = ctx.target(args)
      await control.changeUser(cluster, args.username, { ...(args.roles === undefined ? {} : { roles: args.roles }), ...(args.password === undefined ? {} : { password: args.password }) })
      return { changed: args.username, ...(args.roles === undefined ? {} : { roles: args.roles }), password_changed: args.password !== undefined }
    },
  }),

  tool({
    name: 'user_remove',
    title: 'Remove a user',
    description: 'Removes a user and every node they own (CL-12.4). Cannot be undone: needs confirm.',
    kind: 'destructive',
    input: { ...where, username: z.string() },
    confirmText: (args) => `Removing ${args.username} also removes every node they own`,
    async run(args, ctx) {
      const { control, cluster } = ctx.target(args)
      return { removed: args.username, answer: await control.removeUser(cluster, args.username) }
    },
  }),

  tool({
    name: 'nodes_list',
    title: 'Nodes',
    description: 'The nodes of the cluster as this node sees them: name, runtime, owner, trusted, publisher, online since, link quality, and capabilities with who may use them (CL-1.9).',
    kind: 'read',
    input: { dataset: datasetArg, cluster: clusterArg },
    async run(args, ctx) {
      const core = await coreOf(ctx, args)
      const view = core.cluster
      return {
        self: view.self?.id ?? null,
        publisher: view.publisher?.id ?? null,
        nodes: view.nodes.map((node) => ({
          id: node.id,
          name: node.name,
          runtime: node.runtime,
          role: node.role,
          owner: node.owner ?? null,
          trusted: node.trusted === true,
          online: node.id === view.self?.id || view.isOnline(node.id),
          online_since: view.onlineSince(node.id) ?? null,
          quality: view.qualityOf(node.id) ?? null,
          capabilities: node.capabilities,
          grants: node.grants ?? {},
          joined_at: node.joinedAt,
        })),
      }
    },
  }),

  tool({
    name: 'node_spawn',
    title: 'Spawn a node',
    description: 'Starts a node on the orchestrator\'s host with capabilities (spawn@1), such as database@1 and fetch@1. An admin only.',
    kind: 'write',
    input: { ...where, name: z.string().optional(), capabilities: z.array(z.string()).optional().describe('Default ["database@1", "fetch@1"]') },
    async run(args, ctx) {
      const { control, cluster } = ctx.target(args)
      return control.spawnNode(cluster, args.name, args.capabilities)
    },
  }),

  tool({
    name: 'node_update',
    title: 'Change a node',
    description: 'Enables or disables a node\'s capabilities and sets the roles that may use each ({ "fetch@1": { "enabled": true, "used_by_roles": ["admin"] } }; null roles: everyone), or approves a trusted secrets@1 node to hold the secrets (CP-5.4). An admin only.',
    kind: 'write',
    input: {
      ...where,
      node: z.string().describe('The node id (see nodes_list)'),
      capabilities: z.record(z.string(), z.object({ enabled: z.boolean().optional(), used_by_roles: z.array(z.string()).nullable().optional() })).optional(),
      approve_secrets: z.boolean().optional(),
    },
    async run(args, ctx) {
      const { control, cluster } = ctx.target(args)
      await control.changeNode(cluster, args.node, { ...(args.capabilities === undefined ? {} : { capabilities: args.capabilities }), ...(args.approve_secrets === undefined ? {} : { approve_secrets: args.approve_secrets }) })
      return { changed: args.node }
    },
  }),

  tool({
    name: 'node_remove',
    title: 'Remove a node',
    description: 'Removes a node from the cluster (CL-12.1): its token ends and it is revoked. An admin, or the node\'s owner. Cannot be undone: needs confirm.',
    kind: 'destructive',
    input: { ...where, node: z.string() },
    confirmText: (args) => `Removing node ${args.node} revokes it for good`,
    async run(args, ctx) {
      const { control, cluster } = ctx.target(args)
      await control.removeNode(cluster, args.node)
      return { removed: args.node }
    },
  }),

  tool({
    name: 'invitation_create',
    title: 'Make an invitation',
    description:
      'Makes an invitation URL, single use, valid 24 hours: "invite" a user (an admin, with the roles they get), "link" a device of the logged-in user, "trust" a CLI node as trusted (an admin; used by `minderal node`), or "add" a dataset (the operator, or an admin of the cluster where the orchestrator\'s admins_invite_datasets rule allows it). The URL is a credential: hand it to the person it is for, and never put it anywhere else.',
    kind: 'write',
    input: { ...where, kind: z.enum(['invite', 'link', 'trust', 'add']), roles: z.array(z.string()).optional().describe('For invite: the roles the user gets (none by default)') },
    async run(args, ctx) {
      if (args.kind === 'add') {
        const control = ctx.control(args.orchestrator)
        if (control.hasOperator) {
          const made = await control.datasetInvitation()
          return { kind: 'add', credential: true, url: made.url, note: CREDENTIAL_NOTE }
        }
        const { cluster } = ctx.target(args)
        const made = await control.adminDatasetInvitation(cluster)
        return { kind: 'add', cluster, credential: true, url: made.url, note: CREDENTIAL_NOTE }
      }
      const { control, cluster } = ctx.target(args)
      const made = args.kind === 'invite' ? await control.inviteUser(cluster, args.roles ?? []) : args.kind === 'link' ? await control.deviceLink(cluster) : await control.trustInvitation(cluster)
      return { kind: args.kind, cluster, credential: true, url: made.url, ...(args.kind === 'invite' ? { roles: args.roles ?? [] } : {}), note: CREDENTIAL_NOTE }
    },
  }),

  tool({
    name: 'invitations_list',
    title: 'Invitations',
    description: 'The live invitations of the cluster, by id (never by token): kind, maker, when made and when they expire. An admin sees all; a user their own device links.',
    kind: 'read',
    input: where,
    async run(args, ctx) {
      const { control, cluster } = ctx.target(args)
      return { invitations: await control.invitations(cluster) }
    },
  }),

  tool({
    name: 'invitation_revoke',
    title: 'End an invitation',
    description: 'Ends an invitation before it is used, by its id (see invitations_list). An admin, or its maker. Needs confirm.',
    kind: 'destructive',
    input: { ...where, invitation: z.string().describe('The invitation id: 16 hexadecimal digits') },
    confirmText: (args) => `Ending invitation ${args.invitation}`,
    async run(args, ctx) {
      const { control, cluster } = ctx.target(args)
      return control.endInvitation(cluster, args.invitation)
    },
  }),

  tool({
    name: 'secrets_list',
    title: 'Secrets',
    description: 'The secrets of the cluster by name and description (core:secret neurons). Their values are never shown: they live only on trusted secrets@1 nodes (CP-5).',
    kind: 'read',
    input: { dataset: datasetArg, cluster: clusterArg },
    async run(args, ctx) {
      const core = await coreOf(ctx, args)
      const secrets = await neuronsOf(core, 'core:secret')
      return { secrets: secrets.map((secret) => ({ id: secret.id, name: secret.stored['name'] ?? null, ...authored({ description: secret.stored['description'] ?? null }) })) }
    },
  }),

  tool({
    name: 'secret_set',
    title: 'Set a secret',
    description: 'Sets a secret\'s value (written once, never shown again), with a description. An admin only. The value passes through this conversation: prefer the user sets it in the app when they can.',
    kind: 'write',
    input: { ...where, name: z.string(), value: z.string(), description: z.string().optional() },
    async run(args, ctx) {
      const { control, cluster } = ctx.target(args)
      await control.setSecret(cluster, args.name, args.value, args.description)
      return { set: args.name }
    },
  }),

  tool({
    name: 'secret_remove',
    title: 'Remove a secret',
    description: 'Removes a secret and its value. An admin only. Cannot be undone: needs confirm.',
    kind: 'destructive',
    input: { ...where, name: z.string() },
    confirmText: (args) => `Removing secret ${args.name} loses its value`,
    async run(args, ctx) {
      const { control, cluster } = ctx.target(args)
      await control.removeSecret(cluster, args.name)
      return { removed: args.name }
    },
  }),

  tool({
    name: 'rules_set',
    title: 'Set rules',
    description:
      'Changes rules: of the orchestrator (the operator: accept_datasets, main_node_copies, max_clusters, max_nodes_per_user for new clusters, admins_invite_datasets), or of a cluster (an admin: max_nodes_per_user). With no rules given, shows the orchestrator\'s.',
    kind: 'write',
    input: { ...where, scope: z.enum(['orchestrator', 'cluster']), rules: z.record(z.string(), z.unknown()).optional() },
    async run(args, ctx) {
      if (args.scope === 'orchestrator') {
        const control = ctx.control(args.orchestrator)
        if (args.rules === undefined) return { rules: await control.orchestratorRules() }
        return { rules: await control.setOrchestratorRules(args.rules) }
      }
      if (args.rules === undefined) throw new ToolError('rules_needed', 'Give the cluster rules to set, such as { "max_nodes_per_user": 8 } (cluster_info shows the current ones).')
      const { control, cluster } = ctx.target(args)
      return { rules: await control.setClusterRules(cluster, args.rules) }
    },
  }),

  tool({
    name: 'publisher_set',
    title: 'Name the publisher',
    description: 'Names another trusted holder of the data as the publisher, once the one before is gone (CL-12.5). An admin only.',
    kind: 'write',
    input: { ...where, node: z.string() },
    async run(args, ctx) {
      const { control, cluster } = ctx.target(args)
      return control.setPublisher(cluster, args.node)
    },
  }),

  tool({
    name: 'revoked_list',
    title: 'Revoked nodes',
    description: 'Each node revoked from the cluster, and why (CL-12.3). An admin only.',
    kind: 'read',
    input: where,
    async run(args, ctx) {
      const { control, cluster } = ctx.target(args)
      return { revoked: await control.revoked(cluster) }
    },
  }),
]
