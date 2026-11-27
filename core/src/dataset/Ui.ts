import type { Json } from '../neurons/format.js'
import { singletonId } from '../neurons/ids.js'
import type { PageRequest } from '../model/lists.js'
import { Reading } from '../model/represent.js'
import { Elements, type Address, type Element, type Part, type Reads, type ThingRef } from '../model/ui.js'
import type { DocumentStore } from './DocumentStore.js'
import type { DocumentChange, StoredDocument } from './Documents.js'
import type { Lookups } from './Lookups.js'

/** A part (dataset.md DS-23.30) with what it read, so a core UI knows when to ask for it again (core-ui.md UI-4.4). */
export interface UiPart extends Part {
  readonly reads: Reads
}

/** A page of the items of a list or a table, each a part, with what the page read. */
export interface UiPage {
  readonly items: readonly Part[]
  readonly next: string | null
  readonly previous: string | null
  readonly reads: Reads
  /** Set when the list could not be reached again, such as when its neuron was deleted. */
  readonly error: Element | null
}

/**
 * The elements a core works out for its core UI (dataset.md §23, core-ui.md §4). Each call reads the copy
 * as it is now, and says which neurons it read.
 */
export class Ui {
  private readonly store: () => DocumentStore
  private readonly guard: () => void
  private readonly lookups: () => Lookups
  private readonly watchChanges: (listener: (change: DocumentChange) => void) => () => void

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
   * or the part at an address that an element gave, such as an item or the content of an app.
   */
  async element(of: string | ThingRef | Address, key: string = 'core:ui'): Promise<UiPart> {
    this.guard()
    const address: Address = typeof of === 'string' ? { thing: { kind: 'neuron', id: of }, key, steps: [] } : 'steps' in of ? of : { thing: of, key, steps: [] }
    const { elements, reads } = await this.start()
    const element = await elements.part(address)
    return { element, address, reads: reads.done() }
  }

  /** The app neuron as its frame shows it (DS-23.31). */
  async app(): Promise<UiPart> {
    return this.element(this.appId)
  }

  /** The content of an app with a neuron open, or with none (DS-23.32, core-ui.md UI-4.6). */
  async content(address: Address, open: string | null): Promise<UiPart> {
    const steps = address.steps.slice(0, -1)
    return this.element({ ...address, steps: [...steps, { content: open === this.appId ? null : open }] })
  }

  /** A page of the items of the list or table at an address (DS-23.20, DS-23.21), each evaluated by itself (DS-23.30). */
  async items(address: Address, request: PageRequest = {}): Promise<UiPage> {
    this.guard()
    const { elements, reads } = await this.start()
    const page = await elements.items(address, request)
    if ('error' in page) return { items: [], next: null, previous: null, reads: reads.done(), error: page.error }
    return { ...page, reads: reads.done(), error: null }
  }

  /**
   * Calls the listener when a neuron that a part read changes, or a child is added to a parent whose
   * children it read (core-ui.md UI-4.4). Returns the stop function.
   */
  watch(reads: Reads, listener: () => void): () => void {
    const neurons = new Set(reads.neurons)
    const parents = new Set(reads.parents)
    return this.watchChanges((change) => {
      if (neurons.has(change.id)) return listener()
      if (parents.size === 0 || change.deleted) return
      void this.store()
        .get(change.id, false)
        .then((document) => {
          const parent = document?.['@parent']
          if (typeof parent === 'string' && parents.has(parent)) listener()
        })
        .catch(() => undefined)
    })
  }

  /** A reading that records what it reads. The app neuron reads as its defaults until it is written (DS-2.9). */
  private async start(): Promise<{ elements: Elements; reads: { done: () => Reads } }> {
    const store = this.store()
    const neurons = new Set<string>()
    const parents = new Set<string>()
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
      holders: async (target) => lookups.holders(target),
    }
    const app = this.appId
    const virtual: StoredDocument[] = (await store.get(app, false)) === undefined ? [{ _id: app, _rev: '', '@extends': 'core:app' } as unknown as StoredDocument] : []
    const reading = await Reading.start(read, virtual, recorded)
    return {
      elements: new Elements(reading),
      reads: { done: () => ({ neurons: [...neurons].sort(), parents: [...parents].sort() }) },
    }
  }
}

export type { Address, Element, Part, Reads, ThingRef, Json }
