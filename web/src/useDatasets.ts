import { DatasetManager, type Core } from '@minderal/core'
import { computed, onScopeDispose, ref, shallowRef, type ComputedRef, type Ref, type ShallowRef } from 'vue'

/** Where this browser kept the id of its one dataset before it kept several: read once, to open it again. */
const LEGACY = 'minderal-web:dataset'

export interface Datasets {
  /** The open datasets, in order, each its own core (app.md APP-3.1). */
  readonly cores: ShallowRef<readonly Core[]>
  /** The one in front. */
  readonly current: ComputedRef<Core | undefined>
  readonly error: Ref<string | undefined>
  activate(datasetId: string): Promise<void>
  /** Attaches one to an orchestrator (cli.md §6), the member it becomes in its place. */
  attach(datasetId: string, invitation: string, admin: { username: string; password: string }): Promise<Core>
  /** Another empty dataset in place of the one in front: for development. */
  startOver(): Promise<void>
  /** Settles once the device's datasets are open (app.md APP-3.1). */
  readonly ready: Promise<void>
  /** Whether this device already has a node of a dataset (app.md APP-7.1). */
  holds(datasetId: string): Promise<boolean>
  /** Joins a dataset from an invitation, opened in front (app.md §7). */
  join(link: string, credentials?: { username: string; password: string }): Promise<Core>
}

/**
 * The datasets this browser shows (app.md §3), from the core's manager of its datasets: on a first visit, one made from
 * the recommended template (APP-3.2); afterwards, those that were open, in order, the same one in front, kept on this
 * device beside its registry.
 */
export function useDatasets(options: { readonly home?: string } = {}): Datasets {
  const cores = shallowRef<readonly Core[]>([])
  const active = ref<string | null>(null)
  const error = ref<string>()
  let manager: DatasetManager | undefined

  const sync = (): void => {
    if (manager === undefined) return
    cores.value = manager.cores
    active.value = manager.state.active
  }
  const guarded = async <T>(work: (one: DatasetManager) => Promise<T>): Promise<T | undefined> => {
    try {
      if (manager === undefined) throw new Error('The datasets of this device are not open yet')
      return await work(manager)
    } catch (failure) {
      error.value = failure instanceof Error ? `${failure.name}: ${failure.message}` : String(failure)
      return undefined
    }
  }

  const ready = (async () => {
    try {
      manager = await DatasetManager.open({ ...(options.home === undefined ? {} : { home: options.home }), name: 'My dataset' })
      manager.onChange(sync)
      await manager.start(legacy())
      forgetLegacy()
      sync()
    } catch (failure) {
      error.value = failure instanceof Error ? `${failure.name}: ${failure.message}` : String(failure)
    }
  })()
  const opened = async (): Promise<DatasetManager> => {
    await ready
    if (manager === undefined) throw new Error('The datasets of this device are not open')
    return manager
  }
  onScopeDispose(() => void manager?.close())

  return {
    cores,
    current: computed(() => cores.value.find((core) => core.datasetId === active.value)),
    error,
    activate: async (datasetId) => {
      await guarded(async (one) => one.activate(datasetId))
    },
    attach: async (datasetId, invitation, admin) => {
      if (manager === undefined) throw new Error('The datasets of this device are not open yet')
      return manager.attach(datasetId, invitation, { admin })
    },
    ready,
    holds: async (datasetId) => (await opened()).holds(datasetId),
    join: async (link, credentials) => (await opened()).join(link, credentials),
    startOver: async () => {
      await guarded(async (one) => {
        const before = one.state.active
        await one.create()
        if (before !== null) await one.remove(before)
      })
    },
  }
}

function legacy(): string | undefined {
  try {
    return localStorage.getItem(LEGACY) ?? undefined
  } catch {
    return undefined
  }
}

function forgetLegacy(): void {
  try {
    localStorage.removeItem(LEGACY)
  } catch {
    // nothing kept, nothing to forget
  }
}
