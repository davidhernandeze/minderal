import { checkJson } from '../neurons/format.js'
import { recordPublished } from '../storage/revisions.js'
import type { Refusal } from '../neurons/refusals.js'

/**
 * Neurons received from another copy that hold a key DS-5.5 forbids (DS-13.6, gap 20 of docs/implementation.md).
 * Storage would copy such a document key by key, turning `__proto__` into the prototype of the copy and dropping it,
 * so the copy would hold other content than the sender under the same revision (DS-3.3). A core refuses it where it
 * enters, before storage sees it, and records it here instead.
 */

/** Where a copy records what it refused; a local document, which never replicates. */
export const REFUSED_RECEIVED_ID = '_local/minderal-refused-received'

/** One received neuron a core did not store. */
export interface RefusedReceived {
  readonly id: string
  readonly rev: string | null
  readonly refusals: readonly Refusal[]
  readonly at: string
}

/** The refusals of DS-5.5 in a received document, empty when it may be stored. */
export function forbiddenIn(document: unknown): Refusal[] {
  return checkJson(document).filter((one) => one.rule === 'DS-5.5')
}

/** Whether a document holds a forbidden key at any depth, before anything copies it. */
export function receivable(document: unknown): boolean {
  return forbiddenIn(document).length === 0
}


/**
 * Collects what one replication refuses, through its filter, and records it once the replication ends. A filter runs
 * on each change PouchDB reads, with its document parsed from JSON and not yet copied.
 */
export class ReceivedGate {
  private readonly refused: RefusedReceived[] = []
  private readonly clock: () => number
  /** Whether what passes comes from the publisher, and so is published (cluster.md CL-6.2). */
  private readonly fromPublisher: boolean
  private readonly passed: [string, string][] = []

  constructor(options: { readonly clock?: () => number; readonly fromPublisher?: boolean } = {}) {
    this.clock = options.clock ?? Date.now
    this.fromPublisher = options.fromPublisher === true
  }

  /** The replication filter: true for a document that may be stored. */
  readonly filter = (document: unknown): boolean => {
    const refusals = forbiddenIn(document)
    if (refusals.length === 0) {
      const object = document as { _id?: unknown; _rev?: unknown }
      if (this.fromPublisher && typeof object._id === 'string' && typeof object._rev === 'string' && !object._id.startsWith('_')) this.passed.push([object._id, object._rev])
      return true
    }
    const object = (document ?? {}) as { _id?: unknown; _rev?: unknown }
    this.refused.push({ id: typeof object._id === 'string' ? object._id : '', rev: typeof object._rev === 'string' ? object._rev : null, refusals, at: new Date(this.clock()).toISOString() })
    return false
  }

  /** Notes documents refused elsewhere, such as in a request a peer pushed. */
  note(document: unknown): void {
    this.filter(document)
  }

  /**
   * Adds what was refused to the record of the copy, and records what came from the publisher as published where the
   * copy holds competing leaves, so that it reads as current (CL-6.5). Then forgets both.
   */
  async flush(database: PouchDB.Database): Promise<void> {
    for (const [id, rev] of this.passed.splice(0)) {
      try {
        const current = (await database.get(id, { conflicts: true })) as { _conflicts?: string[] }
        if ((current._conflicts ?? []).length > 0) await recordPublished(database, id, rev)
      } catch {
        // gone meanwhile
      }
    }
    if (this.refused.length === 0) return
    const adding = this.refused.splice(0)
    await recordRefused(database, adding)
  }
}

/** The received neurons a copy refused, oldest first. */
export async function refusedReceived(database: PouchDB.Database): Promise<RefusedReceived[]> {
  try {
    const record = (await database.get(REFUSED_RECEIVED_ID)) as unknown as { refused?: RefusedReceived[] }
    return record.refused ?? []
  } catch {
    return []
  }
}

/** The record keeps the last 1,000, so a hostile peer cannot grow it without end. */
const KEPT = 1000

async function recordRefused(database: PouchDB.Database, adding: readonly RefusedReceived[]): Promise<void> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    let current: { _id: string; _rev?: string; refused: RefusedReceived[] } = { _id: REFUSED_RECEIVED_ID, refused: [] }
    try {
      current = (await database.get(REFUSED_RECEIVED_ID)) as never
    } catch {
      // none yet
    }
    try {
      await database.put({ ...current, refused: [...(current.refused ?? []), ...adding].slice(-KEPT) })
      return
    } catch {
      // a concurrent record: read it again
    }
  }
}
