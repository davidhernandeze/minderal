import { ReceivedGate, refusedReceived, type RefusedReceived } from './dataset/received.js'
import { Publisher } from './dataset/Publisher.js'
import { authoredStore, forbidden, type Author } from './dataset/authored.js'
import { forbiddenWrites, recordForbidden, type ForbiddenRecord } from './dataset/forbidden.js'
import type { ForbiddenWrite } from './dataset/Publisher.js'
import { purgedIds } from './dataset/purges.js'
import { changeSuperseded, SupersededWatcher, supersededWrites, type SupersededWrite } from './dataset/superseded.js'
import { readCurrent } from './storage/revisions.js'
import type { Json } from './neurons/format.js'
import type { CapabilitySet, NodeSetup } from './capabilities/CapabilitySet.js'
import { databaseCapability } from './capabilities/database/contract.js'
import { fetchCapability, parseHttpUrl, type FetchOptions } from './capabilities/fetch/contract.js'
import { bindCapabilityMethod } from './capabilities/methods.js'
import type { AnyCapability, Capability, Wire } from './capabilities/Capability.js'
import { allCapabilities } from './capabilities/catalog.js'
import { AskFailed, type AskRequest, type RunRecords, type WaitingRun } from './model/asking.js'
import type { Caller } from './cluster/channel.js'
import { readAll } from './util/bytes.js'
import { LocalStore } from './dataset/locals.js'
import { SECRET_MARKER, secretMarker } from './library/code/representations.js'
import { serveCapability, type ServeOptions } from './capabilities/serve/contract.js'
import { isPresenceList, parseChangeNotice, type ChangeNotice, type ChannelMessage, type Presence, type PresenceTiming } from './cluster/channel.js'
import { ChannelClient } from './cluster/ChannelClient.js'
import { Cluster, type ClusterView, type LocalRelay } from './cluster/Cluster.js'
import type { Route } from './cluster/delegate.js'
import { callCluster } from './cluster/clusterClient.js'
import { serializeError } from './cluster/frames.js'
import { NoticeBatcher } from './cluster/NoticeBatcher.js'
import { produceFrames } from './cluster/produceFrames.js'
import {
  CLUSTER_DOCUMENT_ID,
  announcementChanges,
  isClusterDocument,
  withAnnouncement,
  type ClusterDocument,
  type NodeAnnouncement,
  type NodeRole,
} from './cluster/ClusterDocument.js'
import { updateClusterDocument } from './cluster/clusterStorage.js'
import { errorResponse, handleCouchRequest, writtenChanges, type CouchRequest, type CouchResponse, type WrittenChange } from './database/couchApi.js'
import { CouchError } from './database/CouchError.js'
import { isSystemId } from './neurons/ids.js'
import { clusterStore, type NoticeEvent } from './dataset/ClusterStore.js'
import { Dataset } from './dataset/Dataset.js'
import { Ui } from './dataset/Ui.js'
import { library, type Library } from './library/Library.js'
import { PENDING_TEMPLATE_ID } from './library/template.js'
import type { DocumentStore } from './dataset/DocumentStore.js'
import { localStore } from './dataset/LocalStore.js'
import { scanLookups, type Lookups, type ReadStats } from './dataset/Lookups.js'
import { SystemIndex } from './dataset/SystemIndex.js'
import { PullScheduler } from './dataset/PullScheduler.js'
import { CapabilityUnavailableError, ClusterError, CoreClosedError, DocumentConflictError, NetworkError, NeuronRefusedError, NotPermittedError } from './errors.js'
import { refusal, type Refusal, type RefusalCode } from './neurons/refusals.js'
import { idForm } from './neurons/ids.js'
import type { ClusterNode } from './cluster/ClusterDocument.js'
import type { Platform } from './platform/Platform.js'
import type { Runtime } from './Runtime.js'
import type { DatabaseHandle } from './storage/DatabasePool.js'
import { CORE_VERSION } from './version.js'

export interface CoreContext {
  readonly platform: Platform
  readonly datasetId: string
  readonly nodeId: string
  readonly database: DatabaseHandle
  /** The database of the copy's system records (DS-4.3), for a core holding a copy. */
  readonly index?: DatabaseHandle | undefined
  readonly cluster: ClusterDocument
  /** Endpoints this node joined through, used to reach the cluster before the cluster document names one. */
  readonly bootstrap: readonly string[]
  /** The token its orchestrator gave this node, which every request to it carries (cli.md CLI-4.2). */
  readonly token?: string | undefined
  /** A name the user gave this node now, replacing the one on record. */
  readonly name: string | undefined
  /** False for a core holding no copy of the dataset: its database holds the cluster document only. */
  readonly holdsData: boolean
  /** Lease timing an orchestrator gives its members. */
  readonly presence: PresenceTiming
  /** The capabilities this node implements, when its runtime's differ from its platform's (capabilities.md CP-1.2). */
  readonly capabilities?: CapabilitySet<any> | undefined
  /** Where a node offering secrets@1 keeps their values, to put them in a capability's arguments (CP-2.4, CP-5.2). */
  readonly secrets?: SecretValues | undefined
  /** As orchestrator: which joining nodes it admits as trusted (cluster.md CL-1.6), for a cluster run without the CLI. */
  readonly trust?: ((node: NodeAnnouncement) => boolean) | undefined
  /** It left its cluster, or was removed (CL-12.2): it reaches no orchestrator, and its copy exchanges no more writes. */
  readonly left?: boolean | undefined
  /** The device's local values for this dataset (dataset.md §29). */
  readonly locals?: LocalStore | undefined
  /** Records that it left, so it opens as such from then on. */
  readonly markLeft?: (() => Promise<void>) | undefined
}

/** The values of secrets, on a node offering secrets@1 (capabilities.md §5): by the id of their `core:secret` neuron. */
export interface SecretValues {
  value(core: Core, secret: string): Promise<string | undefined>
}

export interface SyncReport {
  readonly pushed: number
  readonly pulled: number
}

/** Starts a core once created; internal to the library, so implementers never see it on `Core`. */
export const startCore: unique symbol = Symbol('startCore')

/** Answers a CouchDB API request from the core's own copy; the `database` capability's implementation. */
export const answerDatabase: unique symbol = Symbol('answerDatabase')
/** The derived system records of a core that holds a copy, for tests and tools (DS-4.3). */
export const systemIndex: unique symbol = Symbol('systemIndex')

const LIVE_SYNC_MAX_BACKOFF_MS = 30_000

/** Members pull this many heartbeats apart even without notices, in case one was lost. */
const FALLBACK_PULL_HEARTBEATS = 30

export abstract class Core {
  abstract readonly runtime: Runtime
  readonly datasetId: string
  readonly nodeId: string
  /** The dataset's neurons: read through their definitions, written through every rule (DS-3.8). */
  readonly dataset: Dataset
  /** The elements this core works out for a core UI (dataset.md §23, core-ui.md §4). */
  readonly ui: Ui
  /** The core definitions of this library version, in stored form (DS-5.3). The same for every core. */
  readonly library: Library = library
  /** Whether this core holds a copy of the dataset. An orchestrator may hold none and serve its members' data. */
  readonly holdsData: boolean
  protected readonly database: DatabaseHandle
  private readonly index: DatabaseHandle | undefined
  /** The derived system records of a core that holds a copy (DS-4.3). */
  readonly [systemIndex]: SystemIndex | undefined
  protected readonly presenceTiming: PresenceTiming
  protected readonly platform: Platform
  /** What this node implements: its platform's capabilities, or its runtime's own set (CP-1.2). */
  protected readonly capabilitySet: CapabilitySet<any>
  private readonly clusterState: Cluster
  private readonly bootstrap: readonly string[]
  private readonly requestedName: string | undefined
  private readonly lifetime: AbortController
  private readonly background: Set<Promise<unknown>>
  private clusterFeed: PouchDB.Core.Changes<object> | undefined
  private livePush: { readonly stop: () => Promise<void> } | undefined
  private pulls: PullScheduler | undefined
  private actingAs: Author = null
  /** This node's token for its orchestrator (cli.md CLI-4.2), when it was given one. */
  private nodeToken: string | undefined
  private publisher: Publisher | undefined
  private stopPublisher: (() => void) | undefined
  private supersededWatcher: SupersededWatcher | undefined
  private stopSuperseded: (() => void) | undefined
  private fallbackTimer: ReturnType<typeof setInterval> | undefined
  private templateTimer: ReturnType<typeof setInterval> | undefined
  /** Set on (re)connecting without orchestrator data: the next presence tells which holders to catch up from. */
  private catchUpOnPresence: boolean
  private readonly notices: NoticeBatcher
  private readonly noticeListeners: Set<(event: NoticeEvent) => void>
  private channel: ChannelClient | undefined
  private readonly relayed: Map<string, AbortController>
  /** The node holding the data that answered this core last: asked first next time, to read its own writes. */
  private dataNode: string | undefined
  private announcementPending: boolean
  private closed: boolean

  protected constructor(context: CoreContext) {
    this.platform = context.platform
    this.datasetId = context.datasetId
    this.nodeId = context.nodeId
    this.database = context.database
    this.index = context.index
    this.capabilitySet = context.capabilities ?? context.platform.capabilities
    this.clusterState = new Cluster(context.cluster, context.nodeId)
    this.clusterState.token = context.token
    this.nodeToken = context.token
    this.bootstrap = context.bootstrap
    this.requestedName = context.name
    this.lifetime = new AbortController()
    this.background = new Set()
    this.holdsData = context.holdsData
    this.presenceTiming = context.presence
    this.relayed = new Map()
    this.announcementPending = false
    this.closed = false
    this.catchUpOnPresence = false
    this.notices = new NoticeBatcher(async (changes) => this.sendNotice(changes))
    this.noticeListeners = new Set()
    const stats: ReadStats = { documents: 0, records: 0 }
    const inner: DocumentStore = this.holdsData
      ? localStore(this.database.database, this.datasetId, (changes) => this.noteWrites(changes), stats, Date.now, async (id) => this.publisher?.held(id), async (ids) => this.publisher?.settle(ids, this.nodeId), () => this.isPublisher())
      : clusterStore(
          async (request, signal, node) => this.askForData(request, signal, node),
          (listener) => {
            this.noticeListeners.add(listener)
            return () => this.noticeListeners.delete(listener)
          },
          this.datasetId,
        )
    // the device's local values, which readings lay over neurons and whose changes are told as theirs (§29)
    this.localValues = context.locals
    const located: DocumentStore = context.locals === undefined ? inner : withLocals(inner, context.locals)
    // every write says who made it, and is refused when its author may not make it (dataset.md §27)
    const store: DocumentStore = authoredStore(located, () => this.actingAs)
    this[systemIndex] = this.index === undefined ? undefined : new SystemIndex(this.database.database, this.index.database, this.datasetId, stats)
    const lookups: Lookups = this[systemIndex] ?? scanLookups(() => store)
    this.dataset = new Dataset(
      () => store,
      () => this.ensureOpen(),
      () => lookups,
      stats,
    )
    this.secretValues = context.secrets
    this.trustNodes = context.trust
    this.left = context.left === true
    this.markLeft = context.markLeft
    // a run asks capabilities through this core, and is kept while it waits (DS-24.24, DS-24.28)
    this.dataset.runOptions = () => ({ ask: async (request) => this.askCapability(request), records: this.runRecords() })
    this.ui = new Ui(
      () => store,
      () => this.ensureOpen(),
      () => lookups,
      (listener) => this.dataset.watch(listener),
    )
  }

  get cluster(): ClusterView {
    return this.clusterState
  }

  get role(): NodeRole {
    return this.clusterState.self?.role ?? 'member'
  }

  /** The author this core writes as (dataset.md DS-27.3): a user's id, `system`, or null for none. */
  get author(): Author {
    return this.actingAs
  }

  /**
   * Makes this core write as an author from now on (DS-27.3). Only a trusted node writes as `system` (DS-27.2,
   * cluster.md CL-1.6); a user is named by the id of their `core:user` neuron.
   */
  actAs(author: Author): void {
    this.ensureOpen()
    if (author === 'system' && !this.isTrusted()) throw new NeuronRefusedError('act as system', [refusal('not_permitted', 'DS-27.2', [], { reason: 'only a trusted node writes as system' })])
    if (author !== null && author !== 'system' && idForm(author) !== 'data') throw new TypeError(`Not an author: ${author}`)
    this.actingAs = author
  }

  /**
   * Whether this node is trusted (cluster.md CL-1.6): recorded so in the cluster document, or the one node of a dataset
   * it created and has not attached.
   */
  isTrusted(): boolean {
    const self = this.clusterState.self as (ClusterNode & { trusted?: boolean }) | undefined
    if (self?.trusted === true) return true
    // the one node of a dataset it created, browser or not, until it attaches it (cli.md §6)
    return this.holdsData && this.clusterState.nodes.length === 1 && self?.id === this.nodeId
  }

  get isClosed(): boolean {
    return this.closed
  }

  async fetch(url: string, options: FetchOptions = {}): Promise<Response> {
    return this.perform(fetchCapability, [parseHttpUrl(url).href, options])
  }

  async serve(options: ServeOptions = {}): Promise<string> {
    return this.performLocally(serveCapability, [options])
  }

  /**
   * Syncs with the cluster now, both ways, and resolves once done. Members also sync on their own while
   * they can reach the cluster — pulling whenever a change notice arrives — so this is for when you need
   * to know it happened. A core with nowhere to sync to — an orchestrator, a dataset of one — reports
   * nothing moved.
   */
  async sync(): Promise<SyncReport> {
    this.ensureOpen()
    const upstream = this.upstream()
    if (upstream === undefined || !this.holdsData) return { pushed: 0, pulled: 0 }
    if (this.announcementPending) await this.announce().catch(() => undefined)
    const remote = this.remote(upstream)
    const gate = new ReceivedGate({ fromPublisher: this.fromPublisher(upstream), purged: await purgedIds(this.database.database) })
    try {
      // what it wrote goes first, and then what the publisher settled with it comes back (cluster.md CL-4.5)
      const pushed = await this.database.database.replicate.to(remote)
      const pulled = await this.database.database.replicate.from(remote, { filter: gate.filter })
      return { pushed: pushed.docs_written, pulled: pulled.docs_written }
    } catch (cause) {
      // an orchestrator without data answers 503 while no node holding the data is online
      if (statusOf(cause) === 503) throw new CapabilityUnavailableError(databaseCapability.id)
      throw new NetworkError(upstream, cause)
    } finally {
      await gate.flush(this.database.database).catch(() => undefined)
      await remote.close()
    }
  }

  /**
   * The forbidden writes this core knows of (cluster.md CL-6.8, CL-6.9): those it ended as the publisher, and, on the
   * orchestrator, those its publisher reported. Each with the node that sent it, when known.
   */
  async forbiddenWrites(): Promise<ForbiddenRecord[]> {
    this.ensureOpen()
    return forbiddenWrites(this.database.database)
  }

  /** CL-6.9: keeps a forbidden write, and tells the orchestrator when that is another node, which revokes the sender. */
  private async reportForbidden(report: ForbiddenWrite): Promise<void> {
    await recordForbidden(this.database.database, report)
    if (this.writesClusterDocument()) return
    const upstream = this.upstream()
    if (upstream === undefined) return
    await callCluster(upstream, 'forbidden', { from: this.nodeId, ...report }, this.lifetime.signal, this.nodeToken).catch(() => undefined)
  }

  /**
   * Copies everything another holder has, through the orchestrator, and waits until this copy, when it publishes, has
   * settled it: how a main node takes the copy of the dataset its cluster was made from (cli.md CLI-6.3).
   */
  async copyFrom(nodeId: string): Promise<number> {
    this.ensureOpen()
    const upstream = this.upstream()
    if (!this.holdsData || upstream === undefined) throw new CapabilityUnavailableError(databaseCapability.id)
    const remote = this.remote(`${upstream.replace(/\/+$/, '')}/_minderal/nodes/${encodeURIComponent(nodeId)}/db`)
    const gate = new ReceivedGate({ fromPublisher: false, purged: await purgedIds(this.database.database) })
    try {
      const pulled = await this.database.database.replicate.from(remote, { filter: gate.filter })
      await this.publisher?.idle()
      return pulled.docs_written
    } finally {
      await gate.flush(this.database.database).catch(() => undefined)
      await remote.close()
    }
  }

  private readonly secretValues: SecretValues | undefined
  private readonly localValues: LocalStore | undefined
  private stopPublishingWatch: (() => void) | undefined
  /** Stops following who owns this node, and the user marked as this device's for it (dataset.md DS-27.11). */
  private stopMarkingYou: (() => void) | undefined
  private markedYou: string | undefined
  protected readonly trustNodes: ((node: NodeAnnouncement) => boolean) | undefined

  // ---- capabilities asked by functions (capabilities.md §1, §2)

  /**
   * CP-2.1, CP-2.2: performs what a `core:function-ask` step asks: on its node, or on one that offers the capability,
   * the publisher first, this node when it offers it and no other was named; within the step's time (DS-24.27).
   */
  private async askCapability(request: AskRequest): Promise<Json> {
    this.ensureOpen()
    const capability = allCapabilities.find((one) => one.id === request.capability)
    const fail = (code: RefusalCode, rule: string, values: Record<string, unknown> = {}): never => {
      throw new AskFailed(refusal(code, rule, [], { capability: request.capability, ...values }))
    }
    if (capability === undefined || capability.wire === undefined) return fail('unavailable', 'CP-1.4')
    const timeout = AbortSignal.timeout(request.timeoutMs)
    const signal = request.signal === undefined ? timeout : AbortSignal.any([request.signal, timeout])
    const author = this.actingAs
    const local = request.on === this.nodeId || (request.on === null && (await this.capabilitySet.isAvailable(capability.id, this.setup)) && this.capabilitySet.forwardable(capability.id) !== undefined && (this.clusterState.publisher === undefined || this.clusterState.publisher.id === this.nodeId || !this.clusterState.publisher.capabilities.includes(capability.id)))
    try {
      const work = local ? this.askLocally(capability, request.args, author) : this.askRemotely(capability, request, author, signal)
      return await raced(work, signal)
    } catch (error) {
      if (request.signal?.aborted === true) return fail('cancelled', 'DS-24.27')
      if (timeout.aborted) return fail('timed_out', 'DS-24.27', { seconds: request.timeoutMs / 1000 })
      if (error instanceof AskFailed) throw error
      const name = error instanceof Error ? error.name : 'Error'
      if (name === 'NotPermittedError') return fail('not_permitted', 'CP-2.3', { reason: (error as Error).message })
      if (name === 'CapabilityUnavailableError') return fail('unavailable', 'CP-1.4')
      if (name === 'TypeError') return fail('not_valid', 'CP-1.5', { reason: (error as Error).message })
      // an error of the capability's contract, by its name (CP-1.4)
      return fail('not_valid', 'CP-1.4', { error: name, reason: error instanceof Error ? error.message : String(error) })
    }
  }

  private async askLocally(capability: AnyCapability, args: Json, author: Author): Promise<Json> {
    const entry = this.capabilitySet.forwardable(capability.id)
    if (entry === undefined) throw new CapabilityUnavailableError(capability.id)
    const admitted = await this.admitCall(capability.id, { from: this.nodeId, author }, args)
    const wire = capability.wire as Wire<readonly unknown[], unknown>
    const result = await entry.run(this, wire.decodeArgs(admitted))
    const encoded = wire.encodeResult(result)
    return resultValue(encoded.head, encoded.body === undefined ? new Uint8Array() : await readAll(encoded.body))
  }

  private async askRemotely(capability: AnyCapability, request: AskRequest, author: Author, signal: AbortSignal): Promise<Json> {
    let routes = this.clusterState.routesFor(capability.id)
    if (request.on !== null) routes = routes.filter((route) => route.node.id === request.on)
    if (routes.length === 0) throw new CapabilityUnavailableError(capability.id)
    // the publisher first (CP-2.2)
    const publisher = this.clusterState.publisher?.id
    routes = [...routes.filter((route) => route.node.id === publisher), ...routes.filter((route) => route.node.id !== publisher)]
    return this.clusterState.forward(passThrough(capability), [request.args], { routes, signal, author, ...(publisher === undefined ? {} : { prefer: publisher }) })
  }

  /**
   * Whether a call may run here, and the arguments it runs with. CL-1.9: in a cluster with trusted nodes, this node
   * offers what its `core:node` neuron enables, and nothing before that neuron exists. CP-2.3: the author's roles meet
   * the capability's `@used_by_roles`; the author is the calling node's owner, unless that node is trusted. A secret's
   * value is put in here, on a node offering secrets@1, and refused anywhere else (CP-2.4, CP-5.2). The capabilities
   * that check a session of their own (`acl@1`, `secrets@1`, `spawn@1`) and `database@1` are admitted as they come.
   */
  protected async admitCall(capabilityId: string, caller: Caller, args: unknown): Promise<unknown> {
    if (!SELF_CHECKED.has(capabilityId) && this.clusterState.meta) {
      const grant = await this.grantOf(capabilityId)
      if (grant === undefined || !grant.enabled) throw new CapabilityUnavailableError(capabilityId)
      if (grant.roles !== null) {
        const from = caller.from === undefined ? undefined : this.clusterState.nodes.find((node) => node.id === caller.from)
        const author = from?.trusted === true || caller.from === this.nodeId ? caller.author : (from?.owner ?? null)
        const roles = await this.rolesOf(author)
        if (roles !== 'all' && !roles.some((role) => grant.roles!.includes(role))) throw new NotPermittedError(`Only ${grant.roles.join(', ') || 'nobody'} may ask ${capabilityId} here`)
      }
    }
    return this.fillSecrets(args)
  }

  /** This node's `core:capability` neuron for a capability (CL-1.8): whether it is enabled, and the roles that use it. */
  private async grantOf(capabilityId: string): Promise<{ enabled: boolean; roles: string[] | null } | undefined> {
    const [node] = await this.dataset.lookup('core:node', 'node_id', this.nodeId).catch(() => [])
    if (node === undefined) return undefined
    const list = (await this.dataset.read(node))?.stored['capabilities']
    if (typeof list !== 'string') return undefined
    for (const item of (await this.dataset.children(list)).items) {
      const one = await this.dataset.read(item.id)
      if (one === undefined || one.deleted || one.stored['id'] !== capabilityId) continue
      const roles = one.stored['@used_by_roles']
      return { enabled: one.stored['enabled'] === true, roles: Array.isArray(roles) ? roles.filter((role): role is string => typeof role === 'string') : null }
    }
    return undefined
  }

  private async rolesOf(author: Author): Promise<string[] | 'all'> {
    if (author === 'system') return 'all'
    if (author === null) return []
    const user = await this.dataset.read(author).catch(() => undefined)
    const roles = user === undefined || user.deleted ? [] : user.stored['roles']
    return Array.isArray(roles) ? roles.filter((role): role is string => typeof role === 'string') : []
  }

  /** CP-2.4: puts each secret's value in where its marker is, here alone. */
  private async fillSecrets(args: unknown): Promise<unknown> {
    const walk = async (value: unknown): Promise<unknown> => {
      if (typeof value === 'string') {
        const ids = [...value.matchAll(SECRET_MARKER)].map((match) => match[1] as string)
        if (ids.length === 0) return value
        if (this.secretValues === undefined) throw new NotPermittedError('This node holds no secrets')
        let filled = value
        for (const id of ids) {
          const secret = await this.secretValues.value(this, id)
          if (secret === undefined) throw new NotPermittedError('No value for that secret here')
          filled = filled.replace(secretMarker(id), secret)
        }
        return filled
      }
      if (Array.isArray(value)) return Promise.all(value.map(walk))
      if (typeof value === 'object' && value !== null) return Object.fromEntries(await Promise.all(Object.entries(value).map(async ([key, one]) => [key, await walk(one)] as const)))
      return value
    }
    return walk(args)
  }

  /** DS-24.28: the runs that waited here when this core last stopped, at their step; each is reported once. */
  async interruptedRuns(): Promise<WaitingRun[]> {
    this.ensureOpen()
    return this.takeInterrupted()
  }

  private runRecords(): RunRecords {
    const database = this.database.database
    const change = async (edit: (runs: Record<string, WaitingRun>) => void): Promise<void> => {
      for (let attempt = 0; attempt < 5; attempt += 1) {
        let current: { _id: string; _rev?: string; runs: Record<string, WaitingRun> } = { _id: RUNS_RECORD, runs: {} }
        try {
          current = (await database.get(RUNS_RECORD)) as never
        } catch {
          // none yet
        }
        const runs = { ...current.runs }
        edit(runs)
        try {
          await database.put({ ...current, runs })
          return
        } catch {
          // written meanwhile
        }
      }
    }
    // a core that closed meanwhile keeps the run as waiting: it reports it as interrupted when it starts again
    return {
      waiting: async (run) => change((runs) => void (runs[run.id] = run)).catch(() => undefined),
      done: async (id) => change((runs) => void delete runs[id]).catch(() => undefined),
    }
  }

  /** At start: the runs still recorded as waiting were interrupted (DS-24.28), and are kept until read. */
  private async noteInterrupted(): Promise<void> {
    const database = this.database.database
    try {
      const waiting = (await database.get(RUNS_RECORD)) as unknown as { _id: string; _rev: string; runs: Record<string, WaitingRun> }
      const runs = Object.values(waiting.runs)
      if (runs.length === 0) return
      let interrupted: { _id: string; _rev?: string; runs: WaitingRun[] } = { _id: INTERRUPTED_RECORD, runs: [] }
      try {
        interrupted = (await database.get(INTERRUPTED_RECORD)) as never
      } catch {
        // none yet
      }
      await database.put({ ...interrupted, runs: [...interrupted.runs, ...runs] })
      await database.put({ ...waiting, runs: {} })
    } catch {
      // nothing waited
    }
  }

  private async takeInterrupted(): Promise<WaitingRun[]> {
    const database = this.database.database
    try {
      const record = (await database.get(INTERRUPTED_RECORD)) as unknown as { _id: string; _rev: string; runs: WaitingRun[] }
      await database.put({ ...record, runs: [] })
      return record.runs
    } catch {
      return []
    }
  }

  /** CL-3.4: why a write a core without a copy asks of this holder is forbidden, if it is. */
  private async clientWriteRefused(request: CouchRequest, requester: string): Promise<Refusal | undefined> {
    const node = this.clusterState.nodes.find((one) => one.id === requester)
    if (node === undefined || node.capabilities.includes(databaseCapability.id) || node.trusted === true) return undefined
    const documents = writtenDocuments(request)
    if (documents.length === 0) return undefined
    const database = this.database.database
    const sender = { owner: node.owner ?? null, trusted: false }
    for (const document of documents) {
      if (typeof document['_id'] !== 'string' || isSystemId(document['_id'])) continue
      const reason = await forbidden(async (id) => readCurrent(database, id, false), document, sender)
      if (reason !== undefined) return reason
    }
    return undefined
  }

  /** Whether this node left its cluster or was removed from it (cluster.md CL-12.2). */
  readonly left: boolean
  private readonly markLeft: (() => Promise<void>) | undefined

  /**
   * CL-12.1, CL-12.2: leaves the cluster. The orchestrator takes this node out and ends its token; the core closes, and
   * opened again it keeps its copy, which exchanges no more writes: what it wrote and did not push is never published.
   */
  async leave(): Promise<void> {
    this.ensureOpen()
    const upstream = this.upstream()
    if (upstream === undefined || this.clusterState.self?.role === 'orchestrator') throw new ClusterError(this.datasetId, 'An orchestrator does not leave its own cluster')
    const url = `${upstream.replace(/\/+$/, '')}/_minderal/leave`
    let response: Response
    try {
      response = await fetch(url, { method: 'POST', headers: { 'x-minderal-node': this.nodeId, ...(this.nodeToken === undefined ? {} : { authorization: `Bearer ${this.nodeToken}` }) } })
    } catch (cause) {
      throw new NetworkError(url, cause)
    }
    if (!response.ok) throw new ClusterError(upstream, `refused to let this node leave: HTTP ${response.status}`)
    await this.markLeft?.()
    await this.close()
  }

  /** The owner of a node, and whether it is trusted, from its `core:node` neuron (CL-1.8); undefined without one. */
  private async nodeOf(nodeId: string): Promise<{ owner: string | null; trusted: boolean } | undefined> {
    const [id] = await this.dataset.lookup('core:node', 'node_id', nodeId).catch(() => [])
    if (id === undefined) return undefined
    const node = await this.dataset.read(id)
    if (node === undefined || node.deleted) return undefined
    return { owner: typeof node.stored['owner'] === 'string' ? node.stored['owner'] : null, trusted: node.stored['trusted'] === true }
  }

  /**
   * The writes this copy made that gave way to published ones (cluster.md CL-7.2, DS-3.5), kept here until an author
   * merges or dismisses them. A core without a copy keeps none: the holder that wrote for it does.
   */
  async superseded(): Promise<SupersededWrite[]> {
    this.ensureOpen()
    if (!this.holdsData) return []
    return supersededWrites(this.database.database)
  }

  /** Calls the listener for each write of this copy that it learns is superseded (CL-7.3); gives the stop function. */
  watchSuperseded(listener: (write: SupersededWrite) => void): () => void {
    this.ensureOpen()
    return this.supersededWatcher?.watch(listener) ?? (() => undefined)
  }

  /**
   * What merging a superseded write needs (CL-7.4): its content, the neuron's current content, and the content of the
   * revision they both follow, each null when the copy no longer holds it.
   */
  async mergeOf(neuron: string, rev: string): Promise<{ readonly superseded: Json; readonly current: Json | null; readonly base: Json | null } | undefined> {
    this.ensureOpen()
    const kept = (await this.superseded()).find((one) => one.neuron === neuron && one.rev === rev)
    if (kept === undefined) return undefined
    const contentAt = async (at: string | null): Promise<Json | null> => {
      if (at === null) return null
      try {
        const { _id: _i, _rev: _r, ...rest } = (await this.database.database.get(neuron, { rev: at })) as Record<string, unknown>
        return rest as Json
      } catch {
        return null
      }
    }
    const current = await readCurrent(this.database.database, neuron, false)
    const { _id: _i, _rev: _r, ...currentContent } = current ?? { _id: '', _rev: '' }
    return { superseded: kept.content, current: current === undefined ? null : (currentContent as Json), base: await contentAt(kept.follows) }
  }

  /** Forgets a superseded write, once an author merged it or chose not to (CL-7.4). */
  async dismissSuperseded(neuron: string, rev: string): Promise<void> {
    this.ensureOpen()
    if (!this.holdsData) return
    await changeSuperseded(this.database.database, (writes) => writes.filter((one) => !(one.neuron === neuron && one.rev === rev)))
  }

  /**
   * The neurons this copy received from another and refused to store, since they hold a key DS-5.5 forbids
   * (DS-13.6): their ids and revisions, why, and when. A core without a copy refuses nothing.
   */
  async refusedReceived(): Promise<RefusedReceived[]> {
    this.ensureOpen()
    if (!this.holdsData) return []
    return refusedReceived(this.database.database)
  }

  /**
   * A core that created its dataset without a copy writes the recommended template through the first node
   * holding the data, retrying every heartbeat until one is online. The app neuron's id is derived, so a
   * write that already happened, here or elsewhere, ends it too (DS-1.12, DS-11.4).
   */
  private async writePendingTemplate(): Promise<void> {
    let pending: { documents?: { _id: string }[] }
    try {
      pending = (await this.database.database.get(PENDING_TEMPLATE_ID)) as { documents?: { _id: string }[] }
    } catch {
      return
    }
    const documents = pending.documents ?? []
    let writing = false
    const attempt = async (): Promise<void> => {
      if (this.closed || writing) return
      writing = true
      try {
        await this.dataset.writeTemplate(documents)
      } catch (error) {
        writing = false
        if (!(error instanceof DocumentConflictError)) return
      }
      clearInterval(this.templateTimer)
      this.templateTimer = undefined
      try {
        const marker = await this.database.database.get(PENDING_TEMPLATE_ID)
        await this.database.database.remove(marker)
      } catch {
        // already gone
      }
    }
    this.templateTimer = setInterval(() => void attempt(), this.presenceTiming.heartbeatMs)
    if (typeof this.templateTimer === 'object' && 'unref' in this.templateTimer) this.templateTimer.unref()
    await attempt()
  }

  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    this.lifetime.abort()
    try {
      this.dataset.stopWatching()
      this.noticeListeners.clear()
      this.notices.close()
      clearInterval(this.fallbackTimer)
      clearInterval(this.templateTimer)
      this.clusterFeed?.cancel()
      for (const relayed of this.relayed.values()) relayed.abort()
      await this.channel?.stop()
      await this.pulls?.close()
      await this.livePush?.stop()
      this.stopPublisher?.()
      this.stopPublishingWatch?.()
      this.stopMarkingYou?.()
      this.stopSuperseded?.()
      await this.publisher?.idle()
      await this.supersededWatcher?.idle()
      await Promise.allSettled([...this.background])
      await this.beforeClose()
    } finally {
      await this.index?.release()
      await this.localValues?.close()
      await this.database.release()
    }
  }

  async [startCore](): Promise<void> {
    await this.noteInterrupted()
    if (this.holdsData) {
      // every holder settles what changes; only the publisher's copy ends branches (cluster.md CL-6.3)
      const database = this.database.database
      this.publisher = new Publisher(database, () => this.isPublisher(), Date.now, {
        // CL-6.8: its author may write it, and the node that sent it may write as that author
        check: async (revision, sender) => forbidden(async (id) => readCurrent(database, id, false), revision, sender === undefined || sender === this.nodeId ? undefined : await this.nodeOf(sender)),
        onForbidden: (report) => this.inBackground(this.reportForbidden(report)),
        self: this.nodeId,
      })
      this.stopPublisher = this.publisher.follow()
      // named publisher later (CL-12.5), it settles what it holds
      let publishing = this.isPublisher()
      this.stopPublishingWatch = this.clusterState.subscribe(() => {
        const now = this.isPublisher()
        if (now && !publishing) this.inBackground(this.publisher!.rescan())
        publishing = now
      })
      // and learns which of its own writes gave way (CL-7.1)
      this.supersededWatcher = new SupersededWatcher(this.database.database)
      this.stopSuperseded = this.supersededWatcher.follow()
    }
    await this.followOwnChanges()
    this.stopMarkingYou = this.clusterState.subscribe(() => this.markYou())
    this.markYou()
    this.inBackground(this.writePendingTemplate())
    if (this.writesClusterDocument()) {
      await this.announce()
      return
    }
    if (this.holdsData) {
      this.pulls = new PullScheduler(this.database.database, (url) => this.remote(url), undefined, (url) => this.fromPublisher(url))
      if (this.orchestratorHoldsData()) this.startLivePush()
    }
    this.openChannel()
    this.inBackground(this.announce())
  }

  async [answerDatabase](request: CouchRequest): Promise<CouchResponse> {
    if (!this.holdsData) throw new CapabilityUnavailableError(databaseCapability.id)
    return this.answerLocally(request, this.lifetime.signal)
  }

  /** Answers a CouchDB API request from this core's copy, telling the cluster about what it wrote. */
  protected async answerLocally(request: CouchRequest, signal: AbortSignal, requester?: string): Promise<CouchResponse> {
    // CL-3.4: a core without a copy writes through this holder, with its owner as the author, and no other (CL-6.8)
    if (requester !== undefined && requester !== this.nodeId) {
      const refused = await this.clientWriteRefused(request, requester)
      if (refused !== undefined) return errorResponse(new CouchError(403, 'forbidden', `${refused.rule}: ${String(refused.values['reason'] ?? refused.code)}`))
    }
    // long-polls end when the core closes; a cancelled relay is not passed down yet, so its wait runs out instead
    const response = await handleCouchRequest({ database: this.database.database, name: `minderal-${this.datasetId}`, signal, ...(this.publisher === undefined ? {} : { settle: async (ids) => this.publisher?.settle(ids, requester), arriving: (revisions) => this.publisher?.arriving(revisions, requester) }) }, request)
    this.noteWrites(writtenChanges(request, response))
    return response
  }

  /**
   * Writes applied to this core's copy, to tell the cluster about. Only the node that applies a write
   * tells: the orchestrator when it holds the data — members' writes reach it by their push — or, when
   * it holds none, each member holding a copy, whose notices it passes on.
   */
  protected noteWrites(changes: readonly WrittenChange[]): void {
    if (changes.length > 0 && this.emitsNotices()) this.notices.add(changes)
  }

  /** Passes a notice on to this core's own listeners: client-mode watchers. */
  protected hearNotice(event: NoticeEvent): void {
    for (const listener of [...this.noticeListeners]) {
      try {
        listener(event)
      } catch {
        // a failing listener must not break the others
      }
    }
  }

  /** Sends this core's notice where it goes: up its channel; an orchestrator overrides it to broadcast. */
  protected async deliverNotice(notice: ChangeNotice): Promise<void> {
    await this.channel?.notify(notice)
  }

  /** Where this core's changes feed moved: members report it on their heartbeat; an orchestrator overrides. */
  protected seqMoved(): void {
    this.channel?.reportSoon()
  }

  /** Whether this core's copy publishes writes (cluster.md CL-6.1). */
  isPublisher(): boolean {
    return this.holdsData && this.clusterState.publisher?.id === this.nodeId
  }

  /** Whether a source this core pulls from is the publisher's copy, so what comes from it is published (CL-6.2). */
  private fromPublisher(url: string): boolean {
    const publisher = this.clusterState.publisher
    if (publisher === undefined) return false
    const upstream = this.upstream()
    if (publisher.role === 'orchestrator') return upstream !== undefined && url === upstream
    return url === publisher.endpoint || url.endsWith(`/_minderal/nodes/${encodeURIComponent(publisher.id)}/db`)
  }

  protected orchestratorHoldsData(): boolean {
    return this.clusterState.orchestrator?.capabilities.includes(databaseCapability.id) === true
  }

  private emitsNotices(): boolean {
    if (!this.holdsData) return false
    const orchestrator = this.clusterState.orchestrator
    if (orchestrator === undefined) return false
    return orchestrator.id === this.nodeId || !this.orchestratorHoldsData()
  }

  private async sendNotice(changes: readonly WrittenChange[]): Promise<void> {
    if (this.closed) return
    const { update_seq: seq } = await this.database.database.info()
    await this.deliverNotice({ node: this.nodeId, seq, changes })
  }

  /** How this node is set up, for capability availability probes. */
  protected get setup(): NodeSetup {
    return { holdsData: this.holdsData }
  }

  /** Where this node is reachable, once it serves. */
  protected currentEndpoint(): string | undefined {
    return undefined
  }

  protected async beforeClose(): Promise<void> {}

  /**
   * Whether this core writes the cluster document itself: the orchestrator does, and so does the only node
   * of a dataset without one. Everyone else asks the orchestrator.
   */
  protected writesClusterDocument(): boolean {
    return this.clusterState.self?.role === 'orchestrator' || this.clusterState.orchestrator === undefined
  }

  protected async changeClusterDocument(change: (document: ClusterDocument) => ClusterDocument | undefined): Promise<ClusterDocument> {
    const document = await updateClusterDocument(this.database.database, this.datasetId, change)
    this.clusterState.update(document)
    return document
  }

  protected adoptClusterDocument(document: ClusterDocument): void {
    this.clusterState.update(document)
  }

  protected get links(): Cluster['links'] {
    return this.clusterState.links
  }

  protected get clusterRevision(): string | undefined {
    return this.clusterState.revision
  }

  protected adoptPresence(online: readonly Presence[]): void {
    this.clusterState.setPresence(online)
  }

  /** The routes to one node for a capability. */
  protected routesTo(nodeId: string, capabilityId: string): Route[] {
    return this.clusterState.routesFor(capabilityId).filter((route) => route.node.id === nodeId)
  }

  protected async forwardOn<Args extends readonly unknown[], Result>(capability: Capability<Args, Result>, args: Args, routes: readonly Route[]): Promise<Result> {
    return this.clusterState.forward(capability, args, { routes })
  }

  protected setRelay(relay: LocalRelay | undefined): void {
    this.clusterState.setRelay(relay)
  }

  /** Delegates over given routes, reporting which node answered. */
  protected async forwardTo<Args extends readonly unknown[], Result>(
    capability: Capability<Args, Result>,
    args: Args,
    routes: readonly Route[],
    prefer: string | undefined,
    signal?: AbortSignal,
    measureLatency = true,
  ): Promise<{ result: Result; servedBy: string }> {
    let servedBy = ''
    const result = await this.clusterState.forward(capability, args, {
      routes,
      measureLatency,
      ...(prefer === undefined ? {} : { prefer }),
      ...(signal === undefined ? {} : { signal }),
      onServed: (nodeId) => (servedBy = nodeId),
    })
    return { result, servedBy }
  }

  /**
   * Client mode: a CouchDB API request answered by a node holding the data — `node` when given, else
   * the one that answered last when it still can, so this core reads what it just wrote.
   */
  private async askForData(request: CouchRequest, signal?: AbortSignal, node?: string): Promise<{ response: CouchResponse; servedBy: string }> {
    const lifetime = this.lifetime.signal
    const combined = signal === undefined ? lifetime : AbortSignal.any([signal, lifetime])
    // in a cluster of the CLI, only trusted holders serve a core without a copy (cluster.md CL-3.4)
    const routes = this.clusterState
      .routesFor(databaseCapability.id)
      .filter((route) => node === undefined || route.node.id === node)
      .filter((route) => !this.clusterState.meta || route.node.trusted === true)
    if (routes.length === 0) throw new CapabilityUnavailableError(databaseCapability.id)
    // the publisher first (cluster.md CL-3.4)
    const publisher = this.clusterState.publisher?.id
    const first = node ?? (publisher !== undefined && routes.some((route) => route.node.id === publisher) ? publisher : this.dataNode)
    const { result, servedBy } = await this.forwardTo(databaseCapability, [request], routes, first, combined, !isLongPoll(request))
    if (node === undefined) this.dataNode = servedBy
    return { response: result, servedBy }
  }

  /**
   * Records what this node is — name, runtime, core version, capabilities, endpoint — in the cluster
   * document, writing it locally or through the orchestrator. Only writes when something changed.
   * A member that cannot reach the orchestrator keeps the announcement pending and retries on its next sync.
   */
  protected async announce(): Promise<void> {
    const announcement = await this.describeSelf()
    const self = this.clusterState.self
    if (self !== undefined && !announcementChanges(self, announcement)) {
      this.announcementPending = false
      return
    }
    if (this.writesClusterDocument()) {
      await this.changeClusterDocument((document) => withAnnouncement(document, this.nodeId, announcement, new Date()))
      this.announcementPending = false
      return
    }
    const upstream = this.upstream()
    if (upstream === undefined) throw new CapabilityUnavailableError('announce')
    const orchestrator = this.clusterState.orchestrator
    this.announcementPending = true
    try {
      const { value, latencyMs } = await callCluster(upstream, 'announce', { nodeId: this.nodeId, node: announcement }, this.lifetime.signal, this.nodeToken)
      if (orchestrator !== undefined) this.links.recordSuccess(orchestrator.id, latencyMs)
      const cluster = typeof value === 'object' && value !== null && 'cluster' in value ? value.cluster : undefined
      if (!isClusterDocument(cluster)) throw new ClusterError(upstream, 'answered an announcement without a cluster document')
      this.adoptClusterDocument(cluster)
      this.announcementPending = false
    } catch (error) {
      if (orchestrator !== undefined && error instanceof NetworkError) this.links.recordFailure(orchestrator.id, 'is unreachable')
      throw error
    }
  }

  protected inBackground(task: Promise<unknown>): void {
    const settled = task.catch(() => undefined).finally(() => this.background.delete(settled))
    this.background.add(settled)
  }

  private async describeSelf(): Promise<NodeAnnouncement> {
    const description = this.platform.describeNode()
    const endpoint = this.currentEndpoint()
    return {
      name: this.requestedName ?? this.clusterState.self?.name ?? description.defaultName,
      runtime: this.runtime,
      coreVersion: CORE_VERSION,
      capabilities: await this.capabilitySet.availableIds(this.setup),
      ...(description.userAgent === undefined ? {} : { userAgent: description.userAgent }),
      ...(description.os === undefined ? {} : { os: description.os }),
      ...(endpoint === undefined ? {} : { endpoint }),
    }
  }

  /** The endpoint this node syncs and announces through: the orchestrator's, or the one it joined through. */
  /** Another node's endpoint, for replication; the orchestrator's carries this node's token (cli.md CLI-4.2). */
  private remote(url: string): PouchDB.Database {
    const upstream = this.upstream()
    const toOrchestrator = upstream !== undefined && url.startsWith(upstream.replace(/\/+$/, ''))
    return this.platform.openRemote(url, this.nodeId, toOrchestrator ? this.nodeToken : undefined)
  }

  private upstream(): string | undefined {
    if (this.clusterState.self?.role === 'orchestrator' || this.left) return undefined
    return this.clusterState.orchestrator?.endpoint ?? this.bootstrap[0]
  }



  /**
   * The member's channel to its orchestrator: presence, cluster changes and relayed requests arrive on
   * it. While it is down, this core knows nobody to be online but itself.
   */
  private openChannel(): void {
    const channel = new ChannelClient({
      nodeId: this.nodeId,
      endpoint: () => this.upstream(),
      onMessage: (message) => this.onChannelMessage(message),
      onConnection: (connected) => (connected ? this.onConnected() : this.onDisconnected()),
      ...(this.holdsData ? { seq: () => this.clusterState.seqOf(this.nodeId)?.seq } : {}),
      token: () => this.nodeToken,
    })
    this.channel = channel
    channel.start()
  }

  /**
   * The channel is up, maybe after a gap: catch up on what changed meanwhile — from the orchestrator
   * when it holds the data; else from every holder online, which the presence list arriving next names,
   * while telling them where this copy is so they pull from it — and keep pulling now and then.
   */
  private onConnected(): void {
    if (this.closed) return
    if (this.announcementPending) this.inBackground(this.announce())
    this.hearNotice({ t: 'reconnected' })
    if (this.pulls === undefined) return
    if (this.orchestratorHoldsData()) this.pullFromOrchestrator()
    else {
      this.catchUpOnPresence = true
      if (this.emitsNotices()) this.inBackground(this.sendNotice([]))
    }
  }

  private onDisconnected(): void {
    this.clusterState.setPresence([])
    clearInterval(this.fallbackTimer)
    this.fallbackTimer = undefined
    this.catchUpOnPresence = false
  }

  private onChannelMessage(message: ChannelMessage): void {
    switch (message.t) {
      case 'welcome':
        clearInterval(this.fallbackTimer)
        if (this.pulls !== undefined) {
          this.fallbackTimer = setInterval(() => this.pullEverywhere(), message.heartbeatMs * FALLBACK_PULL_HEARTBEATS)
        }
        return
      case 'presence':
        if (!isPresenceList(message.online)) return
        this.clusterState.setPresence(message.online)
        if (this.catchUpOnPresence) {
          this.catchUpOnPresence = false
          this.pullEverywhere()
        }
        return
      case 'changed': {
        const notice = parseChangeNotice(message)
        if (notice !== undefined) this.onNotice(notice)
        return
      }
      case 'cluster':
        this.inBackground(this.storePushedClusterDocument(message.document))
        return
      case 'request':
        this.inBackground(this.answerRelayed(message.id, message.capability, message.args, message.caller))
        return
      case 'cancel':
        this.relayed.get(message.id)?.abort()
        return
      default:
    }
  }

  /** Keeps the orchestrator's revision of the cluster document, history included, so every copy converges. */
  private async storePushedClusterDocument(document: unknown): Promise<void> {
    if (!isClusterDocument(document) || document.dataset !== this.datasetId || document._rev === undefined) return
    await this.database.database.bulkDocs([document as unknown as PouchDB.Core.PutDocument<object>], { new_edits: false })
    this.clusterState.update(document)
  }

  /** Performs a capability another node asked for through the orchestrator, answering frame by frame. */
  private async answerRelayed(requestId: string, capabilityId: string, given: unknown, caller: Caller | undefined): Promise<void> {
    const channel = this.channel
    if (channel === undefined) return
    const abort = new AbortController()
    this.relayed.set(requestId, abort)
    try {
      const entry = this.capabilitySet.forwardable(capabilityId)
      const available = entry !== undefined && (await this.capabilitySet.isAvailable(capabilityId, this.setup))
      if (entry === undefined || !available) {
        await channel.reply(requestId, [{ t: 'error', e: serializeError(new CapabilityUnavailableError(capabilityId)) }])
        return
      }
      let args: unknown
      try {
        args = await this.admitCall(capabilityId, caller ?? { from: undefined, author: null }, given)
      } catch (error) {
        await channel.reply(requestId, [{ t: 'error', e: serializeError(error) }])
        return
      }
      // a CouchDB request relayed for another node is answered as that node's: its writes are judged as its own (CL-6.8)
      const run = capabilityId === databaseCapability.id && caller?.from !== undefined && this.holdsData ? async ([request]: readonly unknown[]) => this.answerLocally(request as CouchRequest, abort.signal, caller.from) : async (decoded: readonly unknown[]) => entry.run(this, decoded)
      for await (const frame of produceFrames(entry.capability, args, run)) {
        if (abort.signal.aborted || !(await channel.reply(requestId, [frame]))) break
      }
    } finally {
      this.relayed.delete(requestId)
    }
  }

  /**
   * Another node's copy changed. Holding a copy, pull: from the orchestrator when it holds the data
   * (its notices are the only ones), else straight from the node that changed — through the relay
   * when it has no endpoint — so the change does not wait for other holders to pass it along.
   */
  private onNotice(notice: ChangeNotice): void {
    if (notice.node === this.nodeId) return
    this.clusterState.noteSeq(notice.node, notice.seq)
    this.hearNotice({ t: 'notice', notice })
    if (this.pulls === undefined) return
    if (this.orchestratorHoldsData()) {
      if (notice.node === this.clusterState.orchestrator?.id) this.pullFromOrchestrator()
      return
    }
    this.pullFrom(notice.node)
  }

  private pullFromOrchestrator(): void {
    const upstream = this.upstream()
    if (upstream !== undefined) this.pulls?.request(upstream)
  }

  private pullFrom(nodeId: string): void {
    const node = this.clusterState.nodes.find((candidate) => candidate.id === nodeId)
    const upstream = this.upstream()
    if (node === undefined || !node.capabilities.includes(databaseCapability.id)) return
    if (node.endpoint !== undefined) this.pulls?.request(node.endpoint)
    else if (upstream !== undefined) this.pulls?.request(`${upstream.replace(/\/+$/, '')}/_minderal/nodes/${encodeURIComponent(nodeId)}/db`)
  }

  /** Catch-up and fallback: pull from the orchestrator holding the data, or from every holder online. */
  private pullEverywhere(): void {
    if (this.closed || this.pulls === undefined) return
    if (this.orchestratorHoldsData()) {
      this.pullFromOrchestrator()
      return
    }
    for (const node of this.clusterState.nodesWith(databaseCapability)) {
      if (node.id !== this.nodeId && this.clusterState.isOnline(node.id)) this.pullFrom(node.id)
    }
  }

  /**
   * With an orchestrator holding the data, members push their writes to it as they happen — reading
   * only their own changes feed, so nothing is held open on the network — and it tells everyone.
   */
  private startLivePush(): void {
    const upstream = this.upstream()
    if (upstream === undefined) return
    const remote = this.remote(upstream)
    const push = this.database.database.replicate.to(remote, {
      live: true,
      retry: true,
      back_off_function: (delay) => (delay === 0 ? 1000 : Math.min(delay * 2, LIVE_SYNC_MAX_BACKOFF_MS)),
    })
    const completed = new Promise<void>((resolve) => {
      push.on('complete', () => resolve())
      push.on('error', () => resolve())
    })
    push.on('active', () => {
      if (this.announcementPending && !this.closed) this.inBackground(this.announce())
    })
    this.livePush = {
      stop: async () => {
        push.cancel()
        await Promise.race([completed, new Promise((resolve) => setTimeout(resolve, 2000))])
        await remote.close().catch(() => undefined)
      },
    }
  }

  /**
   * Follows this core's own changes feed — local, nothing on the network — for two things: the cluster
   * document, which every core keeps current from its copy, and where the feed is, which the cluster
   * shows for every node holding a copy. One feed for both: each live feed costs a query per write.
   */
  private async followOwnChanges(): Promise<void> {
    const database = this.database.database
    if (this.holdsData) this.clusterState.setOwnSeq((await database.info()).update_seq, undefined)
    const feed = database.changes({ since: 'now', live: true })
    feed.on('change', (change) => {
      if (change.id === CLUSTER_DOCUMENT_ID) this.inBackground(this.reloadClusterDocument())
      if (!this.holdsData) return
      this.clusterState.setOwnSeq(change.seq, new Date().toISOString())
      this.seqMoved()
    })
    feed.on('error', () => undefined)
    this.clusterFeed = feed
  }

  /**
   * DS-27.11: the user who owns this node is this device's: their `core:user` neuron holds `@you` as a local value, and
   * the user who owned it before, if any, no longer does.
   */
  private markYou(): void {
    const owner = this.clusterState.self?.owner ?? undefined
    const locals = this.localValues
    if (locals === undefined || owner === this.markedYou) return
    const before = this.markedYou
    this.markedYou = owner
    this.inBackground(
      (async () => {
        if (before !== undefined) await locals.set(before, '@you', null)
        if (owner !== undefined) await locals.set(owner, '@you', true)
      })(),
    )
  }

  private async reloadClusterDocument(): Promise<void> {
    const document: unknown = await this.database.database.get(CLUSTER_DOCUMENT_ID)
    if (isClusterDocument(document) && document.dataset === this.datasetId) this.clusterState.update(document)
  }


  private ensureOpen(): void {
    if (this.closed) throw new CoreClosedError(this.datasetId)
  }

  protected async perform<Args extends readonly unknown[], Result>(capability: Capability<Args, Result>, args: Args): Promise<Result> {
    this.ensureOpen()
    const local = this.capabilitySet.get(capability)
    if (local !== undefined) return local(this, ...args)
    return this.clusterState.forward(capability, args)
  }

  private async performLocally<Args extends readonly unknown[], Result>(capability: Capability<Args, Result>, args: Args): Promise<Result> {
    this.ensureOpen()
    const local = this.capabilitySet.get(capability)
    if (local === undefined) throw new CapabilityUnavailableError(capability.id)
    return local(this, ...args)
  }
}

/** The documents a CouchDB API request writes: `_bulk_docs`, or one document put. */
function writtenDocuments(request: CouchRequest): Record<string, unknown>[] {
  const body = request.body as Record<string, unknown> | undefined
  if (request.method === 'POST' && request.path.length === 1 && request.path[0] === '_bulk_docs' && Array.isArray(body?.['docs'])) return (body['docs'] as unknown[]).filter((one): one is Record<string, unknown> => typeof one === 'object' && one !== null)
  if (request.method === 'PUT' && request.path.length === 1 && typeof body === 'object' && body !== null) return [{ ...body, _id: request.path[0] }]
  return []
}

/** A store whose readings see the device's local values, and whose watchers hear of their changes (§29). */
function withLocals(store: DocumentStore, locals: LocalStore): DocumentStore {
  return {
    get: async (id, conflicts) => store.get(id, conflicts),
    put: async (document) => store.put(document),
    bulk: async (documents, options) => store.bulk(documents, options),
    remove: async (id, rev) => store.remove(id, rev),
    list: async () => store.list(),
    watch: (listener) => {
      const stopStored = store.watch(listener)
      const stopLocal = locals.watch((neuron) => listener({ id: neuron, deleted: false }))
      return () => {
        stopStored()
        stopLocal()
      }
    },
    locals,
  }
}

/** The `_local` records of runs that wait, and of those a stop interrupted (DS-24.28). */
const RUNS_RECORD = '_local/minderal-runs'
const INTERRUPTED_RECORD = '_local/minderal-interrupted-runs'

/** Capabilities that check their callers by a session of their own, and the copy's CouchDB API. */
const SELF_CHECKED = new Set(['database@1', 'acl@1', 'secrets@1', 'spawn@1', 'serve@1'])

/** A capability as a function asks it: its arguments JSON as they are, its result as a value (CP-1.5, CP-2.1). */
function passThrough(capability: AnyCapability): Capability<readonly [Json], Json> {
  return {
    ...capability,
    wire: {
      encodeArgs: ([args]) => args,
      decodeArgs: (payload) => [payload as Json],
      encodeResult: () => {
        throw new Error('A pass-through capability is never performed here')
      },
      decodeResult: async (head, body) => resultValue(head, await readAll(body)),
    },
  }
}

/** A capability's result read as a value (CP-2.1): its head, and its bytes as `body` text, with `json` when they parse. */
function resultValue(head: unknown, bytes: Uint8Array): Json {
  const base: Record<string, Json> = typeof head === 'object' && head !== null && !Array.isArray(head) ? { ...(head as Record<string, Json>) } : { value: (head ?? null) as Json }
  delete base['binary']
  if (bytes.length === 0) return base
  const text = new TextDecoder().decode(bytes)
  base['body'] = text
  try {
    base['json'] = JSON.parse(text) as Json
  } catch {
    // not JSON
  }
  return base
}

/** Ends with whichever comes first: the work, or the signal. */
async function raced<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) throw signal.reason
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => reject(signal.reason)
    signal.addEventListener('abort', onAbort, { once: true })
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort))
  })
}

function isLongPoll(request: CouchRequest): boolean {
  return request.query.feed === 'longpoll'
}

function statusOf(error: unknown): number | undefined {
  return typeof error === 'object' && error !== null && 'status' in error && typeof error.status === 'number' ? error.status : undefined
}

bindCapabilityMethod(Core.prototype.fetch, fetchCapability)
bindCapabilityMethod(Core.prototype.serve, serveCapability)
