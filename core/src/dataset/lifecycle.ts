import { ReceivedGate } from './received.js'
import { publisherOf } from '../cluster/ClusterDocument.js'
import { writeRevisions } from '../storage/revisions.js'
import type { CapabilitySet, NodeSetup, RuntimeCapability } from '../capabilities/CapabilitySet.js'
import { DEFAULT_PRESENCE, type PresenceTiming } from '../cluster/channel.js'
import { callCluster } from '../cluster/clusterClient.js'
import { newClusterDocument, newNode, type ClusterDocument, type NodeAnnouncement } from '../cluster/ClusterDocument.js'
import { readClusterDocument, validClusterDocument, writeClusterDocument } from '../cluster/clusterStorage.js'
import { startCore, type Core, type SecretValues } from '../Core.js'
import { ClusterError, DatasetNotFoundError, NetworkError, StorageError } from '../errors.js'
import { loadPlatform } from '../platform/loadPlatform.js'
import type { Platform } from '../platform/Platform.js'
import { detectRuntime } from '../Runtime.js'
import type { Credentials, DatabaseLocation } from '../storage/DatabaseLocation.js'
import type { DatabaseHandle } from '../storage/DatabasePool.js'
import { locateDataset, locateIndex, locateRegistry, type StorageDescriptor } from '../storage/StorageDescriptor.js'
import { CORE_VERSION } from '../version.js'
import { PENDING_TEMPLATE_ID, recommendedTemplate } from '../library/template.js'
import { Registry, type RegistryEntry } from './Registry.js'
import { LocalStore } from './locals.js'

export interface DatasetOptions {
  readonly home?: string
  readonly credentials?: Credentials
  /** This node's name in the cluster. Defaults to the host name on Node.js, browser and OS in a browser. */
  readonly name?: string
  /** Lease timing an orchestrator gives its members: heartbeat every 10 s, offline after 30 s silent. */
  readonly presence?: Partial<PresenceTiming>
  /**
   * The capabilities of the runtime this core runs in, when it is not just its platform (capabilities.md CP-1.2, CP-1.3):
   * `only` those of the platform its operator enabled, and those the runtime adds, such as the CLI's `acl@1`.
   */
  readonly capabilities?: { readonly only?: readonly string[]; readonly add?: readonly RuntimeCapability<Core>[] }
  /** On a node offering secrets@1, where their values are (capabilities.md CP-5.2). */
  readonly secrets?: SecretValues
  /**
   * As orchestrator of a cluster run without the CLI, such as a development cluster: which joining nodes it admits as
   * trusted (cluster.md CL-1.6). Browsers never are. Without it, no joining node is.
   */
  readonly trust?: (node: NodeAnnouncement) => boolean
}

/**
 * Where the dataset lives. `none` — Node.js orchestrators only — keeps no copy at all: the orchestrator
 * holds the cluster document, and serves its members' data by relaying requests to whichever member
 * holding it is online.
 */
export type StorageOptions =
  | { readonly engine: 'local' }
  | { readonly engine: 'couchdb'; readonly url: string }
  | { readonly engine: 'none' }

export interface CreateDatasetOptions extends DatasetOptions {
  readonly storage?: StorageOptions
  /**
   * The dataset's id, for a runtime that hosts an orchestrator for a dataset made elsewhere (cli.md CLI-6.2), which then
   * starts with no neurons: the dataset brings its own. Otherwise a new id, and the recommended template.
   */
  readonly datasetId?: string
}

export interface JoinDatasetOptions extends Omit<DatasetOptions, 'credentials'> {
  /**
   * An invitation, or a node token given before (cli.md CLI-5.2, CLI-4.2), for an orchestrator that asks for one. The
   * token the orchestrator gives back is kept, and carried by every later request to it.
   */
  readonly token?: string
  /**
   * `{ engine: 'local' }` (default) copies the dataset and keeps it in sync. `{ engine: 'none' }` is client
   * mode: no copy, every read and write goes to a node of the cluster holding the data.
   */
  readonly storage?: { readonly engine: 'local' } | { readonly engine: 'none' }
}

export async function createDataset(options: CreateDatasetOptions = {}): Promise<Core> {
  const platform = await loadPlatform(detectRuntime())
  const home = options.home ?? platform.defaultHome()
  const datasetId = options.datasetId ?? crypto.randomUUID()
  if (options.datasetId !== undefined && (await lookUp(platform, home, datasetId)) !== undefined) throw new TypeError(`Dataset ${datasetId} is here already`)
  const storage = describeStorage(options.storage, platform)
  const capabilities = capabilitiesOf(platform, options)
  const founder = newNode(crypto.randomUUID(), platform.role, await announce(platform, options.name, setupOf(storage), capabilities), new Date())
  const location = locateDataset(home, datasetId, storage, credentialsFor(options, platform))
  const handle = await platform.databases.acquire(location)
  try {
    const document = await writeClusterDocument(handle.database, datasetId, newClusterDocument(datasetId, founder))
    // the app neuron is created with the dataset, and at no other time (DS-1.12); a creator without a copy
    // writes it through the first node holding the data
    const template = options.datasetId === undefined ? recommendedTemplate() : []
    if (storage.engine === 'none') {
      if (template.length > 0) await handle.database.put({ _id: PENDING_TEMPLATE_ID, documents: template })
    } else await writeRevisions(handle.database, template.map((neuron) => ({ ...neuron })))
    await register(platform, home, { datasetId, nodeId: founder.id, storage, bootstrap: [] })
    const locals = await localsOf(platform, home, datasetId)
    return await start(platform, handle, location, {
      datasetId,
      nodeId: founder.id,
      cluster: document,
      bootstrap: [],
      name: undefined,
      holdsData: storage.engine !== 'none',
      presence: presenceOf(options),
      locals,
      capabilities,
      secrets: options.secrets,
      trust: options.trust,
    })
  } catch (error) {
    await handle.release()
    throw error
  }
}

export async function openDataset(datasetId: string, options: DatasetOptions = {}): Promise<Core> {
  const platform = await loadPlatform(detectRuntime())
  const home = options.home ?? platform.defaultHome()
  const entry = await lookUp(platform, home, datasetId)
  if (entry === undefined) throw new DatasetNotFoundError(datasetId)
  const location = locateDataset(home, datasetId, entry.storage, credentialsFor(options, platform))
  const handle = await platform.databases.acquire(location)
  try {
    const cluster = await readClusterDocument(handle.database, datasetId)
    return await start(platform, handle, location, {
      datasetId,
      nodeId: entry.nodeId,
      cluster,
      token: entry.token,
      left: entry.left,
      markLeft: leaving(platform, home, entry),
      bootstrap: entry.bootstrap,
      name: options.name,
      holdsData: entry.storage.engine !== 'none',
      presence: presenceOf(options),
      locals: await localsOf(platform, home, datasetId),
      capabilities: capabilitiesOf(platform, options),
      secrets: options.secrets,
      trust: options.trust,
    })
  } catch (error) {
    await handle.release()
    throw error
  }
}

/**
 * Joins the dataset served at `endpoint` as a new member: the orchestrator admits this node and gives it
 * its node id, the dataset is copied into this runtime's local storage, and the core keeps it in sync.
 * Joining a dataset this runtime already holds opens it instead.
 */
export async function joinDataset(endpoint: string, options: JoinDatasetOptions = {}): Promise<Core> {
  const url = new URL(endpoint)
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new TypeError(`A dataset endpoint is an http or https URL, got ${endpoint}`)
  const base = url.href.replace(/\/+$/, '')
  const platform = await loadPlatform(detectRuntime())
  const home = options.home ?? platform.defaultHome()

  const status = await callCluster(base, 'status', undefined, undefined, options.token)
  const datasetId = stringField(status.value, 'dataset', base, 'status')
  if ((await lookUp(platform, home, datasetId)) !== undefined) return openDataset(datasetId, options)
  const orchestratorHoldsData = !(typeof status.value === 'object' && status.value !== null && 'holdsData' in status.value && status.value.holdsData === false)

  const storage: StorageDescriptor =
    options.storage?.engine === 'none' ? { engine: 'none', clusterStore: platform.localEngine } : { engine: platform.localEngine }
  const holdsData = storage.engine !== 'none'
  const capabilities = capabilitiesOf(platform, options)
  const admission = await callCluster(base, 'join', { node: await announce(platform, options.name, setupOf(storage), capabilities) }, undefined, options.token)
  const nodeId = stringField(admission.value, 'nodeId', base, 'join')
  // the orchestrator's token for this node, when it gives one (cli.md CLI-4.2)
  const given = typeof admission.value === 'object' && admission.value !== null && 'token' in admission.value && typeof admission.value.token === 'string' ? admission.value.token : undefined
  const admittedCluster = admitted(admission.value, datasetId, base)
  const location = locateDataset(home, datasetId, storage, undefined)
  const handle = await platform.databases.acquire(location)
  try {
    // the orchestrator's revision, history included, so this copy converges with every other
    await handle.database.bulkDocs([admittedCluster as unknown as PouchDB.Core.PutDocument<object>], { new_edits: false })
    if (holdsData) {
      try {
        await copyFrom(platform, handle, base, nodeId, publisherOf(admittedCluster as never)?.role === 'orchestrator', given)
      } catch (error) {
        // an orchestrator without data has nothing to copy while no member holding it is online:
        // this node starts with the cluster document and catches up once one is
        if (orchestratorHoldsData) throw error
      }
    }
    const cluster = await readClusterDocument(handle.database, datasetId)
    const entry: RegistryEntry = { datasetId, nodeId, storage, bootstrap: [base], ...(given === undefined ? {} : { token: given }) }
    await register(platform, home, entry)
    return await start(platform, handle, location, {
      datasetId,
      nodeId,
      cluster,
      token: given,
      markLeft: leaving(platform, home, entry),
      bootstrap: [base],
      name: undefined,
      holdsData,
      presence: presenceOf(options),
      locals: await localsOf(platform, home, datasetId),
      capabilities,
      secrets: options.secrets,
      trust: options.trust,
    })
  } catch (error) {
    await handle.release()
    throw error
  }
}

export interface AttachOptions extends Omit<DatasetOptions, 'credentials'> {
  /** The first admin of the cluster (cli.md CLI-6.1), whose node this one becomes. */
  readonly admin: { readonly username: string; readonly password: string }
  /** Whether the main node holds a copy (CLI-6.1); true by default. */
  readonly mainNodeCopy?: boolean
  /** How long to wait for the main node to take the copy and make the admin; 60 s by default. */
  readonly timeoutMs?: number
}

/**
 * Hands a dataset this core made (`createDataset`) to an orchestrator, with a dataset invitation,
 * `<base>/<orchestrator id>?add=<token>` (cli.md §6). The orchestrator makes the cluster and its main node, which copies
 * the dataset and makes the admin; this node becomes a member the admin owns, with a node token. `core` is closed, and
 * the member is given back once the main node is done (CLI-6.3).
 */
export async function attachDataset(core: Core, invitation: string, options: AttachOptions): Promise<Core> {
  const url = new URL(invitation)
  const token = url.searchParams.get('add')
  if (token === null) throw new TypeError('A dataset invitation ends in ?add=<token>')
  if (!core.isTrusted() || core.cluster.nodes.length !== 1) throw new TypeError('Only the one node of a dataset it made attaches it')
  const base = `${url.origin}${url.pathname}`.replace(/\/+$/, '')
  const platform = await loadPlatform(detectRuntime())
  const home = options.home ?? platform.defaultHome()
  const datasetId = core.datasetId
  const entry = await lookUp(platform, home, datasetId)
  if (entry === undefined) throw new DatasetNotFoundError(datasetId)
  const capabilities = capabilitiesOf(platform, options)
  const answer = await attachRequest(`${base}/datasets`, token, {
    dataset: datasetId,
    admin: options.admin,
    main_node_copy: options.mainNodeCopy ?? true,
    node: await announce(platform, options.name, setupOf(entry.storage), capabilities),
  })
  const endpoint = stringField(answer, 'endpoint', base, 'datasets')
  const nodeId = stringField(answer, 'nodeId', base, 'datasets')
  const given = stringField(answer, 'token', base, 'datasets')
  const cluster = admitted(answer, datasetId, base)
  await core.close()
  const location = locateDataset(home, datasetId, entry.storage, undefined)
  const handle = await platform.databases.acquire(location)
  try {
    // the orchestrator's cluster document replaces this one's (CLI-6.3): this one ends, and that one's history comes in
    const own = (await handle.database.get(cluster._id)) as { _rev: string }
    await handle.database.remove(cluster._id, own._rev)
    await handle.database.bulkDocs([cluster as unknown as PouchDB.Core.PutDocument<object>], { new_edits: false })
  } finally {
    await handle.release()
  }
  const registry = await Registry.open(platform, home)
  try {
    await registry.replace({ datasetId, nodeId, storage: entry.storage, bootstrap: [endpoint], token: given })
  } finally {
    await registry.close()
  }
  const member = await openDataset(datasetId, options)
  // the main node copies this node's data and makes the admin, who then owns this node
  const deadline = Date.now() + (options.timeoutMs ?? 60_000)
  while (member.cluster.self?.owner === undefined) {
    if (Date.now() > deadline) {
      await member.close()
      throw new ClusterError(base, 'did not finish making the cluster in time')
    }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  return member
}

async function attachRequest(url: string, token: string, body: unknown): Promise<unknown> {
  let response: Response
  try {
    response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify(body) })
  } catch (cause) {
    throw new NetworkError(url, cause)
  }
  const value: unknown = await response.json().catch(() => undefined)
  if (!response.ok) {
    const reason = typeof value === 'object' && value !== null && 'reason' in value ? String(value.reason) : `HTTP ${response.status}`
    throw new ClusterError(url, `refused to attach the dataset: ${reason}`)
  }
  return value
}

/** DS-29.3: the device's local values of a dataset, in the store beside its registry. */
async function localsOf(platform: Platform, home: string, datasetId: string): Promise<LocalStore> {
  return LocalStore.open(await platform.databases.acquire(locateRegistry(home, platform.localEngine)), datasetId)
}

async function start(
  platform: Platform,
  handle: DatabaseHandle,
  location: DatabaseLocation,
  context: {
    datasetId: string
    nodeId: string
    cluster: ClusterDocument
    token?: string | undefined
    bootstrap: readonly string[]
    name: string | undefined
    holdsData: boolean
    presence: PresenceTiming
    capabilities?: CapabilitySet<any> | undefined
    secrets?: SecretValues | undefined
    trust?: ((node: NodeAnnouncement) => boolean) | undefined
    locals?: LocalStore | undefined
    left?: boolean | undefined
    markLeft?: (() => Promise<void>) | undefined
  },
): Promise<Core> {
  // a core holding a copy keeps its system records beside it (DS-4.3)
  const index = context.holdsData ? await platform.databases.acquire(locateIndex(location)) : undefined
  let core: Core
  try {
    core = platform.createCore({ platform, database: handle, index, ...context })
  } catch (error) {
    await index?.release()
    throw error
  }
  try {
    await core[startCore]()
  } catch (error) {
    await core.close().catch(() => undefined)
    throw error
  }
  return core
}

function setupOf(storage: StorageDescriptor): NodeSetup {
  return { holdsData: storage.engine !== 'none' }
}

function presenceOf(options: DatasetOptions): PresenceTiming {
  const timing = { ...DEFAULT_PRESENCE, ...options.presence }
  if (!(timing.heartbeatMs > 0) || !(timing.leaseMs > timing.heartbeatMs)) {
    throw new TypeError('Presence needs a positive heartbeat and a lease longer than it')
  }
  return timing
}

/** CL-12.2: records that a node left, its token ended, so it opens as such from then on. */
function leaving(platform: Platform, home: string, entry: RegistryEntry): () => Promise<void> {
  return async () => {
    const registry = await Registry.open(platform, home)
    try {
      const { token: _ended, ...rest } = entry
      await registry.replace({ ...rest, left: true })
    } finally {
      await registry.close()
    }
  }
}

function capabilitiesOf(platform: Platform, options: DatasetOptions): CapabilitySet<any> | undefined {
  if (options.capabilities === undefined) return undefined
  return platform.capabilities.derive(options.capabilities)
}

async function announce(platform: Platform, name: string | undefined, setup: NodeSetup, capabilities?: CapabilitySet<any>): Promise<NodeAnnouncement> {
  const description = platform.describeNode()
  const chosen = name?.trim()
  return {
    name: chosen === undefined || chosen === '' ? description.defaultName : chosen,
    runtime: platform.runtime,
    coreVersion: CORE_VERSION,
    capabilities: await (capabilities ?? platform.capabilities).availableIds(setup),
    ...(description.userAgent === undefined ? {} : { userAgent: description.userAgent }),
    ...(description.os === undefined ? {} : { os: description.os }),
  }
}

async function copyFrom(platform: Platform, handle: DatabaseHandle, endpoint: string, nodeId: string, fromPublisher: boolean, token?: string): Promise<void> {
  const remote = platform.openRemote(endpoint, nodeId, token)
  // a neuron holding a key DS-5.5 forbids is refused before storage copies it (DS-13.6)
  const gate = new ReceivedGate({ fromPublisher })
  try {
    await handle.database.replicate.from(remote, { filter: gate.filter })
  } catch (cause) {
    throw new NetworkError(endpoint, cause)
  } finally {
    await gate.flush(handle.database).catch(() => undefined)
    await remote.close()
  }
}

function admitted(value: unknown, datasetId: string, endpoint: string): ClusterDocument {
  const cluster = typeof value === 'object' && value !== null && 'cluster' in value ? value.cluster : undefined
  try {
    return validClusterDocument(cluster, datasetId)
  } catch (cause) {
    throw new ClusterError(endpoint, 'admitted this node without a valid cluster document', cause)
  }
}

function stringField(value: unknown, field: string, endpoint: string, path: string): string {
  const found = typeof value === 'object' && value !== null && field in value ? (value as Record<string, unknown>)[field] : undefined
  if (typeof found !== 'string') throw new ClusterError(endpoint, `answered ${path} without ${field}`)
  return found
}

function describeStorage(storage: StorageOptions | undefined, platform: Platform): StorageDescriptor {
  if (storage === undefined || storage.engine === 'local') return { engine: platform.localEngine }
  if (storage.engine === 'none') {
    if (platform.role !== 'orchestrator') throw new TypeError('Only an orchestrator can run without a copy of its dataset')
    return { engine: 'none', clusterStore: platform.localEngine }
  }
  return { engine: 'couchdb', url: new URL(storage.url).href }
}

function credentialsFor(options: DatasetOptions, platform: Platform): Credentials | undefined {
  return options.credentials ?? platform.defaultCredentials()
}

async function register(platform: Platform, home: string, entry: RegistryEntry): Promise<void> {
  const registry = await Registry.open(platform, home)
  try {
    await attempt(entry.datasetId, 'register the dataset on this runtime', async () => registry.add(entry))
  } finally {
    await registry.close()
  }
}

async function lookUp(platform: Platform, home: string, datasetId: string): Promise<RegistryEntry | undefined> {
  const registry = await Registry.open(platform, home)
  try {
    return await attempt(datasetId, 'read the dataset registry', async () => registry.find(datasetId))
  } finally {
    await registry.close()
  }
}

async function attempt<Result>(datasetId: string, action: string, operation: () => Promise<Result>): Promise<Result> {
  try {
    return await operation()
  } catch (cause) {
    throw new StorageError(datasetId, action, cause)
  }
}
