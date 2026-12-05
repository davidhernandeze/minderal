import { attachDataset, createDataset, inspectInvitation, invitationUrl, joinDataset, openDataset, parseInvitation, type Core, type Invitation } from '@minderal/core'
import { orchestratorUrl, type Config } from './config.js'
import type { Control } from './control.js'
import { ToolError, withoutTokens } from './errors.js'
import type { Connection, Store } from './state.js'

/** The name this server's nodes go by in a cluster's node list. */
export const NODE_NAME = 'minderal-mcp'

export interface Opened {
  readonly connection: Connection
  readonly core: Core
}

export interface ConnectRequest {
  /** A device link (`<base>/<orchestrator id>?link=<token>`) the user made and pasted; made with the session otherwise. */
  readonly link?: string | undefined
  readonly orchestrator?: string | undefined
  readonly cluster?: string | undefined
  /** Keep a copy (an indexed local replica) instead of reading through other nodes. */
  readonly copy?: boolean | undefined
  readonly name?: string | undefined
}

/**
 * The datasets this server joined, each a Core of its own home. A connection is joined once (one node of the user's
 * `max_nodes_per_user`) and opened again from the registry on later starts, with the node token kept there.
 */
export class Connections {
  private readonly open = new Map<string, Core>()
  private readonly opening = new Map<string, Promise<Core>>()

  constructor(
    private readonly config: Config,
    private readonly store: Store,
    private readonly control: (orchestrator?: string) => Control,
  ) {}

  list(): readonly Connection[] {
    return this.store.connections
  }

  isOpen(name: string): boolean {
    return this.open.has(name)
  }

  /** A connection by its name, dataset id or cluster id; the current one, or the only one, when none is named. */
  resolve(name?: string): Connection {
    const all = this.store.connections
    if (name !== undefined && name !== '') {
      const found = all.find((one) => one.name === name || one.datasetId === name || one.cluster === name)
      if (found === undefined) throw new ToolError('no_such_dataset', `No connection named ${name}. Connected: ${all.map((one) => one.name).join(', ') || 'none'}. Use dataset_connect first.`)
      return found
    }
    const current = all.find((one) => one.name === this.store.current)
    if (current !== undefined) return current
    if (all.length === 1) return all[0]!
    if (all.length === 0) throw new ToolError('not_connected', 'No dataset is connected: call clusters_list, then dataset_connect.')
    throw new ToolError('which_dataset', `Several datasets are connected (${all.map((one) => one.name).join(', ')}): name one with "dataset".`)
  }

  /** The open core of a connection, opened from the registry when it is not open yet. */
  async core(name?: string): Promise<Opened> {
    const connection = this.resolve(name)
    const open = this.open.get(connection.name)
    if (open !== undefined && !open.isClosed) return { connection, core: open }
    let pending = this.opening.get(connection.name)
    if (pending === undefined) {
      pending = (async () => {
        const core = await openDataset(connection.datasetId, { home: this.store.coreHome, name: NODE_NAME })
        try {
          if (connection.author !== null) core.actAs(connection.author)
          await waitReady(core, this.config.readyTimeoutMs)
        } catch (error) {
          await core.close().catch(() => undefined)
          throw error
        }
        this.open.set(connection.name, core)
        return core
      })().finally(() => this.opening.delete(connection.name))
      this.opening.set(connection.name, pending)
    }
    const core = await pending
    await this.store.setCurrent(connection.name)
    return { connection, core }
  }

  /**
   * Joins a cluster as a node of the user (cli.md CLI-5.2): with a device link the user pasted, or one made with the
   * session. A cluster already joined is opened again instead, so no node is spent twice.
   */
  async connect(request: ConnectRequest): Promise<Opened & { joined: boolean }> {
    let orchestrator = request.orchestrator === undefined ? undefined : orchestratorUrl(request.orchestrator)
    let token: string | undefined
    let cluster = request.cluster
    if (request.link !== undefined) {
      // an orchestrator's URL or an app's join link (app.md APP-7.1), read and asked about as the core does
      const invitation = parseInvitation(request.link)
      if (invitation?.kind !== 'link') {
        const kind = invitation?.kind
        throw new ToolError('not_a_device_link', kind === undefined ? 'That is no invitation URL: a device link ends in ?link=<token>.' : `That is a ${kind} invitation, not a device link (?link=). ${kind === 'invite' ? 'Create the user first (the person does it in the app), then make a device link.' : kind === 'add' ? 'Use dataset_create with it.' : 'Trusted-node invitations are for `minderal node` only (CLI-5.4).'}`)
      }
      orchestrator = orchestratorUrl(invitation.orchestrator)
      token = invitation.token
      const described = await inspect(invitation)
      if (described.kind !== 'link' || described.cluster === null) throw new ToolError('not_a_device_link', `That invitation is a ${described.kind} invitation, not a device link.`)
      cluster = described.cluster
    }
    const control = this.control(orchestrator)
    orchestrator = control.url
    if (cluster === undefined) {
      const known = await control.clusters()
      if (known.length !== 1) throw new ToolError('which_cluster', known.length === 0 ? `No cluster at ${orchestrator} is open to this user.` : `Name the cluster: ${known.join(', ')}.`)
      cluster = known[0]!
    }
    const existing = this.store.connections.find((one) => one.orchestrator === orchestrator && one.cluster === cluster)
    if (existing !== undefined && (request.copy === undefined || request.copy === existing.copy)) return { ...(await this.core(existing.name)), joined: false }
    if (existing !== undefined) throw new ToolError('already_connected', `${existing.name} is connected ${existing.copy ? 'with' : 'without'} a copy. Leave it first (dataset_disconnect with leave: true) to connect the other way.`)
    if (token === undefined) token = (await control.deviceLink(cluster)).token
    const core = await joinDataset(control.endpoint(cluster), { home: this.store.coreHome, token, storage: { engine: request.copy === true ? 'local' : 'none' }, name: NODE_NAME })
    try {
      await waitFor(() => core.cluster.self?.owner !== undefined && core.cluster.self.owner !== null, this.config.readyTimeoutMs)
      const author = core.cluster.self?.owner ?? null
      if (author !== null) core.actAs(author)
      await waitReady(core, this.config.readyTimeoutMs)
      const connection: Connection = {
        name: this.freeName(request.name ?? cluster.slice(0, 8)),
        orchestrator,
        cluster,
        datasetId: core.datasetId,
        nodeId: core.cluster.self?.id ?? null,
        copy: request.copy === true,
        author,
        joined_at: new Date().toISOString(),
      }
      await this.store.saveConnection(connection)
      this.open.set(connection.name, core)
      return { connection, core, joined: true }
    } catch (error) {
      await core.close().catch(() => undefined)
      throw error
    }
  }

  /**
   * Makes a dataset (with the recommended template, DS-28.6) and attaches it to the orchestrator (cli.md §6) with a
   * dataset invitation the user gives: the operator makes one (`minderal orchestrator invite`), or an admin where the
   * orchestrator lets admins (CLI-2.5). The admin it names becomes the first admin, and owns this node.
   */
  async create(request: { readonly invitation: string; readonly admin: { readonly username: string; readonly password: string }; readonly name?: string }): Promise<Opened> {
    const parsed = parseInvitation(request.invitation)
    if (parsed?.kind !== 'add') throw new ToolError('not_a_dataset_invitation', parsed === undefined ? 'That is no invitation URL: a dataset invitation ends in ?add=<token>.' : `That is a ${parsed.kind} invitation, not a dataset invitation (?add=).`)
    const control = this.control(parsed.orchestrator)
    const invitation = invitationUrl(parsed)
    const made = await createDataset({ home: this.store.coreHome, name: NODE_NAME })
    let member: Core
    try {
      member = await attachDataset(made, invitation, { home: this.store.coreHome, admin: request.admin, mainNodeCopy: true, name: NODE_NAME })
    } catch (error) {
      if (!made.isClosed) await made.close().catch(() => undefined)
      throw error
    }
    const author = member.cluster.self?.owner ?? null
    if (author !== null) member.actAs(author)
    const connection: Connection = {
      name: this.freeName(request.name ?? member.datasetId.slice(0, 8)),
      orchestrator: control.url,
      cluster: member.datasetId,
      datasetId: member.datasetId,
      nodeId: member.cluster.self?.id ?? null,
      copy: true,
      author,
      joined_at: new Date().toISOString(),
    }
    await this.store.saveConnection(connection)
    this.open.set(connection.name, member)
    // a session in the new cluster, for clusters_list
    await control.login(request.admin.username, request.admin.password).catch(() => undefined)
    return { connection, core: member }
  }

  /** Closes a connection; with leave, this node leaves the cluster (CL-12.2) and the connection is forgotten. */
  async disconnect(name: string | undefined, leave: boolean): Promise<Connection> {
    const connection = this.resolve(name)
    if (leave) {
      const { core } = await this.core(connection.name)
      await core.leave()
      await core.close().catch(() => undefined)
      this.open.delete(connection.name)
      await this.store.removeConnection(connection.name)
      return connection
    }
    await this.open.get(connection.name)?.close()
    this.open.delete(connection.name)
    return connection
  }

  async closeAll(): Promise<void> {
    await Promise.all([...this.open.values()].map((core) => core.close().catch(() => undefined)))
    this.open.clear()
  }

  private freeName(wanted: string): string {
    const base = wanted.replace(/[^\w.-]+/g, '-').slice(0, 40) || 'dataset'
    let name = base
    for (let n = 2; this.store.connections.some((one) => one.name === name); n += 1) name = `${base}-${n}`
    return name
  }
}

/** Waits until the publisher is online: reads and writes of a node without a copy go through it (CL-1.4). */
export async function waitReady(core: Core, timeoutMs: number): Promise<boolean> {
  return waitFor(() => {
    const publisher = core.cluster.publisher
    return publisher !== undefined && (publisher.id === core.cluster.self?.id || core.cluster.isOnline(publisher.id))
  }, timeoutMs)
}

async function waitFor(condition: () => boolean, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (!condition()) {
    if (Date.now() > deadline) return false
    await new Promise((resolve) => setTimeout(resolve, 150))
  }
  return true
}

/** What an invitation is for (cli.md CLI-3.3), asked without using it; its token never reaches an error. */
async function inspect(invitation: Invitation): Promise<{ readonly kind: string; readonly cluster: string | null }> {
  let described: Awaited<ReturnType<typeof inspectInvitation>>
  try {
    described = await inspectInvitation(invitation)
  } catch (error) {
    throw new ToolError('network', withoutTokens(`Could not read the invitation at ${invitation.orchestrator}: ${(error as Error).message}`))
  }
  if (described === undefined) throw new ToolError('invitation_used', 'That invitation was used or has expired: ask the user for a new one.')
  return described
}
