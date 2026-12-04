import type { LocalValues } from './locals.js'
import type { DocumentChange, NewDocument, StoredDocument } from './Documents.js'

/** Where `core.dataset` reads and writes: the core's own copy, or the cluster's. */
export interface DocumentStore {
  get(id: string, conflicts: boolean): Promise<StoredDocument | undefined>
  put(document: NewDocument): Promise<{ id: string; rev: string }>
  /**
   * Writes several documents in one request. Each is checked before it is sent, so only a storage
   * failure, or a write that reached the copy meanwhile, can leave part of them written; that one throws. A group
   * (cluster.md CL-8.1) is written all or none, with a group record, and published together.
   */
  bulk(documents: readonly NewDocument[], options?: { readonly group?: boolean }): Promise<{ id: string; rev: string }[]>
  remove(id: string, rev: string): Promise<void>
  list(): Promise<StoredDocument[]>
  watch(listener: (change: DocumentChange) => void): () => void
  /** The local values of this device, which readings lay over the neurons they judge (dataset.md §29). */
  readonly locals?: LocalValues | undefined
}

export function byId(a: { _id: string }, b: { _id: string }): number {
  return a._id < b._id ? -1 : a._id > b._id ? 1 : 0
}
