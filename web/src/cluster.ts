import { attachDataset, type Core } from '@minderal/core'

/**
 * Starting a cluster from this browser (core-ui.md UI-7.1, cli.md §6): what the cloud's switch does when it is off. The
 * dataset this browser made is attached to an orchestrator with a dataset invitation and the first admin; the core
 * that comes back is a member of the new cluster, whose main node adds the cluster's widget to the favorites (DS-28.13).
 */

/** Whether a core's dataset is in a cluster: its orchestrator is another node than its own. */
export function inCluster(core: Core): boolean {
  const { orchestrator, self } = core.cluster
  return orchestrator !== undefined && self !== undefined && orchestrator.id !== self.id
}

/** What the form asks: the orchestrator's dataset invitation, `<base>/<orchestrator id>?add=<token>`, and the first admin. */
export interface ClusterStart {
  readonly invitation: string
  readonly username: string
  readonly password: string
}

/** How a dataset is attached: by the device's manager of its datasets, which puts the member in its place. */
export type Attach = (invitation: string, admin: { readonly username: string; readonly password: string }) => Promise<Core>

/** Attaching one core alone, outside any manager, as a view drawn by itself does. */
export function attachAlone(core: Core, options: { readonly home?: string } = {}): Attach {
  return async (invitation, admin) => attachDataset(core, invitation, { ...(options.home === undefined ? {} : { home: options.home }), admin })
}

/** The handshake: attaches the dataset (CLI-6.1), which closes its core and gives the member once the main node holds the copy and made the admin (CLI-6.3). */
export async function startCluster(attach: Attach, given: ClusterStart): Promise<Core> {
  return attach(given.invitation.trim(), { username: given.username.trim(), password: given.password })
}
