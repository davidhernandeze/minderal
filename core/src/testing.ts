/**
 * Unchecked access for tests and development tools. Not for apps: a raw write skips every rule of the
 * dataset (dataset.md DS-3.8). Apps write through `core.dataset`.
 */
import { answerDatabase, systemIndex, type Core } from './Core.js'

export { systemIndex } from './Core.js'
import { rawDocuments as raw, readStats } from './dataset/Dataset.js'
import type { Documents } from './dataset/Documents.js'

export type { Documents } from './dataset/Documents.js'

/** A core's documents as stored: `get`, `put`, `bulk`, `remove`, `list` and `watch` on any JSON. */
export function rawDocuments(core: Core): Documents {
  return core.dataset[raw]
}

/**
 * How many documents of its copy and records of its index a core has read since it started: what a test
 * counts to see that a page does not read the whole list (DS-22.15).
 */
export function readCounts(core: Core): { readonly documents: number; readonly records: number } {
  const stats = core.dataset[readStats]
  return { documents: stats.documents, records: stats.records }
}

/**
 * Seeds a core's index from another holder's (decision 3 of docs/implementation.md): how many neurons it kept, and
 * how many it emitted again. Both hold a copy of the same dataset.
 */
export async function seedIndex(target: Core, source: Core): Promise<{ readonly kept: number; readonly emitted: number }> {
  const into = target[systemIndex]
  const from = source[systemIndex]
  if (into === undefined || from === undefined) throw new Error('Both cores hold a copy')
  return into.seed(from.recordsDatabase)
}

/** Waits until a core's index has emitted the rows of composed definitions that wait (DS-25.24). */
export async function settleRows(core: Core): Promise<void> {
  await core[systemIndex]?.settled()
}

/** The revision of a neuron its copy recorded as published (cluster.md CL-6.1), through the CouchDB API of that copy. */
export async function publishedRevision(core: Core, id: string): Promise<string | undefined> {
  const response = await core[answerDatabase]({ method: 'GET', path: ['_local', `minderal-published:${id}`], query: {} })
  const record = response.json as { rev?: unknown } | undefined
  return response.status === 200 && typeof record?.rev === 'string' ? record.rev : undefined
}
