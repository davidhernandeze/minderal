import { createHash } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createDataset, type Author, type Core, type JsonObject } from '@minderal/core'
import { rawDocuments } from '@minderal/core/testing'

/** The stored neurons of a dataset at one moment: what a scratch copy starts from. */
export interface Snapshot {
  readonly datasetId: string
  readonly documents: readonly JsonObject[]
  /** Each neuron's revision in the dataset. */
  readonly revs: ReadonlyMap<string, string>
  /** A hash of every id and revision: equal hashes, equal datasets. */
  readonly hash: string
  readonly author: Author
}

/** Reads every stored neuron of a dataset (DS-3.1). In client mode this reads the whole dataset over the network. */
export async function snapshotOf(core: Core): Promise<Snapshot> {
  const all = await core.dataset.readAll()
  const documents: JsonObject[] = []
  const revs = new Map<string, string>()
  for (const neuron of all) {
    if (neuron.id.startsWith('local:')) continue
    documents.push(neuron.stored as JsonObject)
    revs.set(neuron.id, neuron.rev)
  }
  const hash = createHash('sha256').update([...revs].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([id, rev]) => `${id} ${rev}`).join('\n')).digest('hex').slice(0, 16)
  return { datasetId: core.datasetId, documents, revs, hash, author: core.author }
}

/** A throwaway copy of a dataset, with its revisions mapped to the copy's, to dry-run writes in. */
export interface Scratch {
  readonly core: Core
  readonly snapshot: Snapshot
  /** For a revision of the dataset, the copy's revision of the same neuron; the revision itself otherwise. */
  revOf(id: string, rev: string): string
  dispose(): Promise<void>
}

/**
 * Makes a scratch copy: an empty dataset with the same id in a temporary home, seeded with the snapshot's stored
 * documents as they are (no rule checks them again: they are the dataset's own), acting as the dataset's author.
 */
export async function scratchOf(snapshot: Snapshot): Promise<Scratch> {
  const home = await mkdtemp(join(tmpdir(), 'minderal-scratch-'))
  let core: Core | undefined
  try {
    core = await createDataset({ home, datasetId: snapshot.datasetId, name: 'scratch', storage: { engine: 'local' } })
    const documents = snapshot.documents.map((document) => {
      const { _rev: _r, _conflicts: _c, _revisions: _v, ...rest } = document as Record<string, unknown>
      return rest as JsonObject & { _id: string }
    })
    // the copy is the one node of a dataset it created, so trusted (CL-1.6): it seeds the dataset's own neurons as
    // `system`, users, nodes and secrets included, which no author may write (DS-27.5)
    core.actAs('system')
    for (let start = 0; start < documents.length; start += 500) await rawDocuments(core).bulk(documents.slice(start, start + 500))
    const copied = new Map<string, string>()
    for (const neuron of await core.dataset.readAll()) copied.set(neuron.id, neuron.rev)
    try {
      core.actAs(snapshot.author)
    } catch {
      // `system`, once the seeded nodes leave the copy no longer the only one: write as no one
      core.actAs(null)
    }
    const opened = core
    return {
      core: opened,
      snapshot,
      revOf: (id, rev) => (snapshot.revs.get(id) === rev ? (copied.get(id) ?? rev) : rev),
      dispose: async () => {
        await opened.close().catch(() => undefined)
        await rm(home, { recursive: true, force: true })
      },
    }
  } catch (error) {
    await core?.close().catch(() => undefined)
    await rm(home, { recursive: true, force: true })
    throw error
  }
}
