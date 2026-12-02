import { isSystemId } from '../neurons/ids.js'
import type { Refusal } from '../neurons/refusals.js'
import { endBranch, endKeeping, follows, generationOf, GROUP_PREFIX, liveLeaves, older, publishedRev, PURGE_PREFIX, recordPublished, writeRevisions, type Revision } from '../storage/revisions.js'
import { applyPurge } from './purges.js'
import { changeOwnWrites, ownWrites } from './superseded.js'

/** A forbidden revision the publisher ended (CL-6.8), and the node that sent it, when known (CL-6.9). */
export interface ForbiddenWrite {
  readonly node: string | null
  readonly neuron: string
  readonly rev: string
  readonly refusal: Refusal
}

/** Where the publisher keeps how far it settled the changes of its copy. */
const CHECKPOINT = '_local/minderal-publisher'
/** Where it keeps the revisions that wait for the rest of their group (cluster.md CL-8.3). */
const PENDING = '_local/minderal-pending'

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
  /** The revisions that wait for the rest of their group, each with its neuron and the group record's id. */
  private pending = new Map<string, { readonly id: string; readonly group: string }>()
  private pendingLoaded = false

  /** Why a revision is forbidden (CL-6.8), given the node that sent it when it is known. */
  private readonly check: (revision: Revision, sender: string | undefined) => Promise<Refusal | undefined>
  /** Told of each forbidden revision, with the node that sent it (CL-6.9). */
  private readonly onForbidden: (report: ForbiddenWrite) => void

  constructor(
    database: PouchDB.Database,
    isPublisher: () => boolean,
    now: () => number = Date.now,
    options: { readonly check?: (revision: Revision, sender: string | undefined) => Promise<Refusal | undefined>; readonly onForbidden?: (report: ForbiddenWrite) => void; readonly self?: string } = {},
  ) {
    this.database = database
    this.isPublisher = isPublisher
    this.now = now
    this.check = options.check ?? (async () => undefined)
    this.onForbidden = options.onForbidden ?? (() => undefined)
    this.self = options.self
  }

  /** This core's own node id: what it writes is checked by its store, not again here. */
  private readonly self: string | undefined
  /** The node each revision pushed to this copy came from, until it is settled (CL-6.8). */
  private readonly senders = new Map<string, string>()

  /**
   * Notes the node that pushes revisions, before they are stored: the settling they set off, from the push or from the
   * copy's changes, then knows where they came from.
   */
  arriving(revisions: readonly { readonly _id: string; readonly _rev?: unknown }[], sender: string | undefined): void {
    if (sender === undefined) return
    for (const revision of revisions) if (typeof revision._rev === 'string') this.senders.set(revision._rev, sender)
  }

  private senderOf(rev: string, sender: string | undefined): string | undefined {
    return sender ?? this.senders.get(rev)
  }

  /**
   * Settles each neuron of the copy that changes, one at a time, from where it stopped last, so a write made while it
   * was closed is settled before the ones after it; gives the stop function.
   */
  follow(): () => void {
    let stopped = false
    let feed: PouchDB.Core.Changes<object> | undefined
    this.queue = this.queue.then(async () => {
      await this.loadPending()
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

  /**
   * CL-12.5: a copy named publisher settles everything it holds, the writes it made before as well: until then they
   * were not published, and its feed had passed them.
   */
  async rescan(): Promise<void> {
    const run = this.queue.then(async () => {
      let since: number | string = 0
      while (true) {
        const page: PouchDB.Core.ChangesResponse<object> = await this.database.changes({ since, limit: 500 })
        for (const change of page.results) if (!change.id.startsWith('_')) await this.settleOne(change.id).catch(() => undefined)
        since = page.last_seq
        if (page.results.length < 500) break
      }
    })
    this.queue = run.catch(() => undefined)
    await run
  }

  /** Settles neurons now, after the ones already waiting: what a push is answered after (CL-6.3). */
  async settle(ids: readonly string[], sender?: string): Promise<void> {
    const run = this.queue.then(async () => {
      for (const id of ids) await this.settleOne(id, sender).catch(() => undefined)
    })
    this.queue = run
    await run
  }

  /** Resolves once every neuron that changed so far is settled. */
  async idle(): Promise<void> {
    await this.queue
  }

  /**
   * The revision a read of a neuron gives while its new writes wait for the rest of their group (CL-8.3): the one
   * published, or null when none is. Undefined when none of its writes waits.
   */
  async held(id: string): Promise<string | null | undefined> {
    if (!this.isPublisher()) return undefined
    await this.loadPending()
    if (![...this.pending.values()].some((one) => one.id === id)) return undefined
    const waiting = new Set([...this.pending].filter(([, one]) => one.id === id).map(([rev]) => rev))
    const leaves = await liveLeaves(this.database, id)
    if (!leaves.some((leaf) => waiting.has(leaf._rev))) return undefined
    return this.published.get(id) ?? (await publishedRev(this.database, id)) ?? null
  }

  private async settleOne(id: string, sender?: string): Promise<void> {
    if (!this.isPublisher()) return
    await this.loadPending()
    if (id.startsWith(GROUP_PREFIX)) return this.group(id, sender)
    // a revision that waits for the rest of its group is settled with it
    const groups = new Set([...this.pending.values()].filter((one) => one.id === id).map((one) => one.group))
    if (groups.size > 0) {
      for (const group of groups) await this.complete(group, sender)
      if ([...this.pending.values()].some((one) => one.id === id)) return
    }
    // a purge record outside a group waiting is published as it is (CL-9.2 was settled with its group)
    if (id.startsWith(PURGE_PREFIX)) {
      if ((await liveLeaves(this.database, id)).length > 0) await this.publishPurge(id)
      return
    }
    if (isSystemId(id)) return
    await this.settleNeuron(id, sender)
  }

  /** A group record arrived: its writes wait until it holds all of them (CL-8.3). */
  private async group(groupId: string, sender?: string): Promise<void> {
    const record = await this.groupRecord(groupId)
    if (record === undefined) return
    for (const write of record.writes) this.pending.set(write.rev, { id: write.id, group: groupId })
    await this.savePending()
    await this.complete(groupId, sender)
  }

  private async groupRecord(groupId: string): Promise<(Revision & { writes: { id: string; rev: string }[] }) | undefined> {
    try {
      const record = (await this.database.get(groupId)) as unknown as Revision & { writes?: { id: string; rev: string }[] }
      return Array.isArray(record.writes) ? (record as Revision & { writes: { id: string; rev: string }[] }) : undefined
    } catch {
      return undefined
    }
  }

  /**
   * CL-8.3: once it holds every write of a group, publishes all of them, or, when any would be superseded, ends the
   * branches of all of them. A neuron the group created and that was written again since keeps its branch (DS-18.12).
   * Then the group record goes (CL-8.4).
   */
  private async complete(groupId: string, sender?: string): Promise<void> {
    const record = await this.groupRecord(groupId)
    if (record === undefined) {
      for (const [rev, one] of [...this.pending]) if (one.group === groupId) this.pending.delete(rev)
      await this.savePending()
      return
    }
    const revisions: Revision[] = []
    for (const write of record.writes) {
      try {
        revisions.push((await this.database.get(write.id, { rev: write.rev, revs: true })) as unknown as Revision)
      } catch {
        return // not all of them yet
      }
    }
    let lost = false
    const named = new Set(record.writes.map((write) => write.rev))
    // a forbidden write takes its whole group with it (CL-6.8)
    const forbiddenRevs = new Set<string>()
    for (const revision of revisions) {
      if (revision._deleted === true || isSystemId(revision._id)) continue
      const from = this.senderOf(revision._rev, sender)
      const reason = await this.check(revision, from)
      if (reason === undefined) continue
      forbiddenRevs.add(revision._rev)
      this.onForbidden({ node: from ?? null, neuron: revision._id, rev: revision._rev, refusal: reason })
      lost = true
    }
    for (const revision of revisions) {
      const published = this.published.get(revision._id) ?? (await publishedRev(this.database, revision._id))
      const leaves = await liveLeaves(this.database, revision._id)
      const alive = revision._deleted === true || leaves.some((leaf) => follows(leaf, revision._rev))
      // a live revision this copy stored that does not follow the group's is published already (CL-6.2), even when
      // it is not settled yet: the group came after it
      const before = leaves.some((leaf) => !named.has(leaf._rev) && !follows(leaf, revision._rev))
      if (!alive || before || (published !== undefined && !follows(revision, published))) lost = true
    }
    for (const write of record.writes) this.pending.delete(write.rev)
    await this.savePending()
    if (lost) {
      for (const revision of revisions) {
        for (const leaf of await liveLeaves(this.database, revision._id)) {
          if (!follows(leaf, revision._rev)) continue
          if (generationOf(revision._rev) === 1 && leaf._rev !== revision._rev) continue
          const published = this.published.get(revision._id) ?? (await publishedRev(this.database, revision._id))
          await endKeeping(this.database, leaf, published, this.now, forbiddenRevs.has(revision._rev) ? { forbidden: true } : {})
        }
      }
    }
    for (const revision of revisions) {
      if (revision._id.startsWith(PURGE_PREFIX)) {
        if (!lost) await this.publishPurge(revision._id)
      } else if (!isSystemId(revision._id)) await this.settleNeuron(revision._id, sender)
    }
    const leaf = (await liveLeaves(this.database, groupId))[0]
    if (leaf !== undefined) await endBranch(this.database, leaf, this.now)
  }

  /**
   * CL-9.1, CL-9.3: publishes a purge by writing its record again, marked published, which is what holders apply;
   * then applies it here.
   */
  private async publishPurge(recordId: string): Promise<void> {
    const record = (await liveLeaves(this.database, recordId))[0]
    if (record === undefined) return
    if (record['published'] !== true) await writeRevisions(this.database, [{ _id: recordId, _rev: record._rev, published: true }], this.now)
    await applyPurge(this.database, recordId.slice(PURGE_PREFIX.length), this.now)
  }

  private async loadPending(): Promise<void> {
    if (this.pendingLoaded) return
    this.pendingLoaded = true
    try {
      const record = (await this.database.get(PENDING)) as unknown as { entries?: Record<string, { id: string; group: string }> }
      this.pending = new Map(Object.entries(record.entries ?? {}))
    } catch {
      // none
    }
  }

  private async savePending(): Promise<void> {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      let current: { _id: string; _rev?: string } = { _id: PENDING }
      try {
        current = (await this.database.get(PENDING)) as never
      } catch {
        // none yet
      }
      try {
        await this.database.put({ ...current, entries: Object.fromEntries(this.pending) })
        return
      } catch {
        // written meanwhile
      }
    }
  }

  private async settleNeuron(id: string, sender?: string): Promise<void> {
    const published = this.published.get(id) ?? (await publishedRev(this.database, id))
    let winner: Revision
    try {
      winner = (await this.database.get(id, { conflicts: true })) as unknown as Revision
    } catch {
      return
    }
    const single = ((winner['_conflicts'] as string[] | undefined) ?? []).length === 0
    // nothing new; or this core's own write, which its store checked as it wrote it (DS-27.7)
    if (single && (winner._rev === published || (sender === this.self && !this.senders.has(winner._rev)))) {
      await this.publish(id, winner._rev)
      return
    }
    let leaves = single ? [winner] : await liveLeaves(this.database, id)
    // forbidden revisions go first, before anything else of the settling (CL-6.8)
    let ended = false
    for (const leaf of leaves) {
      if (leaf._rev === published) continue
      const from = this.senderOf(leaf._rev, sender)
      this.senders.delete(leaf._rev)
      const reason = await this.check(leaf, from)
      if (reason === undefined) continue
      await endKeeping(this.database, leaf, published, this.now, { forbidden: true })
      this.onForbidden({ node: from ?? null, neuron: id, rev: leaf._rev, refusal: reason })
      ended = true
    }
    if (ended) leaves = await liveLeaves(this.database, id)
    if (leaves.length <= 1) {
      if (leaves[0] !== undefined) await this.publish(id, leaves[0]._rev)
      return
    }
    // what follows the published revision continues it; of several, the oldest goes first (CL-6.4)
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
    // writes it noted before it became the publisher are published now: none of them is superseded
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
