import type { Json, JsonObject } from '../neurons/format.js'
import { generateId, idForm } from '../neurons/ids.js'
import { refusal, type Refusal } from '../neurons/refusals.js'
import { canonicalJson } from '../util/canonicalJson.js'
import { instanceOf, type NeuronInstance } from '../model/instance.js'
import { Draft } from '../model/parse.js'
import { parseMemberPath } from '../model/paths.js'
import { Reading, type NeuronThing } from '../model/represent.js'
import type { Field } from '../model/resolve.js'
import type { SaveDraft, Writer } from '../model/write.js'
import type { DocumentStore } from './DocumentStore.js'
import type { StoredDocument } from './Documents.js'
import type { Lookups } from './Lookups.js'

/**
 * An instance being edited (dataset.md DS-18.7–18.11, DS-18.14): one revision of a neuron, or a new one, with the
 * edits an author made to it and the theoretical neurons it holds. It lives in memory only (DS-18.6): an edit stores
 * nothing and no other instance sees it, until it is saved as a whole.
 */

/** A theoretical neuron (DS-18.8): a draft of a definition, held by one relation of its owner, with a key of its own. */
interface DraftEdit {
  readonly draft: true
  readonly definition: string
  /** What relations hold until it is saved and has an id: a `data:` id that no neuron has. */
  readonly key: string
  readonly fields: Map<string, Edit>
}

type Edit = Json | DraftEdit

/** A theoretical neuron as an edit: each draft it holds a theoretical neuron of its own, with a key. */
function draftEdit(draft: Draft): DraftEdit {
  const fields = new Map<string, Edit>()
  for (const [name, value] of Object.entries(draft.fields)) fields.set(name, value instanceof Draft ? draftEdit(value) : value)
  return { draft: true, definition: draft.definition, key: generateId('data').id, fields }
}

/** A copy of an edit, with keys of its own. */
function copyEdit(edit: Edit): Edit {
  if (!isDraft(edit)) return edit
  return { draft: true, definition: edit.definition, key: generateId('data').id, fields: new Map([...edit.fields].map(([name, inner]) => [name, copyEdit(inner)])) }
}

const isDraft = (edit: Edit | undefined): edit is DraftEdit => edit !== null && typeof edit === 'object' && !Array.isArray(edit) && (edit as Partial<DraftEdit>).draft === true
const isObject = (value: unknown): value is JsonObject => value !== null && typeof value === 'object' && !Array.isArray(value)

/** Keys only the core sets (DS-20.3). */
const CORE_SET = new Set(['@created_at', '@deleted_at', '@position', '@logs'])
/** Keys of a declaration that are not target conditions (DS-14.8, DS-15.2). */
const DECLARATION_KEYS = new Set(['@extends', '@nullable', '@default', '@label', '@was'])

/** What an edited instance reads: the neuron instance of its content, and what of it is theoretical (DS-18.7). */
export interface EditedInstance {
  /** The instance of its content, stored values and edits together, read through its definitions. */
  readonly instance: NeuronInstance
  /** Whether it is a new neuron, with no id and no revision yet (DS-18.8). */
  readonly isNew: boolean
  /** The paths of its theoretical content: each edited field, and each field of a theoretical neuron (DS-18.7). */
  readonly theoretical: readonly string[]
  /** Each theoretical neuron, by the path of the relation that holds it. */
  readonly drafts: Readonly<Record<string, NeuronInstance>>
  /** Each edit, by its path: the value set, or the own form of a theoretical neuron. */
  readonly edits: Readonly<Record<string, Json>>
}

/** What a saving would do (DS-18.14): the neurons it would create, and the stored values it would replace. */
export interface SavePlan {
  readonly create: readonly { readonly path: string; readonly definition: string; readonly values: JsonObject }[]
  readonly replace: readonly { readonly field: string; readonly old: Json | undefined; readonly value: Json }[]
}

/** What adapting gave way (DS-18.11): each edit that a newer revision replaced, with its value. */
export interface Adapted {
  readonly rev: string
  readonly gaveWay: readonly { readonly path: string; readonly value: Json }[]
}

export type EditResult = { readonly ok: true } | { readonly ok: false; readonly refusals: readonly Refusal[] }

export class Editing {
  private base: StoredDocument | undefined
  private readonly definition: string
  private readonly key: string
  private readonly edits = new Map<string, Edit>()
  /**
   * The theoretical neurons its outdated relations read (DS-14.19), by field, as they were when it opened. One is
   * part of its content, saved with it (DS-14.21), and is not an edit until an author changes it.
   */
  private readonly outdated = new Map<string, DraftEdit>()

  constructor(
    private readonly store: () => DocumentStore,
    private readonly lookups: () => Lookups,
    private readonly writer: () => Writer,
    base: StoredDocument | undefined,
    definition: string,
  ) {
    this.base = base
    this.definition = base === undefined ? definition : ((base['@extends'] as string | undefined) ?? 'core:neuron')
    this.key = base?._id ?? generateId('data').id
  }

  /** The id of its neuron, or null while it is new. */
  get id(): string | null {
    return this.base?._id ?? null
  }

  /** The revision it started from, or null while it is new (DS-18.18). */
  get rev(): string | null {
    return this.base?._rev ?? null
  }

  /** Whether it holds any edit (DS-18.9). */
  get edited(): boolean {
    return [...this.edits].some(([name, edit]) => this.outdated.get(name) !== edit)
  }

  /**
   * Reads the revision it starts from: each outdated relation that reads a draft holds that theoretical neuron
   * (DS-14.19, DS-18.7). Called when it opens, and again whenever it starts from another revision.
   */
  async open(): Promise<void> {
    for (const [name, draft] of this.outdated) if (this.edits.get(name) === draft) this.edits.delete(name)
    this.outdated.clear()
    if (this.base === undefined) return
    const reading = await Reading.start(this.reader(), [this.base], this.lookups(), [], this.store().locals)
    const thing = await reading.neuron(this.base._id)
    for (const [name, read] of thing?.judged.values ?? []) {
      if (read.from !== 'outdated' || !(read.draft instanceof Draft) || this.edits.has(name)) continue
      const edit = draftEdit(read.draft)
      this.outdated.set(name, edit)
      this.edits.set(name, edit)
    }
  }

  /** The keys of the neurons its content is read as: itself, then its theoretical neurons, for a UI to read it with (DS-18.7). */
  get keys(): readonly string[] {
    return [this.key, ...this.drafts().map((one) => one.edit.key)]
  }

  /**
   * Sets a field, or a field of a theoretical neuron it holds at any depth, as `boss.name` (DS-18.9). The value is
   * parsed when it is set (DS-19.5, DS-19.19); one that is refused leaves the content as it was. A relation set to an
   * object holds a theoretical neuron of its target, which takes the relation's target conditions for the fields it
   * does not set (DS-19.19); set to an id or to `null`, it drops the one it held. A neuron named by an id is edited on
   * its own (DS-18.13).
   */
  async set(path: string, value: unknown): Promise<EditResult> {
    const reading = await this.reading()
    const walked = this.walk(reading, path)
    if ('refusals' in walked) return walked
    const { fields, shape, name, at } = walked
    const field = shape.get(name)
    if (field === undefined) return failed(refusal('unknown_key', 'DS-19.4', at, { key: name }))
    if (CORE_SET.has(name)) return failed(refusal('not_allowed', 'DS-20.3', at, { rule: 'DS-20.3' }))
    const parsed = await this.parseInto(reading, field, value, at)
    if ('refusals' in parsed) return parsed
    // a theoretical neuron of an outdated relation that an author changes becomes an edit (DS-18.9)
    const top = at[0] as string
    const implied = this.outdated.get(top)
    if (implied !== undefined && this.edits.get(top) === implied) {
      const copy = copyEdit(implied) as DraftEdit
      this.edits.set(top, copy)
      if (at.length > 1) return this.set(path, value)
    }
    fields.set(name, parsed.edit)
    return { ok: true }
  }

  /** Drops the edit at a path, or every edit (DS-18.9): the content reads as stored again. */
  discard(path?: string): void {
    if (path === undefined) {
      this.edits.clear()
      for (const [name, draft] of this.outdated) this.edits.set(name, draft)
      return
    }
    if (!path.includes('.') && this.outdated.has(path)) {
      this.edits.set(path, this.outdated.get(path) as DraftEdit)
      return
    }
    const parts = path.split('.')
    let fields = this.edits
    for (const part of parts.slice(0, -1)) {
      const next = fields.get(part)
      if (!isDraft(next)) return
      fields = next.fields
    }
    fields.delete(parts.at(-1) as string)
  }

  /** Its content as it reads: stored values with its edits and its theoretical neurons (DS-18.7). */
  async read(): Promise<EditedInstance> {
    const documents = this.documents()
    const reading = await Reading.start(this.reader(), documents as unknown as StoredDocument[], this.lookups(), [], this.store().locals)
    const things = new Map(await Promise.all(documents.map(async (document) => [document._id, await reading.settled(document as unknown as StoredDocument)] as const)))
    const instance = await instanceOf(reading, things.get(this.key) as NeuronThing)
    const drafts: Record<string, NeuronInstance> = {}
    for (const one of this.drafts()) drafts[one.path] = await instanceOf(reading, things.get(one.edit.key) as NeuronThing)
    return { instance, isNew: this.base === undefined, theoretical: this.theoretical(), drafts, edits: this.flatEdits() }
  }

  /**
   * Its content as documents, for a reading or a UI to read it as if it were stored (DS-18.7): the neuron with its
   * edits, then each theoretical neuron, whose relations hold their keys.
   */
  documents(): JsonObject[] {
    const owner: JsonObject = {
      ...((this.base as unknown as JsonObject | undefined) ?? { _id: this.key, _rev: '', '@extends': this.definition, '@created_at': new Date().toISOString() }),
      ...this.ownForm(this.edits),
    }
    const drafts = this.drafts().map((one) => ({ _id: one.edit.key, _rev: '', '@extends': one.edit.definition, '@created_at': new Date().toISOString(), ...this.ownForm(one.edit.fields) }))
    return [owner, ...drafts]
  }

  /** What saving would do (DS-18.14): the neurons it would create, and each stored value it would replace with its old one. */
  async plan(): Promise<SavePlan> {
    const create = this.drafts()
      .reverse()
      .map((one) => ({ path: one.path, definition: one.edit.definition, values: this.ownForm(one.edit.fields, true) }))
    const replace = [...this.edits].map(([field, edit]) => ({ field, old: this.base?.[field] as Json | undefined, value: isDraft(edit) ? this.ownForm(edit.fields, true) : edit }))
    return { create, replace }
  }

  /** Whether the neuron has a newer revision in the copy than the one it started from (DS-18.11). */
  async behind(): Promise<boolean> {
    if (this.base === undefined) return false
    const current = await this.store().get(this.base._id, false)
    return current === undefined || current._rev !== this.base._rev
  }

  /**
   * Saves it as a whole (DS-18.10): refused when it is behind (DS-18.18), and else every theoretical neuron created,
   * the deepest first, and the edits stored, or nothing at all. Saved, it starts again from the new revision.
   */
  async save(): Promise<NeuronInstance> {
    // with nothing edited, an existing neuron is saved as it is: no write, no new revision
    if (this.base !== undefined && this.edits.size === 0) {
      const current = await this.store().get(this.base._id, false)
      if (current !== undefined && current._rev === this.base._rev) {
        const reading = await Reading.start(this.reader(), [current], this.lookups(), [], this.store().locals)
        // an outdated value of its own is replaced when an author saves it (DS-14.21)
        const thing = await reading.settled(current)
        if (![...thing.judged.values.values()].some((read) => read.from === 'outdated' && read.dangling !== true)) return instanceOf(reading, thing)
      }
    }
    await this.ownLists()
    const drafts: SaveDraft[] = this.drafts()
      .reverse()
      .map((one) => ({ key: one.edit.key, path: one.path.split('.'), definition: one.edit.definition, values: this.ownForm(one.edit.fields) }))
    const saved = await this.writer().save({ id: this.base?._id ?? null, rev: this.base?._rev ?? null, definition: this.definition, values: this.ownForm(this.edits) }, drafts)
    this.base = saved.stored
    this.edits.clear()
    this.outdated.clear()
    await this.open()
    return saved
  }

  /**
   * Adapts it to the neuron's current revision (DS-18.11): it keeps its edits to the fields whose stored value is the
   * same in both, and the others give way, a theoretical neuron with the relation that held it. Each one that gave
   * way is reported with its value.
   */
  async adapt(): Promise<Adapted> {
    if (this.base === undefined) return { rev: '', gaveWay: [] }
    const current = await this.store().get(this.base._id, false)
    if (current === undefined || current._rev === this.base._rev) return { rev: this.base._rev, gaveWay: [] }
    const gaveWay: { path: string; value: Json }[] = []
    for (const [field, edit] of [...this.edits]) {
      if (canonicalJson((this.base[field] ?? null) as Json) === canonicalJson((current[field] ?? null) as Json)) continue
      // a theoretical neuron no author changed is read again from the new revision, and gives nothing way
      if (this.outdated.get(field) !== edit) gaveWay.push({ path: field, value: isDraft(edit) ? this.ownForm(edit.fields, true) : edit })
      this.edits.delete(field)
    }
    this.base = current
    await this.open()
    return { rev: current._rev, gaveWay }
  }

  /**
   * DS-19.10, DS-22.13: a required relation that neither the edits nor the stored neuron set is parsed as null, which
   * its target reads with its `core:null` key, such as a list, so the neuron saved without one gets one of its own.
   */
  private async ownLists(): Promise<void> {
    const reading = await this.reading()
    const visit = async (fields: Map<string, Edit>, definition: string, key: string, base: StoredDocument | undefined): Promise<void> => {
      const thing = this.thing(reading, key, definition, base)
      for (const field of thing.judged.fields.values()) {
        if (field.kind !== 'relation' || field.name.startsWith('@') || field.declaration['@nullable'] === true || fields.has(field.name)) continue
        const held = base?.[field.name]
        if (held !== undefined && held !== null) continue
        const parsed = await reading.parser.field(null, field, { partial: true })
        if (parsed.ok && parsed.value instanceof Draft) fields.set(field.name, draftEdit(parsed.value))
      }
      for (const edit of [...fields.values()]) if (isDraft(edit)) await visit(edit.fields, edit.definition, edit.key, undefined)
    }
    await visit(this.edits, this.definition, this.key, this.base)
  }

  /** The fields and the shape of the neuron a path leads to, through the theoretical neurons it holds. */
  private walk(reading: Reading, path: string): { fields: Map<string, Edit>; shape: ReadonlyMap<string, Field>; name: string; at: string[] } | { ok: false; refusals: readonly Refusal[] } {
    const parsed = parseMemberPath(path)
    if (!parsed.ok || parsed.value.length === 0 || parsed.value.some((segment) => segment.call !== undefined || segment.indexes.length > 0)) {
      return failed(refusal('not_valid', 'DS-16.16', [], { path, reason: 'a path of fields' }))
    }
    const names = parsed.value.map((segment) => segment.name)
    let fields = this.edits
    let thing = this.thing(reading, this.key, this.definition, this.base)
    for (const [index, name] of names.slice(0, -1).entries()) {
      const at = names.slice(0, index + 1)
      const edit = fields.get(name)
      if (isDraft(edit)) {
        fields = edit.fields
        thing = this.thing(reading, edit.key, edit.definition, undefined)
        continue
      }
      const stored = edit ?? (this.base?.[name] as Json | undefined) ?? null
      // a neuron named by its id is edited and saved on its own (DS-18.13)
      if (typeof stored === 'string' && idForm(stored) === 'data') return failed(refusal('not_allowed', 'DS-18.13', at, { rule: 'DS-18.13', id: stored }))
      return failed(refusal('not_valid', 'DS-18.9', at, { reason: 'no theoretical neuron there' }))
    }
    return { fields, shape: thing.judged.fields, name: names.at(-1) as string, at: names }
  }

  /** A neuron as its shape reads, for the fields an edit sets. */
  private thing(reading: Reading, key: string, definition: string, base: StoredDocument | undefined): NeuronThing {
    return reading.thingOf((base ?? { _id: key, _rev: '', '@extends': definition }) as StoredDocument)
  }

  /**
   * A value parsed into a field (DS-19.5, DS-19.19), as an edit: through the conversions of its definitions, so a
   * relation set to `"Ana"` holds a theoretical employee named Ana when `employee` reads strings. A theoretical
   * neuron MAY lack required fields until it is saved (DS-18.8).
   */
  private async parseInto(reading: Reading, field: Field, value: unknown, at: readonly string[]): Promise<{ edit: Edit } | { ok: false; refusals: readonly Refusal[] }> {
    const located = (refusals: readonly Refusal[]) => failed(...refusals.map((one) => ({ ...one, at: [...at, ...one.at] })))
    if (field.kind === 'relation' && isObject(value) && typeof value['id'] === 'string' && Array.isArray(value['chain']) && isObject(value['stored'])) {
      // an instance of the target gives its id (DS-19.19)
      const chain = value['chain'] as Json[]
      return field.type === 'core:neuron' || chain.includes(field.type) ? { edit: value['id'] } : located([refusal('missing_target', 'DS-12.8', [], { id: value['id'], reason: 'does_not_implement' })])
    }
    if (field.kind === 'relation' && value === null && field.declaration['@nullable'] !== true) return located([refusal('required', 'DS-15.5', [], { field: field.name })])
    const parsed = await reading.parser.field(value, field, { partial: true })
    if (!parsed.ok) return located(parsed.refusals)
    return { edit: parsed.value instanceof Draft ? draftEdit(parsed.value) : parsed.value }
  }

  /** The own form of edits: values as they are, and each theoretical neuron by its key, or by its own form when `nested`. */
  private ownForm(fields: ReadonlyMap<string, Edit>, nested = false): JsonObject {
    const form: Record<string, Json> = {}
    for (const [name, edit] of fields) form[name] = isDraft(edit) ? (nested ? this.ownForm(edit.fields, true) : edit.key) : edit
    return form
  }

  /** Every theoretical neuron it holds, with the path of the relation that holds it, the outermost first. */
  private drafts(): { path: string; edit: DraftEdit }[] {
    const found: { path: string; edit: DraftEdit }[] = []
    const visit = (fields: ReadonlyMap<string, Edit>, prefix: string): void => {
      for (const [name, edit] of fields) {
        if (!isDraft(edit)) continue
        const path = prefix === '' ? name : `${prefix}.${name}`
        found.push({ path, edit })
        visit(edit.fields, path)
      }
    }
    visit(this.edits, '')
    return found
  }

  private theoretical(): string[] {
    const paths: string[] = []
    const visit = (fields: ReadonlyMap<string, Edit>, prefix: string): void => {
      for (const [name, edit] of fields) {
        const path = prefix === '' ? name : `${prefix}.${name}`
        paths.push(path)
        if (isDraft(edit)) visit(edit.fields, path)
      }
    }
    visit(this.edits, '')
    return paths
  }

  private flatEdits(): Record<string, Json> {
    return Object.fromEntries([...this.edits].map(([name, edit]) => [name, isDraft(edit) ? this.ownForm(edit.fields, true) : edit]))
  }

  private reader(): (id: string) => Promise<StoredDocument | undefined> {
    return async (id) => this.store().get(id, false)
  }

  private async reading(): Promise<Reading> {
    return Reading.start(this.reader(), this.documents() as unknown as StoredDocument[], this.lookups(), [], this.store().locals)
  }
}

function failed(...refusals: Refusal[]): { ok: false; refusals: readonly Refusal[] } {
  return { ok: false, refusals }
}
