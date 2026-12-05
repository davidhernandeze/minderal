import type { Core } from '@minderal/core'
import { checkBundle, type CheckReport } from './check.js'
import { compileBundle, type Step } from './compile.js'
import { runSteps, type StepFailure, type Undo, type Written } from './run.js'
import { snapshotOf } from './scratch.js'
import type { CompileError } from './types.js'

export interface ApplyOptions {
  /** Check in a scratch copy first, and write nothing unless it is OK (default true). */
  readonly check?: boolean
  /** The snapshot hash a check reported: when the dataset moved since, the report says so (the check runs again anyway). */
  readonly expectSnapshot?: string
  /** Called before each step of the real run: tests use it to fail on purpose. */
  readonly beforeStep?: (step: Step, position: number) => void | Promise<void>
}

export interface ApplyReport {
  /** Every step was written to the dataset. */
  readonly applied: boolean
  readonly summary: string
  readonly compile_errors: readonly CompileError[]
  /** The check it ran first, or null. When it is not OK, nothing was written. */
  readonly check: CheckReport | null
  readonly dataset_changed: boolean
  /** Each reference and the id it got in the dataset. */
  readonly ids: Readonly<Record<string, string>>
  readonly written: readonly Written[]
  readonly failure: StepFailure | null
  /** On a failure: what compensation undid, and what it could not. */
  readonly undone: readonly Undo[]
  readonly not_undone: readonly { readonly undo: Undo; readonly reason: string }[]
}

/**
 * Applies a bundle (agents.md, Stage 3.3): checks it on a fresh snapshot, then writes its steps in order. The core has
 * no write of several neurons at once for authors, so a step refused half-way (the dataset changed between the check
 * and the write) is compensated: what the bundle created is deleted and purged, updates are put back, deletions
 * restored, in reverse order; whatever could not be undone is reported.
 */
export async function applyBundle(core: Core, input: unknown, options: ApplyOptions = {}): Promise<ApplyReport> {
  const compiled = compileBundle(input)
  const empty = { ids: {}, written: [], failure: null, undone: [], not_undone: [] }
  if (compiled.errors.length > 0) return { ...empty, applied: false, summary: `Not applied: ${compiled.errors.length} compile error(s)`, compile_errors: compiled.errors, check: null, dataset_changed: false }
  let check: CheckReport | null = null
  let changed = false
  if (options.check !== false) {
    const snapshot = await snapshotOf(core)
    changed = options.expectSnapshot !== undefined && options.expectSnapshot !== snapshot.hash
    check = await checkBundle(core, input, { snapshot })
    if (!check.ok) return { ...empty, applied: false, summary: `Not applied: the check is not OK (${check.summary})`, compile_errors: [], check, dataset_changed: changed }
  }
  const result = await runSteps(core, compiled.steps, options.beforeStep === undefined ? {} : { beforeStep: options.beforeStep })
  if (result.ok) {
    return { applied: true, summary: `Applied: ${result.written.length} step(s) written`, compile_errors: [], check, dataset_changed: changed, ids: result.ids, written: result.written, failure: null, undone: [], not_undone: [] }
  }
  const { undone, notUndone } = await compensate(core, result.undo)
  const failure = result.failures[0] ?? null
  return {
    applied: false,
    summary: `Not applied: step ${failure?.index ?? '?'} (${failure?.kind ?? '?'}) failed after ${result.written.length} write(s); ${undone.length} undone${notUndone.length > 0 ? `, ${notUndone.length} NOT undone` : ''}`,
    compile_errors: [],
    check,
    dataset_changed: changed,
    ids: {},
    written: result.written,
    failure,
    undone,
    not_undone: notUndone,
  }
}

/** Undoes writes in reverse order, as far as it can. */
export async function compensate(core: Core, log: readonly Undo[]): Promise<{ undone: Undo[]; notUndone: { undo: Undo; reason: string }[] }> {
  const undone: Undo[] = []
  const notUndone: { undo: Undo; reason: string }[] = []
  const created = new Set(log.filter((undo) => undo.kind === 'created').map((undo) => (undo as { id: string }).id))
  for (const undo of [...log].reverse()) {
    try {
      switch (undo.kind) {
        case 'created': {
          const neuron = await core.dataset.read(undo.id)
          if (neuron === undefined) break
          const deleted = neuron.deleted ? neuron : await core.dataset.delete(undo.id, neuron.rev)
          const rev = deleted?.rev ?? (await core.dataset.read(undo.id))?.rev
          if (rev === undefined) break
          try {
            await core.dataset.purge(undo.id, rev)
          } catch (error) {
            notUndone.push({ undo, reason: `deleted, but not purged: ${(error as Error).message}` })
            continue
          }
          break
        }
        case 'added':
          // purging an item purges its entries (DS-22.11)
          if (created.has(undo.item) || created.has(undo.list)) break
          await core.dataset.remove(undo.list, undo.item)
          break
        case 'removed':
          await core.dataset.add(undo.list, undo.item)
          notUndone.push({ undo, reason: 'added back at the end of the list: its place is not kept' })
          continue
        case 'updated': {
          if (created.has(undo.id)) break
          const neuron = await core.dataset.read(undo.id)
          if (neuron === undefined) throw new Error('it is gone')
          await core.dataset.update(undo.id, neuron.rev, undo.before)
          break
        }
        case 'deleted': {
          if (created.has(undo.id)) break
          const neuron = await core.dataset.read(undo.id)
          if (neuron === undefined) throw new Error('it is gone')
          if (neuron.deleted) await core.dataset.restore(undo.id, neuron.rev)
          break
        }
        case 'restored': {
          const neuron = await core.dataset.read(undo.id)
          if (neuron !== undefined && !neuron.deleted) await core.dataset.delete(undo.id, neuron.rev)
          break
        }
        case 'moved':
          if (created.has(undo.id)) break
          notUndone.push({ undo, reason: 'a move is not undone: its place before is not kept' })
          continue
      }
      undone.push(undo)
    } catch (error) {
      notUndone.push({ undo, reason: (error as Error).message })
    }
  }
  return { undone, notUndone }
}
