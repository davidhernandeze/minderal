import type { Json } from '../neurons/format.js'
import { canonicalJson } from '../util/canonicalJson.js'

/**
 * Revisions of neurons (cluster.md §5, §6): ids that carry the time of the write, the current revision of a neuron
 * whose copy holds several leaves, and writes made with those ids. PouchDB keeps the revision tree; the core makes
 * the ids and decides which leaf is current, instead of PouchDB's own choice of a winner.
 */

/** A revision as PouchDB stores it, with its path back to the root when asked for. */
export interface Revision {
  readonly _id: string
  readonly _rev: string
  readonly _deleted?: boolean
  readonly _revisions?: { readonly start: number; readonly ids: readonly string[] }
  readonly [field: string]: unknown
}

const REVISION = /^([1-9][0-9]*)-([0-9a-f]{12})([0-9a-f]{24})$/

/** The generation of a revision id. */
export function generationOf(rev: string): number {
  return Number(rev.slice(0, rev.indexOf('-')))
}

/** The time of a write in its revision id (CL-5.1), in milliseconds, or null for an id of another form (CL-5.3). */
export function revisionTime(rev: string): number | null {
  const match = REVISION.exec(rev)
  return match === null ? null : Number.parseInt(match[2] as string, 16)
}

/** When a neuron was last written (DS-20.4): the time of its current revision, or null. */
export function writtenAt(rev: string): string | null {
  const time = revisionTime(rev)
  return time === null ? null : new Date(time).toISOString()
}

/** A document's content: what it holds besides storage metadata. */
function contentOf(document: Readonly<Record<string, unknown>>): Json {
  const content: Record<string, Json> = {}
  for (const [key, value] of Object.entries(document)) if (!key.startsWith('_')) content[key] = value as Json
  return content
}

/**
 * CL-5.1: `<generation>-<time><hash>`, the time as 12 hexadecimal digits of milliseconds, and the hash the first 96 bits
 * of the SHA-256 of the revision it follows, a newline, `1` for a deletion or `0`, a newline, and the canonical JSON of
 * the content.
 */
export async function revisionId(parent: string | undefined, deleted: boolean, document: Readonly<Record<string, unknown>>, time: number): Promise<string> {
  const generation = parent === undefined ? 1 : generationOf(parent) + 1
  const text = `${parent ?? ''}\n${deleted ? '1' : '0'}\n${canonicalJson(contentOf(document))}`
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
  const hash = [...digest.slice(0, 12)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${generation}-${Math.max(0, Math.min(time, 0xffffffffffff)).toString(16).padStart(12, '0')}${hash}`
}

/** CL-5.2: the clock, but never earlier than one millisecond after the revision it follows. */
export function timeAfter(parent: string | undefined, now: number): number {
  const before = parent === undefined ? null : revisionTime(parent)
  return before === null ? now : Math.max(now, before + 1)
}

/**
 * CL-6.4: which of two revisions is published first: the earlier time, then the smaller id by code point. One without a
 * time comes after every one that has one.
 */
export function older(a: string, b: string): number {
  const ta = revisionTime(a)
  const tb = revisionTime(b)
  if (ta !== tb) {
    if (ta === null) return 1
    if (tb === null) return -1
    return ta - tb
  }
  return a < b ? -1 : a > b ? 1 : 0
}

/** Whether a leaf is, or follows, a revision. */
export function follows(leaf: Revision, rev: string): boolean {
  if (leaf._rev === rev) return true
  const path = leaf._revisions
  if (path === undefined) return false
  const generation = generationOf(rev)
  const index = path.start - generation
  return index >= 0 && index < path.ids.length && `${generation}-${path.ids[index]}` === rev
}

/** Where a copy keeps the revision of a neuron that it knows to be published (CL-6.2, CL-6.5). */
export const PUBLISHED_PREFIX = '_local/minderal-published:'

/** The revision of a neuron that a copy recorded as published, if any. */
export async function publishedRev(database: PouchDB.Database, id: string): Promise<string | undefined> {
  try {
    const record = (await database.get(`${PUBLISHED_PREFIX}${id}`)) as unknown as { rev?: unknown }
    return typeof record.rev === 'string' ? record.rev : undefined
  } catch {
    return undefined
  }
}

/** Records the revision of a neuron that a copy knows to be published. */
export async function recordPublished(database: PouchDB.Database, id: string, rev: string): Promise<void> {
  const key = `${PUBLISHED_PREFIX}${id}`
  for (let attempt = 0; attempt < 5; attempt += 1) {
    let current: { _id: string; _rev?: string; rev?: string } = { _id: key }
    try {
      current = (await database.get(key)) as never
    } catch {
      // none yet
    }
    if (current.rev === rev) return
    try {
      await database.put({ ...current, rev })
      return
    } catch {
      // written meanwhile: read it again
    }
  }
}

/** The leaves of a neuron that compete to be current (CL-5.4): those that end no branch, each with its path. */
export async function liveLeaves(database: PouchDB.Database, id: string): Promise<Revision[]> {
  let found: PouchDB.Core.GetMeta[]
  try {
    found = (await database.get(id, { open_revs: 'all', revs: true })) as unknown as PouchDB.Core.GetMeta[]
  } catch {
    return []
  }
  const leaves: Revision[] = []
  for (const one of found as unknown as { ok?: Revision }[]) if (one.ok !== undefined && one.ok._deleted !== true) leaves.push(one.ok)
  return leaves
}

/**
 * CL-6.5: the current revision of a neuron among competing leaves: the one known as published, and otherwise the one
 * CL-6.4 would publish. A leaf that follows the published revision is the published one continued.
 */
export function currentLeaf(leaves: readonly Revision[], published: string | undefined): Revision | undefined {
  if (leaves.length <= 1) return leaves[0]
  if (published !== undefined) {
    const exact = leaves.find((leaf) => leaf._rev === published)
    if (exact !== undefined) return exact
  }
  return [...leaves].sort((a, b) => older(a._rev, b._rev))[0]
}

/**
 * A document as a read gives it: its current revision (CL-6.5), with the other competing leaves in `_conflicts` when
 * asked for. Undefined when none is live.
 */
export async function readCurrent(database: PouchDB.Database, id: string, conflicts: boolean): Promise<Revision | undefined> {
  let winner: Revision
  try {
    winner = (await database.get(id, { conflicts: true })) as unknown as Revision
  } catch (error) {
    if (statusOf(error) === 404) return undefined
    throw error
  }
  const others = (winner['_conflicts'] as string[] | undefined) ?? []
  if (others.length === 0) return conflicts ? winner : withoutConflicts(winner)
  const leaves = await liveLeaves(database, id)
  const chosen = currentLeaf(leaves, await publishedRev(database, id)) ?? winner
  const rest = leaves.filter((leaf) => leaf._rev !== chosen._rev).map((leaf) => leaf._rev)
  const { _revisions: _path, ...plain } = chosen
  return conflicts ? { ...plain, _conflicts: rest } : withoutConflicts(plain as Revision)
}

function withoutConflicts(document: Revision): Revision {
  if (!('_conflicts' in document)) return document
  const { _conflicts: _dropped, ...rest } = document
  return rest as Revision
}

/** The outcome of one write: its new revision, or a conflict because it did not name the current one. */
export type WriteResult = { readonly id: string; readonly rev: string } | { readonly id: string; readonly error: 'conflict' }

/**
 * Writes documents with revision ids of CL-5.1, each on the current revision it names (CL-6.5), or on none when it
 * names none and none is live. A document that names another revision is a conflict, and is not written.
 */
export async function writeRevisions(
  database: PouchDB.Database,
  documents: readonly Readonly<Record<string, unknown>>[],
  now: () => number = Date.now,
  written?: (id: string, rev: string, parent: string | undefined) => Promise<void>,
  options: { readonly group?: boolean } = {},
): Promise<WriteResult[]> {
  const planned: { given: Readonly<Record<string, unknown>>; parent: string | undefined }[] = []
  const results: (WriteResult | undefined)[] = documents.map(() => undefined)
  let conflicted = false
  for (const [index, given] of documents.entries()) {
    const id = given['_id'] as string
    const named = typeof given['_rev'] === 'string' ? given['_rev'] : undefined
    const current = await readCurrent(database, id, false)
    if ((current?._rev ?? undefined) !== named && !(current === undefined && named !== undefined && (await endedOrDeleted(database, id, named)))) {
      results[index] = { id, error: 'conflict' }
      conflicted = true
      continue
    }
    // with no live leaf, a new revision follows the last one, so a neuron purged or ended starts again on its tree
    planned.push({ given, parent: named ?? (current === undefined ? await lastRevision(database, id) : undefined) })
  }
  // the writes of a group are made all or none, all with the same time (cluster.md CL-8.1)
  const group = options.group === true && documents.length > 1
  if (group && conflicted) return documents.map((given) => ({ id: given['_id'] as string, error: 'conflict' as const }))
  const clock = now()
  const groupTime = Math.max(clock, ...planned.map((one) => timeAfter(one.parent, clock)))
  const prepared: { document: Record<string, unknown>; parent: string | undefined }[] = []
  for (const { given, parent } of planned) {
    const rev = await revisionId(parent, given['_deleted'] === true, given, group ? groupTime : timeAfter(parent, clock))
    const ids = [rev.slice(rev.indexOf('-') + 1), ...(parent === undefined ? [] : [parent.slice(parent.indexOf('-') + 1)])]
    prepared.push({ document: { ...given, _rev: rev, _revisions: { start: generationOf(rev), ids } }, parent })
    results[documents.indexOf(given)] = { id: given['_id'] as string, rev }
  }
  // the group record goes first, so every copy stores it before its writes (CL-8.2)
  const record: Record<string, unknown>[] = []
  if (group && prepared.length > 1) {
    const content = { _id: `${GROUP_PREFIX}${crypto.randomUUID()}`, writes: prepared.map((one) => ({ id: one.document['_id'], rev: one.document['_rev'] })) }
    const rev = await revisionId(undefined, false, content, groupTime)
    record.push({ ...content, _rev: rev, _revisions: { start: 1, ids: [rev.slice(2)] } })
  }
  // in a request of its own, before its writes: storage keeps no order within one request
  if (record.length > 0) await database.bulkDocs(record as never, { new_edits: false })
  if (prepared.length > 0) await database.bulkDocs(prepared.map((one) => one.document) as never, { new_edits: false })
  if (written !== undefined) for (const one of prepared) await written(one.document['_id'] as string, one.document['_rev'] as string, one.parent)
  return results as WriteResult[]
}

/** The ids of group records (CL-8.2) and purge records (CL-9.1), system documents that replicate. */
export const GROUP_PREFIX = 'sys:group:'
export const PURGE_PREFIX = 'sys:purge:'

/** Whether a revision is the one a deleted document ends at, so writing on it starts the document again. */
async function endedOrDeleted(database: PouchDB.Database, id: string, rev: string): Promise<boolean> {
  return (await lastRevision(database, id)) === rev
}

/** The winning revision of a document whose leaves are all deletions, or undefined when there is none. */
async function lastRevision(database: PouchDB.Database, id: string): Promise<string | undefined> {
  try {
    const found = (await database.get(id, { open_revs: 'all' })) as unknown as { ok?: Revision }[]
    const leaves = found.flatMap((one) => (one.ok === undefined ? [] : [one.ok._rev]))
    return leaves.sort((a, b) => generationOf(b) - generationOf(a) || (a < b ? 1 : -1))[0]
  } catch {
    return undefined
  }
}

/**
 * CL-6.3: ends the branch of a leaf: a deletion written on top of it, with its own revision id, so it no longer
 * competes to be current. The ending replicates like any write.
 */
export async function endBranch(database: PouchDB.Database, leaf: Revision, now: () => number = Date.now, marks: Record<string, unknown> = {}): Promise<string> {
  const ending = { _id: leaf._id, _deleted: true, ...marks }
  const rev = await revisionId(leaf._rev, true, ending, timeAfter(leaf._rev, now()))
  const ids = [rev.slice(rev.indexOf('-') + 1), leaf._rev.slice(leaf._rev.indexOf('-') + 1)]
  await database.bulkDocs([{ ...ending, _rev: rev, _revisions: { start: generationOf(rev), ids } }] as never, { new_edits: false })
  return rev
}

function statusOf(error: unknown): number | undefined {
  return typeof error === 'object' && error !== null && 'status' in error && typeof error.status === 'number' ? error.status : undefined
}

/**
 * Ends a leaf's branch (CL-6.3), and when that leaves the neuron with no live leaf while a published revision it
 * followed is known, writes that revision's content again on top of it, so the neuron reads as published.
 */
export async function endKeeping(database: PouchDB.Database, leaf: Revision, published: string | undefined, now: () => number = Date.now, marks: Record<string, unknown> = {}): Promise<void> {
  await endBranch(database, leaf, now, marks)
  if (published === undefined || published === leaf._rev || (await liveLeaves(database, leaf._id)).length > 0) return
  let body: Revision
  try {
    body = (await database.get(leaf._id, { rev: published })) as unknown as Revision
  } catch {
    return
  }
  if (body._deleted === true) return
  const { _id, _rev: _old, _revisions: _path, ...content } = body
  const rev = await revisionId(published, false, content, timeAfter(published, now()))
  const ids = [rev.slice(rev.indexOf('-') + 1), published.slice(published.indexOf('-') + 1)]
  await database.bulkDocs([{ ...content, _id, _rev: rev, _revisions: { start: generationOf(rev), ids } }] as never, { new_edits: false })
}
