import { endBranch, liveLeaves } from '../storage/revisions.js'
import { changeOwnWrites, changeSuperseded } from './superseded.js'

/**
 * Published purges (cluster.md §9): the neurons a copy removed for good, and refuses every revision of from then on
 * (CL-9.3, CL-10.2). Kept as a local record, beside the purge records that replicate.
 */

const PURGED_ID = '_local/minderal-purged'

/** The neurons whose published purge this copy applied. */
export async function purgedIds(database: PouchDB.Database): Promise<Set<string>> {
  try {
    const record = (await database.get(PURGED_ID)) as unknown as { ids?: string[] }
    return new Set(record.ids ?? [])
  } catch {
    return new Set()
  }
}

/**
 * Applies a published purge: every branch of the neuron ends, its superseded writes go, and the copy refuses its
 * revisions from then on. Old content goes when the copy compacts.
 */
export async function applyPurge(database: PouchDB.Database, id: string, now: () => number = Date.now): Promise<void> {
  // nothing written to it is kept, not even as a superseded write (DS-20.21)
  await changeOwnWrites(database, id, () => [])
  for (const leaf of await liveLeaves(database, id)) await endBranch(database, leaf, now)
  await changeSuperseded(database, (writes) => writes.filter((one) => one.neuron !== id))
  for (let attempt = 0; attempt < 5; attempt += 1) {
    let current: { _id: string; _rev?: string; ids?: string[] } = { _id: PURGED_ID }
    try {
      current = (await database.get(PURGED_ID)) as never
    } catch {
      // none yet
    }
    if ((current.ids ?? []).includes(id)) break
    try {
      await database.put({ ...current, ids: [...(current.ids ?? []), id] })
      break
    } catch {
      // written meanwhile
    }
  }
  // the content of the neuron's revisions is gone once the copy keeps only its leaves (DS-20.21)
  void database.compact().catch(() => undefined)
}
