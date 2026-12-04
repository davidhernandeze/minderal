import { createDataset, openDataset, type Core } from '@minderal/core'
import { onScopeDispose, ref, shallowRef, type Ref, type ShallowRef } from 'vue'

/** Where this browser keeps the id of its dataset: a convenience of this device, never part of the dataset. */
const KEY = 'minderal-web:dataset'

/**
 * The dataset this browser shows: made empty on the first visit, from the recommended template alone (dataset.md
 * DS-1.13, DS-28.6), and kept in this browser's storage across reloads. `startOver` makes another, empty again. It holds
 * a copy of its own and joins no cluster.
 */
export function useDataset(): { core: ShallowRef<Core | undefined>; error: Ref<string | undefined>; startOver: () => Promise<void> } {
  const core = shallowRef<Core>()
  const error = ref<string>()

  async function make(): Promise<void> {
    await core.value?.close()
    core.value = undefined
    const made = await createDataset({ name: 'My dataset' })
    remember(made.datasetId)
    core.value = made
  }

  async function start(): Promise<void> {
    try {
      const kept = recall()
      if (kept !== undefined) {
        try {
          core.value = await openDataset(kept)
          return
        } catch {
          // gone from this browser: make another
        }
      }
      await make()
    } catch (failure) {
      error.value = describe(failure)
    }
  }

  void start()
  onScopeDispose(() => void core.value?.close())
  return {
    core,
    error,
    startOver: async () => {
      try {
        await make()
      } catch (failure) {
        error.value = describe(failure)
      }
    },
  }
}

function describe(failure: unknown): string {
  return failure instanceof Error ? `${failure.name}: ${failure.message}` : String(failure)
}

function recall(): string | undefined {
  try {
    return localStorage.getItem(KEY) ?? undefined
  } catch {
    return undefined
  }
}

function remember(datasetId: string): void {
  try {
    localStorage.setItem(KEY, datasetId)
  } catch {
    // without storage the next visit makes another
  }
}
