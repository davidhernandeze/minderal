import type { LocalValues } from '../dataset/locals.js'
import { writtenAt } from '../storage/revisions.js'
import type { StoredDocument } from '../dataset/Documents.js'
import type { Lookups } from '../dataset/Lookups.js'
import { roleOf, type Role } from '../neurons/ids.js'
import type { Refusal } from '../neurons/refusals.js'
import type { ReadValue, State } from './judge.js'
import { Reading, type NeuronThing } from './represent.js'
import type { Missing } from './resolve.js'

/**
 * A neuron as a core reads it (DS-18.1): its id, revision and state, its values with defaults, and what
 * it breaks or misses. It holds one revision and never changes (DS-18.5). Representations and functions
 * come with later phases.
 */
export interface NeuronInstance {
  readonly id: string
  readonly rev: string
  /** When it was last written: the time in its revision id (DS-20.4, cluster.md CL-5.1), or null for an id without one. */
  readonly written_at: string | null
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
  /** Its text (DS-16.10): its `core:string`, or null for none or an unresolved neuron. */
  readonly text: string | null
  /** Why its text could not be given, such as a template that reaches itself (DS-13.9). */
  readonly textError?: readonly Refusal[]
  /** Its relations whose target is missing, deleted, or no longer fits the declaration (DS-12.9). */
  readonly dangling: readonly string[]
  /** The neuron as it is stored, unchanged (DS-3.15, DS-18.4). */
  readonly stored: StoredDocument
  /** After a local write: each path of `@indexed_by` that emits nothing, and why (DS-20.29). */
  readonly unindexed?: readonly { readonly path: string; readonly reason: string }[]
}

export type ReadDocument = (id: string) => Promise<StoredDocument | undefined>

/** Reads neurons of the copy through their definitions, as one reading of it (DS-9.3). */
export async function readNeurons(read: ReadDocument, documents: readonly StoredDocument[], lookups?: Lookups, locals?: LocalValues): Promise<NeuronInstance[]> {
  const reading = await Reading.start(read, documents, lookups, [], locals)
  return Promise.all(documents.map(async (document) => instanceOf(reading, await reading.settled(document))))
}

/** A neuron instance, with its text and the relations that dangle. */
export async function instanceOf(reading: Reading, thing: NeuronThing): Promise<NeuronInstance> {
  const judged = thing.judged
  const document = thing.stored as unknown as StoredDocument
  const text = judged.state === 'unresolved' ? { ok: true as const, value: null } : await reading.text(thing)
  return {
    id: document._id,
    rev: document._rev,
    written_at: writtenAt(document._rev),
    state: judged.state,
    role: roleOf(document._id),
    deleted: document['@deleted_at'] !== undefined && document['@deleted_at'] !== null,
    extends: judged.extends,
    chain: judged.chain,
    values: Object.fromEntries(judged.values),
    broken: judged.broken,
    missing: judged.missing,
    text: text.ok ? text.value : null,
    ...(text.ok ? {} : { textError: text.refusals }),
    dangling: judged.state === 'unresolved' ? [] : await reading.dangling(thing),
    stored: document,
  }
}
