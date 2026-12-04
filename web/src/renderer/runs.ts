import type { Core, Json, Refusal, RunReport } from '@minderal/core'
import { inject, ref, type InjectionKey, type Ref } from 'vue'
import { saveAll } from './useFieldSave'

/**
 * Events that run steps (dataset.md DS-23.24, core-ui.md UI-4.7): run only when a person does them, once each time,
 * with their report shown. What an input waits to save is saved first, so the function reads it (DS-24.15).
 */
export interface Runs {
  /** Saves what waits to be saved, then runs an event's step. */
  run(event: Json): void
  readonly running: Ref<boolean>
  /** The report of the last run (DS-24.21). */
  readonly last: Ref<RunReport | undefined>
}

export const runsKey: InjectionKey<Runs> = Symbol('runs')

export function useRuns(): Runs | undefined {
  return inject(runsKey, undefined)
}

/** Whether an event runs a step: the core gives it with `@run` (DS-23.24); `{ "@open" }` opens a neuron instead. */
export function runsStep(event: Json | undefined): boolean {
  return event !== null && typeof event === 'object' && !Array.isArray(event) && Object.hasOwn(event, '@run')
}

export function createRuns(core: Core): Runs {
  const running = ref(false)
  const last = ref<RunReport>()
  async function execute(event: Json): Promise<void> {
    running.value = true
    try {
      last.value = await core.ui.run(event)
    } catch (error) {
      last.value = { ok: false, result: null, report: null, written: [], failed: { step: '', refusals: [{ code: 'not_valid', rule: 'DS-23.24', at: [], values: { reason: error instanceof Error ? error.message : String(error) } } as Refusal] }, skipped: [], superseded: [] }
    } finally {
      running.value = false
    }
  }
  return {
    running,
    last,
    run(event) {
      if (running.value) return
      // a function reads what is saved: what an input waits to save is saved first (UI-4.7, DS-24.15)
      void saveAll().then(async () => execute(event))
    },
  }
}

/** A run's report as one line: its `@report`, or what failed and why. */
export function describeRun(report: RunReport): string {
  if (report.ok) {
    const skipped = report.skipped.length > 0 ? ` (${report.skipped.length} skipped)` : ''
    return `${report.report ?? 'Done'}${skipped}`
  }
  const first = report.failed?.refusals[0]
  const message = typeof first?.values['message'] === 'string' ? first.values['message'] : first === undefined ? 'failed' : `${first.code} (${first.rule})`
  return `Not done: ${message}${report.failed?.step ? ` at ${report.failed.step}` : ''}`
}
