import type { DocumentStore } from '../dataset/DocumentStore.js'
import type { Lookups } from '../dataset/Lookups.js'
import type { NewDocument, StoredDocument } from '../dataset/Documents.js'
import { DocumentConflictError, NeuronRefusedError } from '../errors.js'
import { checkJson, checkStoredNeuron, type Json, type JsonObject, type StoredNeuron } from '../neurons/format.js'
import { generateId, idForm, listEntryId, logListId, singletonId } from '../neurons/ids.js'
import { refusal, type Refusal } from '../neurons/refusals.js'
import { canonicalJson } from '../util/canonicalJson.js'
import { PURGE_PREFIX } from '../storage/revisions.js'
import { readNeurons, type NeuronInstance } from './instance.js'
import { conversionProblems, firstName, normalizeConversion, readPaths, templatePaths, unusable } from './conversions.js'
import { definitionStepsProblems, functionsProblems, namespaceOf } from './functionChecks.js'
import { emit, encodeIndexed, pathKind } from './emission.js'
import { isDefinerValue, output, readsSpace } from './definers.js'
import { parseMemberPath } from './paths.js'
import { Judge } from './judge.js'
import { fits, Lists, type Place } from './lists.js'
import { uiWriteRefusals } from './uiCheck.js'
import { Draft } from './parse.js'
import { Reading, type NeuronThing } from './represent.js'
import { applyLayer, chainOf, type Field } from './resolve.js'
import { Snapshot } from './Snapshot.js'

/** Keys only the core sets (DS-20.3): an author's write may hold them only with the value stored. */
const CORE_SET = new Set(['@created_at', '@deleted_at', '@position', '@logs', '@created_by', '@updated_by'])
/** Keys of a declaration that are not target conditions (DS-14.8). */
const DECLARATION_KEYS = new Set(['@extends', '@nullable', '@default', '@label', '@was'])

type Document = Record<string, Json> & { _id: string; _rev?: string }

const isObject = (value: unknown): value is JsonObject => value !== null && typeof value === 'object' && !Array.isArray(value)
/** A neuron instance as a core gives it (DS-18.1), which parsing takes as an input (DS-19.3). */
const isInstance = (value: unknown): value is { id: string; stored: JsonObject } =>
  isObject(value) && typeof value['id'] === 'string' && Array.isArray(value['chain']) && isObject(value['stored']) && typeof value['state'] === 'string'
const isDeleted = (document: { readonly [key: string]: unknown }): boolean => document['@deleted_at'] !== undefined && document['@deleted_at'] !== null
const refuse = (action: string, ...refusals: Refusal[]): never => {
  throw new NeuronRefusedError(action, refusals)
}

/** A neuron's content as parsing gives it, in its own form: each draft in a relation as its own form, nested. */
export type OwnForm = JsonObject

/** How parsing went (DS-19.33): the result in its own form and whether it is a draft, or every refusal; and the keys it went through. */
export type ParseReport =
  | { readonly ok: true; readonly value: Json; readonly draft: boolean; readonly holdsDrafts: boolean; readonly passed: readonly string[]; readonly throughNull: boolean }
  | { readonly ok: false; readonly refusals: readonly Refusal[]; readonly passed: readonly string[] }

/** What an update to a definition would do to the neurons of the copy (DS-14.22). */
export interface Impact {
  /** The definition as the update would write it, `@was` included (DS-14.18). */
  readonly definition: JsonObject
  /** The neurons with values that would be outdated, and those fields (DS-14.19). */
  readonly outdated: readonly { readonly id: string; readonly fields: readonly string[] }[]
  readonly invalid: readonly string[]
  readonly unresolved: readonly string[]
}

/** What a neuron is created as: a data neuron by default, or a custom definition (DS-8.2). */
export interface CreateOptions {
  readonly as?: 'data' | 'definition'
  /** Where it goes among the children of its `@parent`: the last place when not given (DS-20.14). */
  readonly place?: Place
  /**
   * The definer values to copy (DS-26.7), each by its path in the values written, such as `["@to", "core:ui"]`: each
   * is stored as its output, which the neuron then owns. Those in `@fields` and `@from` are always copied (DS-26.8).
   */
  readonly copy?: readonly (readonly string[])[]
}

/** Options of an update: the place a neuron goes among the children of its `@parent` (DS-20.14), and definer values to copy. */
export interface UpdateOptions {
  readonly place?: Place
  readonly copy?: readonly (readonly string[])[]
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

/**
 * Writes neurons, enforcing every rule on the core's own writes and refusing a write that breaks one,
 * leaving the copy unchanged (DS-3.8). Writes run one at a time on each core: everything is parsed and checked before
 * anything is stored.
 */
/**
 * How a writer writes: `run` for the writes of a function, whose checks wait for its end (DS-24.16) and which may
 * write log entries (DS-22.19).
 */
export interface WriterOptions {
  readonly run?: boolean
}

export class Writer {
  private readonly store: () => DocumentStore
  private readonly lookups: () => Lookups
  private readonly clock: () => number
  private readonly run: boolean
  /** In a run: the neurons written, to check at its end (DS-24.16). */
  private readonly pending = new Set<string>()
  private queue: Promise<void>

  constructor(store: () => DocumentStore, lookups: () => Lookups, clock: () => number = Date.now, options: WriterOptions = {}) {
    this.store = store
    this.lookups = lookups
    this.clock = clock
    this.run = options.run === true
    this.queue = Promise.resolve()
  }

  /**
   * In a run, checks every neuron it wrote, as it is at the end, with all the others in place (DS-24.16, DS-8.15,
   * DS-12.8): the refusals, each at the id of its neuron.
   */
  async checkRun(): Promise<Refusal[]> {
    const documents: Document[] = []
    for (const id of this.pending) {
      const document = (await this.store().get(id, false)) as unknown as Document | undefined
      if (document !== undefined) documents.push(document)
    }
    const overlay = new Map(documents.map((document) => [document._id, document]))
    const refusals: Refusal[] = []
    for (const document of documents) {
      if (isDeleted(document)) continue
      try {
        await this.verify(`write ${document._id}`, document, overlay, true)
      } catch (error) {
        if (!(error instanceof NeuronRefusedError)) throw error
        refusals.push(...error.refusals.map((one) => ({ ...one, values: { ...one.values, id: document._id } })))
      }
    }
    return refusals
  }

  /**
   * Adds a log entry to a neuron (DS-22.17, DS-22.18), as `@log` does: its log list, created with its derived id and
   * set in `@logs` in the write that adds the first entry, and the entry, last among its children. Only a run logs
   * (DS-22.19).
   */
  async log(id: string, eventType: string, message: string): Promise<NeuronInstance> {
    return this.serial(async () => {
      const action = `log on ${id}`
      if (!this.run) refuse(action, refusal('not_allowed', 'DS-22.19', [], { rule: 'DS-22.19' }))
      const neuron = (await this.store().get(id, false)) as unknown as Document | undefined
      if (neuron === undefined || isDeleted(neuron)) return refuse(action, refusal('nothing_there', 'DS-22.17', [], { id }))
      const listId = logListId(id)
      const existing = await this.store().get(listId, false)
      if (existing === undefined) {
        const now = new Date(this.clock()).toISOString()
        await this.store().put({ _id: listId, '@extends': 'core:log-list', '@created_at': now } as unknown as NewDocument)
        this.pending.add(listId)
      }
      if (neuron['@logs'] !== listId) {
        await this.store().put({ ...neuron, '@logs': listId } as unknown as NewDocument)
        this.pending.add(id)
      }
      const made = generateId('data', this.clock())
      const author = (this.store() as DocumentStore & { author?: () => string | null }).author?.() ?? null
      // DS-27.9: the user whose run added it
      const entry: Document = { _id: made.id, '@extends': 'core:neuron-log', '@created_at': made.createdAt, '@parent': listId, '@event_type': eventType, '@message': message, '@triggered_by': author !== null && author !== 'system' ? author : null }
      await this.place(action, entry, undefined, 'last')
      await this.store().put(entry as NewDocument)
      this.pending.add(entry._id)
      return this.readOne(entry._id)
    })
  }

  /** DS-27.1: a username is unique among the users of a dataset. */
  private async uniqueUsername(action: string, document: Document): Promise<void> {
    const username = document['username']
    if (typeof username !== 'string' || idForm(document._id) !== 'data') return
    const reading = await this.readingOver([document], new Map([[document._id, document]]))
    const chain = chainOf(reading.snapshot, (document['@extends'] as string | undefined) ?? 'core:neuron')
    if (!chain.ok || !chain.chain.includes('core:user')) return
    const encoded = encodeIndexed(username, pathKind(reading, 'core:user', 'username'))
    if (encoded === undefined) return
    const rows = await this.lookups().entries('core:user', 'username', { equal: encoded, limit: 2 })
    if (rows.some((row) => row.id !== document._id)) refuse(action, refusal('not_allowed', 'DS-27.1', ['username'], { username, reason: 'taken' }))
  }

  /**
   * DS-27.8: when the nearest definition of an updated neuron's chain that holds `@log_updates` holds `true`, the
   * update also adds a log entry, `updated`, whose `@triggered_by` is its author when that is a user: the documents to
   * write with it, its log list when new, and `{ _id, '@logs' }` for the neuron when it gets one.
   */
  private async updateLog(action: string, neuron: Document): Promise<Document[]> {
    if (idForm(neuron._id) !== 'data') return []
    const snapshot = (await this.judgeOver([neuron])).snapshot
    const chain = chainOf(snapshot, (neuron['@extends'] as string | undefined) ?? 'core:neuron')
    if (!chain.ok) return []
    const logs = chain.chain.map((id) => snapshot.storedForm(id)?.['@log_updates']).find((value) => typeof value === 'boolean')
    if (logs !== true) return []
    const writes: Document[] = []
    const listId = logListId(neuron._id)
    if ((await this.store().get(listId, false)) === undefined) writes.push({ _id: listId, '@extends': 'core:log-list', '@created_at': new Date(this.clock()).toISOString() })
    if (neuron['@logs'] !== listId) writes.push({ _id: neuron._id, '@logs': listId })
    const author = (this.store() as DocumentStore & { author?: () => string | null }).author?.() ?? null
    const made = generateId('data', this.clock())
    const entry: Document = { _id: made.id, '@extends': 'core:neuron-log', '@created_at': made.createdAt, '@parent': listId, '@event_type': 'updated', '@message': '', '@triggered_by': author !== null && author !== 'system' ? author : null }
    await this.place(action, entry, undefined, 'last')
    writes.push(entry)
    return writes
  }

  /** DS-22.19: only functions write log entries, and none is updated; the core makes log lists (DS-22.17). */
  private async notALog(action: string, definition: string, update: boolean): Promise<void> {
    const chain = chainOf((await this.judgeOver([{ '@extends': definition }])).snapshot, definition)
    if (!chain.ok) return
    if (chain.chain.includes('core:neuron-log') || chain.chain.includes('core:log-list')) refuse(action, refusal('not_allowed', 'DS-22.19', [], { rule: 'DS-22.19', update }))
  }

  /** Parses an input into a definition's own form (DS-19.1–19.4, DS-19.10): a draft, or every refusal. Never writes. */
  async parse(input: unknown, definition: string, options: CreateOptions & { readonly kind?: string } = {}): Promise<OwnForm> {
    const reading = await this.readingOver([{ '@extends': definition, ...(isObject(input) ? input : {}) }])
    if (options.as === 'definition') return (await this.parseValues(reading, definition, input, true, undefined)).parsed
    const outcome = await this.parsing(reading, input, definition, options.kind)
    if (!outcome.ok) refuse(`parse into ${definition}`, ...outcome.refusals)
    const value = (outcome as { value: unknown }).value
    return value instanceof Draft ? value.ownForm() : (value as OwnForm)
  }

  /**
   * Parses an input into a definition (§19) and says how: the result, or every refusal, with the keys it went
   * through (DS-19.33). Never writes.
   */
  async parseReport(input: unknown, definition: string, options: { readonly kind?: string } = {}): Promise<ParseReport> {
    const reading = await this.readingOver([{ '@extends': definition, ...(isObject(input) ? input : {}) }])
    const outcome = await this.parsing(reading, input, definition, options.kind)
    if (!outcome.ok) return { ok: false, refusals: outcome.refusals, passed: outcome.passed }
    const value = outcome.value
    return value instanceof Draft
      ? { ok: true, value: value.ownForm(), draft: true, holdsDrafts: value.holdsDrafts(), passed: outcome.passed, throughNull: outcome.throughNull }
      : { ok: true, value, draft: false, holdsDrafts: false, passed: outcome.passed, throughNull: outcome.throughNull }
  }

  private async parsing(reading: Reading, given: unknown, definition: string, kind: string | undefined): Promise<Awaited<ReturnType<Reading['parser']['parse']>>> {
    // a neuron instance is read at its own revision (DS-19.3, DS-18.5)
    const input = isInstance(given) ? await reading.settled(given.stored as unknown as StoredDocument) : given
    const chain = chainOf(reading.snapshot, definition)
    // a data neuron with fields of its own parses into its own shape (DS-8.10)
    const shape = chain.ok && !chain.chain.includes('core:inline') && isObject(input) && input['@fields'] !== undefined ? this.dataShape(`parse into ${definition}`, reading.judge, definition, input) : undefined
    return reading.parser.parse(input, definition, { ...(kind === undefined ? {} : { kind }), ...(shape === undefined ? {} : { shape }) })
  }

  /** Creates a neuron from the definition it extends directly (DS-8.6), with a new id and creation time. */
  async create(definition: string, given_: unknown, options: CreateOptions = {}): Promise<NeuronInstance> {
    let values = given_
    return this.serial(async () => {
      const action = `create a neuron of ${definition}`
      const asDefinition = options.as === 'definition'
      // a data neuron is made from any input its definitions read (§19); a definition from its own form
      if (asDefinition && !isObject(values)) refuse(action, refusal('wrong_form', 'DS-19.4', [], { type: definition }))
      if (isObject(values)) values = await this.copied(action, values, definition, options.copy)
      const given = isObject(values) ? values : {}
      if (Object.hasOwn(given, '@extends')) refuse(action, refusal('not_allowed', 'DS-8.6', ['@extends'], { rule: 'DS-8.6' }))
      if (idForm(definition) !== 'core' && idForm(definition) !== 'def') refuse(action, refusal('not_valid', 'DS-8.5', ['@extends'], { id: definition }))
      if (!asDefinition) await this.notALog(action, definition, false)
      // no neuron extends a composed definition: its rows are made, never written (DS-25.25)
      if (!asDefinition) {
        const composed = chainOf((await this.judgeOver([{ '@extends': definition }])).snapshot, definition)
        if (composed.ok && composed.chain.includes('core:composed')) refuse(action, refusal('not_allowed', 'DS-25.25', ['@extends'], { rule: 'DS-25.25' }))
      }
      const reading = await this.readingOver([{ '@extends': definition, ...given }])
      const judge = reading.judge
      const { parsed } = await this.parseValues(reading, definition, values, asDefinition, undefined)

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
      if (asDefinition) await this.usable(action, document)
      await this.functionsWritable(action, document)
      await this.entriesUsable(action, document)
      if (Object.hasOwn(given, '@indexed_by')) await this.indexedWritable(action, document)
      await this.place(action, document, undefined, options.place)
      await this.uniqueUsername(action, document)
      await this.verify(action, document)
      try {
        await this.store().put(document as NewDocument)
      } catch (error) {
        if (error instanceof DocumentConflictError) refuse(action, refusal('behind', 'DS-18.18', [], { current: null }))
        throw error
      }
      return this.reported(await this.readOne(id))
    })
  }

  /**
   * DS-26.7, DS-26.8: the values of a write with definer values copied: those in `@fields` and `@from` always, and
   * those at the paths the author asks for, each replaced by its output, whose `@extends` is the definition it
   * defines. A definer that reads the space is never copied.
   */
  private async copied(action: string, values: JsonObject, definition: string, paths: readonly (readonly string[])[] | undefined): Promise<JsonObject> {
    const declares = isObject(values['@fields']) && Object.values(values['@fields']).some((one) => isObject(one))
    const converts = isObject(values['@from'])
    if (!declares && !converts && (paths === undefined || paths.length === 0)) return values
    const reading = await this.readingOver([{ '@extends': definition, ...values }])
    const context = { snapshot: reading.snapshot, resolve: (id: string) => reading.judge.resolve(id), primitives: reading.judge.primitives }
    const refusals: Refusal[] = []
    const replace = (value: Json, wanted: string, at: readonly string[]): Json => {
      if (!isDefinerValue(context.snapshot, value)) return value
      if (readsSpace(context.snapshot, value['@extends'] as string)) {
        refusals.push(refusal('not_allowed', 'DS-26.7', [...at], { rule: 'DS-26.7', reason: 'a definer that reads the space is never copied' }))
        return value
      }
      const given = output(context, value, wanted, at)
      if ('refusals' in given) {
        refusals.push(...given.refusals)
        return value
      }
      if (isDefinerValue(context.snapshot, given.output)) refusals.push(refusal('not_allowed', 'DS-26.7', [...at], { rule: 'DS-26.7', reason: 'an output that reads the space where it stands' }))
      return given.output
    }
    const out: Record<string, Json> = { ...values }
    if (isObject(values['@fields'])) out['@fields'] = Object.fromEntries(Object.entries(values['@fields']).map(([name, one]) => [name, replace(one as Json, 'core:primitive', ['@fields', name])]))
    if (isObject(values['@from'])) out['@from'] = Object.fromEntries(Object.entries(values['@from']).map(([key, one]) => [key, key === '@self' ? (one as Json) : replace(one as Json, 'core:conversion', ['@from', key])]))
    for (const path of paths ?? []) {
      if (path.length === 0) continue
      // what it is copied as: the key it stands under, or a UI for a named child (DS-23.7)
      const last = path.at(-1) as string
      const wanted = idForm(last) === 'core' || idForm(last) === 'def' ? last : 'core:ui'
      let parent: Record<string, Json> = out
      for (const key of path.slice(0, -1)) {
        const next = parent[key]
        if (!isObject(next)) break
        parent[key] = { ...next }
        parent = parent[key] as Record<string, Json>
      }
      if (!Object.hasOwn(parent, last) || !isDefinerValue(context.snapshot, parent[last])) {
        refusals.push(refusal('not_valid', 'DS-26.7', [...path], { reason: 'no definer value there' }))
        continue
      }
      parent[last] = replace(parent[last] as Json, wanted, path)
    }
    if (refusals.length > 0) refuse(action, ...refusals)
    return out
  }

  /**
   * DS-20.29: a local write reports each path of `@indexed_by` that emits nothing for a reason other than `null` or an
   * empty text, such as one that reads another data neuron.
   */
  private async reported(instance: NeuronInstance): Promise<NeuronInstance> {
    if (this.run) return instance
    const reading = await this.readingOver([instance.stored as unknown as Json])
    const emitted = await emit(reading, instance.stored)
    return emitted.unindexed.length === 0 ? instance : { ...instance, unindexed: emitted.unindexed }
  }

  /**
   * DS-20.26: on a local write that sets `@indexed_by`, each path starts with a member of the shape, or the id of a key
   * of `@to` that is not a UI definition, and none gives an inline dictionary.
   */
  private async indexedWritable(action: string, document: Document): Promise<void> {
    const paths = document['@indexed_by']
    if (!Array.isArray(paths)) return
    const reading = await this.readingOver([document], new Map([[document._id, document]]))
    const judge = reading.judge
    const extended = (document['@extends'] as string | undefined) ?? 'core:neuron'
    const asDefinition = idForm(document._id) === 'def'
    const base = judge.resolve(asDefinition ? document._id : extended)
    const shape = asDefinition ? (base?.fields ?? new Map()) : this.dataShape(action, judge, extended, document)
    const to = new Map([...(base?.to ?? []), ...(isObject(document['@to']) ? Object.entries(document['@to']) : [])])
    const refusals: Refusal[] = []
    for (const [index, path] of paths.entries()) {
      if (typeof path !== 'string') continue
      const parsed = parseMemberPath(path)
      const first = parsed.ok ? parsed.value[0] : undefined
      if (first === undefined) continue
      // a called id converts: a key of @to that is not a UI; an id without a call reads the field it keys (DS-16.16)
      if (first.kind === 'id' && first.call !== undefined) {
        const isUi = chainOf(judge.snapshot, first.name)
        if (!to.has(first.name) || (isUi.ok && isUi.chain.includes('core:ui'))) refusals.push(refusal('not_valid', 'DS-20.26', ['@indexed_by', index], { path, reason: 'an id that is a key of @to, and no UI' }))
        continue
      }
      const field = shape.get(first.name)
      if (field === undefined) {
        refusals.push(refusal('not_valid', 'DS-20.26', ['@indexed_by', index], { path, reason: 'a member that exists' }))
        continue
      }
      const chain = chainOf(judge.snapshot, field.type)
      if (parsed.ok && parsed.value.length === 1 && chain.ok && chain.chain.includes('core:inline-dictionary')) refusals.push(refusal('not_valid', 'DS-20.26', ['@indexed_by', index], { path, reason: 'an inline dictionary' }))
    }
    if (refusals.length > 0) refuse(action, ...refusals)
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
      if (!asDefinition) await this.notALog(action, (stored['@extends'] as string | undefined) ?? 'core:neuron', true)
      const extended = Object.hasOwn(given, '@extends') ? given['@extends'] : (stored['@extends'] ?? 'core:neuron')
      if (typeof extended !== 'string') refuse(action, refusal('wrong_form', 'DS-8.5', ['@extends'], { type: 'core:def-id' }))
      const { '@extends': _extends, ...written } = given
      const rest = await this.copied(action, written, extended as string, options.copy)
      const merged = await this.updated(action, stored, rest, extended as string, asDefinition)
      // a list entry keeps the list and the neuron its id was derived from (DS-22.4)
      const entryChain = chainOf((await this.judgeOver([merged])).snapshot, extended as string)
      if (entryChain.ok && entryChain.chain.includes('core:list-entry') && (stored['@parent'] !== merged['@parent'] || stored['@item'] !== merged['@item'])) {
        refuse(action, refusal('not_allowed', 'DS-22.4', [], { rule: 'DS-22.4' }))
      }
      if (Object.hasOwn(rest, '@indexed_by')) await this.indexedWritable(action, merged)
      await this.place(action, merged, stored, options.place)
      await this.uniqueUsername(action, merged)
      await this.verify(action, merged)
      // a definition that logs its updates gets an entry with each, in the same group (DS-27.8)
      const logged = await this.updateLog(action, merged)
      if (logged.length === 0) await this.store().put({ ...merged, _rev: rev } as NewDocument)
      else await this.store().bulk([...logged.filter((one) => one._id !== merged._id), { ...merged, ...(logged.find((one) => one._id === merged._id) ?? {}), _rev: rev }] as NewDocument[], { group: true })
      return this.reported(await this.readOne(id))
    })
  }

  /**
   * What an update leaves, before it is placed and checked: the values parsed (DS-14.10), a data neuron's values
   * whose type its own `@fields` changes parsed into it (DS-14.23), and its outdated values replaced (DS-14.21); for a
   * definition, the change of kind checked (DS-8.21), each field whose type changes made to read the old values with
   * `@was` (DS-14.17, DS-14.18), and its own conversions usable (DS-17.24).
   */
  private async updated(action: string, stored: Document, values: JsonObject, extended: string, asDefinition: boolean, saving = false): Promise<Document> {
    const candidateOwn = { ...stored, ...values, '@extends': extended } as Document
    const reading = await this.readingOver([candidateOwn], new Map([[stored._id, candidateOwn]]))
    // null for a value the neuron holds under a name its shape no longer declares removes it (DS-12.4)
    const removed: string[] = []
    if (!asDefinition && reading.judge.resolve(extended) !== undefined) {
      const shapeAfter = this.dataShape(action, reading.judge, extended, { ...(stored as JsonObject), ...values })
      for (const [key, value] of Object.entries(values)) {
        if (value === null && !key.startsWith('@') && !key.startsWith('_') && Object.hasOwn(stored, key) && !shapeAfter.has(key)) removed.push(key)
      }
    }
    const kept = removed.length === 0 ? values : (Object.fromEntries(Object.entries(values).filter(([key]) => !removed.includes(key))) as JsonObject)
    const { parsed, shape } = await this.parseValues(reading, extended, kept, asDefinition, stored)
    const merged: Document = { ...stored, ...parsed, '@extends': extended }
    for (const key of removed) delete merged[key]
    // a neuron created before @created_at was generated gets it on its next write (DS-14.14)
    if (!Object.hasOwn(merged, '@created_at')) merged['@created_at'] = new Date(this.clock()).toISOString()
    await this.functionsWritable(action, merged)
    await this.entriesUsable(action, merged)
    if (asDefinition) {
      await this.checkDefinitionChange(action, stored, merged)
      await this.typeChanges(action, stored, merged)
      await this.usable(action, merged)
      return merged
    }
    await this.reparseOwnFields(action, reading, stored, merged, shape, parsed)
    await this.replaceOutdated(stored, merged, values, saving)
    return merged
  }

  /**
   * DS-14.21: on the next write an author makes, an outdated value of an inline field is replaced by its result, unless
   * it reads null as DS-14.20 says or reading it ran `core:null`. Those, and an outdated relation, are replaced when an
   * author saves the neuron (DS-18.10). A field the write sets is left to it.
   */
  private async replaceOutdated(stored: Document, merged: Document, given: JsonObject, saving: boolean): Promise<void> {
    const reading = await this.readingOver([stored])
    const thing = await reading.settled(stored as unknown as StoredDocument)
    for (const [name, read] of thing.judged.values) {
      if (read.from !== 'outdated' || Object.hasOwn(given, name) || read.dangling === true) continue
      const field = thing.judged.fields.get(name)
      if (field === undefined) continue
      if (field.kind === 'inline' && (saving || read.throughNull !== true)) merged[name] = read.value
      else if (field.kind === 'relation' && saving && !(read.draft instanceof Draft)) merged[name] = read.value
    }
  }

  /**
   * DS-14.17, DS-14.18: an update that changes a field's type from A to B, or makes it not nullable or required, reads
   * the old values or is refused: A and B both relations, A implementing B, a usable conversion of B or its chain keyed
   * by A or a definition A implements, or `@to` of A with B as a key; `null` parsed into the new declaration when it
   * is no longer accepted. The same holds for every type left in `@was`. The core adds A, and `core:null`, to `@was`.
   */
  private async typeChanges(action: string, stored: Document, merged: Document): Promise<void> {
    const before = isObject(stored['@fields']) ? stored['@fields'] : {}
    const after = isObject(merged['@fields']) ? merged['@fields'] : {}
    if (canonicalJson(before) === canonicalJson(after)) return
    const old = (await this.readingOver([stored], new Map([[stored._id, stored]]))).judge.resolve(stored._id)?.fields
    const reading = await this.readingOver([merged], new Map([[merged._id, merged]]))
    const fresh = reading.judge.resolve(merged._id)?.fields
    if (old === undefined || fresh === undefined) return
    const required = (field: Field): boolean => {
      if (field.kind === 'relation') return field.declaration['@nullable'] !== true
      if (field.kind !== 'inline') return false
      const configured = reading.judge.primitives.configure(field.declaration)
      return configured.ok && configured.value.default === undefined
    }
    const fields: Record<string, Json> = { ...after }
    const refusals: Refusal[] = []
    for (const [name, declaration] of Object.entries(after)) {
      if (!Object.hasOwn(before, name)) continue
      const a = old.get(name)
      const b = fresh.get(name)
      if (a === undefined || b === undefined || a.declaredBy !== stored._id) continue
      const typeChanged = a.type !== b.type
      const tightened = (a.declaration['@nullable'] === true && b.declaration['@nullable'] !== true) || (!required(a) && required(b))
      const was = Array.isArray(b.declaration['@was']) ? (b.declaration['@was'] as string[]) : []
      const added: string[] = []
      if (typeChanged && !(a.kind === 'relation' && b.kind === 'relation') && !was.includes(a.type)) added.push(a.type)
      if (tightened && !was.includes('core:null')) added.push('core:null')
      if (!typeChanged && !tightened && was.length === 0) continue
      for (const type of [...was, ...added]) {
        const reads = type === 'core:null' ? (await reading.parser.field(null, b)).ok : this.reads(reading, type, b)
        if (!reads) refusals.push(refusal('not_allowed', 'DS-14.17', ['@fields', name], { rule: 'DS-14.17', from: type, to: b.type }))
      }
      if (added.length === 0) continue
      const object: JsonObject = typeof declaration === 'string' ? { '@extends': declaration } : (declaration as JsonObject)
      fields[name] = { ...object, '@was': [...was, ...added] }
    }
    if (refusals.length > 0) refuse(action, ...refusals)
    merged['@fields'] = fields
  }

  /** Whether a field of declaration B reads the values of type A (DS-14.17). */
  private reads(reading: Reading, a: string, b: Field): boolean {
    const chainA = chainOf(reading.snapshot, a)
    if (!chainA.ok) return false
    const aInline = chainA.chain.includes('core:inline')
    if (!aInline && b.kind === 'relation') return true
    if (chainA.chain.includes(b.type)) return true
    const conversions = reading.judge.resolve(b.type)?.conversions
    for (const key of chainA.chain) {
      const entry = conversions?.get(key)
      if (entry === undefined) continue
      const normalized = normalizeConversion(entry)
      if (normalized === undefined || unusable(reading.judge.conversionContext, b.type, key, normalized) === undefined) return true
    }
    return !aInline && reading.judge.resolve(a)?.to.has(b.type) === true
  }

  /**
   * DS-24.11: a core refuses a local write of a neuron whose own functions, or whose steps as a custom function, name a
   * parameter or input their function does not declare, set one to a value that is invalid for it, or hold an
   * asynchronous step in a synchronous function.
   */
  private async functionsWritable(action: string, document: Document): Promise<void> {
    const steps = document['@steps'] !== undefined && document['@steps'] !== null
    if ((document['@functions'] === undefined || document['@functions'] === null) && !steps) return
    const reading = await this.readingOver([document], new Map([[document._id, document]]))
    const judge = reading.judge
    const problems = [...functionsProblems(judge, document['@functions'] as Json, namespaceOf(judge, document))]
    if (steps && idForm(document._id) === 'def') {
      const chain = chainOf(judge.snapshot, (document['@extends'] as string | undefined) ?? 'core:neuron')
      if (chain.ok && chain.chain.includes('core:function')) problems.push(...definitionStepsProblems(judge, document, chain.chain))
    }
    if (problems.length > 0) refuse(action, ...problems)
  }

  /**
   * DS-16.7: a core refuses a local write of a neuron whose own entries of `@to` are unusable: an entry, for a primitive
   * or a definition that is not inline, that reads a name the neuron does not have, or gives a field its key has not.
   * UI entries follow DS-23.5, and definer values DS-26.5.
   */
  private async entriesUsable(action: string, document: Document): Promise<void> {
    const to = document['@to']
    if (!isObject(to)) return
    const reading = await this.readingOver([document], new Map([[document._id, document]]))
    const snapshot = reading.snapshot
    const own = chainOf(snapshot, (document['@extends'] as string | undefined) ?? 'core:neuron')
    // in a primitive's own @to, paths start at @, the value (DS-17.23)
    if (!own.ok || own.chain.includes('core:inline')) return
    const shape: ReadonlyMap<string, Field> | undefined =
      idForm(document._id) === 'data' ? applyLayer(snapshot, reading.judge.resolve(document['@extends'] as string), document as never, true).resolved.fields : reading.judge.resolve(document._id)?.fields
    if (shape === undefined) return
    const refusals: Refusal[] = []
    for (const [key, entry] of Object.entries(to)) {
      const keyChain = chainOf(snapshot, key)
      if (!keyChain.ok || keyChain.chain.includes('core:ui')) continue
      if (isObject(entry) && isDefinerValue(snapshot, entry)) continue
      // a string entry that is no member path is refused by DS-16.2 already
      if (typeof entry === 'string' && !parseMemberPath(entry).ok) continue
      const of = isObject(entry) && typeof entry['@of'] === 'string' ? entry['@of'] : undefined
      const paths = typeof entry === 'string' ? [entry] : isObject(entry) ? [...readPaths(entry), ...(of === undefined ? [] : of.includes('${') ? templatePaths(of) : [of])] : []
      // in a neuron's entry, a path is a member path (DS-16.16); a name such as constructor is none
      const notPath = paths.find((path) => !path.startsWith('@') && !parseMemberPath(path).ok)
      if (notPath !== undefined) {
        refusals.push(refusal('not_valid', 'DS-16.7', ['@to', key], { reason: `it reads ${notPath}, which is not a member path` }))
        continue
      }
      const missing = paths.map((path) => firstName(path)).find((name) => name !== undefined && !shape.has(name))
      if (missing !== undefined) {
        refusals.push(refusal('not_valid', 'DS-16.7', ['@to', key], { reason: `it reads ${missing}, which the neuron has not` }))
        continue
      }
      // an object of fields for a definition that is not inline names fields of its shape
      if (isObject(entry) && isObject(entry['@map']) && !keyChain.chain.includes('core:inline')) {
        const keyShape = reading.judge.resolve(key)?.fields
        const unknown = keyShape === undefined ? undefined : Object.keys(entry['@map']).find((name) => !keyShape.has(name))
        if (unknown !== undefined) refusals.push(refusal('not_valid', 'DS-16.7', ['@to', key, '@map', unknown], { reason: `it gives ${unknown}, which ${key} has not` }))
      }
    }
    if (refusals.length > 0) refuse(action, ...refusals)
  }

  /** DS-17.24: a core refuses a local write of a definition whose own conversions are unusable. */
  private async usable(action: string, document: Document): Promise<void> {
    const from = document['@from']
    if (!isObject(from)) return
    const reading = await this.readingOver([document], new Map([[document._id, document]]))
    // the @from of a custom query is its source (DS-25.1)
    const chain = chainOf(reading.snapshot, (document['@extends'] as string | undefined) ?? 'core:neuron')
    if (chain.ok && chain.chain.includes('core:query')) return
    const refusals: Refusal[] = []
    for (const [key, entry] of Object.entries(from)) {
      if (key === '@self') continue
      const normalized = normalizeConversion(entry as Json)
      if (normalized === undefined || conversionProblems(reading.judge.conversionContext, normalized, ['@from', key], false, []).length > 0) continue
      const reason = unusable(reading.judge.conversionContext, document._id, key, normalized)
      if (reason !== undefined) refusals.push(refusal('not_valid', 'DS-17.24', ['@from', key], { reason }))
    }
    if (refusals.length > 0) refuse(action, ...refusals)
  }

  /**
   * DS-14.22: before an update to a definition, the neurons of the copy whose values would be outdated, invalid or
   * unresolved after it, with the update as it would be written, `@was` included. Nothing is written.
   */
  async impact(id: string, rev: string, values: unknown): Promise<Impact> {
    const action = `update ${id}`
    if (!isObject(values)) refuse(action, refusal('wrong_form', 'DS-19.4', [], { type: 'object' }))
    const stored = await this.current(action, id, rev)
    const { '@extends': given, ...rest } = values as JsonObject
    const extended = typeof given === 'string' ? given : ((stored['@extends'] as string | undefined) ?? 'core:neuron')
    const merged = await this.updated(action, stored, rest, extended, idForm(id) === 'def')
    const documents = (await this.store().list()).filter((document) => !isDeleted(document) && idForm(document._id) === 'data')
    const reading = await this.readingOver([merged], new Map([[id, merged]]))
    const outdated: { id: string; fields: string[] }[] = []
    const invalid: string[] = []
    const unresolved: string[] = []
    for (const document of documents) {
      const thing = await reading.settled(document)
      if (!thing.judged.chain.includes(id) && thing.judged.state !== 'unresolved') continue
      if (thing.judged.state === 'unresolved') {
        if (chainOf(reading.snapshot, (document['@extends'] as string | undefined) ?? 'core:neuron').ok === false || thing.judged.missing.length > 0) unresolved.push(document._id)
        continue
      }
      if (thing.judged.state === 'invalid') invalid.push(document._id)
      const fields = [...thing.judged.values].filter(([, read]) => read.from === 'outdated').map(([name]) => name)
      if (fields.length > 0) outdated.push({ id: document._id, fields })
    }
    return { definition: merged as unknown as JsonObject, outdated, invalid, unresolved }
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
      const collect = async (path: readonly string[], run: () => Promise<void>): Promise<void> => {
        try {
          await run()
        } catch (error) {
          if (!(error instanceof NeuronRefusedError)) throw error
          refusals.push(...error.refusals.map((one) => ({ ...one, at: [...path, ...one.at] })))
        }
      }
      const documents: Document[] = []
      for (const draft of drafts) {
        const values = swap(draft.values)
        const reading = await this.readingOver([{ '@extends': draft.definition, ...values }])
        const made = ids.get(draft.key) as { id: string; createdAt: string }
        await collect(draft.path, async () => {
          const { parsed } = await this.parseValues(reading, draft.definition, values, false, undefined)
          documents.push({ _id: made.id, '@extends': draft.definition, '@created_at': made.createdAt, ...parsed })
        })
      }
      let ownerDocument: Document | undefined
      const values = swap(owner.values)
      if (stored === undefined) {
        const made = generateId('data', this.clock())
        const reading = await this.readingOver([{ '@extends': owner.definition, ...values }])
        await collect([], async () => {
          const { parsed } = await this.parseValues(reading, owner.definition, values, false, undefined)
          ownerDocument = { _id: made.id, '@extends': owner.definition, '@created_at': made.createdAt, ...parsed }
        })
      } else {
        const extended = (stored['@extends'] as string | undefined) ?? 'core:neuron'
        await collect([], async () => {
          // a definition is checked as one, its overrides its own (DS-14.13), as an update checks it
          ownerDocument = await this.updated(`save ${stored._id}`, stored, values, extended, idForm(stored._id) === 'def', true)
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
      // an owner that is updated logs it when its definition asks (DS-27.8)
      const logged = stored === undefined ? [] : await this.updateLog(action, owned)
      const ownerWrite = stored === undefined ? owned : { ...owned, ...(logged.find((one) => one._id === owned._id) ?? {}), _rev: owner.rev }
      try {
        // the created neurons before the owner, published together (DS-18.12, cluster.md CL-8.1)
        await this.store().bulk([...documents, ...logged.filter((one) => one._id !== owned._id), ownerWrite] as NewDocument[], { group: true })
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
      // all of them or none, published together (DS-22.12, cluster.md CL-8.1)
      await this.store().bulk(writes as NewDocument[], { group: true })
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
      await this.store().bulk(writes as NewDocument[], { group: true })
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
      // with a purge record, which every copy keeps, so none brings it back (cluster.md CL-9.1)
      const record = { _id: `${PURGE_PREFIX}${id}` } as unknown as NewDocument
      await this.store().bulk([record, ...[...gone].map(([_id, _rev]) => ({ _id, _rev, _deleted: true }) as unknown as NewDocument)], { group: true })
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

  /** A reading of the copy with the definitions some documents name gathered, and `overlay` read as if it were stored. */
  private async readingOver(documents: readonly Json[], overlay: ReadonlyMap<string, Document> = new Map()): Promise<Reading> {
    const store = this.store()
    return Reading.start(async (id) => (overlay.get(id) as StoredDocument | undefined) ?? store.get(id, false), [...overlay.values()] as unknown as StoredDocument[], this.lookups(), documents, store.locals)
  }

  private async judgeOver(documents: readonly Json[], overlay: ReadonlyMap<string, Document> = new Map()): Promise<Judge> {
    const snapshot = await Snapshot.gather(async (id) => (overlay.get(id) ?? (await this.store().get(id, false))) as Json | undefined, documents as Json[])
    return new Judge(snapshot)
  }

  private async readOne(id: string): Promise<NeuronInstance> {
    const store = this.store()
    const document = (await store.get(id, false)) as StoredDocument
    const [instance] = await readNeurons(async (wanted) => store.get(wanted, false), [document], undefined, store.locals)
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
    return Reading.start(async (id) => (overlay.get(id) as StoredDocument | undefined) ?? store.get(id, false), [...overlay.values()] as unknown as StoredDocument[], this.lookups(), [], store.locals)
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
    // a live list's items are its query's: none is added, moved or taken out (DS-25.16)
    if (list.judged.chain.includes('core:live-list')) refuse(action, refusal('not_allowed', 'DS-25.16', ['@parent'], { rule: 'DS-25.16' }))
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
  private async parseValues(reading: Reading, definition: string, given: unknown, asDefinition: boolean, stored: Document | undefined): Promise<{ parsed: Record<string, Json>; shape: ReadonlyMap<string, Field> }> {
    const judge = reading.judge
    const action = stored === undefined ? `write a neuron of ${definition}` : `update ${stored._id}`
    let input = given
    const update = stored === undefined || asDefinition ? undefined : await reading.settled(stored as unknown as StoredDocument)
    if (!asDefinition && !this.inOwnForm(action, judge, definition, input, stored)) {
      // a data neuron reads any input its definitions read (§19): one not in its own form is converted first
      const outcome = await reading.parser.parse(input, definition, update === undefined ? {} : { update })
      if (!outcome.ok) refuse(action, ...outcome.refusals)
      const value = (outcome as { value: unknown }).value
      if (!(value instanceof Draft)) return refuse(action, refusal('wrong_form', 'DS-19.4', [], { type: definition }))
      input = value.ownForm()
    }
    if (!isObject(input)) return refuse(action, refusal('no_conversion', 'DS-19.5', [], { form: Array.isArray(input) ? 'array' : typeof input }))
    const broken = checkJson(input)
    if (broken.length > 0) refuse(action, ...broken)
    const chain = chainOf(judge.snapshot, definition)
    if (!chain.ok) refuse(action, ...chain.broken, ...this.missingRefusals(chain.missing, 'DS-19.21'))
    // an update's shape is that of the neuron as it will be: its own @fields, stored or set (DS-8.10)
    const shape = asDefinition ? this.definitionShape(judge, definition) : this.dataShape(action, judge, definition, stored === undefined ? input : { ...(stored as JsonObject), ...input })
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
        // a data neuron holds no @from (DS-17.7)
        if (!asDefinition && key === '@from') refusals.push(refusal('not_allowed', 'DS-17.7', [key], { rule: 'DS-17.7' }))
        else refusals.push(refusal('unknown_key', 'DS-19.4', [key], { key }))
        continue
      }
      const one = await this.parseField(reading, field, value as Json)
      if (one.ok) parsed[key] = one.value
      else refusals.push(...one.refusals.map((each) => ({ ...each, at: [key, ...each.at] })))
    }
    if (refusals.length > 0) refuse(action, ...refusals)
    if (asDefinition) return { parsed, shape }
    // the neuron parsers of its chain (DS-19.30–19.32)
    const authorFields = Object.fromEntries(Object.entries(parsed).filter(([key]) => !key.startsWith('@')))
    const run = reading.parser.neuronParsersOn(definition, shape, authorFields, update)
    if ('refusals' in run) refuse(action, ...run.refusals)
    return { parsed: { ...parsed, ...(run as { fields: Record<string, Json> }).fields }, shape }
  }

  /** Whether an input is in a data neuron's own form (DS-19.4): an object whose every author key is a field of its shape. */
  private inOwnForm(action: string, judge: Judge, definition: string, input: unknown, stored?: Document): boolean {
    if (!isObject(input)) return false
    const chain = chainOf(judge.snapshot, definition)
    if (!chain.ok || chain.chain.includes('core:inline')) return true
    const shape = this.dataShape(action, judge, definition, stored === undefined ? input : { ...(stored as JsonObject), ...input })
    return Object.keys(input).every((key) => key.startsWith('@') || key.startsWith('_') || shape.has(key))
  }

  /**
   * A value parsed into its field (DS-14.10, DS-19.10): an inline one through its primitive and the conversions of
   * its chain; a relation as DS-19.19 says, and a draft in it only by saving (DS-19.20).
   */
  private async parseField(reading: Reading, field: Field, value: Json): Promise<{ ok: true; value: Json } | { ok: false; refusals: readonly Refusal[] }> {
    if (field.kind === 'relation' && value === null && field.declaration['@nullable'] !== true) return { ok: false, refusals: [refusal('required', 'DS-15.5', [], { field: field.name })] }
    if (field.kind === 'relation' && isObject(value)) return { ok: false, refusals: [refusal('not_allowed', 'DS-19.20', [], { rule: 'DS-19.20' })] }
    const outcome = await reading.parser.field(value, field)
    if (!outcome.ok) {
      // a relation holds an id: a value its target reads no conversion of is not one (DS-12.7)
      if (field.kind === 'relation' && outcome.refusals.every((one) => one.code === 'no_conversion')) return { ok: false, refusals: [refusal('wrong_form', 'DS-12.7', [], { type: 'core:data-neuron-id' })] }
      return { ok: false, refusals: outcome.refusals }
    }
    if (outcome.value instanceof Draft) return { ok: false, refusals: [refusal('not_allowed', 'DS-19.20', [], { rule: 'DS-19.20' })] }
    return { ok: true, value: outcome.value }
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
    if (chain.ok && (chain.chain.includes('core:primitive') || chain.chain.includes('core:ui') || chain.chain.includes('core:area-threshold') || chain.chain.includes('core:function') || chain.chain.includes('core:query') || chain.chain.includes('core:composed'))) {
      for (const [name, field] of judge.resolve(definition)?.fields ?? []) if (name.startsWith('@') && !fields.has(name)) fields.set(name, field)
      // the @from of a custom query is its source (DS-25.1)
      const source = judge.resolve(definition)?.fields.get('@from')
      if (chain.chain.includes('core:query') && source !== undefined) fields.set('@from', source)
    }
    return fields
  }

  /** DS-14.23: a value whose field the same write gives a new type in the neuron's own @fields is parsed into it. */
  private async reparseOwnFields(action: string, reading: Reading, stored: Document, merged: Document, shape: ReadonlyMap<string, Field>, given: JsonObject): Promise<void> {
    const before = isObject(stored['@fields']) ? stored['@fields'] : {}
    const after = isObject(merged['@fields']) ? merged['@fields'] : {}
    for (const [name, declaration] of Object.entries(after)) {
      if (Object.hasOwn(given, name) || !Object.hasOwn(merged, name)) continue
      if (canonicalJson(before[name] ?? null) === canonicalJson(declaration)) continue
      const field = shape.get(name)
      if (field === undefined) continue
      const one = await this.parseField(reading, field, merged[name] as Json)
      if (!one.ok) refuse(action, ...one.refusals.map((each) => ({ ...each, at: [name, ...each.at] })))
      else merged[name] = (one as { value: Json }).value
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
  private async verify(action: string, document: Document, overlay: ReadonlyMap<string, Document> = new Map(), now = false): Promise<void> {
    // in a run, every neuron is checked at its end, so a step MAY leave what a rule needs to a later one (DS-24.16)
    if (this.run && !now) {
      this.pending.add(document._id)
      return
    }
    const withSelf = new Map(overlay)
    withSelf.set(document._id, document)
    const reading = await this.readingOver([document], withSelf)
    const judge = reading.judge
    const judged = (await reading.settled(document as unknown as StoredDocument)).judged
    if (judged.state === 'unresolved') refuse(action, ...this.missingRefusals(judged.missing, 'DS-3.8'))
    if (judged.state === 'invalid') refuse(action, ...judged.broken)
    // what an element would leave out is refused on a local write (DS-23.11)
    const ui = uiWriteRefusals(document as StoredNeuron, judge.snapshot, judge.primitives, (id) => judge.resolve(id))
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
