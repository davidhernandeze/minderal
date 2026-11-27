/**
 * Unchecked access for tests and development tools. Not for apps: a raw write skips every rule of the
 * dataset (dataset.md DS-3.8). Apps write through `core.dataset`.
 */
import type { Core } from './Core.js'
import { rawDocuments as raw } from './dataset/Dataset.js'
import type { Documents } from './dataset/Documents.js'

export type { Documents } from './dataset/Documents.js'

/** A core's documents as stored: `get`, `put`, `remove`, `list` and `watch` on any JSON. */
export function rawDocuments(core: Core): Documents {
  return core.dataset[raw]
}
