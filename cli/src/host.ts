import { join } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { createDataset, NotPermittedError, openDataset, type AclAnswer, type AclRequest, type NodeAnnouncement } from '@minderal/core'
import { aclCapability, asServerCore, secretsCapability, spawnCapability, type EmbeddedEndpoint, type ServerCore, type SpawnRequest } from '@minderal/core/server'
import type { ClusterRecord, Invitation, LocalNode, OrchestratorState } from './state.js'
import { Supervisor } from './supervisor.js'
import { hashToken } from './tokens.js'
import type { SpawnedNode } from './node.js'

/** An error a route answers with: its status, a code, and why. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message)
  }
}

/** How the orchestrator starts a node process of its own (CLI-7.2): this same program, in node mode. */
export interface NodeCommand {
  readonly command: string
  readonly args: readonly string[]
}

export const SELF: NodeCommand = { command: process.execPath, args: [...process.execArgv, process.argv[1] ?? 'minderal'] }

/** How long a spawned node has to join (CLI-6.2). */
const JOIN_TIMEOUT_MS = 60_000

interface Hosted {
  record: ClusterRecord
  readonly core: ServerCore
  readonly endpoint: EmbeddedEndpoint
  readonly supervisors: Supervisor[]
}

/** The first admin, kept in memory until the core that attached is online and the main node sets the cluster up. */
interface Setup {
  readonly admin: { readonly username: string; readonly password: string }
  readonly founder: string
}

/**
 * The clusters an orchestrator hosts (CLI-2.3, CLI-2.4): for each, a core that holds no copy and keeps the cluster
 * document, served under `<base>/<orchestrator id>/clusters/<id>/`, and the node processes it spawned.
 */
export class ClusterHost {
  private readonly hosted = new Map<string, Hosted>()
  /** Spawned nodes waiting to join, by the hash of their invitation. */
  private readonly joining = new Map<string, (nodeId: string) => void>()
  base = ''

  constructor(
    private readonly state: OrchestratorState,
    private readonly dataDir: string,
    private readonly log: (line: string) => void,
    private readonly nodeCommand: NodeCommand = SELF,
  ) {}

  private get home(): string {
    return join(this.dataDir, 'clusters')
  }

  private get url(): string {
    return `${this.base}/${this.state.id}`
  }

  ids(): string[] {
    return [...this.hosted.keys()]
  }

  /** CLI-8.2: after a restart, the same clusters at the same URLs, and their local nodes started again. */
  async restore(): Promise<void> {
    for (const record of await this.state.clusters()) {
      try {
        const core = asServerCore(await openDataset(record.id, { home: this.home, name: 'orchestrator', capabilities: this.capabilities() }))
        const hosted = await this.serve(record, core)
        for (const node of record.local_nodes) this.start(hosted, node, undefined)
        this.log(`serving cluster ${record.id} again`)
      } catch (error) {
        this.log(`could not serve cluster ${record.id}: ${String(error)}`)
      }
    }
  }

  /**
   * CLI-6.1, CLI-6.2: attaches a dataset: makes its cluster, spawns its main node and waits until it joined, and admits
   * the core that attached, which the admin will own once the main node made them.
   */
  async attach(invitation: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
    const found = await this.state.invitation(invitation)
    if (found === undefined || found.kind !== 'add') throw new ApiError(403, 'not_permitted', 'That is no dataset invitation')
    const rules = this.state.rules
    const dataset = typeof body['dataset'] === 'string' ? body['dataset'] : undefined
    const admin = body['admin'] as { username?: unknown; password?: unknown } | undefined
    const node = body['node'] as NodeAnnouncement | undefined
    if (dataset === undefined || typeof admin?.username !== 'string' || typeof admin.password !== 'string' || typeof node !== 'object' || node === null) {
      throw new ApiError(400, 'bad_request', 'Attaching needs the dataset, the admin and the node')
    }
    const copy = body['main_node_copy'] !== false
    // CLI-2.5: the operator's rules
    if (!rules.accept_datasets) throw new ApiError(403, 'not_permitted', 'This orchestrator accepts no datasets')
    if (this.hosted.size >= rules.max_clusters) throw new ApiError(403, 'not_permitted', 'This orchestrator hosts as many clusters as it may')
    if (copy && !rules.main_node_copies) throw new ApiError(403, 'not_permitted', 'A main node holds no copy here')
    if (!copy) throw new ApiError(501, 'not_available', 'A main node without a copy comes in a later version')
    if (this.hosted.has(dataset) || (await this.state.cluster(dataset)) !== undefined) throw new ApiError(409, 'conflict', 'This orchestrator hosts that dataset already')
    if (!(await this.state.useInvitation(invitation, 'add'))) throw new ApiError(403, 'not_permitted', 'That invitation was used')

    const record: ClusterRecord = { id: dataset, created_at: new Date().toISOString(), main_node_copy: copy, max_nodes_per_user: rules.max_nodes_per_user, local_nodes: [] }
    const core = asServerCore(await createDataset({ datasetId: dataset, storage: { engine: 'none' }, home: this.home, name: 'orchestrator', capabilities: this.capabilities() }))
    await core.keepMetaNeurons()
    await this.state.saveCluster(record)
    const hosted = await this.serve(record, core)
    // the main node: trusted, the publisher, and the cluster's acl@1 (CL-1.7)
    const main = await this.spawn(hosted, { name: 'main', capabilities: ['database@1', 'fetch@1', 'acl@1', 'secrets@1'], copy, main: true })
    await this.saveRecord({ ...hosted.record, secrets_nodes: [main] })
    // the core that attached, as a member (CLI-6.3)
    const admitted = await core.admit({ ...node, name: deviceName(admin.username, node) }, {})
    const token = await this.state.nodeToken(dataset, admitted.nodeId)
    this.inBackground(this.setUp(hosted, main, { admin: { username: admin.username, password: admin.password }, founder: admitted.nodeId }))
    this.log(`attached dataset ${dataset}, main node ${main}`)
    return { endpoint: this.endpointUrl(dataset), nodeId: admitted.nodeId, token, cluster: admitted.cluster }
  }

  /**
   * Once the core that attached is online, the main node copies its dataset and makes the admin (CLI-6.2, CLI-6.3), who
   * then owns that core's node.
   */
  private async setUp(hosted: Hosted, main: string, setup: Setup): Promise<void> {
    const deadline = Date.now() + 5 * 60_000
    while (!hosted.core.cluster.isOnline(setup.founder) || !hosted.core.cluster.isOnline(main)) {
      if (Date.now() > deadline || hosted.core.isClosed) {
        this.log(`cluster ${hosted.record.id} was not set up: its first node did not come online`)
        return
      }
      await sleep(100)
    }
    try {
      const answer = await hosted.core.ask(aclCapability, [{ op: 'setup', admin: setup.admin, founder: setup.founder, orchestrator: this.endpointUrl(hosted.record.id) }])
      if (answer.user !== undefined) await hosted.core.recordNode(setup.founder, { owner: answer.user })
      this.log(`cluster ${hosted.record.id} set up`)
    } catch (error) {
      this.log(`cluster ${hosted.record.id} was not set up: ${String(error)}`)
    }
  }

  /** Asks the cluster's `acl@1` node (CLI-4.3); a refusal is the caller's `not_permitted`. */
  async acl(cluster: string, request: AclRequest): Promise<AclAnswer> {
    const hosted = this.cluster(cluster)
    try {
      return await hosted.core.ask(aclCapability, [request])
    } catch (error) {
      if (error instanceof NotPermittedError || (error as Error).name === 'NotPermittedError') throw new ApiError(403, 'not_permitted', (error as Error).message)
      throw new ApiError(503, 'unavailable', 'The cluster cannot answer that now')
    }
  }

  /** The user of a session token in a cluster (CP-4.4), or 401 and 403. */
  async session(cluster: string, token: string | undefined): Promise<{ user: string; username: string; roles: readonly string[] }> {
    if (token === undefined) throw new ApiError(401, 'unauthorized', 'A token is needed')
    const answer = await this.acl(cluster, { op: 'check', token })
    return { user: answer.user ?? '', username: answer.username ?? '', roles: answer.roles ?? [] }
  }

  async admin(cluster: string, token: string | undefined): Promise<{ user: string; username: string }> {
    const caller = await this.session(cluster, token)
    if (!caller.roles.includes('admin')) throw new ApiError(403, 'not_permitted', 'Only an admin may do this')
    return caller
  }

  /** How many nodes a user owns in a cluster (CL-1.8, CLI-5.3). */
  ownedBy(cluster: string, user: string): number {
    return this.cluster(cluster).core.cluster.nodes.filter((node) => node.owner === user).length
  }

  record(cluster: string): ClusterRecord {
    return this.cluster(cluster).record
  }

  async saveRecord(record: ClusterRecord): Promise<void> {
    this.cluster(record.id).record = record
    await this.state.saveCluster(record)
  }

  /**
   * CL-2.4, CLI-5.2 to CLI-5.4: joining with an invitation. A device link joins a node its user owns, never trusted; a
   * trusted-node invitation a CLI node, as trusted; nothing else joins. The node gets its token (CLI-4.2).
   */
  async join(cluster: string, invitation: string | undefined, body: Record<string, unknown>): Promise<Record<string, unknown>> {
    const hosted = this.cluster(cluster)
    const found = invitation === undefined ? undefined : await this.state.invitation(invitation)
    if (found === undefined || found.cluster !== cluster || (found.kind !== 'link' && found.kind !== 'trust')) throw new ApiError(403, 'not_permitted', 'Joining needs a device link or a trusted-node invitation')
    const node = body['node'] as NodeAnnouncement | undefined
    if (typeof node !== 'object' || node === null || !Array.isArray(node.capabilities)) throw new ApiError(400, 'bad_request', 'Joining needs the node')
    const trusted = found.kind === 'trust'
    // CLI-5.4: a trusted node is a CLI node, never a browser
    if (trusted && node.runtime !== 'nodejs') throw new ApiError(403, 'not_permitted', 'A trusted-node invitation is for minderal node alone')
    // CP-1.3: acl@1 and secrets@1 only on trusted nodes
    if (!trusted && node.capabilities.some((id) => id === 'acl@1' || id === 'secrets@1')) throw new ApiError(403, 'not_permitted', 'Only a trusted node offers acl@1 or secrets@1')
    if (found.kind === 'link' && found.owner !== undefined && this.ownedBy(cluster, found.owner) >= hosted.record.max_nodes_per_user) {
      throw new ApiError(403, 'not_permitted', 'That user owns as many nodes as they may')
    }
    if (!(await this.state.useInvitation(invitation!, found.kind))) throw new ApiError(403, 'not_permitted', 'That invitation was used')
    // CLI-5.5: a device a user owns is named by its user and what it is
    const admitted = await hosted.core.admit(found.owner_username === undefined ? node : { ...node, name: deviceName(found.owner_username, node) }, terms(found))
    const token = await this.state.nodeToken(cluster, admitted.nodeId)
    this.joining.get(hashToken(invitation!))?.(admitted.nodeId)
    this.log(`node ${admitted.nodeId} joined cluster ${cluster}${trusted ? ' as trusted' : ''}`)
    return { nodeId: admitted.nodeId, cluster: admitted.cluster, token }
  }

  /** CLI-7.2, `spawn@1`: starts a node process of its own for a cluster, trusted, and gives its id once it joined. */
  async spawn(hosted: Hosted, node: Omit<LocalNode, 'dir'>): Promise<string> {
    const index = hosted.record.local_nodes.length
    const local: LocalNode = { ...node, dir: join(this.dataDir, 'nodes', hosted.record.id, `${index}-${node.name.replace(/[^a-z0-9-]/gi, '_')}`) }
    const invitation = await this.state.invite('trust', hosted.record.id, node.main ? { main: true } : {})
    const joined = new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new ApiError(504, 'timeout', 'The node did not join in time')), JOIN_TIMEOUT_MS)
      this.joining.set(hashToken(invitation), (nodeId) => {
        clearTimeout(timer)
        resolve(nodeId)
      })
    })
    await this.saveRecord({ ...hosted.record, local_nodes: [...hosted.record.local_nodes, local] })
    this.start(hosted, local, invitation)
    try {
      const nodeId = await joined
      const deadline = Date.now() + JOIN_TIMEOUT_MS
      while (!hosted.core.cluster.isOnline(nodeId) && Date.now() < deadline) await sleep(50)
      return nodeId
    } finally {
      this.joining.delete(hashToken(invitation))
    }
  }

  /** `PUT /clusters/<id>/secrets/<name>` (CP-5.3): the value goes to every `secrets@1` node that holds them. */
  async setSecret(cluster: string, session: string, name: string, value: string | null, description: string | undefined): Promise<Record<string, unknown>> {
    await this.admin(cluster, session)
    const hosted = this.cluster(cluster)
    let answer: Record<string, unknown> = {}
    for (const node of hosted.record.secrets_nodes ?? []) {
      const request = value === null ? { op: 'remove' as const, as: session, name } : { op: 'set' as const, as: session, name, value, ...(description === undefined ? {} : { description }) }
      answer = { ...(await this.onNode(hosted, node, () => hosted.core.askNode(node, secretsCapability, [request]))) }
    }
    return answer
  }

  /**
   * `PATCH /clusters/<id>/nodes/<node>` (CLI-3.3): an admin enables or disables a node's capabilities and names who
   * uses them (CL-1.9, CP-2.3), or approves a `secrets@1` node, which then receives the values from another, encrypted
   * for it alone (CP-5.4).
   */
  async changeNode(cluster: string, session: string, nodeId: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
    await this.admin(cluster, session)
    const hosted = this.cluster(cluster)
    const node = hosted.core.cluster.nodes.find((one) => one.id === nodeId)
    if (node === undefined) throw new ApiError(404, 'not_found', 'No such node in this cluster')
    const capabilities = body['capabilities']
    if (typeof capabilities === 'object' && capabilities !== null) {
      const grants: Record<string, { enabled: boolean; used_by_roles: readonly string[] | null }> = {}
      for (const [id, choice] of Object.entries(capabilities as Record<string, Record<string, unknown>>)) {
        const before = node.grants?.[id]
        const roles = choice['used_by_roles']
        grants[id] = {
          enabled: typeof choice['enabled'] === 'boolean' ? choice['enabled'] : (before?.enabled ?? true),
          used_by_roles: roles === null ? null : Array.isArray(roles) ? roles.filter((role): role is string => typeof role === 'string') : (before?.used_by_roles ?? (id === 'database@1' ? null : ['admin'])),
        }
      }
      await hosted.core.recordNode(nodeId, { grants })
    }
    if (body['approve_secrets'] === true) {
      const holders = hosted.record.secrets_nodes ?? []
      if (!node.capabilities.includes(secretsCapability.id) || node.trusted !== true) throw new ApiError(400, 'not_valid', 'Only a trusted node offering secrets@1 holds secrets')
      if (!holders.includes(nodeId)) {
        const from = holders.find((one) => hosted.core.cluster.isOnline(one))
        if (from === undefined) throw new ApiError(503, 'unavailable', 'No node that holds the secrets is online')
        const key = await this.onNode(hosted, nodeId, () => hosted.core.askNode(nodeId, secretsCapability, [{ op: 'key' }]))
        const shared = await this.onNode(hosted, from, () => hosted.core.askNode(from, secretsCapability, [{ op: 'share', as: session, to: key.public_key ?? '' }]))
        await this.onNode(hosted, nodeId, () => hosted.core.askNode(nodeId, secretsCapability, [{ op: 'receive', as: session, bundle: shared.bundle ?? '' }]))
        await this.saveRecord({ ...hosted.record, secrets_nodes: [...holders, nodeId] })
      }
    }
    return {}
  }

  /** A call to one node, its refusal the caller's. */
  private async onNode<T>(hosted: Hosted, node: string, call: () => Promise<T>): Promise<T> {
    try {
      return await call()
    } catch (error) {
      if ((error as Error).name === 'NotPermittedError') throw new ApiError(403, 'not_permitted', (error as Error).message)
      throw new ApiError(503, 'unavailable', `Node ${node} cannot answer that now`)
    }
  }

  /**
   * CL-12.1: a node leaves, or is removed: out of the cluster document, its token and channel ended. The main node
   * deletes its `core:node` neuron as `system` (CL-1.8).
   */
  async removeNode(cluster: string, nodeId: string): Promise<void> {
    const hosted = this.cluster(cluster)
    await hosted.core.removeNode(nodeId)
    await this.state.endNodeTokens(cluster, nodeId)
    this.log(`node ${nodeId} is out of cluster ${cluster}`)
  }

  /** `DELETE /clusters/<id>/nodes/<node>`: an admin removes any node, a user the nodes they own (CL-12.1). */
  async removeNodeFor(cluster: string, session: string | undefined, nodeId: string): Promise<void> {
    const caller = await this.session(cluster, session)
    const node = this.cluster(cluster).core.cluster.nodes.find((one) => one.id === nodeId)
    if (node === undefined) throw new ApiError(404, 'not_found', 'No such node in this cluster')
    if (!caller.roles.includes('admin') && node.owner !== caller.user) throw new ApiError(403, 'not_permitted', 'Only an admin, or its owner, removes a node')
    if (node.role === 'orchestrator' || node.id === this.cluster(cluster).core.cluster.publisher?.id) throw new ApiError(400, 'not_valid', 'The orchestrator and the publisher stay')
    await this.removeNode(cluster, nodeId)
  }

  /** CL-12.4: removing a user removes every node they own, and ends their sessions (`acl@1`). */
  async removeUser(cluster: string, session: string, username: string): Promise<Record<string, unknown>> {
    const answer = await this.acl(cluster, { op: 'remove_user', as: session, username })
    if (typeof answer.user === 'string') {
      for (const node of this.cluster(cluster).core.cluster.nodes.filter((one) => one.owner === answer.user)) await this.removeNode(cluster, node.id)
    }
    return { ...answer }
  }

  /** CL-12.5: an admin names another trusted holder the publisher, once the one before is gone. */
  async namePublisher(cluster: string, session: string | undefined, nodeId: string): Promise<void> {
    await this.admin(cluster, session)
    try {
      await this.cluster(cluster).core.namePublisher(nodeId)
    } catch (error) {
      const status = (error as { status?: number }).status
      throw new ApiError(status ?? 400, status === 409 ? 'conflict' : 'not_valid', (error as Error).message)
    }
  }

  async revoked(cluster: string, session: string | undefined): Promise<unknown[]> {
    await this.admin(cluster, session)
    return this.state.revoked(cluster)
  }

  /** `POST /clusters/<id>/nodes` (CLI-3.3): a local node an admin asked for. */
  async spawnFor(cluster: string, name: string, capabilities: readonly string[]): Promise<string> {
    return this.spawn(this.cluster(cluster), { name, capabilities, copy: capabilities.includes('database@1'), main: false })
  }

  /** Requests under `/clusters/<id>/` of the cluster protocol, once their node token was checked. */
  async forward(cluster: string, request: IncomingMessage, response: ServerResponse, path: readonly string[], query: URLSearchParams): Promise<void> {
    await this.cluster(cluster).endpoint.handle(request, response, path, query)
  }

  has(cluster: string): boolean {
    return this.hosted.has(cluster)
  }

  /** A node's token, for this cluster (CLI-4.2). */
  async nodeOf(cluster: string, token: string | undefined): Promise<string | undefined> {
    if (token === undefined) return undefined
    const found = await this.state.nodeOfToken(token)
    return found?.cluster === cluster && this.cluster(cluster).core.cluster.nodes.some((node) => node.id === found.node) ? found.node : undefined
  }

  async invitationFor(cluster: string, token: string | undefined): Promise<Invitation | undefined> {
    if (token === undefined) return undefined
    const found = await this.state.invitation(token)
    return found?.cluster === cluster ? found : undefined
  }

  /** Stopping the orchestrator stops its nodes, each given 10 seconds (CLI-7.2), and closes its clusters. */
  async stop(): Promise<void> {
    await Promise.all([...this.hosted.values()].flatMap((hosted) => hosted.supervisors.map((supervisor) => supervisor.stop())))
    for (const hosted of this.hosted.values()) await hosted.core.close().catch(() => undefined)
    this.hosted.clear()
  }

  endpointUrl(cluster: string): string {
    return `${this.url}/clusters/${encodeURIComponent(cluster)}`
  }

  /** The orchestrator's own runtime capabilities: `spawn@1` (CP-3.1), for an admin. */
  private capabilities() {
    return {
      add: [
        {
          capability: spawnCapability,
          implementation: async (core: unknown, request: SpawnRequest) => {
            const cluster = (core as ServerCore).datasetId
            await this.admin(cluster, request.as).catch((error: unknown) => {
              throw error instanceof ApiError ? new NotPermittedError(error.message) : error
            })
            const node = await this.spawn(this.cluster(cluster), { name: request.name ?? 'node', capabilities: request.capabilities, copy: request.capabilities.includes('database@1'), main: false })
            return { node }
          },
        },
      ],
    }
  }

  private async serve(record: ClusterRecord, core: ServerCore): Promise<Hosted> {
    const endpoint = await core.embed(this.endpointUrl(record.id))
    // CL-12.3: the publisher reported a forbidden write; its sender is revoked, and why is kept for admins
    core.onForbiddenReport((report) => {
      const node = core.cluster.nodes.find((one) => one.id === report.node)
      if (node === undefined || node.trusted === true) return
      this.inBackground(
        (async () => {
          await this.state.recordRevoked(record.id, { node: node.id, name: node.name, owner: node.owner ?? null, at: new Date().toISOString(), neuron: report.neuron, rev: report.rev, refusal: report.refusal })
          await this.removeNode(record.id, node.id)
          this.log(`revoked node ${node.id} of cluster ${record.id}: a forbidden write of ${report.neuron}`)
        })(),
      )
    })
    const hosted: Hosted = { record, core, endpoint, supervisors: [] }
    this.hosted.set(record.id, hosted)
    return hosted
  }

  private start(hosted: Hosted, node: LocalNode, invitation: string | undefined): void {
    // its URL, as any node's (CLI-7.1): the invitation only for the first start, afterwards it has its own token
    const link = new URL(this.url)
    link.searchParams.set('cluster', hosted.record.id)
    if (invitation !== undefined) link.searchParams.set('token', invitation)
    // its own data directory under the orchestrator's (CLI-7.2)
    const args = [...this.nodeCommand.args, 'node', link.toString(), '--data', node.dir]
    // its name, its capabilities and whether it holds a copy (CLI-7.2)
    const spawned: SpawnedNode = { name: node.name, capabilities: node.capabilities, copy: node.copy }
    // a node outlives no orchestrator, even one that was killed: it watches for it (CLI-7.2)
    const supervisor = new Supervisor({ command: this.nodeCommand.command, args, env: { MINDERAL_ORCHESTRATOR_PID: String(process.pid), MINDERAL_NODE: JSON.stringify(spawned) }, log: join(this.dataDir, 'logs', `node-${hosted.record.id}-${node.name}.log`) })
    hosted.supervisors.push(supervisor)
    supervisor.start()
  }

  private cluster(id: string): Hosted {
    const hosted = this.hosted.get(id)
    if (hosted === undefined) throw new ApiError(404, 'not_found', 'No such cluster here')
    return hosted
  }

  private inBackground(work: Promise<void>): void {
    work.catch((error: unknown) => this.log(String(error)))
  }
}

function terms(invitation: Invitation): { trusted?: boolean; owner?: string; main?: boolean } {
  return {
    ...(invitation.kind === 'trust' ? { trusted: true } : {}),
    ...(invitation.owner === undefined ? {} : { owner: invitation.owner }),
    ...(invitation.main === true ? { main: true } : {}),
  }
}

/**
 * CLI-5.5: the name of a node a user owns: their username and what the device is, by the OS it says it runs, such as
 * `ana android`, `ana pc` or `ana macos`; its runtime's when it says none it knows.
 */
export function deviceName(username: string, node: { readonly os?: string | undefined; readonly runtime: NodeAnnouncement['runtime'] }): string {
  const os = node.os ?? ''
  const device = /android/i.test(os)
    ? 'android'
    : /ios|iphone|ipad/i.test(os)
      ? 'ios'
      : /mac|darwin/i.test(os)
        ? 'macos'
        : /windows/i.test(os)
          ? 'pc'
          : /chrome ?os|cros/i.test(os)
            ? 'chromeos'
            : /linux/i.test(os)
              ? 'linux'
              : node.runtime === 'browser'
                ? 'browser'
                : 'pc'
  return `${username} ${device}`.slice(0, 200)
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
