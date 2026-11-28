import type { DocumentStore } from '../dataset/DocumentStore.js'
import type { Lookups } from '../dataset/Lookups.js'
import type { NewDocument, StoredDocument } from '../dataset/Documents.js'
import { DocumentConflictError, NeuronRefusedError } from '../errors.js'
import { checkJson, checkStoredNeuron, type Json, type JsonObject, type StoredNeuron } from '../neurons/format.js'
import { generateId, idForm, listEntryId, logListId, singletonId } from '../neurons/ids.js'
import { refusal, type Refusal } from '../neurons/refusals.js'
import { canonicalJson } from '../util/canonicalJson.js'
import { readNeurons, type NeuronInstance } from './instance.js'
import { Judge } from './judge.js'
import { fits, Lists, type Place } from './lists.js'
import { uiWriteRefusals } from './uiCheck.js'
import { Reading } from './represent.js'
import { applyLayer, chainOf, type Field } from './resolve.js'
import { Snapshot } from './Snapshot.js'

/** Keys only the core sets (DS-20.3): an author's write may hold them only with the value stored. */
const CORE_SET = new Set(['@created_at', '@deleted_at', '@position', '@logs'])
/** Keys of a declaration that are not target conditions (DS-14.8). */
const DECLARATION_KEYS = new Set(['@extends', '@nullable', '@default', '@label', '@was'])

type Document = Record<string, Json> & { _id: string; _rev?: string }

const isObject = (value: unknown): value is JsonObject => value !== null && typeof value === 'object' && !Array.isArray(value)
const isDeleted = (document: { readonly [key: string]: unknown }): boolean => document['@deleted_at'] !== undefined && document['@deleted_at'] !== null
const refuse = (action: string, ...refusals: Refusal[]): never => {
  throw new NeuronRefusedError(action, refusals)
}

/** What a neuron is created as: a data neuron by default, or a custom definition (DS-8.2). */
export interface CreateOptions {
  readonly as?: 'data' | 'definition'
  /** Where it goes among the children of its `@parent`: the last place when not given (DS-20.14). */
  readonly place?: Place
}

/** Options of an update: the place a neuron goes among the children of its `@parent` (DS-20.14). */
export interface UpdateOptions {
  readonly place?: Place
}

/** The neuron a saving writes (DS-18.10): an existing one, from the revision it started from, or a new one. */
export interface SaveOwner {
  readonly id: string | null
  readonly rev: string | null
  readonly definition: string
  /** What the saving sets: its edits, where a relation MAY hold the key of a draft. */
  readonly values: JsonObject
}

/** A draft a saving creates (DS-18.8): its key, which relations hold until the neuron has an id, and where it is. */
export interface SaveDraft {
  readonly key: string
  readonly path: readonly string[]
  readonly definition: string
  readonly values: JsonObject
}

/** A draft: the content of a neuron, with no id or revision (DS-19.1). */
export type Draft = JsonObject

/**
 * Writes neurons, enforcing every rule on the core's own writes and refusing a write that breaks one,
 * leaving the copy unchanged (DS-3.8). Writes run one at a time on each core (decision 4 of
 * docs/implementation.md): everything is parsed and checked before anything is stored.
 */
export class Writer {
  private readonly store: () => DocumentStore
  private readonly lookups: () => Lookups
  private readonly clock: () => number
  private queue: Promise<void>

  constructor(store: () => DocumentStore, lookups: () => Lookups, clock: () => number = Date.now) {
    this.store = store
    this.lookups = lookups
    this.clock = clock
    this.queue = Promise.resolve()
  }

  /** Parses an input into a definition's own form (DS-19.1–19.4, DS-19.10): a draft, or every refusal. Never writes. */
  async parse(input: unknown, definition: string, options: CreateOptions = {}): Promise<Draft> {
    const judge = await this.judgeOver([{ '@extends': definition, ...(isObject(input) ? input : {}) }])
    const { parsed, shape } = this.parseValues(judge, definition, input, options.as === 'definition', undefined)
    if (options.as !== 'definition') {
      // every required field is set (DS-19.10, DS-14.15, DS-15.5)
      const missing: Refusal[] = []
      for (const field of shape.values()) {
        if (Object.hasOwn(parsed, field.name) || field.name.startsWith('@')) continue
        if (field.kind === 'relation' && field.declaration['@nullable'] !== true) missing.push(refusal('required', 'DS-15.5', [field.name], { field: field.name }))
        if (field.kind === 'inline') {
          const configured = judge.primitives.configure(field.declaration)
          if (configured.ok && configured.value.default === undefined) missing.push(refusal('required', 'DS-14.15', [field.name], { field: field.name }))
        }
      }
      if (missing.length > 0) refuse(`parse into ${definition}`, ...missing)
    }
    return parsed
  }

  /** Creates a neuron from the definition it extends directly (DS-8.6), with a new id and creation time. */
  async create(definition: string, values: unknown, options: CreateOptions = {}): Promise<NeuronInstance> {
    return this.serial(async () => {
      const action = `create a neuron of ${definition}`
      if (!isObject(values)) refuse(action, refusal('wrong_form', 'DS-19.4', [], { type: definition }))
      const given = values as JsonObject
      if (Object.hasOwn(given, '@extends')) refuse(action, refusal('not_allowed', 'DS-8.6', ['@extends'], { rule: 'DS-8.6' }))
      if (idForm(definition) !== 'core' && idForm(definition) !== 'def') refuse(action, refusal('not_valid', 'DS-8.5', ['@extends'], { id: definition }))
      const asDefinition = options.as === 'definition'
      const judge = await this.judgeOver([{ '@extends': definition, ...given }])
      const { parsed } = this.parseValues(judge, definition, given, asDefinition, undefined)

      const now = this.clock()
      let id: string
      let createdAt = new Date(now).toISOString()
      const chain = chainOf(judge.snapshot, definition)
      const entry = !asDefinition && chain.ok && chain.chain.includes('core:list-entry')
      if (entry && typeof parsed['@parent'] === 'string' && typeof parsed['@item'] === 'string') {
        // a list entry's id is derived, so a list has one entry for each neuron (DS-11.5, DS-22.4)
        id = listEntryId(parsed['@parent'], parsed['@item'])
        const existing = (await this.store().get(id, false)) as unknown as Document | undefined
        if (existing !== undefined && !isDeleted(existing)) refuse(action, refusal('not_allowed', 'DS-22.5', [], { rule: 'DS-22.5', reason: 'already_in' }))
        if (existing !== undefined) {
          // adding a neuron whose entry is deleted restores the entry, at the place asked for, in one write (DS-22.6)
          const { '@deleted_at': _deleted, ...kept } = existing
          const restored: Document = { ...kept, ...parsed, '@extends': definition }
          await this.place(action, restored, undefined, options.place)
          await this.verify(action, restored)
          await this.store().put(restored as NewDocument)
          return this.readOne(id)
        }
      } else if (!asDefinition && judge.snapshot.storedForm(definition)?.['@unique'] === true) {
        // a singleton neuron: its id is derived, so copies that create it apart meet as one neuron (DS-2.7, DS-11.4)
        id = singletonId(definition)
        const existing = await this.store().get(id, false)
        if (existing !== undefined) refuse(action, refusal('behind', 'DS-18.18', [], { current: existing._rev }))
        if ((await this.implementations(definition)).length > 0) refuse(action, refusal('not_allowed', 'DS-2.2', [], { rule: 'DS-2.2' }))
      } else {
        const generated = generateId(asDefinition ? 'def' : 'data', now)
        id = generated.id
        createdAt = generated.createdAt
      }
      const document: Document = { _id: id, '@extends': definition, '@created_at': createdAt, ...parsed }
      await this.place(action, document, undefined, options.place)
      await this.verify(action, document)
      try {
        await this.store().put(document as NewDocument)
      } catch (error) {
        if (error instanceof DocumentConflictError) refuse(action, refusal('behind', 'DS-18.18', [], { current: null }))
        throw error
      }
      return this.readOne(id)
    })
  }

  /**
   * Updates a neuron from the revision it started from (DS-18.18). Only the fields it sets change
   * (DS-18.16); the neuron must be valid after it (DS-3.12), and an unresolved one is never updated (DS-3.14).
   */
  async update(id: string, rev: string, values: unknown, options: UpdateOptions = {}): Promise<NeuronInstance> {
    return this.serial(async () => {
      const action = `update ${id}`
      if (!isObject(values)) refuse(action, refusal('wrong_form', 'DS-19.4', [], { type: 'object' }))
      const given = values as JsonObject
      const stored = await this.current(action, id, rev)
      if (isDeleted(stored)) refuse(action, refusal('not_allowed', 'DS-20.19', [], { rule: 'DS-20.19' }))
      await this.notUnresolved(action, stored)

      const asDefinition = idForm(id) === 'def'
      const extended = Object.hasOwn(given, '@extends') ? given['@extends'] : (stored['@extends'] ?? 'core:neuron')
      if (typeof extended !== 'string') refuse(action, refusal('wrong_form', 'DS-8.5', ['@extends'], { type: 'core:def-id' }))
      const { '@extends': _extends, ...rest } = given
      const candidateOwn = { ...stored, ...rest, '@extends': extended as string } as Document
      const judge = await this.judgeOver([candidateOwn], new Map([[id, candidateOwn]]))
      const { parsed, shape } = this.parseValues(judge, extended as string, rest, asDefinition, stored)

      const merged: Document = { ...stored, ...parsed, '@extends': extended as string }
      // a neuron created before @created_at was generated gets it on its next write (DS-14.14)
      if (!Object.hasOwn(merged, '@created_at')) merged['@created_at'] = new Date(this.clock()).toISOString()
      if (!asDefinition) this.reparseOwnFields(action, judge, stored, merged, shape, rest)
      if (asDefinition) await this.checkDefinitionChange(action, stored, merged)
      // a list entry keeps the list and the neuron its id was derived from (DS-22.4)
      const entryChain = chainOf(judge.snapshot, extended as string)
      if (entryChain.ok && entryChain.chain.includes('core:list-entry') && (stored['@parent'] !== merged['@parent'] || stored['@item'] !== merged['@item'])) {
        refuse(action, refusal('not_allowed', 'DS-22.4', [], { rule: 'DS-22.4' }))
      }
      await this.place(action, merged, stored, options.place)
      await this.verify(action, merged)
      await this.store().put({ ...merged, _rev: rev } as NewDocument)
      return this.readOne(id)
    })
  }

  /**
   * One saving (DS-18.10): the drafts an instance holds, each a new neuron, the deepest first, and the neuron that
   * owns them, which a new saving creates and another updates from the revision it started from (DS-18.18). Draft
   * keys in relations become the new ids. Every neuron is parsed and checked before anything is written, a relation
   * to a neuron of the same saving counting as existing, and all of it is written in one request: the created ones
   * before the owner (DS-18.12). Refused, it reports every refusal, at the path of the neuron in the instance.
   */
  async save(owner: SaveOwner, drafts: readonly SaveDraft[]): Promise<NeuronInstance> {
    return this.serial(async () => {
      const action = owner.id === null ? `save a new neuron of ${owner.definition}` : `save ${owner.id}`
      const stored = owner.id === null ? undefined : await this.current(action, owner.id, owner.rev ?? '')
      if (stored !== undefined && isDeleted(stored)) refuse(action, refusal('not_allowed', 'DS-20.19', [], { rule: 'DS-20.19' }))
      if (stored !== undefined) await this.notUnresolved(action, stored)
      // new ids, the deepest first, so that their creation times follow (DS-11.3)
      const ids = new Map<string, { id: string; createdAt: string }>()
      for (const draft of drafts) ids.set(draft.key, generateId('data', this.clock()))
      const swap = (values: JsonObject): JsonObject => Object.fromEntries(Object.entries(values).map(([key, value]) => [key, typeof value === 'string' && ids.has(value) ? (ids.get(value) as { id: string }).id : value]))
      const refusals: Refusal[] = []
      const collect = (path: readonly string[], run: () => void): void => {
        try {
          run()
        } catch (error) {
          if (!(error instanceof NeuronRefusedError)) throw error
          refusals.push(...error.refusals.map((one) => ({ ...one, at: [...path, ...one.at] })))
        }
      }
      const documents: Document[] = []
      for (const draft of drafts) {
        const values = swap(draft.values)
        const judge = await this.judgeOver([{ '@extends': draft.definition, ...values }])
        const made = ids.get(draft.key) as { id: string; createdAt: string }
        collect(draft.path, () => {
          const { parsed } = this.parseValues(judge, draft.definition, values, false, undefined)
          documents.push({ _id: made.id, '@extends': draft.definition, '@created_at': made.createdAt, ...parsed })
        })
      }
      let ownerDocument: Document | undefined
      const values = swap(owner.values)
      if (stored === undefined) {
        const made = generateId('data', this.clock())
        const judge = await this.judgeOver([{ '@extends': owner.definition, ...values }])
        collect([], () => {
          const { parsed } = this.parseValues(judge, owner.definition, values, false, undefined)
          ownerDocument = { _id: made.id, '@extends': owner.definition, '@created_at': made.createdAt, ...parsed }
        })
      } else {
        const extended = (stored['@extends'] as string | undefined) ?? 'core:neuron'
        const candidate = { ...stored, ...values, '@extends': extended } as Document
        const judge = await this.judgeOver([candidate], new Map([[stored._id, candidate]]))
        collect([], () => {
          const { parsed, shape } = this.parseValues(judge, extended, values, false, stored)
          const merged: Document = { ...stored, ...parsed, '@extends': extended }
          if (!Object.hasOwn(merged, '@created_at')) merged['@created_at'] = new Date(this.clock()).toISOString()
          this.reparseOwnFields(`save ${stored._id}`, judge, stored, merged, shape, values)
          ownerDocument = merged
        })
      }
      if (refusals.length > 0 || ownerDocument === undefined) refuse(action, ...refusals)
      const overlay = new Map<string, Document>([...documents, ownerDocument as Document].map((document) => [document._id, document]))
      for (const [index, document] of [...documents, ownerDocument as Document].entries()) {
        const path = index < documents.length ? (drafts[index] as SaveDraft).path : []
        try {
          await this.place(action, document, document === ownerDocument ? stored : undefined, undefined)
          await this.verify(action, document, overlay)
        } catch (error) {
          if (!(error instanceof NeuronRefusedError)) throw error
          refusals.push(...error.refusals.map((one) => ({ ...one, at: [...path, ...one.at] })))
        }
      }
      if (refusals.length > 0) refuse(action, ...refusals)
      const owned = ownerDocument as Document
      try {
        await this.store().bulk([...documents, stored === undefined ? owned : { ...owned, _rev: owner.rev }] as NewDocument[])
      } catch (error) {
        if (error instanceof DocumentConflictError) refuse(action, refusal('behind', 'DS-18.18', [], { current: null }))
        throw error
      }
      return this.readOne(owned._id)
    })
  }

  /**
   * Moves a neuron to another place among the children of its parent (DS-20.14). The core sets its
   * position; moving writes that neuron only.
   */
  async move(id: string, rev: string, place: Place): Promise<NeuronInstance> {
    return this.serial(async () => {
      const action = `move ${id}`
      const stored = await this.current(action, id, rev)
      if (isDeleted(stored)) refuse(action, refusal('not_allowed', 'DS-20.19', [], { rule: 'DS-20.19' }))
      if (typeof stored['@parent'] !== 'string') refuse(action, refusal('not_allowed', 'DS-20.14', ['@parent'], { rule: 'DS-20.14', reason: 'no_parent' }))
      await this.notUnresolved(action, stored)
      const moved: Document = { ...stored }
      await this.place(action, moved, undefined, place)
      await this.verify(action, moved)
      await this.store().put(moved as NewDocument)
      return this.readOne(id)
    })
  }

  /** Deletes a neuron: sets `@deleted_at`, and changes nothing else (DS-20.17). */
  async delete(id: string, rev: string): Promise<NeuronInstance | undefined> {
    return this.serial(async () => {
      const action = `delete ${id}`
      const stored = await this.current(action, id, rev)
      if (isDeleted(stored)) refuse(action, refusal('not_allowed', 'DS-20.19', [], { rule: 'DS-20.19' }))
      // a neuron that breaks the format is purged by its deletion (DS-20.23)
      if (checkStoredNeuron(stored).length > 0) {
        await this.store().remove(id, rev)
        return undefined
      }
      await this.notUnresolved(action, stored)
      const extended = typeof stored['@extends'] === 'string' ? stored['@extends'] : 'core:neuron'
      const judge = await this.judgeOver([stored])
      if (idForm(id) === 'data' && judge.snapshot.storedForm(extended)?.['@unique'] === true) {
        refuse(action, refusal('not_allowed', 'DS-2.4', [], { rule: 'DS-2.4' }))
      }
      if (idForm(id) === 'def' && (await this.implementations(id)).length > 0) refuse(action, refusal('not_allowed', 'DS-8.19', [], { rule: 'DS-8.19' }))
      const deletedAt = new Date(this.clock()).toISOString()
      const writes: Document[] = [{ ...stored, '@deleted_at': deletedAt }]
      if (idForm(id) === 'data') {
        // the list entries that name it go with it, with the same time, besides unresolved ones (DS-22.8, DS-3.14)
        for (const entry of await this.entriesNaming(id, false)) {
          const judged = (await this.judgeOver([entry])).judge(entry as StoredNeuron)
          if (judged.state !== 'unresolved') writes.push({ ...entry, '@deleted_at': deletedAt })
        }
      }
      // all of them or none (DS-22.12)
      await this.store().bulk(writes as NewDocument[])
      return this.readOne(id)
    })
  }

  /** Restores a deleted neuron: clears `@deleted_at`. It may be invalid, never unresolved (DS-20.17, DS-20.20). */
  async restore(id: string, rev: string): Promise<NeuronInstance> {
    return this.serial(async () => {
      const action = `restore ${id}`
      const stored = await this.current(action, id, rev)
      if (!isDeleted(stored)) refuse(action, refusal('not_allowed', 'DS-20.17', [], { rule: 'DS-20.17', reason: 'not_deleted' }))
      const { '@deleted_at': _deleted, ...restored } = stored
      const judge = await this.judgeOver([restored], new Map([[id, restored as Document]]))
      const judged = judge.judge(restored as StoredNeuron)
      if (judged.state === 'unresolved') refuse(action, ...this.missingRefusals(judged.missing, 'DS-20.20'))
      const extended = typeof restored['@extends'] === 'string' ? restored['@extends'] : 'core:neuron'
      if (idForm(id) === 'data' && judge.snapshot.storedForm(extended)?.['@unique'] === true && (await this.implementations(extended)).length > 0) {
        refuse(action, refusal('not_allowed', 'DS-2.2', [], { rule: 'DS-2.2' }))
      }
      if (judged.broken.some((one) => one.rule === 'DS-2.3')) refuse(action, refusal('not_allowed', 'DS-2.3', [], { rule: 'DS-2.3' }))
      if (judged.chain.includes('core:list-entry') && typeof restored['@item'] === 'string') {
        // an entry whose item is missing or deleted is not restored (DS-22.9)
        const item = await this.store().get(restored['@item'], false)
        if (item === undefined || isDeleted(item)) refuse(action, refusal('missing_target', 'DS-22.9', ['@item'], { id: restored['@item'] }))
      }
      const writes: Document[] = [{ ...restored, _rev: rev } as Document]
      if (idForm(id) === 'data') {
        // the entries deleted with it come back with it (DS-22.9)
        for (const entry of await this.entriesNaming(id, true)) {
          if (entry['@deleted_at'] !== stored['@deleted_at']) continue
          const { '@deleted_at': _entryDeleted, ...back } = entry
          const read = (await this.judgeOver([back])).judge(back as StoredNeuron)
          if (read.state !== 'unresolved') writes.push(back as Document)
        }
      }
      await this.store().bulk(writes as NewDocument[])
      return this.readOne(id)
    })
  }

  /** Purges a deleted neuron: its content is gone from every copy for good (DS-20.21). */
  async purge(id: string, rev: string): Promise<void> {
    return this.serial(async () => {
      const action = `purge ${id}`
      const stored = await this.current(action, id, rev)
      if (!isDeleted(stored)) refuse(action, refusal('not_allowed', 'DS-20.21', [], { rule: 'DS-20.21' }))
      // with it go the entries that name it as their item or their list, deleted or not, and its log list
      // with its log entries (DS-22.11), all of them or none (DS-22.12)
      const gone = new Map<string, string>([[id, rev]])
      for (const entry of await this.entriesNaming(id, undefined)) gone.set(entry._id, entry._rev as string)
      for (const holder of await this.lookups().holders(id, '@parent')) {
        const child = await this.store().get(holder.holder, false)
        if (child === undefined) continue
        const chain = chainOf((await this.judgeOver([child as unknown as Json])).snapshot, typeof child['@extends'] === 'string' ? child['@extends'] : 'core:neuron')
        if (chain.ok && chain.chain.includes('core:list-entry')) gone.set(child._id, child._rev)
      }
      const logs = await this.store().get(logListId(id), false)
      if (logs !== undefined) {
        gone.set(logs._id, logs._rev)
        for (const holder of await this.lookups().holders(logs._id, '@parent')) {
          const log = await this.store().get(holder.holder, false)
          if (log !== undefined) gone.set(log._id, log._rev)
        }
      }
      await this.store().bulk([...gone].map(([_id, _rev]) => ({ _id, _rev, _deleted: true }) as unknown as NewDocument))
    })
  }

  /**
   * Creates a definition from a data neuron (DS-8.23): it extends what the neuron extends, and declares
   * the neuron's own fields, representations, functions and indexed paths. With `adopt`, the neuron then
   * extends it, its own declarations moved out in the same write.
   */
  async defineFrom(id: string, rev: string, options: { readonly name?: string; readonly adopt?: boolean } = {}): Promise<{ definition: NeuronInstance; neuron: NeuronInstance }> {
    return this.serial(async () => {
      const action = `define from ${id}`
      const stored = await this.current(action, id, rev)
      if (idForm(id) !== 'data') refuse(action, refusal('not_allowed', 'DS-8.23', [], { rule: 'DS-8.23' }))
      await this.notUnresolved(action, stored)
      const now = this.clock()
      const generated = generateId('def', now)
      const definition: Document = { _id: generated.id, '@extends': (stored['@extends'] as string | undefined) ?? 'core:neuron', '@created_at': generated.createdAt }
      if (options.name !== undefined) definition['@name'] = options.name
      const moved = ['@fields', '@to', '@functions', '@indexed_by'] as const
      for (const key of moved) if (stored[key] !== undefined && stored[key] !== null) definition[key] = stored[key]
      const writes: Document[] = [definition]
      let adopted: Document = stored
      if (options.adopt === true) {
        adopted = { ...stored, '@extends': generated.id }
        for (const key of moved) delete adopted[key]
        writes.push({ ...adopted, _rev: rev })
      }
      const overlay = new Map<string, Document>(writes.map((document) => [document._id, document]))
      for (const document of writes) await this.verify(action, document, overlay)
      await this.store().bulk(writes as NewDocument[])
      return { definition: await this.readOne(generated.id), neuron: await this.readOne(id) }
    })
  }

  /** Writes the recommended template's neurons as they are; only dataset creation does (DS-1.12, DS-1.13). */
  async writeTemplate(documents: readonly { readonly _id: string }[]): Promise<void> {
    await this.store().bulk(documents as NewDocument[])
  }

  private async serial<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task)
    this.queue = run.then(
      () => undefined,
      () => undefined,
    )
    return run
  }

  private async judgeOver(documents: readonly Json[], overlay: ReadonlyMap<string, Document> = new Map()): Promise<Judge> {
    const snapshot = await Snapshot.gather(async (id) => (overlay.get(id) ?? (await this.store().get(id, false))) as Json | undefined, documents as Json[])
    return new Judge(snapshot)
  }

  private async readOne(id: string): Promise<NeuronInstance> {
    const store = this.store()
    const document = (await store.get(id, false)) as StoredDocument
    const [instance] = await readNeurons(async (wanted) => store.get(wanted, false), [document])
    return instance as NeuronInstance
  }

  /** The stored neuron at the revision a write started from (DS-18.18). */
  private async current(action: string, id: string, rev: string): Promise<Document> {
    if (idForm(id) === 'core') refuse(action, refusal('not_allowed', 'DS-10.1', [], { rule: 'DS-10.1' }))
    const stored = await this.store().get(id, false)
    if (stored === undefined) return refuse(action, refusal('nothing_there', 'DS-18.18', [], { id }))
    if (stored._rev !== rev) refuse(action, refusal('behind', 'DS-18.18', [], { current: stored._rev }))
    return stored as unknown as Document
  }

  private async notUnresolved(action: string, stored: Document): Promise<void> {
    const judged = (await this.judgeOver([stored])).judge(stored as StoredNeuron)
    if (judged.state === 'unresolved') refuse(action, ...this.missingRefusals(judged.missing, 'DS-3.14'))
  }

  private missingRefusals(missing: readonly { id: string }[], rule: string): Refusal[] {
    return missing.map((one) => refusal('missing_definition', rule, [], { id: one.id }))
  }

  /**
   * The list entries of the copy that name a neuron as their `@item` (DS-22.8, DS-22.9, DS-22.11):
   * deleted ones, ones that are not, or with `undefined` both.
   */
  private async entriesNaming(id: string, deleted: boolean | undefined): Promise<Document[]> {
    const found: Document[] = []
    for (const holder of await this.lookups().holders(id, '@item')) {
      if (deleted !== undefined && holder.deleted !== deleted) continue
      const entry = (await this.store().get(holder.holder, false)) as unknown as Document | undefined
      if (entry === undefined || entry['@item'] !== id) continue
      const chain = chainOf((await this.judgeOver([entry])).snapshot, typeof entry['@extends'] === 'string' ? entry['@extends'] : 'core:neuron')
      if (chain.ok && chain.chain.includes('core:list-entry')) found.push(entry)
    }
    return found
  }

  private async reading(overlay: ReadonlyMap<string, Document> = new Map()): Promise<Reading> {
    const store = this.store()
    // the neurons being written are read as they will be, with the definitions they name gathered
    return Reading.start(async (id) => (overlay.get(id) as StoredDocument | undefined) ?? store.get(id, false), [...overlay.values()] as unknown as StoredDocument[], this.lookups())
  }

  /**
   * Sets the position of a neuron a write leaves (DS-20.14): at the place asked for, or the last one
   * when it gets another parent; `null` when it has no parent. It refuses a parent that leads back to
   * the neuron (DS-20.13), and an addition to a list that DS-22.5 refuses.
   */
  private async place(action: string, document: Document, before: Document | undefined, place: Place | undefined): Promise<void> {
    const parent = document['@parent']
    if (typeof parent !== 'string') {
      if (place !== undefined) refuse(action, refusal('not_allowed', 'DS-20.14', ['@parent'], { rule: 'DS-20.14', reason: 'no_parent' }))
      if (document['@position'] !== undefined && document['@position'] !== null) document['@position'] = null
      return
    }
    const moved = before === undefined || before['@parent'] !== parent
    if (!moved && place === undefined) return
    const reading = await this.reading(new Map([[document._id, document]]))
    const lists = reading.lists as Lists
    if (moved) {
      await this.noParentLoop(action, document._id, parent)
      await this.addable(action, reading, document, parent)
    }
    const position = await lists.positionFor(parent, place ?? 'last', document._id)
    if (position === undefined) refuse(action, refusal('too_long', 'DS-20.16', ['@position'], { limit: 256 }))
    if (typeof position === 'object') refuse(action, refusal('not_valid', 'DS-20.14', [], { reason: 'not_a_child', id: position.notAChild }))
    document['@position'] = position as string
  }

  /** DS-20.13: following `@parent` from the new parent never leads back to the neuron. */
  private async noParentLoop(action: string, id: string, parent: string): Promise<void> {
    const passed = new Set<string>()
    let current: string | undefined = parent
    while (current !== undefined && !passed.has(current)) {
      if (current === id) refuse(action, refusal('not_allowed', 'DS-20.13', ['@parent'], { rule: 'DS-20.13' }))
      passed.add(current)
      const next: Json | undefined = (await this.store().get(current, false))?.['@parent'] as Json | undefined
      current = typeof next === 'string' ? next : undefined
    }
  }

  /**
   * DS-22.5: what a write adds to a list, as a child or through an entry, fits it. An entry's parent is a
   * valid list; the neuron implements the list's `@items_extend`, is not in it already, and the list has
   * room. A parent that is not a list takes any child (DS-20.12).
   */
  private async addable(action: string, reading: Reading, document: Document, parent: string): Promise<void> {
    const list = await reading.neuron(parent)
    const child = reading.thingOf(document as unknown as StoredDocument)
    const entry = child.judged.chain.includes('core:list-entry')
    if (list === undefined || !Lists.isList(list)) {
      if (entry) refuse(action, refusal('not_allowed', 'DS-22.5', ['@parent'], { rule: 'DS-22.5', reason: 'not_a_list' }))
      return
    }
    if (list.judged.state !== 'valid') refuse(action, refusal('not_allowed', 'DS-22.5', ['@parent'], { rule: 'DS-22.5', reason: 'list_not_valid' }))
    const itemId = entry ? document['@item'] : document._id
    if (typeof itemId !== 'string') return
    const item = itemId === document._id ? child : await reading.neuron(itemId)
    if (item === undefined) return
    const lists = reading.lists as Lists
    if (idForm(item.id) !== 'data' || !fits(item, Lists.itemsExtend(list))) {
      refuse(action, refusal('not_allowed', 'DS-22.5', entry ? ['@item'] : ['@parent'], { rule: 'DS-22.5', reason: 'does_not_fit', items_extend: Lists.itemsExtend(list) }))
    }
    const already = entry ? (await reading.stored(itemId))?.['@parent'] === parent : (await reading.neuron(listEntryId(parent, itemId))) !== undefined
    if (already) refuse(action, refusal('not_allowed', 'DS-22.5', [], { rule: 'DS-22.5', reason: 'already_in' }))
    const max = list.judged.values.get('@max_items')?.value
    if (typeof max === 'number' && (await lists.count(list, max)) >= max) refuse(action, refusal('too_long', 'DS-22.5', [], { limit: max }))
  }

  /** The neurons of the copy, not deleted, that extend a definition directly. */
  private async implementations(definition: string): Promise<StoredDocument[]> {
    return (await this.store().list()).filter((document) => document['@extends'] === definition && !isDeleted(document))
  }

  /**
   * Parses the values of a write (DS-14.10, DS-19.4): each into its field, an inline one through its
   * primitive and a relation as an id (DS-19.19). Refuses every key that is not a field, every value a
   * field refuses, and what only the core sets (DS-20.3).
   */
  private parseValues(judge: Judge, definition: string, input: unknown, asDefinition: boolean, stored: Document | undefined): { parsed: Record<string, Json>; shape: ReadonlyMap<string, Field> } {
    const action = stored === undefined ? `write a neuron of ${definition}` : `update ${stored._id}`
    if (!isObject(input)) return refuse(action, refusal('no_conversion', 'DS-19.5', [], { form: Array.isArray(input) ? 'array' : typeof input }))
    const broken = checkJson(input)
    if (broken.length > 0) refuse(action, ...broken)
    const chain = chainOf(judge.snapshot, definition)
    if (!chain.ok) refuse(action, ...chain.broken, ...this.missingRefusals(chain.missing, 'DS-19.21'))
    const shape = asDefinition ? this.definitionShape(judge, definition) : this.dataShape(action, judge, definition, input)
    const ui = chain.ok && chain.chain.includes('core:ui')
    const baseKeys = new Set([...(judge.resolve('core:neuron')?.fields.keys() ?? []), ...(judge.resolve('core:def')?.fields.keys() ?? [])])

    const refusals: Refusal[] = []
    const parsed: Record<string, Json> = {}
    for (const [key, value] of Object.entries(input)) {
      if (key.startsWith('_')) {
        refusals.push(refusal('not_allowed', key === '_id' ? 'DS-11.6' : 'DS-5.7', [key], { rule: key === '_id' ? 'DS-11.6' : 'DS-5.7' }))
        continue
      }
      if (CORE_SET.has(key)) {
        if (stored === undefined || canonicalJson(stored[key] ?? null) !== canonicalJson(value as Json)) refusals.push(refusal('not_allowed', 'DS-20.3', [key], { rule: 'DS-20.3' }))
        continue
      }
      if (asDefinition && key === '@default') {
        parsed[key] = value as Json
        continue
      }
      // a custom UI keeps its attributes and children as written: templates, paths and conversions, evaluated
      // where they are shown (DS-23.3, DS-23.9); what DS-23.11 refuses is checked with the whole neuron
      if (asDefinition && ui && (key === '@children' || key === '@fixed_children' || (key.startsWith('@') && !baseKeys.has(key) && shape.has(key)))) {
        parsed[key] = value as Json
        continue
      }
      const field = shape.get(key)
      if (field === undefined) {
        refusals.push(refusal('unknown_key', 'DS-19.4', [key], { key }))
        continue
      }
      const one = this.parseField(judge, field, value as Json)
      if (one.ok) parsed[key] = one.value
      else refusals.push(...one.refusals.map((each) => ({ ...each, at: [key, ...each.at] })))
    }
    if (refusals.length > 0) refuse(action, ...refusals)
    return { parsed, shape }
  }

  private parseField(judge: Judge, field: Field, value: Json): { ok: true; value: Json } | { ok: false; refusals: readonly Refusal[] } {
    const nullable = field.declaration['@nullable'] === true
    switch (field.kind) {
      case 'inline':
        return judge.primitives.parse(value, field.declaration)
      case 'relation':
        // DS-19.19: a data: id is itself, null where nullable; a draft is created only by saving (DS-19.20)
        if (value === null) return nullable ? { ok: true, value: null } : { ok: false, refusals: [refusal('required', 'DS-15.5', [], { field: field.name })] }
        if (typeof value === 'string' && idForm(value) === 'data') return { ok: true, value }
        if (isObject(value)) return { ok: false, refusals: [refusal('not_allowed', 'DS-19.20', [], { rule: 'DS-19.20' })] }
        return { ok: false, refusals: [refusal('wrong_form', 'DS-12.7', [], { type: 'core:data-neuron-id' })] }
      case 'unknown':
        return { ok: false, refusals: [refusal('missing_definition', 'DS-19.21', [], { id: field.type })] }
      default:
        return { ok: false, refusals: [refusal('integrity', 'DS-14.2', [], { definition: field.declaredBy, key: field.name })] }
    }
  }

  /** The shape of a data neuron: its chain's fields and its own declarations (DS-8.10). */
  private dataShape(action: string, judge: Judge, definition: string, input: JsonObject): ReadonlyMap<string, Field> {
    const base = judge.resolve(definition)
    if (base === undefined) return refuse(action, refusal('missing_definition', 'DS-19.21', [], { id: definition }))
    const layered = applyLayer(judge.snapshot, base, { _id: 'data:', '@fields': input['@fields'] ?? null } as unknown as StoredNeuron, true)
    if (layered.broken.length > 0) refuse(action, ...layered.broken)
    return layered.resolved.fields
  }

  /** What a definition may hold: the keys of core:neuron and core:def, and a custom primitive's parameters (DS-8.7, DS-14.6). */
  private definitionShape(judge: Judge, definition: string): ReadonlyMap<string, Field> {
    const fields = new Map<string, Field>([...(judge.resolve('core:neuron')?.fields ?? []), ...(judge.resolve('core:def')?.fields ?? [])])
    const chain = chainOf(judge.snapshot, definition)
    if (chain.ok && (chain.chain.includes('core:primitive') || chain.chain.includes('core:ui') || chain.chain.includes('core:area-threshold'))) {
      for (const [name, field] of judge.resolve(definition)?.fields ?? []) if (name.startsWith('@') && !fields.has(name)) fields.set(name, field)
    }
    return fields
  }

  /** DS-14.23: a value whose field the same write gives a new type in the neuron's own @fields is parsed into it. */
  private reparseOwnFields(action: string, judge: Judge, stored: Document, merged: Document, shape: ReadonlyMap<string, Field>, given: JsonObject): void {
    const before = isObject(stored['@fields']) ? stored['@fields'] : {}
    const after = isObject(merged['@fields']) ? merged['@fields'] : {}
    for (const [name, declaration] of Object.entries(after)) {
      if (Object.hasOwn(given, name) || !Object.hasOwn(merged, name)) continue
      if (canonicalJson(before[name] ?? null) === canonicalJson(declaration)) continue
      const field = shape.get(name)
      if (field === undefined) continue
      const one = this.parseField(judge, field, merged[name] as Json)
      if (!one.ok) refuse(action, ...one.refusals.map((each) => ({ ...each, at: [name, ...each.at] })))
      else merged[name] = one.value
    }
  }

  /** DS-8.21: inline stays inline, and a custom primitive keeps its JSON form; DS-2.10: becoming a singleton. */
  private async checkDefinitionChange(action: string, stored: Document, merged: Document): Promise<void> {
    const judge = await this.judgeOver([stored, merged])
    const kind = (document: Document): { inline: boolean; form: string | undefined } => {
      const chain = chainOf(judge.snapshot, typeof document['@extends'] === 'string' ? document['@extends'] : 'core:neuron')
      if (!chain.ok) return { inline: false, form: undefined }
      return { inline: chain.chain.includes('core:inline'), form: chain.chain.find((id) => judge.snapshot.code(id)?.form !== undefined) }
    }
    const before = kind(stored)
    const after = kind(merged)
    if (before.inline !== after.inline || before.form !== after.form) refuse(action, refusal('not_allowed', 'DS-8.21', ['@extends'], { rule: 'DS-8.21' }))
    if (merged['@unique'] === true && stored['@unique'] !== true) {
      const id = stored._id
      const direct = await this.implementations(id)
      const derived = await this.store().get(singletonId(id), false)
      const extendedBy = direct.filter((document) => idForm(document._id) === 'def')
      if (direct.length > 1 || extendedBy.length > 0 || (derived !== undefined && !direct.some((document) => document._id === derived._id))) {
        refuse(action, refusal('not_allowed', 'DS-2.10', ['@unique'], { rule: 'DS-2.10' }))
      }
    }
  }

  /**
   * The neuron a write leaves must be valid (DS-3.8, DS-8.15), judged with the write in place, and every
   * relation it sets must reach a neuron in the copy that fits its declaration (DS-12.8).
   */
  private async verify(action: string, document: Document, overlay: ReadonlyMap<string, Document> = new Map()): Promise<void> {
    const withSelf = new Map(overlay)
    withSelf.set(document._id, document)
    const judge = await this.judgeOver([document], withSelf)
    const judged = judge.judge(document as StoredNeuron)
    if (judged.state === 'unresolved') refuse(action, ...this.missingRefusals(judged.missing, 'DS-3.8'))
    if (judged.state === 'invalid') refuse(action, ...judged.broken)
    // what an element would leave out is refused on a local write (DS-23.11)
    const ui = uiWriteRefusals(document as StoredNeuron, judge.snapshot, judge.primitives)
    if (ui.length > 0) refuse(action, ...ui)

    const shape = idForm(document._id) === 'data' ? this.dataShape(action, judge, judged.extends, document) : this.definitionShape(judge, judged.extends)
    const targets: [Field, string][] = []
    for (const field of shape.values()) {
      const value = document[field.name]
      if (field.kind === 'relation' && typeof value === 'string' && idForm(value) === 'data') targets.push([field, value])
    }
    if (targets.length === 0) return
    const found = new Map<string, Document>()
    for (const [, id] of targets) {
      const target = withSelf.get(id) ?? ((await this.store().get(id, false)) as unknown as Document | undefined)
      if (target !== undefined && !isDeleted(target)) found.set(id, target)
    }
    const targetJudge = await this.judgeOver([...found.values()], withSelf)
    const refusals: Refusal[] = []
    for (const [field, id] of targets) {
      const target = found.get(id)
      if (target === undefined) {
        refusals.push(refusal('missing_target', 'DS-12.8', [field.name], { id }))
        continue
      }
      const read = targetJudge.judge(target as StoredNeuron)
      const fits = field.type === 'core:neuron' || read.chain.includes(field.type)
      const conditions = Object.entries(field.declaration).filter(([key]) => !DECLARATION_KEYS.has(key))
      const meets = conditions.every(([key, value]) => canonicalJson(read.values.get(key)?.value ?? null) === canonicalJson(value as Json))
      if (read.state === 'unresolved' || !fits || !meets) refusals.push(refusal('missing_target', 'DS-12.8', [field.name], { id, reason: !fits ? 'does_not_implement' : 'conditions' }))
    }
    if (refusals.length > 0) refuse(action, ...refusals)
  }
}
