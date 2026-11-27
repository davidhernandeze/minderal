import type { StoredDocument } from '../dataset/Documents.js'
import type { Json, StoredNeuron } from '../neurons/format.js'
import { roleOf, type Role } from '../neurons/ids.js'
import type { Refusal } from '../neurons/refusals.js'
import { Judge, type ReadValue, type State } from './judge.js'
import type { Missing } from './resolve.js'
import { Snapshot } from './Snapshot.js'

/**
 * A neuron as a core reads it (DS-18.1): its id, revision and state, its values with defaults, and what
 * it breaks or misses. It holds one revision and never changes (DS-18.5). Representations and functions
 * come with later phases.
 */
export interface NeuronInstance {
  readonly id: string
  readonly rev: string
  readonly state: State
  /** What its id says it is (DS-8.2); undefined for an id form this library does not define. */
  readonly role: Role | undefined
  /** Whether it holds `@deleted_at`: still stored, and missing for every other rule (DS-20.18, DS-20.19). */
  readonly deleted: boolean
  /** The definition it extends directly, and its chain to `core:neuron` (DS-8.6). */
  readonly extends: string
  readonly chain: readonly string[]
  /** Its fields as they read, core-reserved ones included, with defaults (DS-8.16). Empty when unresolved. */
  readonly values: Readonly<Record<string, ReadValue>>
  /** Every rule it breaks, and where (DS-18.3). */
  readonly broken: readonly Refusal[]
  /** The definitions, core keys or id form it misses, when unresolved (DS-3.15). */
  readonly missing: readonly Missing[]
  /** The neuron as it is stored, unchanged (DS-3.15, DS-18.4). */
  readonly stored: StoredDocument
}

export type ReadDocument = (id: string) => Promise<StoredDocument | undefined>

/** Reads neurons of the copy through their definitions, as one snapshot of it (DS-9.3). */
export async function readNeurons(read: ReadDocument, documents: readonly StoredDocument[]): Promise<NeuronInstance[]> {
  const snapshot = await Snapshot.gather(async (id) => (await read(id)) as unknown as Json | undefined, documents as unknown as Json[])
  const judge = new Judge(snapshot)
  return documents.map((document) => {
    const judged = judge.judge(document as unknown as StoredNeuron)
    return {
      id: document._id,
      rev: document._rev,
      state: judged.state,
      role: roleOf(document._id),
      deleted: document['@deleted_at'] !== undefined && document['@deleted_at'] !== null,
      extends: judged.extends,
      chain: judged.chain,
      values: Object.fromEntries(judged.values),
      broken: judged.broken,
      missing: judged.missing,
      stored: document,
    }
  })
}
