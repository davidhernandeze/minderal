import type { LocalValues } from '../dataset/locals.js'
import type { StoredDocument } from '../dataset/Documents.js'
import type { JsonObject } from '../neurons/format.js'

/**
 * Local neurons (dataset.md DS-29.12): neurons one device keeps in its store of local values, never in the copy.
 * Each is one document, kept whole under its id, so it is written and read back as it is.
 */
const DOCUMENT = '@document'

/** The document of a local neuron this device keeps, or undefined. */
export function localDocument(locals: LocalValues | undefined, id: string): StoredDocument | undefined {
  const kept = locals?.get(id, DOCUMENT)
  if (kept === null || kept === undefined || typeof kept !== 'object' || Array.isArray(kept)) return undefined
  return (kept as JsonObject)._id === id ? (kept as unknown as StoredDocument) : undefined
}

/** Keeps a local neuron's document on this device, in place of the one it kept. */
export async function writeLocal(locals: LocalValues, document: JsonObject): Promise<void> {
  await locals.set(document._id as string, DOCUMENT, document)
}

/** Forgets a local neuron on this device, and every local value kept within it when it is a workspace (DS-29.14). */
export async function deleteLocal(locals: LocalValues, id: string): Promise<void> {
  await locals.set(id, DOCUMENT, null)
  await locals.drop(id)
}
