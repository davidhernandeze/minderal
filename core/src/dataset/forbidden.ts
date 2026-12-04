import type { ForbiddenWrite } from './Publisher.js'

/**
 * Forbidden writes (cluster.md CL-6.8, CL-6.9): what the publisher ended, and which node sent it, kept as a local
 * record by the publisher and by the orchestrator, which revokes the node (CL-12.3).
 */

const FORBIDDEN_ID = '_local/minderal-forbidden'
/** The record keeps the last 1,000. */
const KEPT = 1000

export interface ForbiddenRecord extends ForbiddenWrite {
  readonly at: string
}

export async function forbiddenWrites(database: PouchDB.Database): Promise<ForbiddenRecord[]> {
  try {
    const record = (await database.get(FORBIDDEN_ID)) as unknown as { writes?: ForbiddenRecord[] }
    return record.writes ?? []
  } catch {
    return []
  }
}

export async function recordForbidden(database: PouchDB.Database, report: ForbiddenWrite, now: () => number = Date.now): Promise<void> {
  const adding: ForbiddenRecord = { ...report, at: new Date(now()).toISOString() }
  for (let attempt = 0; attempt < 5; attempt += 1) {
    let current: { _id: string; _rev?: string; writes?: ForbiddenRecord[] } = { _id: FORBIDDEN_ID }
    try {
      current = (await database.get(FORBIDDEN_ID)) as never
    } catch {
      // none yet
    }
    if ((current.writes ?? []).some((one) => one.neuron === adding.neuron && one.rev === adding.rev)) return
    try {
      await database.put({ ...current, writes: [...(current.writes ?? []), adding].slice(-KEPT) })
      return
    } catch {
      // written meanwhile
    }
  }
}
