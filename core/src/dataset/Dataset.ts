import type { Json } from '../neurons/format.js'
import { singletonId } from '../neurons/ids.js'
import { refusal, type Refusal } from '../neurons/refusals.js'
import { instanceOf, readNeurons, type NeuronInstance } from '../model/instance.js'
import type { ReadValue } from '../model/judge.js'
import { Reading, type Evaluated } from '../model/represent.js'
import { Writer, type CreateOptions, type Draft } from '../model/write.js'
import type { DocumentStore } from './DocumentStore.js'
import { Documents, type DocumentChange, type StoredDocument } from './Documents.js'

/** What a path or a representation gives: a neuron, with its text; a value, with its type; or nothing. */
export type Evaluation =
  | {
      readonly ok: true
      readonly value: { readonly kind: 'neuron'; readonly id: string; readonly text: string | null } | { readonly kind: 'value'; readonly value: Json; readonly type: string } | null
    }
  | { readonly ok: false; readonly refusals: readonly Refusal[] }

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
    const reading = await Reading.start(async (id) => store.get(id, false), [virtual])
    const instance = await instanceOf(reading, reading.thingOf(virtual))
    // a required field reads null until the first write (DS-14.15)
    const values: Record<string, ReadValue> = { ...instance.values }
    const broken: Refusal[] = []
    for (const one of instance.broken) {
      if (one.code === 'required' && typeof one.at[0] === 'string') values[one.at[0]] = { value: null, from: 'default' }
      else broken.push(one)
    }
    return { ...instance, state: instance.state === 'unresolved' ? 'unresolved' : broken.length > 0 ? 'invalid' : 'valid', values, broken }
  }

  /**
   * Converts a neuron to a definition (DS-16.13): its representation under that key of `@to`, such as
   * `core:string`, its text (DS-16.10). Never stored or written (DS-16.1).
   */
  async represent(id: string, key: string = 'core:string'): Promise<Evaluation> {
    this.guard()
    const reading = await this.reading()
    const thing = await reading.neuron(id)
    if (thing === undefined) return { ok: false, refusals: [refusal('nothing_there', 'DS-16.13', [], { id })] }
    return this.reported(reading, await reading.represent(thing, key))
  }

  /** Evaluates a member path from a neuron (DS-16.16, DS-16.17), with a budget of 1,000 steps (DS-16.9). */
  async evaluate(id: string, path: string): Promise<Evaluation> {
    this.guard()
    const reading = await this.reading()
    const thing = await reading.neuron(id)
    if (thing === undefined) return { ok: false, refusals: [refusal('nothing_there', 'DS-16.17', [], { id })] }
    return this.reported(reading, await reading.path(thing, path))
  }

  /**
   * Every neuron of the copy, not deleted, that holds an id in a relation, or in a field whose type is
   * missing, with the names of those fields (DS-15.8). It works whether or not that neuron is in the copy.
   */
  async referrers(id: string): Promise<{ readonly id: string; readonly fields: readonly string[] }[]> {
    this.guard()
    const store = this.store()
    const documents = await store.list()
    const reading = await Reading.start(async (wanted) => store.get(wanted, false), documents)
    const found: { id: string; fields: string[] }[] = []
    for (const document of documents) {
      if ((document['@deleted_at'] ?? null) !== null) continue
      const judged = reading.thingOf(document).judged
      const fields = [...judged.fields.values()]
        .filter((field) => (field.kind === 'relation' || field.kind === 'unknown') && judged.values.get(field.name)?.value === id)
        .map((field) => field.name)
      if (fields.length > 0) found.push({ id: document._id, fields })
    }
    return found
  }

  private async reading(): Promise<Reading> {
    const store = this.store()
    return Reading.start(async (id) => store.get(id, false))
  }

  private async reported(reading: Reading, evaluated: Evaluated): Promise<Evaluation> {
    if (!evaluated.ok) return evaluated
    const thing = evaluated.value
    if (thing === null) return { ok: true, value: null }
    if (thing.kind === 'value') return { ok: true, value: { kind: 'value', value: thing.value, type: thing.type } }
    const text = await reading.text(thing)
    return { ok: true, value: { kind: 'neuron', id: thing.id, text: text.ok ? text.value : null } }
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
