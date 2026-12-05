import { NeuronRefusedError, type Core, type JsonObject } from '@minderal/core'
import { preview, type UiProblem } from '../preview.js'
import { explainRefusal, type ExplainedRefusal } from '../refusals.js'
import { queriesIn } from './lints.js'
import type { Written } from './run.js'

/** What drawing and querying the result showed: every element that left something out or failed, every refused query. */
export interface SmokeReport {
  readonly ui: readonly (UiProblem & { readonly at: string; readonly ref: string | null })[]
  readonly queries: readonly { readonly id: string; readonly ref: string | null; readonly ok: boolean; readonly rows: number; readonly refusals: readonly ExplainedRefusal[] }[]
  /** The app as text, after the run (`ui_preview`). */
  readonly app: string
}

/** A neuron with no `core:ui` of its own, such as a bare list: shown by what holds it, never alone (DS-16.15). */
function hasNoUi(problem: UiProblem): boolean {
  return problem.path === '' && problem.kind === 'error' && problem.refusals.length === 1 && problem.refusals[0]!.code === 'not_valid' && problem.refusals[0]!.values['key'] === 'core:ui' && problem.refusals[0]!.values['reason'] === 'no such key'
}

/**
 * Draws the app and the UI of every neuron a run created (DS-23.10–23.13: what an element leaves out or fails on is
 * reported, never thrown), and runs every query they hold.
 */
export async function smoke(core: Core, written: readonly Written[], options: { readonly maxNeurons?: number } = {}): Promise<SmokeReport> {
  const ui: (UiProblem & { at: string; ref: string | null })[] = []
  const app = await preview(core, undefined, { follow: 3, items: 5, maxLines: 120 })
  for (const problem of app.problems) ui.push({ ...problem, at: 'app', ref: null })
  const queries: SmokeReport['queries'][number][] = []
  const created = written.filter((one) => one.kind === 'create').slice(0, options.maxNeurons ?? 40)
  for (const one of created) {
    const neuron = await core.dataset.read(one.id)
    if (neuron === undefined || neuron.deleted) continue
    try {
      const shown = await preview(core, one.id, { follow: 1, items: 3, maxLines: 80 })
      for (const problem of shown.problems) if (!hasNoUi(problem)) ui.push({ ...problem, at: one.id, ref: one.ref ?? null })
    } catch (error) {
      ui.push({ kind: 'error', thing: one.id, ui: null, path: '', refusals: error instanceof NeuronRefusedError ? error.refusals.map((refusal) => explainRefusal(refusal)) : [], at: one.id, ref: one.ref ?? null })
    }
    for (const query of queriesIn(neuron.stored as JsonObject)) {
      try {
        const result = await core.dataset.query(query, { at: one.id })
        queries.push({ id: one.id, ref: one.ref ?? null, ok: true, rows: result.ids.length, refusals: [] })
      } catch (error) {
        queries.push({ id: one.id, ref: one.ref ?? null, ok: false, rows: 0, refusals: error instanceof NeuronRefusedError ? error.refusals.map((refusal) => explainRefusal(refusal)) : [explainRefusal({ code: 'not_valid', rule: 'DS-25.1', at: [], values: { message: (error as Error).message } })] })
      }
    }
  }
  return { ui, queries, app: app.text }
}
