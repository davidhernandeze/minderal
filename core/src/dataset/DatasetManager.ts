import type { Core } from '../Core.js'
import { loadPlatform } from '../platform/loadPlatform.js'
import { detectRuntime } from '../Runtime.js'
import { ClusterError } from '../errors.js'
import { callOrchestrator, inspectInvitation, invitationUrl, parseInvitation, reasonOf } from './invitations.js'
import { attachDataset, createDataset, joinDataset, openDataset, type AttachOptions, type CreateDatasetOptions, type DatasetOptions } from './lifecycle.js'
import { Registry, type DeviceState } from './Registry.js'

/**
 * The datasets of a device (app.md §3): the ones it holds or reaches, and those it has open, in order, with the one in
 * front. Each open one is its own core, so several dataset apps run at once. What is open is the device's own state,
 * kept beside its registry and never replicated (dataset.md DS-29.3). A device with none makes one on its first start,
 * from the recommended template (APP-3.2).
 */
export class DatasetManager {
  private readonly options: DatasetOptions
  private readonly home: string
  private readonly opened = new Map<string, Core>()
  private active: string | null = null
  private readonly listeners = new Set<() => void>()

  private constructor(options: DatasetOptions, home: string) {
    this.options = options
    this.home = home
  }

  /** The manager of a device's home: `options` are given to each dataset it opens, makes or attaches. */
  static async open(options: DatasetOptions = {}): Promise<DatasetManager> {
    const platform = await loadPlatform(detectRuntime())
    return new DatasetManager(options, options.home ?? platform.defaultHome())
  }

  /** The open datasets, in order. */
  get cores(): readonly Core[] {
    return [...this.opened.values()]
  }

  /** The one in front, or undefined while none is open. */
  get current(): Core | undefined {
    return this.active === null ? undefined : this.opened.get(this.active)
  }

  get state(): DeviceState {
    return { open: [...this.opened.keys()], active: this.active }
  }

  /** Calls `listener` whenever what is open, or in front, changes; returns the function that stops it. */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** Every dataset this device holds or reaches (APP-3.1). */
  async datasets(): Promise<string[]> {
    return this.withRegistry(async (registry) => (await registry.list()).map((entry) => entry.datasetId))
  }

  /**
   * Opens what was open, in order, and puts in front the one that was (APP-3.1); one no longer on the device is left out.
   * With none open, `fallback` (a dataset kept elsewhere before) is, and with none of those either, a new dataset is made
   * from the template, as on a device's first start (APP-3.2).
   */
  async start(fallback?: string): Promise<void> {
    const saved = await this.withRegistry(async (registry) => registry.deviceState())
    const held = new Set(await this.datasets())
    const wanted = (saved?.open ?? []).filter((id) => held.has(id))
    if (wanted.length === 0 && fallback !== undefined && held.has(fallback)) wanted.push(fallback)
    for (const id of wanted) {
      if (this.opened.has(id)) continue
      this.opened.set(id, await openDataset(id, this.options))
    }
    if (this.opened.size === 0) {
      await this.create()
      return
    }
    this.active = saved?.active !== null && saved?.active !== undefined && this.opened.has(saved.active) ? saved.active : (wanted[0] ?? null)
    await this.changed()
  }

  /** A new dataset of the template, opened last and put in front (APP-3.2). */
  async create(options: Omit<CreateDatasetOptions, keyof DatasetOptions> & { readonly name?: string } = {}): Promise<Core> {
    const core = await createDataset({ ...this.options, ...options })
    this.opened.set(core.datasetId, core)
    this.active = core.datasetId
    await this.changed()
    return core
  }

  /** A dataset this device holds, opened last when it is not open yet, and put in front. */
  async add(datasetId: string): Promise<Core> {
    let core = this.opened.get(datasetId)
    if (core === undefined) {
      core = await openDataset(datasetId, this.options)
      this.opened.set(datasetId, core)
    }
    this.active = datasetId
    await this.changed()
    return core
  }

  /** Puts an open dataset in front. */
  async activate(datasetId: string): Promise<void> {
    if (!this.opened.has(datasetId) || this.active === datasetId) return
    this.active = datasetId
    await this.changed()
  }

  /**
   * Attaches an open dataset to an orchestrator (cli.md §6): its core is closed, and the member it becomes takes its
   * place, in the same position.
   */
  async attach(datasetId: string, invitation: string, options: Pick<AttachOptions, 'admin' | 'mainNodeCopy' | 'timeoutMs'>): Promise<Core> {
    const core = this.opened.get(datasetId)
    if (core === undefined) throw new TypeError(`Dataset ${datasetId} is not open`)
    const member = await attachDataset(core, invitation, { ...this.options, ...options })
    this.opened.set(datasetId, member)
    await this.changed()
    return member
  }

  /** Whether this device already has a node of a dataset, a cluster's id being its dataset's (cli.md CLI-6.2). */
  async holds(datasetId: string): Promise<boolean> {
    return (await this.datasets()).includes(datasetId)
  }

  /**
   * Joins a dataset from an invitation, a URL or a join link (app.md §7), and opens it last, in front:
   * - a user invitation (`invite`) creates the user with `credentials`, logs in once, makes a device link for that user
   *   and joins with it, so this device is a node the new user owns (APP-7.2);
   * - a device link (`link`) joins with it, a node of the user who made it (APP-7.3);
   * - a dataset invitation (`add`) makes a new dataset of the template and attaches it, `credentials` its first admin (APP-7.5).
   * A trusted-node invitation is refused: a browser never uses one (cli.md CLI-5.4).
   */
  async join(link: string, credentials?: { readonly username: string; readonly password: string }): Promise<Core> {
    const invitation = parseInvitation(link)
    if (invitation === undefined) throw new TypeError('Not an invitation: a join link, or a URL ending in ?<kind>=<token>')
    if (invitation.kind === 'trust') throw new TypeError('A trusted-node invitation is for a node of the CLI, never this device')
    if (invitation.kind === 'add') {
      if (credentials === undefined) throw new TypeError('A dataset invitation needs its first admin')
      const made = await this.create()
      return this.attach(made.datasetId, invitationUrl(invitation), { admin: credentials })
    }
    const about = await inspectInvitation(invitation)
    if (about === undefined) throw new ClusterError(invitation.orchestrator, 'that invitation was used, or it expired')
    if (about.cluster === null) throw new ClusterError(invitation.orchestrator, 'that invitation is for no cluster')
    const endpoint = `${invitation.orchestrator}/clusters/${about.cluster}`
    let token = invitation.token
    if (invitation.kind === 'invite') {
      if (credentials === undefined) throw new TypeError('A user invitation needs the new username and password')
      const made = await callOrchestrator(`${endpoint}/users`, 'POST', invitation.token, credentials)
      if (made.status !== 201) throw new ClusterError(endpoint, `could not create the user: ${reasonOf(made.json, made.status)}`)
      const login = await callOrchestrator(`${invitation.orchestrator}/login`, 'POST', undefined, credentials)
      const sessions = Array.isArray(login.json['sessions']) ? (login.json['sessions'] as { cluster?: unknown; token?: unknown }[]) : []
      const session = sessions.find((one) => one.cluster === about.cluster)?.token
      if (login.status !== 200 || typeof session !== 'string') throw new ClusterError(invitation.orchestrator, `could not log in: ${reasonOf(login.json, login.status)}`)
      const device = await callOrchestrator(`${endpoint}/link`, 'POST', session)
      if (device.status !== 201 || typeof device.json['token'] !== 'string') throw new ClusterError(endpoint, `could not link this device: ${reasonOf(device.json, device.status)}`)
      token = device.json['token']
    }
    const core = await joinDataset(endpoint, { ...this.options, token })
    this.opened.set(core.datasetId, core)
    this.active = core.datasetId
    await this.changed()
    return core
  }

  /** Closes an open dataset and takes it out of those open; the device still holds it. The next one is put in front. */
  async remove(datasetId: string): Promise<void> {
    const core = this.opened.get(datasetId)
    if (core === undefined) return
    const order = [...this.opened.keys()]
    this.opened.delete(datasetId)
    if (!core.isClosed) await core.close()
    if (this.active === datasetId) this.active = order[order.indexOf(datasetId) + 1] ?? order[order.indexOf(datasetId) - 1] ?? null
    await this.changed()
  }

  /** Closes every open core; what was open stays saved for the next start. */
  async close(): Promise<void> {
    await Promise.all([...this.opened.values()].map(async (core) => (core.isClosed ? undefined : core.close())))
    this.opened.clear()
  }

  private async changed(): Promise<void> {
    const state = this.state
    await this.withRegistry(async (registry) => registry.saveDeviceState(state))
    for (const listener of this.listeners) listener()
  }

  private async withRegistry<T>(work: (registry: Registry) => Promise<T>): Promise<T> {
    const platform = await loadPlatform(detectRuntime())
    const registry = await Registry.open(platform, this.home)
    try {
      return await work(registry)
    } finally {
      await registry.close()
    }
  }
}
