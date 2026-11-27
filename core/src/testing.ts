/**
 * Unchecked access for tests and development tools. Not for apps: a raw write skips every rule of the
 * dataset (dataset.md DS-3.8). Apps write through `core.dataset`.
 */
import type { Core } from './Core.js'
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
