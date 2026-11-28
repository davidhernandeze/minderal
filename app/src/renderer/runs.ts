import type { Core, Json, Refusal, RunReport } from '@minderal/core'
import { inject, ref, type InjectionKey, type Ref } from 'vue'
import type { Editors } from './editing'

/**
 * Events that run steps (dataset.md DS-23.24, core-ui.md UI-4.7): run only when a person does them, once each time,
 * with their report shown. Before one runs on a neuron with unsaved edits, the person is asked to save them first.
 */
export interface Runs {
  /** Runs an event's step, or asks first when a neuron it runs on has unsaved edits. */
  run(event: Json): void
  /** An event waiting for the person to save the edits it would run on, or to cancel. */
  readonly asking: Ref<Json | undefined>
  /** Saves the edits and runs the event that waits, or cancels it. */
  answer(save: boolean): Promise<void>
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

/** The neurons an event runs on: where its paths start, and what fills its input. */
function neuronsOf(event: Json): string[] {
  const object = event as Record<string, Json>
  return [object['@on'], object['@fill']].flatMap((bound) => {
    if (bound === null || typeof bound !== 'object' || Array.isArray(bound)) return []
    const one = bound as Record<string, Json>
    if (one['kind'] === 'neuron' && typeof one['id'] === 'string') return [one['id']]
    const origin = one['origin'] as Record<string, Json> | undefined
    return typeof origin?.['neuron'] === 'string' ? [origin['neuron']] : []
  })
}

export function createRuns(core: Core, editors: Editors | undefined): Runs {
  const asking = ref<Json>()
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
    asking,
    running,
    last,
    run(event) {
      if (running.value) return
      const ids = neuronsOf(event)
      // a function does not see unsaved edits: they are saved first, or the person decides (UI-4.7, DS-24.15)
      if (editors?.unsaved.value.some((one) => ids.includes(one.id)) === true) {
        asking.value = event
        return
      }
      void execute(event)
    },
    async answer(save) {
      const event = asking.value
      asking.value = undefined
      if (event === undefined || !save) return
      await editors?.save()
      await execute(event)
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
