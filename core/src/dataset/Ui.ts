import type { Json, JsonObject } from '../neurons/format.js'
import { generateLocalId, isLocalId, singletonId } from '../neurons/ids.js'
import { localDocument, writeLocal } from '../model/localNeurons.js'
import type { PageRequest } from '../model/lists.js'
import { Runner, type Bound, type RunReport } from '../model/functions.js'
import type { RunOptions } from '../model/asking.js'
import { Reading } from '../model/represent.js'
import { chooseTheme, pickableThemes, type Theme, type ThemeChoice } from '../model/themes.js'
import { Elements, type Address, type Element, type HoldsFor, type Part, type Reads, type Size, type ThingRef } from '../model/ui.js'
import type { DocumentStore } from './DocumentStore.js'
import type { DocumentChange, StoredDocument } from './Documents.js'
import type { Lookups } from './Lookups.js'

/** How a part is asked for: `overlay` holds the documents of instances being edited, read as if they were stored (DS-18.7). */
export interface UiOptions {
  readonly overlay?: readonly Json[]
}

/** A part (dataset.md DS-23.30) with what it read, so a core UI knows when to ask for it again (core-ui.md UI-4.4). */
export interface UiPart extends Part {
  readonly reads: Reads
}

/** A page of the items of a list or a table, each a part, with what the page read. */
export interface UiPage {
  readonly items: readonly Part[]
  readonly next: string | null
  readonly previous: string | null
  /** For a query: whether it may have missed neurons (DS-25.13) or be behind (DS-25.24), which a core UI shows (DS-25.14). */
  readonly missed: boolean
  readonly behind: boolean
  readonly reads: Reads
  /** Set when the list could not be reached again, such as when its neuron was deleted. */
  readonly error: Element | null
}

/**
 * The elements a core works out for its core UI (dataset.md §23, core-ui.md §4). Each call reads the copy
 * as it is now, and says which neurons it read.
 */
/** A pane of the app on this device (DS-29.16): its tabs, each with its workspace, and the workspace it shows. */
interface Pane {
  readonly id: string
  readonly tabs: { readonly id: string; readonly workspace: string }[]
  workspace: string | null
}

/** The panes of the app on this device, the one in focus, and the workspace it shows (DS-29.16). */
export interface Panes {
  readonly panes: readonly Pane[]
  readonly pane: string | null
  readonly workspace: string | null
}

export class Ui {
  private readonly store: () => DocumentStore
  private readonly guard: () => void
  private readonly lookups: () => Lookups
  private readonly watchChanges: (listener: (change: DocumentChange) => void) => () => void

  /** What the core gives a run beyond its copy (DS-24.24). */
  runOptions: () => RunOptions = () => ({})

  constructor(store: () => DocumentStore, guard: () => void, lookups: () => Lookups, watch: (listener: (change: DocumentChange) => void) => () => void) {
    this.store = store
    this.guard = guard
    this.lookups = lookups
    this.watchChanges = watch
  }

  /** The id of the app neuron (DS-1.10, DS-2.6). */
  get appId(): string {
    return singletonId('core:app')
  }

  /**
   * An element: a neuron or a value converted to a UI key (DS-23.17), `core:ui` unless another is named;
   * or the part at an address that an element gave, such as an item or the content of an app. `size` is
   * the container it fills, in rem: the space its UI is worked out for (DS-23.40). It is kept in the address it
   * gives, so its lists and content are asked for at the same size, and the part says in `holds_for` the sizes
   * for which it would be the same (core-ui.md UI-4.1).
   */
  async element(of: string | ThingRef | Address, key: string = 'core:ui', size?: Size, options: UiOptions = {}): Promise<UiPart> {
    this.guard()
    const given: Address = typeof of === 'string' ? { thing: { kind: 'neuron', id: of }, key, steps: [] } : 'steps' in of ? of : { thing: of, key, steps: [] }
    const address = size === undefined ? given : sized(given, size)
    const { elements, reads } = await this.start(options.overlay)
    const { element, holds_for } = await elements.part(address)
    return holds_for === undefined ? { element, address, reads: reads.done() } : { element, address, holds_for, reads: reads.done() }
  }

  /** The app neuron as its frame, or the grid its `core:ui` names, shows it (DS-23.31, DS-23.6), in a window of `size`. */
  async app(size?: Size, options: UiOptions = {}): Promise<UiPart> {
    await this.panes()
    return this.element(this.appId, 'core:ui', size, options)
  }

  /**
   * The panes of the app on this device, in order, each with its tabs and the workspace it shows, and the pane in focus
   * (DS-23.31, DS-29.15, DS-29.16). Panes, tabs or workspaces this device no longer keeps are dropped. A pane with no
   * tab left gets one on a new workspace, which shows the app's home, and with no pane left the app gets one, so there
   * is always one of each. A shown workspace that is no tab's is the pane's first tab's; a focus that is no pane's is
   * the first pane. Each pane shows its tab bar, `@tab_bar`, while there is more than one.
   */
  async panes(): Promise<Panes> {
    this.guard()
    const store = this.store()
    const locals = store.locals
    const app = await store.get(this.appId, false)
    if (locals === undefined || app === undefined || app['@deleted_at'] !== undefined) return { panes: [], pane: null, workspace: null }
    const now = new Date().toISOString()
    const make = async (document: JsonObject): Promise<string> => {
      const id = generateLocalId()
      await writeLocal(locals, { _id: id, '@created_at': now, ...document })
      return id
    }
    const same = (one: Json | undefined, other: readonly Json[]): boolean => Array.isArray(one) && one.length === other.length && one.every((item, index) => item === other[index])
    const kept = locals.get(this.appId, 'core:pane-id[]')
    const panes: Pane[] = []
    for (const id of Array.isArray(kept) ? kept : []) {
      const pane = isLocalId(id) ? localDocument(locals, id) : undefined
      if (pane === undefined || panes.length >= 4) continue
      const tabs: { id: string; workspace: string }[] = []
      const tabIds = pane['core:tab-id[]']
      for (const tabId of Array.isArray(tabIds) ? tabIds : []) {
        const tab = isLocalId(tabId) ? localDocument(locals, tabId) : undefined
        const workspace = tab?.['core:workspace-id']
        if (tab !== undefined && isLocalId(workspace) && localDocument(locals, workspace) !== undefined) tabs.push({ id: tab._id, workspace })
      }
      panes.push({ id: pane._id, tabs, workspace: typeof pane['core:workspace-id'] === 'string' ? pane['core:workspace-id'] : null })
    }
    if (panes.length === 0) panes.push({ id: await make({ '@extends': 'core:pane' }), tabs: [], workspace: null })
    for (const pane of panes) {
      if (pane.tabs.length === 0) {
        const workspace = await make({ '@extends': 'core:workspace' })
        pane.tabs.push({ id: await make({ '@extends': 'core:tab', 'core:workspace-id': workspace }), workspace })
      }
      const document = localDocument(locals, pane.id) as unknown as Record<string, Json>
      const shown = pane.tabs.some((tab) => tab.workspace === pane.workspace) ? (pane.workspace as string) : (pane.tabs[0] as { workspace: string }).workspace
      const tabIds = pane.tabs.map((tab) => tab.id)
      const bar = panes.length > 1
      if (!same(document['core:tab-id[]'], tabIds) || document['core:workspace-id'] !== shown || (document['@tab_bar'] === true) !== bar) {
        await writeLocal(locals, { ...document, 'core:tab-id[]': tabIds, 'core:workspace-id': shown, '@tab_bar': bar })
      }
      pane.workspace = shown
    }
    const ids = panes.map((pane) => pane.id)
    if (!same(kept, ids)) await locals.set(this.appId, 'core:pane-id[]', ids)
    const focused = locals.get(this.appId, 'core:pane-id')
    const pane = panes.find((one) => one.id === focused) ?? (panes[0] as Pane)
    if (pane.id !== focused) await locals.set(this.appId, 'core:pane-id', pane.id)
    // the workspace in focus, which the app keeps for its steps (DS-23.31)
    if (locals.get(this.appId, 'core:workspace-id') !== pane.workspace) await locals.set(this.appId, 'core:workspace-id', pane.workspace)
    return { panes, pane: pane.id, workspace: pane.workspace }
  }

  /** The content of an app with a neuron open, or with none (DS-23.32, core-ui.md UI-4.6), filling an area of `size`. */
  async content(address: Address, open: string | null, size?: Size, options: UiOptions = {}): Promise<UiPart> {
    const steps = address.steps.slice(0, -1)
    const content = open === this.appId ? null : open
    return this.element({ ...address, steps: [...steps, size === undefined ? { content } : { content, size }] }, 'core:ui', undefined, options)
  }

  /** A page of the items of the list or table at an address (DS-23.20, DS-23.21), each evaluated by itself (DS-23.30), filling `size`. */
  async items(address: Address, request: PageRequest = {}, size?: Size, options: UiOptions = {}): Promise<UiPage> {
    this.guard()
    const { elements, reads } = await this.start(options.overlay)
    const page = await elements.items(address, request, size)
    if ('error' in page) return { items: [], next: null, previous: null, missed: false, behind: false, reads: reads.done(), error: page.error }
    return { ...page, reads: reads.done(), error: null }
  }

  /**
   * The theme a device applies (dataset.md DS-7.5), from the one it picked, or none, and its system setting, with
   * the value of each variable (DS-7.7, core-ui.md UI-2.4), and what it read.
   */
  async theme(choice: ThemeChoice): Promise<Theme & { readonly reads: Reads }> {
    this.guard()
    const { reading, reads } = await this.start()
    const theme = await chooseTheme(reading, this.appId, choice)
    return { ...theme, reads: reads.done() }
  }

  /**
   * The themes a person MAY pick (core-ui.md UI-2.2): light, dark and every custom theme that is valid (DS-7.4).
   * Custom themes are found by reading the ids of the copy.
   */
  async themes(): Promise<{ readonly themes: readonly Omit<Theme, 'picked'>[]; readonly reads: Reads }> {
    this.guard()
    const ids = (await this.store().list()).filter((document) => (document['@deleted_at'] ?? null) === null).map((document) => document._id)
    const { reading, reads } = await this.start()
    const themes = await pickableThemes(reading, ids)
    return { themes, reads: reads.done() }
  }

  /**
   * Runs an event that a person did (DS-23.24, core-ui.md UI-4.7): the step an element's event attribute carries,
   * where its paths start, with the names it sees. It gives the run's report (DS-24.21). `{ "@open" }` is no run.
   * `given` are the inputs that what the person did gives, such as where a mark goes (DS-23.65): each one the step
   * does not set itself.
   */
  async run(event: Json, given: Readonly<Record<string, Json>> = {}): Promise<RunReport> {
    this.guard()
    const object = event !== null && typeof event === 'object' && !Array.isArray(event) ? (event as Record<string, Json>) : {}
    const step = object['@run']
    const on = object['@on'] as Bound | null | undefined
    if (step === undefined || on === null || on === undefined) throw new Error('Not an event that runs a step')
    const names = new Map(Object.entries((object['@names'] as Record<string, Json> | undefined) ?? {}).map(([name, bound]) => [name, bound as Bound | null]))
    // an event made inside a workspace runs within it (DS-29.14)
    const workspace = typeof object['@workspace'] === 'string' ? object['@workspace'] : undefined
    const runner = new Runner(this.store, this.lookups, Date.now, { ...this.runOptions(), workspace })
    const written = typeof step === 'string' ? { '@extends': step } : (step as Record<string, Json>)
    const inputs = Object.fromEntries(Object.entries(given).filter(([name]) => name !== '@extends' && !Object.hasOwn(written, name)))
    return runner.run(on, { ...written, ...inputs }, { names, fill: (object['@fill'] as Bound | null | undefined) ?? null })
  }

  /**
   * Calls the listener when a neuron that a part read changes, or a child is added to a parent whose
   * children it read (core-ui.md UI-4.4). Returns the stop function.
   */
  watch(reads: Reads, listener: () => void): () => void {
    const neurons = new Set(reads.neurons)
    const parents = new Set(reads.parents)
    // a part that read a query: any change may change its result, so any one asks for it again, and so do rows
    // that waited and are emitted (DS-25.24)
    const queried = (reads.definitions?.length ?? 0) > 0
    const stopRows = queried ? this.lookups().watchRows?.(listener) : undefined
    const stopChanges = this.watchChanges((change) => {
      if (neurons.has(change.id) || queried) return listener()
      if (parents.size === 0 || change.deleted) return
      void this.store()
        .get(change.id, false)
        .then((document) => {
          const parent = document?.['@parent']
          if (typeof parent === 'string' && parents.has(parent)) listener()
        })
        .catch(() => undefined)
    })
    return () => {
      stopChanges()
      stopRows?.()
    }
  }

  /** A reading that records what it reads. The app neuron reads as its defaults until it is written (DS-2.9). */
  private async start(overlay: readonly Json[] = []): Promise<{ elements: Elements; reading: Reading; reads: { done: () => Reads } }> {
    const store = this.store()
    const neurons = new Set<string>()
    const parents = new Set<string>()
    const definitions = new Set<string>()
    const read = async (id: string): Promise<StoredDocument | undefined> => {
      neurons.add(id)
      return store.get(id, false)
    }
    const lookups = this.lookups()
    const recorded: Lookups = {
      children: async (parent, range) => {
        parents.add(parent)
        return lookups.children(parent, range)
      },
      holders: async (target, field) => lookups.holders(target, field),
      entries: async (definition, path, range) => {
        definitions.add(definition)
        return lookups.entries(definition, path, range)
      },
      members: async (definition, range) => {
        definitions.add(definition)
        return lookups.members(definition, range)
      },
      behind: async (definition) => lookups.behind(definition),
      cut: async (definition) => lookups.cut(definition),
      unemitted: async (definition, path) => lookups.unemitted(definition, path),
    }
    const app = this.appId
    const own = overlay as unknown as StoredDocument[]
    // what an instance reads beyond what is stored, read as if it were (DS-18.7); its neurons are watched as read
    for (const document of own) neurons.add(document._id)
    const virtual: StoredDocument[] = own.some((document) => document._id === app) || (await store.get(app, false)) !== undefined ? [] : [{ _id: app, _rev: '', '@extends': 'core:app' } as unknown as StoredDocument]
    const reading = await Reading.start(read, [...virtual, ...own], recorded, [], store.locals)
    // a local neuron is watched as a stored one is: its changes ask for the part again (DS-29.5, DS-29.12)
    reading.readsLocal = (id) => neurons.add(id)
    return {
      elements: new Elements(reading),
      reading,
      reads: { done: () => (definitions.size === 0 ? { neurons: [...neurons].sort(), parents: [...parents].sort() } : { neurons: [...neurons].sort(), parents: [...parents].sort(), definitions: [...definitions].sort() }) },
    }
  }
}

/** An address with the size of the part it ends at: its own, or that of its last item or content. */
function sized(address: Address, size: Size): Address {
  let last = -1
  address.steps.forEach((step, index) => {
    if (!('child' in step)) last = index
  })
  if (last === -1) return { ...address, size }
  const steps = [...address.steps]
  steps[last] = { ...(steps[last] as Exclude<Address['steps'][number], { child: string }>), size }
  return { ...address, steps }
}

export type { Address, Element, HoldsFor, Part, Reads, Size, ThingRef, Json }
