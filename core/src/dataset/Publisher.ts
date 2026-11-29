import { changeOwnWrites, ownWrites } from './superseded.js'
import { endBranch, follows, liveLeaves, older, publishedRev, recordPublished, type Revision } from '../storage/revisions.js'

/** Where the publisher keeps how far it settled the changes of its copy. */
const CHECKPOINT = '_local/minderal-publisher'

/**
 * The publisher's side of cluster.md §6, run on every holder and acting only while its copy is the publisher. Each
 * neuron that changes is settled: when it holds competing leaves, the published revision, or the oldest of the
 * writes that follow it, stays, and the branches of the others are ended (CL-6.3, CL-6.4).
 */
export class Publisher {
  private readonly database: PouchDB.Database
  private readonly isPublisher: () => boolean
  private readonly now: () => number
  /** The last revision of each neuron it published since it started; a record on the copy for those it settled. */
  private readonly published = new Map<string, string>()
  private queue: Promise<unknown> = Promise.resolve()

  constructor(database: PouchDB.Database, isPublisher: () => boolean, now: () => number = Date.now) {
    this.database = database
    this.isPublisher = isPublisher
    this.now = now
  }

  /**
   * Settles each neuron of the copy that changes, one at a time, from where it stopped last, so a write made while it
   * was closed is settled before the ones after it; gives the stop function.
   */
  follow(): () => void {
    let stopped = false
    let feed: PouchDB.Core.Changes<object> | undefined
    this.queue = this.queue.then(async () => {
      let since: number | string = await this.checkpoint()
      // what changed while it was closed, in order
      while (!stopped) {
        const page = await this.database.changes({ since, limit: 500 })
        for (const change of page.results) if (!change.id.startsWith('_')) await this.settleOne(change.id).catch(() => undefined)
        since = page.last_seq
        await this.saveCheckpoint(since)
        if (page.results.length < 500) break
      }
      if (stopped) return
      feed = this.database.changes({ since, live: true })
      feed.on('change', (change) => {
        if (change.id.startsWith('_')) return
        void this.settle([change.id]).then(async () => this.saveCheckpoint(change.seq))
      })
      feed.on('error', () => undefined)
    })
    return () => {
      stopped = true
      feed?.cancel()
    }
  }

  private async checkpoint(): Promise<number | string> {
    try {
      const record = (await this.database.get(CHECKPOINT)) as unknown as { seq?: number | string }
      return record.seq ?? 0
    } catch {
      return 0
    }
  }

  private savedSeq: number | string | undefined
  private async saveCheckpoint(seq: number | string): Promise<void> {
    if (this.savedSeq === seq) return
    this.savedSeq = seq
    for (let attempt = 0; attempt < 3; attempt += 1) {
      let current: { _id: string; _rev?: string } = { _id: CHECKPOINT }
      try {
        current = (await this.database.get(CHECKPOINT)) as never
      } catch {
        // none yet
      }
      try {
        await this.database.put({ ...current, seq })
        return
      } catch {
        // written meanwhile
      }
    }
  }

  /** Settles neurons now, after the ones already waiting: what a push is answered after (CL-6.3). */
  async settle(ids: readonly string[]): Promise<void> {
    const run = this.queue.then(async () => {
      for (const id of ids) await this.settleOne(id).catch(() => undefined)
    })
    this.queue = run
    await run
  }

  /** Resolves once every neuron that changed so far is settled. */
  async idle(): Promise<void> {
    await this.queue
  }

  private async settleOne(id: string): Promise<void> {
    if (!this.isPublisher()) return
    let winner: Revision
    try {
      winner = (await this.database.get(id, { conflicts: true })) as unknown as Revision
    } catch {
      return
    }
    if (((winner['_conflicts'] as string[] | undefined) ?? []).length === 0) {
      await this.publish(id, winner._rev)
      return
    }
    const leaves = await liveLeaves(this.database, id)
    if (leaves.length <= 1) {
      if (leaves[0] !== undefined) await this.publish(id, leaves[0]._rev)
      return
    }
    // what follows the published revision continues it; of several, the oldest goes first (CL-6.4)
    const published = this.published.get(id) ?? (await publishedRev(this.database, id))
    const continuing = published === undefined ? [] : leaves.filter((leaf) => follows(leaf, published))
    const pool = continuing.length > 0 ? continuing : leaves
    const kept = [...pool].sort((a, b) => older(a._rev, b._rev))[0] as Revision
    for (const leaf of leaves) if (leaf._rev !== kept._rev) await endBranch(this.database, leaf, this.now)
    await this.publish(id, kept._rev)
  }

  /** Records what it published on the copy, so a publisher that restarts still knows (CL-6.2). */
  private async publish(id: string, rev: string): Promise<void> {
    if (this.published.get(id) === rev) return
    this.published.set(id, rev)
    await recordPublished(this.database, id, rev)
    // the publisher's own writes are published as it stores them: none is ever superseded
    if ((await ownWrites(this.database, id)).length === 0) return
    let leaf: Revision | undefined
    try {
      leaf = (await this.database.get(id, { rev, revs: true })) as unknown as Revision
    } catch {
      return
    }
    await changeOwnWrites(this.database, id, (writes) => writes.filter((write) => !follows(leaf as Revision, write.rev)))
  }
}
