import { DATABASE_CAPABILITY, publisherOf } from './cluster/ClusterDocument.js'
import { recordForbidden } from './dataset/forbidden.js'
import type { ForbiddenWrite } from './dataset/Publisher.js'
import { databaseCapability } from './capabilities/database/contract.js'
import type { ServeOptions } from './capabilities/serve/contract.js'
import type { Capability } from './capabilities/Capability.js'
import type { ChangeNotice, Presence } from './cluster/channel.js'
import { CLUSTER_DOCUMENT_ID, newNode, withAnnouncement, withNode, type ClusterDocument, type ClusterNode, type Grant, type NodeAnnouncement } from './cluster/ClusterDocument.js'
import { readClusterDocument } from './cluster/clusterStorage.js'
import { RelayHub } from './cluster/RelayHub.js'
import { Core, type CoreContext } from './Core.js'
import { errorResponse, type CouchRequest, type CouchResponse } from './database/couchApi.js'
import { CouchError } from './database/CouchError.js'
import { CapabilityUnavailableError } from './errors.js'
import { HttpError } from './server/http.js'
import { DatasetEndpoint, type EndpointHost } from './server/DatasetEndpoint.js'
import { serveDataset, type ServedDataset } from './server/serveDataset.js'

export class ServerCore extends Core {
  readonly runtime: 'nodejs' = 'nodejs'
  private serving: Promise<ServedDataset> | undefined
  private servedUrl: string | undefined
  private hub: RelayHub | undefined
  private unsubscribeCluster: (() => void) | undefined
  private broadcastRevision: string | undefined
  private presenceTimer: ReturnType<typeof setTimeout> | undefined
  /** Which data holder each requester was last served by: replication goes smoother when it stays. */
  private readonly affinity: Map<string, string>

  private constructor(context: CoreContext) {
    super(context)
    this.affinity = new Map()
  }

  static create(context: CoreContext): ServerCore {
    return new ServerCore(context)
  }

  /** The `serve` capability's implementation; reached through `core.serve()`. */
  async startServing(options: ServeOptions): Promise<string> {
    this.serving ??= this.launch(options)
    try {
      return (await this.serving).url
    } catch (error) {
      this.serving = undefined
      throw error
    }
  }

  protected override currentEndpoint(): string | undefined {
    return this.servedUrl
  }

  protected override async beforeClose(): Promise<void> {
    this.unsubscribeCluster?.()
    clearTimeout(this.presenceTimer)
    this.hub?.close()
    this.hub = undefined
    this.embedded?.close()
    this.embedded = undefined
    const serving = this.serving
    this.serving = undefined
    if (serving === undefined) return
    let served: ServedDataset
    try {
      served = await serving
    } catch {
      return
    }
    await served.stop()
  }

  /** As orchestrator, notices go straight down every member's channel. */
  protected override async deliverNotice(notice: ChangeNotice): Promise<void> {
    const hub = this.hub
    if (hub === undefined) return super.deliverNotice(notice)
    hub.broadcast({ t: 'changed', ...notice })
  }

  protected override seqMoved(): void {
    if (this.hub === undefined) super.seqMoved()
    else this.schedulePresence()
  }

  private embedded: EmbeddedEndpoint | undefined
  private get trust(): ((node: NodeAnnouncement) => boolean) | undefined {
    return this.trustNodes
  }

  private async launch(options: ServeOptions): Promise<ServedDataset> {
    if (this.role === 'orchestrator') this.hostChannels()
    const served = await serveDataset(this.datasetId, options, this.endpointHost(options.origins ?? []))
    this.servedUrl = served.url
    if (!this.writesClusterDocument()) {
      // a member announces its endpoint through the orchestrator; unreachable now, it retries on the next sync
      this.inBackground(this.announce())
      return served
    }
    try {
      await this.announce()
    } catch (error) {
      this.servedUrl = undefined
      await served.stop()
      throw error
    }
    return served
  }

  /**
   * As orchestrator: accept member channels, track who is online, push presence and cluster changes
   * down every channel, and relay requests to members through them.
   */
  private hostChannels(): void {
    const hub = new RelayHub(this.presenceTiming, () => {
      const online = this.presence()
      this.adoptPresence(online)
      hub.broadcast({ t: 'presence', online })
    })
    this.hub = hub
    this.adoptPresence(this.presence())
    this.setRelay(async (nodeId: string, capabilityId: string, args: unknown, selfId: string, signal?: AbortSignal, author?: string | null) =>
      hub.open(nodeId, capabilityId, args, signal, { from: selfId, author: author ?? null }),
    )
    this.unsubscribeCluster = this.cluster.subscribe(() => {
      const revision = this.clusterRevision
      if (revision === undefined || revision === this.broadcastRevision) return
      this.broadcastRevision = revision
      this.inBackground(this.pushClusterDocument((message) => hub.broadcast(message)))
    })
  }

  private presence(): Presence[] {
    const seq = this.cluster.seqOf(this.nodeId)
    const self: Presence = {
      id: this.nodeId,
      since: this.cluster.onlineSince(this.nodeId) ?? new Date().toISOString(),
      ...(seq === undefined ? {} : { seq: seq.seq }),
      ...(seq?.changedAt === undefined ? {} : { changedAt: seq.changedAt }),
    }
    return [self, ...(this.hub?.presence() ?? [])]
  }

  /** Seqs move with every write: presence goes out at most every quarter second for them. */
  private schedulePresence(): void {
    const hub = this.hub
    if (hub === undefined || this.presenceTimer !== undefined) return
    this.presenceTimer = setTimeout(() => {
      this.presenceTimer = undefined
      if (this.hub !== hub) return
      const online = this.presence()
      this.adoptPresence(online)
      hub.broadcast({ t: 'presence', online })
    }, 250)
    ;(this.presenceTimer as { unref?: () => void }).unref?.()
  }

  /** A member's copy changed: pass its notice to everyone else, and to this core's own watchers. */
  private passOn(notice: ChangeNotice): boolean {
    const hub = this.hub
    if (hub === undefined || !hub.isOnline(notice.node)) return false
    if (hub.progress(notice.node, notice.seq)) this.schedulePresence()
    hub.broadcast({ t: 'changed', ...notice }, notice.node)
    this.hearNotice({ t: 'notice', notice })
    return true
  }

  private async pushClusterDocument(send: (message: { t: 'cluster'; document: unknown }) => void): Promise<void> {
    const document = await this.database.database.get(CLUSTER_DOCUMENT_ID, { revs: true })
    send({ t: 'cluster', document })
  }

  private endpointHost(origins: readonly string[]): EndpointHost {
    return {
      origins,
      status: async () => ({
        cluster: await readClusterDocument(this.database.database, this.datasetId),
        online: this.hub === undefined ? [] : this.presence(),
        holdsData: this.holdsData,
      }),
      // CL-1.6: a cluster run without the CLI MAY trust the Node.js nodes that join it; a browser never
      join: async (announcement) => this.admit(announcement, this.trust?.(announcement) === true && announcement.runtime !== 'browser' ? { trusted: true } : {}),
      announce: async (nodeId, announcement) => this.record(nodeId, announcement),
      // CL-6.9: the publisher reports a forbidden write; the orchestrator keeps it, to revoke the node (CL-12.3)
      forbidden: async (from, report) => {
        this.requireOrchestrator()
        if (this.cluster.publisher?.id !== from) throw new HttpError(403, 'forbidden', 'Only the publisher reports forbidden writes')
        await recordForbidden(this.database.database, report)
        // the runtime hosting the orchestrator revokes the node that sent it (CL-12.3)
        if (report.node !== null) for (const listener of this.forbiddenListeners) listener(report)
      },
      leave: async (nodeId) => this.removeNode(nodeId),
      isMember: (nodeId) => this.cluster.nodes.some((node) => node.id === nodeId),
      invoke: (capabilityId, caller) => {
        const entry = this.capabilitySet.forwardable(capabilityId)
        if (entry === undefined || this.isClosed || (capabilityId === databaseCapability.id && !this.holdsData)) return undefined
        // CL-1.9, CP-2.3: enabled for others, and permitted to whoever asks; secrets put in here alone (CP-2.4)
        return { capability: entry.capability, prepare: async (args, author) => this.admitCall(capabilityId, { from: caller.from, author }, args), run: async (args) => entry.run(this, args) }
      },
      database: async (request, requester, signal, target) => this.answer(request, requester, signal, target),
      channel: (nodeId, sink) => {
        const hub = this.hub
        if (hub === undefined) return undefined
        const disconnect = hub.connect(nodeId, sink)
        sink.send({ t: 'presence', online: this.presence() })
        this.inBackground(this.pushClusterDocument((message) => sink.send(message)))
        return disconnect
      },
      heartbeat: (nodeId, seq) => {
        const hub = this.hub
        if (hub === undefined || !hub.heartbeat(nodeId)) return false
        if (seq !== undefined && hub.progress(nodeId, seq)) this.schedulePresence()
        return true
      },
      changed: (notice) => this.passOn(notice),
      reply: (nodeId, requestId, frames) => this.hub?.reply(nodeId, requestId, frames) ?? false,
      relay: async (nodeId, capabilityId, args, signal, caller) => {
        const hub = this.hub
        if (hub === undefined) throw new HttpError(404, 'not_found', 'This node relays nothing; ask the orchestrator')
        return hub.open(nodeId, capabilityId, args, signal, caller)
      },
    }
  }

  /**
   * Answers the CouchDB API: from the local copy, or — holding none, or asked for another node — by
   * relaying the request to an online member holding the data, other than the requester itself: `target`
   * only when given. With none online, 503: replicators retry, and the data is there again once a holder is.
   */
  private async answer(request: CouchRequest, requester: string | undefined, signal: AbortSignal, target?: string): Promise<CouchResponse> {
    if (this.holdsData && (target === undefined || target === this.nodeId)) return this.answerLocally(request, signal, requester)
    const hub = this.hub
    const holders = this.cluster
      .nodesWith(databaseCapability)
      .filter((node) => node.id !== this.nodeId && node.id !== requester && hub?.isOnline(node.id) === true)
      // in a cluster of the CLI, a core without a copy is served by trusted holders alone (CL-3.4)
      .filter((node) => !this.cluster.meta || node.trusted === true || this.cluster.nodes.find((one) => one.id === requester)?.capabilities.includes(databaseCapability.id) === true)
      .filter((node) => target === undefined || node.id === target)
    if (hub === undefined || holders.length === 0) {
      return errorResponse(new CouchError(503, 'unavailable', 'No node holding the data is online'))
    }
    const routes = holders.map((node) => ({
      node,
      // the holder learns which node sent the request, as its token says: the publisher judges its writes (CL-6.8)
      open: async (capabilityId: string, args: unknown, _selfId: string, routeSignal?: AbortSignal) =>
        hub.open(node.id, capabilityId, args, routeSignal ?? signal, { from: requester, author: null }),
    }))
    // the publisher first, which a joining node copies from and a core without a copy writes through (cluster.md
    // CL-2.2, CL-3.4); then the node that answered this requester last
    const publisher = this.cluster.publisher?.id
    const prefer = target ?? (publisher !== undefined && holders.some((node) => node.id === publisher) ? publisher : requester === undefined ? undefined : this.affinity.get(requester))
    try {
      const response = await this.forwardTo(databaseCapability, [request], routes, prefer, signal, request.query.feed !== 'longpoll')
      if (requester !== undefined && target === undefined) this.affinity.set(requester, response.servedBy)
      return response.result
    } catch (error) {
      if (error instanceof CapabilityUnavailableError) {
        return errorResponse(new CouchError(503, 'unavailable', 'No node holding the data could answer'))
      }
      return errorResponse(new CouchError(502, 'bad_gateway', error instanceof Error ? error.message : String(error)))
    }
  }

  /** The orchestrator's side of joining: the orchestrator generates the newcomer's node id. */
  /**
   * The orchestrator's side of joining: it generates the newcomer's node id. The runtime hosting it MAY admit the node
   * as trusted, with an owner (cluster.md CL-1.6, CL-2.4); a trusted node that holds a copy is named the publisher when
   * it is the main node, or when there is none yet (CL-6.1).
   */
  async admit(announcement: NodeAnnouncement, as: Admission = {}): Promise<{ nodeId: string; cluster: unknown }> {
    this.requireOrchestrator()
    const node: ClusterNode = { ...newNode(crypto.randomUUID(), 'member', announcement, new Date()), ...(as.trusted === true ? { trusted: true } : {}), ...(as.owner === undefined ? {} : { owner: as.owner }) }
    await this.changeClusterDocument((document) => named(withNode(document, node), node, as.main === true))
    return { nodeId: node.id, cluster: await this.database.database.get(CLUSTER_DOCUMENT_ID, { revs: true }) }
  }

  /** Asks another node of the cluster for a capability, such as the main node's `acl@1` (cli.md CLI-4.3). */
  async ask<Args extends readonly unknown[], Result>(capability: Capability<Args, Result>, args: Args): Promise<Result> {
    return this.perform(capability, args)
  }

  /** Asks one node in particular, such as a `secrets@1` node an admin approves (capabilities.md CP-5.4). */
  async askNode<Args extends readonly unknown[], Result>(nodeId: string, capability: Capability<Args, Result>, args: Args): Promise<Result> {
    const routes = this.cluster.nodes.some((node) => node.id === nodeId) ? this.routesTo(nodeId, capability.id) : []
    if (routes.length === 0) throw new CapabilityUnavailableError(capability.id)
    return this.forwardOn(capability, args, routes)
  }

  private readonly forbiddenListeners = new Set<(report: ForbiddenWrite) => void>()

  /** Called with each forbidden write the publisher reports (CL-6.9), for the runtime to revoke its sender (CL-12.3). */
  onForbiddenReport(listener: (report: ForbiddenWrite) => void): () => void {
    this.forbiddenListeners.add(listener)
    return () => this.forbiddenListeners.delete(listener)
  }

  /**
   * CL-12.1: takes a node out of the cluster document and ends its channel; it was the publisher no more. Its token,
   * when the runtime gave it one, is the runtime's to end.
   */
  async removeNode(nodeId: string): Promise<void> {
    this.requireOrchestrator()
    if (nodeId === this.nodeId) throw new HttpError(400, 'bad_request', 'The orchestrator does not leave its own cluster')
    await this.changeClusterDocument((document) => {
      if (!document.nodes.some((node) => node.id === nodeId)) return undefined
      const { publisher, ...rest } = document
      return { ...rest, nodes: document.nodes.filter((node) => node.id !== nodeId), ...(publisher === undefined || publisher === nodeId ? {} : { publisher }) }
    })
    this.hub?.remove(nodeId)
  }

  /**
   * CL-12.5, CL-6.1: names another trusted holder the publisher, once the one before is gone for good. Writes it
   * published that no other copy pulled are lost.
   */
  async namePublisher(nodeId: string): Promise<void> {
    this.requireOrchestrator()
    const node = this.cluster.nodes.find((one) => one.id === nodeId)
    if (node === undefined || node.trusted !== true || !node.capabilities.includes(DATABASE_CAPABILITY)) throw new HttpError(400, 'not_valid', 'Only a trusted node holding a copy publishes')
    const current = this.cluster.publisher
    if (current !== undefined && current.id !== nodeId && this.cluster.isOnline(current.id)) throw new HttpError(409, 'conflict', 'The publisher is online')
    await this.changeClusterDocument((document) => (document.publisher === nodeId ? undefined : { ...document, publisher: nodeId }))
  }

  /** For a runtime whose main node keeps the meta neurons (cli.md): says so in the cluster document (CL-1.8, CL-1.9). */
  async keepMetaNeurons(): Promise<void> {
    this.requireOrchestrator()
    await this.changeClusterDocument((document) => (document.meta === true ? undefined : { ...document, meta: true }))
  }

  /** Changes what the cluster document records of a node: whether it is trusted, and its owner (CL-1.6, CL-1.8). */
  async recordNode(nodeId: string, change: Admission): Promise<void> {
    this.requireOrchestrator()
    await this.changeClusterDocument((document) => {
      const node = document.nodes.find((one) => one.id === nodeId)
      if (node === undefined) throw new HttpError(404, 'not_found', `Node ${nodeId} is not part of this cluster`)
      const changed: ClusterNode = {
        ...node,
        ...(change.trusted === undefined ? {} : { trusted: change.trusted }),
        ...(change.owner === undefined ? {} : { owner: change.owner }),
        ...(change.grants === undefined ? {} : { grants: { ...node.grants, ...change.grants } }),
      }
      return named(withNode(document, changed), changed, change.main === true)
    })
  }

  /**
   * The dataset's endpoint, for a runtime that serves it from its own HTTP server (`cli.md`): requests under `url` are
   * given to `handle` with the path after it. The cluster records `url` as where this node is reached.
   */
  async embed(url: string): Promise<EmbeddedEndpoint> {
    if (this.role === 'orchestrator' && this.hub === undefined) this.hostChannels()
    const endpoint = new DatasetEndpoint(`minderal-${this.datasetId}`, this.endpointHost(['*']))
    this.servedUrl = url
    this.embedded = endpoint
    await this.announce()
    return endpoint
  }

  private async record(nodeId: string, announcement: NodeAnnouncement): Promise<unknown> {
    this.requireOrchestrator()
    if (!this.cluster.nodes.some((node) => node.id === nodeId)) {
      throw new HttpError(404, 'not_found', `Node ${nodeId} is not part of this cluster; join it first`)
    }
    return this.changeClusterDocument((document) => withAnnouncement(document, nodeId, announcement, new Date()))
  }

  private requireOrchestrator(): void {
    if (this.role !== 'orchestrator') {
      throw new HttpError(403, 'forbidden', 'This node is a member; join and announce through the orchestrator')
    }
  }
}

/** How the runtime hosting an orchestrator admits a node (cluster.md CL-1.6, CL-1.7, CL-2.4). */
export interface Admission {
  readonly trusted?: boolean
  readonly owner?: string | null
  /** The main node of the cluster (CL-1.7). */
  readonly main?: boolean
  /** An admin's choices for its capabilities, merged into those it has (CL-1.9, CP-2.3). */
  readonly grants?: Readonly<Record<string, Grant>>
}

/** A dataset endpoint served from another HTTP server: what `Mount` is to the listener pool. */
export interface EmbeddedEndpoint {
  handle(request: import('node:http').IncomingMessage, response: import('node:http').ServerResponse, path: readonly string[], query: URLSearchParams): Promise<void>
  close(): void
}

/**
 * CL-6.1: a trusted node that holds a copy becomes the publisher when it is the main node, or when the orchestrator
 * holds no copy and none is named yet. A node that is not trusted is never named.
 */
function named(document: ClusterDocument, node: ClusterNode, main: boolean): ClusterDocument {
  if (!node.capabilities.includes(DATABASE_CAPABILITY) || node.trusted !== true) return document
  if (main || publisherOf(document) === undefined) return { ...document, publisher: node.id }
  return document
}

