import type { Json } from '../neurons/format.js'
import { singletonId } from '../neurons/ids.js'
import type { Refusal } from '../neurons/refusals.js'
import { readNeurons, type NeuronInstance } from '../model/instance.js'
import { Judge, type ReadValue } from '../model/judge.js'
import { Snapshot } from '../model/Snapshot.js'
import { Writer, type CreateOptions, type Draft } from '../model/write.js'
import type { DocumentStore } from './DocumentStore.js'
import { Documents, type DocumentChange, type StoredDocument } from './Documents.js'

/** Where `@minderal/core/testing` finds a core's raw documents. */
export const rawDocuments: unique symbol = Symbol('rawDocuments')

/**
 * The dataset's neurons (dataset.md §3, §18, §20): read through their definitions, and written only
 * through rules that refuse any write breaking one (DS-3.8). The same API whether the core holds a copy
 * or reads and writes through a node of its cluster that does.
 */
export class Dataset {
  readonly [rawDocuments]: Documents
  private readonly store: () => DocumentStore
  private readonly guard: () => void
  private readonly writer: Writer

  constructor(store: () => DocumentStore, guard: () => void) {
    this.store = store
    this.guard = guard
    this[rawDocuments] = new Documents(store, guard)
    this.writer = new Writer(store)
  }

  /**
   * Reads a neuron through its definitions (DS-18.1): its state (DS-3.9), its values with defaults
   * (DS-8.16), and what it breaks or misses. Reading never writes (DS-3.11). Undefined when not stored.
   */
  async read(id: string): Promise<NeuronInstance | undefined> {
    this.guard()
    const store = this.store()
    const document = await store.get(id, false)
    if (document === undefined) return undefined
    const [instance] = await readNeurons(async (wanted) => store.get(wanted, false), [document])
    return instance
  }

  /** Reads every neuron of the dataset, deleted ones included, ordered by id, as one snapshot of the copy (DS-9.3). */
  async readAll(): Promise<NeuronInstance[]> {
    this.guard()
    const store = this.store()
    return readNeurons(async (wanted) => store.get(wanted, false), await store.list())
  }

  /** The deleted neurons of the copy, each saying it is deleted (DS-20.19). */
  async deleted(): Promise<NeuronInstance[]> {
    return (await this.readAll()).filter((instance) => instance.deleted)
  }

  /**
   * Reads the singleton neuron of a singleton definition (§2). While it does not exist, it reads as built
   * from the definition's defaults, at the id it will have, with `rev` empty, and nothing is written (DS-2.9).
   */
  async readSingleton(definition: string): Promise<NeuronInstance> {
    this.guard()
    const store = this.store()
    const derived = await this.read(singletonId(definition))
    if (derived !== undefined) return derived
    // one created before its definition became a singleton keeps its id (DS-2.11)
    const existing = (await store.list()).find((document) => document['@extends'] === definition && (document['@deleted_at'] ?? null) === null)
    if (existing !== undefined) return (await this.read(existing._id)) as NeuronInstance
    const virtual = { _id: singletonId(definition), _rev: '', '@extends': definition } as StoredDocument
    const judge = new Judge(await Snapshot.gather(async (id) => (await store.get(id, false)) as Json | undefined, [virtual as unknown as Json]))
    const judged = judge.judge(virtual as never)
    // a required field reads null until the first write (DS-14.15)
    const values: Record<string, ReadValue> = Object.fromEntries(judged.values)
    const broken: Refusal[] = []
    for (const one of judged.broken) {
      if (one.code === 'required' && typeof one.at[0] === 'string') values[one.at[0]] = { value: null, from: 'default' }
      else broken.push(one)
    }
    return {
      id: virtual._id,
      rev: '',
      state: judged.state === 'unresolved' ? 'unresolved' : broken.length > 0 ? 'invalid' : 'valid',
      role: 'data',
      deleted: false,
      extends: definition,
      chain: judged.chain,
      values,
      broken,
      missing: judged.missing,
      stored: virtual,
    }
  }

  /** Parses an input into a definition's own form (§19): a draft, with no id or revision. Never writes (DS-19.2). */
  async parse(input: unknown, definition: string, options: CreateOptions = {}): Promise<Draft> {
    this.guard()
    return this.writer.parse(input, definition, options)
  }

  /**
   * Creates a neuron from the definition it extends directly (DS-8.6): a data neuron, or with
   * `{ as: 'definition' }` a custom definition. The core gives it its id and `@created_at` (DS-11.3,
   * DS-11.6, DS-20.2). Throws NeuronRefusedError with every refusal when a rule refuses it.
   */
  async create(definition: string, values: unknown, options: CreateOptions = {}): Promise<NeuronInstance> {
    this.guard()
    return this.writer.create(definition, values, options)
  }

  /** Updates the fields `values` sets, from the revision the write started from (DS-18.16, DS-18.18). */
  async update(id: string, rev: string, values: unknown): Promise<NeuronInstance> {
    this.guard()
    return this.writer.update(id, rev, values)
  }

  /** Deletes a neuron (DS-20.17). Undefined when it broke the format, which purges it (DS-20.23). */
  async delete(id: string, rev: string): Promise<NeuronInstance | undefined> {
    this.guard()
    return this.writer.delete(id, rev)
  }

  /** Restores a deleted neuron (DS-20.17, DS-20.20). */
  async restore(id: string, rev: string): Promise<NeuronInstance> {
    this.guard()
    return this.writer.restore(id, rev)
  }

  /** Purges a deleted neuron, for good, from every copy (DS-20.21). */
  async purge(id: string, rev: string): Promise<void> {
    this.guard()
    return this.writer.purge(id, rev)
  }

  /** Creates a definition from a data neuron, and with `adopt` makes the neuron extend it (DS-8.23). */
  async defineFrom(id: string, rev: string, options: { readonly name?: string; readonly adopt?: boolean } = {}): Promise<{ definition: NeuronInstance; neuron: NeuronInstance }> {
    this.guard()
    return this.writer.defineFrom(id, rev, options)
  }

  /** Calls the listener for every change from now on, local or synced in. Returns the stop function. */
  watch(listener: (change: DocumentChange) => void): () => void {
    return this[rawDocuments].watch(listener)
  }

  /** Stops every watcher; the core calls it when it closes. */
  stopWatching(): void {
    this[rawDocuments].stopWatching()
  }

  /** Writes the recommended template when a dataset is created; nothing else writes it (DS-1.12). */
  async writeTemplate(documents: readonly { readonly _id: string }[]): Promise<void> {
    return this.writer.writeTemplate(documents)
  }
}
