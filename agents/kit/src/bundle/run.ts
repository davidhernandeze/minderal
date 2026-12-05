import { CapabilityUnavailableError, DocumentConflictError, listEntryId, NeuronRefusedError, singletonId, type Core, type Json, type JsonObject, type NeuronInstance, type PathStep } from '@minderal/core'
import { mapStrings } from '../json.js'
import { explainRefusal, type ExplainedRefusal } from '../refusals.js'
import { REF } from './compile.js'
import type { Step } from './compile.js'
import type { AddOp, BundleOp, CreateOp, DeleteOp, MoveOp, OpKind, Place, RemoveOp, RestoreOp, UpdateOp } from './types.js'

/** The app neuron (DS-1.10). */
export const APP_ID = singletonId('core:app')

/** A step that was written: the neuron it made or changed. */
export interface Written {
  readonly index: number
  readonly kind: OpKind
  readonly id: string
  readonly ref?: string
  readonly deferred?: true
}

/** A step the core refused, or that failed: where in the bundle, and why. */
export interface StepFailure {
  readonly index: number
  readonly kind: OpKind
  readonly deferred: boolean
  /** The refusals, each with its path in the bundle: `[index, "values", …]`. */
  readonly refusals: readonly ExplainedRefusal[]
  /** For a failure that is no refusal: what went wrong. */
  readonly message: string | null
}

/** How to undo one write: what compensation does, in reverse order, when an apply fails half-way. */
export type Undo =
  | { readonly kind: 'created'; readonly id: string }
  | { readonly kind: 'updated'; readonly id: string; readonly before: JsonObject }
  | { readonly kind: 'added'; readonly list: string; readonly item: string }
  | { readonly kind: 'removed'; readonly list: string; readonly item: string }
  | { readonly kind: 'deleted'; readonly id: string }
  | { readonly kind: 'restored'; readonly id: string }
  | { readonly kind: 'moved'; readonly id: string }

export interface RunOptions {
  /** Maps a revision the bundle gives to the one to write from (a scratch copy's). */
  readonly revOf?: (id: string, rev: string) => string
  /** Keep going after a failure, skipping what depends on it: a dry run, to find every problem at once. */
  readonly continueOnFailure?: boolean
  /** Called before each step: tests use it to fail on purpose. */
  readonly beforeStep?: (step: Step, position: number) => void | Promise<void>
}

export interface RunResult {
  readonly ok: boolean
  /** Each reference and the id it got. */
  readonly ids: Readonly<Record<string, string>>
  readonly written: readonly Written[]
  readonly failures: readonly StepFailure[]
  readonly skipped: readonly { readonly index: number; readonly reason: string }[]
  readonly undo: readonly Undo[]
}

/** Runs compiled steps against a core, in order, through the dataset's author API only (DS-3.8). */
export async function runSteps(core: Core, steps: readonly Step[], options: RunOptions = {}): Promise<RunResult> {
  const ids = new Map<string, string>([['$app', APP_ID]])
  const written: Written[] = []
  const failures: StepFailure[] = []
  const skipped: { index: number; reason: string }[] = []
  const undo: Undo[] = []
  const failedRefs = new Set<string>()
  // the revision each neuron had when the bundle first wrote it, and the one it has since
  const firstRev = new Map<string, string>()
  const latestRev = new Map<string, string>()
  const refOf = new Map<string, string>()

  const resolve = async (ref: string): Promise<string | undefined> => {
    const known = ids.get(ref)
    if (known !== undefined) return known
    if (ref === '$home') {
      const home = await homeListOf(core)
      if (home !== undefined) ids.set('$home', home)
      return home
    }
    return undefined
  }
  const substitute = async (value: Json): Promise<Json> => {
    const wanted = new Set<string>()
    mapStrings(value, (text) => {
      if (REF.test(text)) wanted.add(text)
      return text
    })
    for (const ref of wanted) if ((await resolve(ref)) === undefined) throw new MissingRef(ref)
    return mapStrings(value, (text) => (REF.test(text) ? ids.get(text)! : text.startsWith('$$') ? text.slice(1) : text))
  }
  const revFor = async (id: string, given: string | undefined): Promise<string> => {
    if (given !== undefined) {
      // two operations of one bundle on one neuron both start from the revision it had before the bundle
      if (firstRev.get(id) === given && latestRev.has(id)) return latestRev.get(id)!
      return options.revOf?.(id, given) ?? given
    }
    const neuron = await core.dataset.read(id)
    if (neuron === undefined) throw new NeuronRefusedError(`read ${id}`, [{ code: 'missing_target', rule: 'DS-18.18', at: [], values: { id } }])
    return neuron.rev
  }
  const wrote = (neuron: NeuronInstance, before?: string) => {
    if (before !== undefined && !firstRev.has(neuron.id)) firstRev.set(neuron.id, before)
    latestRev.set(neuron.id, neuron.rev)
  }

  for (const [position, step] of steps.entries()) {
    const blocked = step.uses.find((ref) => failedRefs.has(ref))
    if (blocked !== undefined) {
      skipped.push({ index: step.index, reason: `${blocked} was not created` })
      if (step.kind === 'create' && !step.deferred && (step.op as CreateOp).ref !== undefined) failedRefs.add((step.op as CreateOp).ref!)
      continue
    }
    try {
      await options.beforeStep?.(step, position)
      const op = (await substitute(withoutRef(step.op) as unknown as Json)) as unknown as BundleOp
      switch (step.kind) {
        case 'create': {
          const created = op as CreateOp
          const ref = (step.op as CreateOp).ref
          const neuron = await core.dataset.create(created.create, created.values ?? {}, { ...(created.as === undefined ? {} : { as: created.as }), ...(created.place === undefined ? {} : { place: created.place as Place }) })
          wrote(neuron)
          undo.push({ kind: 'created', id: neuron.id })
          if (ref !== undefined) {
            ids.set(ref, neuron.id)
            refOf.set(neuron.id, ref)
          }
          written.push({ index: step.index, kind: 'create', id: neuron.id, ...(ref === undefined ? {} : { ref }) })
          if (created.in !== undefined) {
            try {
              await core.dataset.add(created.in, neuron.id)
            } catch (error) {
              throw error instanceof NeuronRefusedError ? new InRefusal(error) : error
            }
            undo.push({ kind: 'added', list: created.in, item: neuron.id })
          }
          break
        }
        case 'update': {
          const update = op as UpdateOp
          const rev = await revFor(update.update, update.rev)
          const before = await core.dataset.read(update.update)
          const neuron = await core.dataset.update(update.update, rev, update.values, update.place === undefined ? {} : { place: update.place as Place })
          wrote(neuron, update.rev)
          undo.push({ kind: 'updated', id: neuron.id, before: previousValues(before?.stored as JsonObject | undefined, update.values) })
          written.push({ index: step.index, kind: 'update', id: neuron.id, ...(step.deferred ? { deferred: true as const } : {}) })
          break
        }
        case 'add': {
          const add = op as AddOp
          const entry = await core.dataset.add(add.add, add.item, add.place === undefined ? {} : { place: add.place as Place })
          undo.push({ kind: 'added', list: add.add, item: add.item })
          written.push({ index: step.index, kind: 'add', id: entry.id })
          break
        }
        case 'remove': {
          const remove = op as RemoveOp
          await core.dataset.remove(remove.remove, remove.item)
          undo.push({ kind: 'removed', list: remove.remove, item: remove.item })
          written.push({ index: step.index, kind: 'remove', id: listEntryId(remove.remove, remove.item) })
          break
        }
        case 'move': {
          const move = op as MoveOp
          const rev = await revFor(move.move, move.rev)
          const neuron = await core.dataset.move(move.move, rev, move.place as Place)
          wrote(neuron, move.rev)
          undo.push({ kind: 'moved', id: neuron.id })
          written.push({ index: step.index, kind: 'move', id: neuron.id })
          break
        }
        case 'delete': {
          const remove = op as DeleteOp
          const rev = await revFor(remove.delete, remove.rev)
          const neuron = await core.dataset.delete(remove.delete, rev)
          if (neuron !== undefined) wrote(neuron, remove.rev)
          undo.push({ kind: 'deleted', id: remove.delete })
          written.push({ index: step.index, kind: 'delete', id: remove.delete })
          break
        }
        case 'restore': {
          const restore = op as RestoreOp
          const rev = await revFor(restore.restore, restore.rev)
          const neuron = await core.dataset.restore(restore.restore, rev)
          wrote(neuron, restore.rev)
          undo.push({ kind: 'restored', id: neuron.id })
          written.push({ index: step.index, kind: 'restore', id: neuron.id })
          break
        }
      }
    } catch (error) {
      failures.push(failureOf(step, error, refOf))
      if (step.kind === 'create' && !step.deferred && (step.op as CreateOp).ref !== undefined && !ids.has((step.op as CreateOp).ref!)) failedRefs.add((step.op as CreateOp).ref!)
      if (options.continueOnFailure !== true) break
    }
  }
  const named: Record<string, string> = {}
  for (const [ref, id] of ids) if (ref !== '$app' && ref !== '$home') named[ref] = id
  return { ok: failures.length === 0, ids: named, written, failures, skipped, undo }
}

/** The list holding the widgets of the app's home: app neuron → its `core:neuron` → that neuron's `core:list` (DS-28.6). */
export async function homeListOf(core: Core): Promise<string | undefined> {
  const app = await core.dataset.read(APP_ID)
  const home = app?.stored['core:neuron']
  if (typeof home !== 'string') return undefined
  const list = (await core.dataset.read(home))?.stored['core:list']
  return typeof list === 'string' ? list : undefined
}

/** The core refused to add a new neuron to the list its create names in `in`. */
class InRefusal extends Error {
  constructor(readonly refused: NeuronRefusedError) {
    super(refused.message)
  }
}

class MissingRef extends Error {
  constructor(readonly ref: string) {
    super(ref === '$home' ? "$home: the app neuron's home holds no list (DS-28.6)" : `${ref} has no id`)
  }
}

function withoutRef(op: BundleOp): BundleOp {
  if (!Object.hasOwn(op, 'ref')) return op
  const { ref: _ref, ...rest } = op as CreateOp
  return rest as BundleOp
}

/** The values a later update would put back: what the neuron held at each key the update sets, null where none. */
function previousValues(stored: JsonObject | undefined, values: JsonObject): JsonObject {
  const before: Record<string, Json> = {}
  for (const key of Object.keys(values)) before[key] = stored !== undefined && Object.hasOwn(stored, key) ? (stored[key] as Json) : null
  return before
}

function failureOf(step: Step, error: unknown, refOf: ReadonlyMap<string, string>): StepFailure {
  const base = { index: step.index, kind: step.kind, deferred: step.deferred }
  // paths name the references the bundle used, not the ids they got
  const named = (at: readonly PathStep[]): PathStep[] => at.map((part) => (typeof part === 'string' ? (refOf.get(part) ?? part) : part))
  if (error instanceof InRefusal) return { ...base, refusals: error.refused.refusals.map((refusal) => explainRefusal(refusal, [step.index, 'in'])), message: 'It was created, but not added to the list "in" names.' }
  if (error instanceof NeuronRefusedError) {
    const prefix: PathStep[] = step.kind === 'create' || step.kind === 'update' ? [step.index, 'values'] : [step.index]
    return { ...base, refusals: error.refusals.map((refusal) => explainRefusal(refusal, [...prefix, ...named(refusal.at)])), message: null }
  }
  if (error instanceof DocumentConflictError) return { ...base, refusals: [], message: 'Its revision moved while writing: read the neuron again and retry.' }
  if (error instanceof CapabilityUnavailableError) return { ...base, refusals: [], message: `${error.message}: the main node, or every node holding the data, is offline.` }
  if (error instanceof MissingRef) return { ...base, refusals: [], message: error.message }
  return { ...base, refusals: [], message: error instanceof Error ? error.message : String(error) }
}

