import { isSystemId } from '../neurons/ids.js'
import type { Json } from '../neurons/format.js'
import { follows, liveLeaves, publishedRev, readCurrent, revisionTime, type Revision } from '../storage/revisions.js'

/**
 * Superseded writes (cluster.md §7, DS-3.5): a copy notes the writes it makes, learns when one gives way to a
 * published write, and keeps it, on that copy alone, until an author merges or dismisses it.
 */

/** A write the copy made and has not seen settled yet. */
export interface OwnWrite {
  readonly rev: string
  /** The revision it follows, or null for a neuron's first. */
  readonly follows: string | null
}

/** A superseded write, as CL-7.2 keeps it. */
export interface SupersededWrite {
  readonly neuron: string
  readonly rev: string
  readonly follows: string | null
  /** When it was written, from its revision id (CL-5.1), or null. */
  readonly time: string | null
  readonly content: Json
  /** The revision that is current instead, or null when none is. */
  readonly superseded_by: string | null
  readonly learned_at: string
}

const OWN_PREFIX = '_local/minderal-own:'
const SUPERSEDED_ID = '_local/minderal-superseded'

/** The writes a copy made to a neuron and has not seen settled. */
export async function ownWrites(database: PouchDB.Database, id: string): Promise<OwnWrite[]> {
  try {
    const record = (await database.get(`${OWN_PREFIX}${id}`)) as unknown as { writes?: OwnWrite[] }
    return record.writes ?? []
  } catch {
    return []
  }
}

/** Changes the writes a copy notes for a neuron; none left removes the note. */
export async function changeOwnWrites(database: PouchDB.Database, id: string, change: (writes: OwnWrite[]) => OwnWrite[]): Promise<void> {
  const key = `${OWN_PREFIX}${id}`
  for (let attempt = 0; attempt < 5; attempt += 1) {
    let current: { _id: string; _rev?: string; writes?: OwnWrite[] } = { _id: key }
    try {
      current = (await database.get(key)) as never
    } catch {
      // none yet
    }
    const before = current.writes ?? []
    const after = change(before)
    if (after.length === before.length && after.every((one, index) => one.rev === before[index]?.rev)) return
    try {
      if (after.length === 0) {
        if (current._rev !== undefined) await database.remove(key, current._rev)
      } else await database.put({ ...current, writes: after })
      return
    } catch {
      // written meanwhile: read it again
    }
  }
}

/** Notes a write the copy made, until it is settled or superseded (cluster.md CL-7.1). */
export async function noteOwnWrite(database: PouchDB.Database, id: string, rev: string, parent: string | undefined): Promise<void> {
  if (isSystemId(id)) return
  await changeOwnWrites(database, id, (writes) => [...writes, { rev, follows: parent ?? null }])
}

/** The superseded writes a copy keeps, oldest learned first. */
export async function supersededWrites(database: PouchDB.Database): Promise<SupersededWrite[]> {
  try {
    const record = (await database.get(SUPERSEDED_ID)) as unknown as { writes?: SupersededWrite[] }
    return record.writes ?? []
  } catch {
    return []
  }
}

/** Changes the superseded writes a copy keeps. */
export async function changeSuperseded(database: PouchDB.Database, change: (writes: SupersededWrite[]) => SupersededWrite[]): Promise<void> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    let current: { _id: string; _rev?: string; writes?: SupersededWrite[] } = { _id: SUPERSEDED_ID }
    try {
      current = (await database.get(SUPERSEDED_ID)) as never
    } catch {
      // none yet
    }
    try {
      await database.put({ ...current, writes: change(current.writes ?? []) })
      return
    } catch {
      // written meanwhile
    }
  }
}

/**
 * Follows the copy's changes, and for each neuron the copy wrote, learns which of its writes are superseded (CL-7.1)
 * and keeps them (CL-7.2), telling the listeners (CL-7.3). A write is settled, and no longer noted, once a revision
 * that follows it and that this copy did not write is current: another copy built on it.
 */
export class SupersededWatcher {
  private readonly database: PouchDB.Database
  private readonly now: () => number
  private readonly listeners = new Set<(write: SupersededWrite) => void>()
  private queue: Promise<unknown> = Promise.resolve()

  constructor(database: PouchDB.Database, now: () => number = Date.now) {
    this.database = database
    this.now = now
  }

  /** Calls the listener for each superseded write learned from now on; gives the stop function. */
  watch(listener: (write: SupersededWrite) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  follow(): () => void {
    const feed = this.database.changes({ since: 'now', live: true })
    feed.on('change', (change) => {
      if (!isSystemId(change.id)) void this.check(change.id)
    })
    feed.on('error', () => undefined)
    return () => feed.cancel()
  }

  async idle(): Promise<void> {
    await this.queue
  }

  /** Checks a neuron the copy wrote, after the checks already waiting. */
  async check(id: string): Promise<void> {
    const run = this.queue.then(async () => this.checkOne(id).catch(() => undefined))
    this.queue = run
    await run
  }

  private async checkOne(id: string): Promise<void> {
    const own = await ownWrites(this.database, id)
    if (own.length === 0) return
    const leaves = await liveLeaves(this.database, id)
    const current = await readCurrent(this.database, id, false)
    const currentLeaf = leaves.find((leaf) => leaf._rev === current?._rev)
    const published = await publishedRev(this.database, id)
    const mine = new Set(own.map((write) => write.rev))
    const learned: SupersededWrite[] = []
    const settled = new Set<string>()
    for (const write of own) {
      const alive = leaves.some((leaf) => follows(leaf, write.rev))
      const kept = currentLeaf !== undefined && follows(currentLeaf, write.rev)
      // the publisher ended its branch, or a published revision that does not follow it is current (CL-7.1)
      const lost = !alive || (!kept && currentLeaf !== undefined && published !== undefined && currentLeaf._rev === published)
      if (lost) {
        // a write the publisher ended as forbidden is not kept (cluster.md CL-6.8)
        if (!(await this.endedAsForbidden(id, write.rev))) learned.push(await this.keep(id, write, current?._rev ?? null))
        settled.add(write.rev)
      } else if (kept && currentLeaf !== undefined && !mine.has(currentLeaf._rev)) settled.add(write.rev)
    }
    if (settled.size > 0) await changeOwnWrites(this.database, id, (writes) => writes.filter((write) => !settled.has(write.rev)))
    for (const write of learned) for (const listener of this.listeners) listener(write)
  }

  /** Whether the branch of a revision was ended by a deletion marked forbidden. */
  private async endedAsForbidden(id: string, rev: string): Promise<boolean> {
    try {
      const found = (await this.database.get(id, { open_revs: 'all', revs: true })) as unknown as { ok?: Revision }[]
      return found.some((one) => one.ok !== undefined && one.ok._deleted === true && one.ok['forbidden'] === true && follows(one.ok, rev))
    } catch {
      return false
    }
  }

  private async keep(id: string, write: OwnWrite, by: string | null): Promise<SupersededWrite> {
    let content: Json = null
    try {
      const body = (await this.database.get(id, { rev: write.rev })) as unknown as Revision
      const { _id: _i, _rev: _r, ...rest } = body
      content = rest as Json
    } catch {
      // compacted away
    }
    const time = revisionTime(write.rev)
    const record: SupersededWrite = {
      neuron: id,
      rev: write.rev,
      follows: write.follows,
      time: time === null ? null : new Date(time).toISOString(),
      content,
      superseded_by: by,
      learned_at: new Date(this.now()).toISOString(),
    }
    await changeSuperseded(this.database, (writes) => (writes.some((one) => one.neuron === id && one.rev === write.rev) ? writes : [...writes, record]))
    return record
  }
}
