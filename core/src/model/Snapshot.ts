import { library, type Library } from '../library/Library.js'
import type { Json, StoredNeuron } from '../neurons/format.js'
import { idForm } from '../neurons/ids.js'
import type { PrimitiveCode } from '../parsing/code.js'
import type { DefinitionSource } from '../parsing/primitives.js'

/** Reads one stored document of the copy, or undefined. */
export type ReadDocument = (id: string) => Promise<Json | undefined>

/** Why a definition is missing (DS-3.16 says what a core UI shows for each). */
export type MissingReason = 'core' | 'deleted' | 'absent'

const DEFINITION_ID = /^def:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

/**
 * The definitions a reading needs, taken from the copy at one moment (DS-9.3), with the core library
 * under them. Every rule of the reading looks definitions up here and nowhere else, so one reading sees
 * one version of each. A deleted definition counts as missing (DS-20.18).
 */
export class Snapshot implements DefinitionSource {
  readonly library: Library
  private readonly custom: Map<string, StoredNeuron>
  private readonly missingReasons: Map<string, MissingReason>

  private constructor(lib: Library) {
    this.library = lib
    this.custom = new Map()
    this.missingReasons = new Map()
  }

  /**
   * Gathers every custom definition that the given documents name, and those they name in turn, until
   * nothing new is named. Names are found by form: any string that is a well-formed `def:` id.
   */
  static async gather(read: ReadDocument, documents: readonly Json[], lib: Library = library): Promise<Snapshot> {
    const snapshot = new Snapshot(lib)
    await snapshot.include(read, documents)
    return snapshot
  }

  /**
   * Gathers the definitions more documents name, into this snapshot. Definitions already in it are never
   * read again, so one reading keeps seeing one version of each (DS-9.3).
   */
  async include(read: ReadDocument, documents: readonly Json[]): Promise<void> {
    const snapshot = this
    const queue = new Set<string>()
    const visit = (value: Json): void => {
      for (const id of namedIds(value)) if (!snapshot.custom.has(id) && !snapshot.missingReasons.has(id)) queue.add(id)
    }
    documents.forEach(visit)
    while (queue.size > 0) {
      const batch = [...queue]
      queue.clear()
      const found = await Promise.all(batch.map(async (id) => [id, await read(id)] as const))
      for (const [id, document] of found) {
        if (document === undefined || document === null || typeof document !== 'object' || Array.isArray(document)) {
          snapshot.missingReasons.set(id, 'absent')
          continue
        }
        const neuron = document as StoredNeuron
        if (neuron['@deleted_at'] !== undefined && neuron['@deleted_at'] !== null) {
          snapshot.missingReasons.set(id, 'deleted')
          continue
        }
        snapshot.custom.set(id, neuron)
        visit(neuron)
      }
    }
  }

  /** A definition in stored form: a core one from the library, a custom one from the copy. */
  storedForm(id: string): StoredNeuron | undefined {
    if (id.startsWith('core:')) return this.library.storedForm(id)
    return this.custom.get(id)
  }

  code(id: string): PrimitiveCode | undefined {
    return this.library.code(id)
  }

  /** Why a definition is missing, or undefined when it is there. */
  missing(id: string): MissingReason | undefined {
    if (id.startsWith('core:')) return this.library.has(id) ? undefined : 'core'
    if (this.custom.has(id)) return undefined
    return this.missingReasons.get(id) ?? 'absent'
  }

  /** Whether an id names a definition this snapshot can use. */
  has(id: string): boolean {
    return this.missing(id) === undefined && (idForm(id) === 'core' || idForm(id) === 'def')
  }
}

/** A well-formed `def:` id anywhere in a text. */
const DEFINITION_IN = /def:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}(?![0-9a-f-])/g

/**
 * Every well-formed `def:` id that the strings and keys of a value name: whole, as a type, or inside one, such as
 * `def:…[]` and `V<K>` (DS-14.8), a call such as `def:…()` (DS-23.6), or a path of a template.
 */
function namedIds(value: Json): string[] {
  const ids: string[] = []
  const add = (text: string): void => {
    if (text.startsWith('def:') && DEFINITION_ID.test(text)) ids.push(text)
    else if (text.includes('def:')) for (const match of text.matchAll(DEFINITION_IN)) ids.push(match[0])
  }
  const stack: Json[] = [value]
  while (stack.length > 0) {
    const current = stack.pop() as Json
    if (typeof current === 'string') {
      add(current)
      continue
    }
    if (current === null || typeof current !== 'object') continue
    for (const [key, child] of Object.entries(current)) {
      // keys of @from, @to and @fields are ids and types too (DS-17.6, DS-16.2, DS-14.8)
      add(key)
      stack.push(child as Json)
    }
  }
  return ids
}
