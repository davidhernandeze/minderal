import { createDataset, joinDataset, listEntryId, type Core, type CreateDatasetOptions, type JoinDatasetOptions } from '@minderal/core'
import { afterEach, inject } from 'vitest'

const opened: Core[] = []

afterEach(async () => {
  await Promise.all(opened.splice(0).map(async (core) => core.close()))
})

export function freshHome(): string {
  const id = crypto.randomUUID()
  return inject('runtime') === 'nodejs' ? `${inject('homeRoot')}/${id}` : `minderal-test-${id}`
}

export function track<Tracked extends Core>(core: Tracked): Tracked {
  opened.push(core)
  return core
}

export async function createTracked(options: CreateDatasetOptions = {}): Promise<Core> {
  return track(await createDataset({ home: freshHome(), ...options }))
}

export async function joinTracked(endpoint: string, options: JoinDatasetOptions = {}): Promise<Core> {
  return track(await joinDataset(endpoint, { home: freshHome(), ...options }))
}

/** The id of the app neuron, a singleton of `core:app` (DS-1.10, DS-11.4). */
export const APP = 'data:497ea57d-5866-5e37-934a-bd1f48a830c4'

/**
 * The ids of what the recommended template writes (DS-1.13, DS-28.6): the app neuron, the folder named Home, the empty
 * list of its widgets, and the app's favorites, their list and its entry of Home, read from a copy's documents.
 */
export function templateIds(documents: readonly Record<string, unknown>[]): string[] {
  const get = (id: string) => documents.find((one) => one._id === id)
  const home = documents.find((one) => one['@extends'] === 'core:widget-folder' && one['@name'] === 'Home')?._id as string
  const items = get(home)?.['core:list'] as string
  const favorites = get(APP)?.['core:widget-favorites'] as string
  const kept = get(favorites)?.['core:list'] as string
  return [APP, home, items, favorites, kept, listEntryId(kept, home)]
}
