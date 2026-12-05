import type { Core, Json, Refusal, RunReport } from '@minderal/core'
import { inject, ref, type InjectionKey, type Ref } from 'vue'
import { saveAll } from './useFieldSave'

/**
 * Events that run steps (dataset.md DS-23.24, core-ui.md UI-4.7): run only when a person does them, once each time.
 * What a report says, its `@report` or why it failed, is shown for a few seconds; a run that ends well with nothing to
 * say shows nothing. What an input waits to save is saved first, so the function reads it (DS-24.15).
 */
export interface Runs {
  /**
   * Saves what waits to be saved, then runs an event's step, with the inputs what the person did gives (DS-23.65);
   * done once it has run.
   */
  run(event: Json, given?: Readonly<Record<string, Json>>): Promise<void>
  readonly running: Ref<boolean>
  /** The report of the last run (DS-24.21), while it is shown. */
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

/** How long what a report says is shown, in ms. */
const SHOWN_FOR = 5000

export function createRuns(core: Core): Runs {
  const running = ref(false)
  const last = ref<RunReport>()
  let clearing: ReturnType<typeof setTimeout> | undefined
  async function execute(event: Json, given: Readonly<Record<string, Json>>): Promise<void> {
    running.value = true
    clearTimeout(clearing)
    last.value = undefined
    try {
      last.value = await core.ui.run(event, given)
    } catch (error) {
      last.value = { ok: false, result: null, report: null, written: [], failed: { step: '', refusals: [{ code: 'not_valid', rule: 'DS-23.24', at: [], values: { reason: error instanceof Error ? error.message : String(error) } } as Refusal] }, skipped: [], superseded: [] }
    } finally {
      running.value = false
      clearing = setTimeout(() => (last.value = undefined), SHOWN_FOR)
    }
  }
  return {
    running,
    last,
    async run(event, given = {}) {
      if (running.value) return
      // a function reads what is saved: what an input waits to save is saved first (UI-4.7, DS-24.15)
      await saveAll()
      await execute(event, given)
    },
  }
}

/** A run's report as one line: its `@report`, or what failed and why; null when it ended well with nothing to say. */
export function describeRun(report: RunReport): string | null {
  if (report.ok) return report.report
  const first = report.failed?.refusals[0]
  const message = typeof first?.values['message'] === 'string' ? first.values['message'] : first === undefined ? 'failed' : `${first.code} (${first.rule})`
  return `Not done: ${message}${report.failed?.step ? ` at ${report.failed.step}` : ''}`
}
