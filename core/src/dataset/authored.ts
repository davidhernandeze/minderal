import { NeuronRefusedError } from '../errors.js'
import { library } from '../library/Library.js'
import { isSystemId } from '../neurons/ids.js'
import { refusal, type Refusal } from '../neurons/refusals.js'
import type { DocumentStore } from './DocumentStore.js'
import type { NewDocument } from './Documents.js'

/**
 * Authorship (dataset.md §27): every write a core makes goes through this store. It stamps `@created_by` and
 * `@updated_by` with the author the core acts for (DS-27.4), and refuses a write its author may not make (DS-27.5,
 * DS-27.7), whoever asked for it: the writer, a function's run, an event, or a raw write.
 */

/** The author a core acts for: a user's id, `system`, or null for none (DS-27.3). */
export type Author = string | null

export interface AuthoredStore extends DocumentStore {
  /** The author the writes are made as. */
  author(): Author
}

export function authoredStore(store: DocumentStore, author: () => Author): AuthoredStore {
  const stamp = async (documents: readonly NewDocument[]): Promise<NewDocument[]> => {
    const who = author()
    const out: NewDocument[] = []
    for (const document of documents) {
      if (isSystemId(document._id)) {
        out.push(document)
        continue
      }
      await permitted(store, document, who)
      out.push(stamped(document, who))
    }
    return out
  }
  return {
    get: async (id, conflicts) => store.get(id, conflicts),
    put: async (document) => store.put((await stamp([document]))[0] as NewDocument),
    bulk: async (documents, options) => store.bulk(await stamp(documents), options),
    remove: async (id, rev) => {
      await permitted(store, { _id: id, _rev: rev, _deleted: true }, author())
      await store.remove(id, rev)
    },
    list: async () => store.list(),
    watch: (listener) => store.watch(listener),
    ...(store.locals === undefined ? {} : { locals: store.locals }),
    author,
  }
}

/** DS-27.4: the author of this write, and of the first one; null leaves the key out, which reads `null`. */
function stamped(document: NewDocument, who: Author): NewDocument {
  if (document['_deleted'] === true) return document
  const next: Record<string, unknown> = { ...document }
  const creating = document._rev === undefined
  if (who === null) {
    delete next['@updated_by']
    if (creating) delete next['@created_by']
  } else {
    next['@updated_by'] = who
    if (creating) next['@created_by'] = who
  }
  return next as NewDocument
}

/**
 * DS-27.5: the nearest definition in the chain of what the neuron extends that holds `@written_by_roles` names the
 * roles that write it; `system` writes everything. A deletion is judged by the neuron it deletes.
 */
async function permitted(store: DocumentStore, document: NewDocument, who: Author): Promise<void> {
  const reason = await notPermitted((id) => store.get(id, false), document, who)
  if (reason !== undefined) throw new NeuronRefusedError(`write ${document._id}`, [reason])
}

type Get = (id: string) => Promise<Readonly<Record<string, unknown>> | undefined>

/** Why an author may not write a neuron as given (DS-27.5), or undefined when they may. */
export async function notPermitted(get: Get, document: Readonly<Record<string, unknown>>, who: Author): Promise<Refusal | undefined> {
  if (who === 'system') return undefined
  let extended = document['@extends']
  if (typeof extended !== 'string' && document['_rev'] !== undefined) extended = (await get(document['_id'] as string))?.['@extends']
  const roles = await writtenByRoles(get, typeof extended === 'string' ? extended : 'core:neuron')
  if (roles === undefined) return undefined
  const user = who === null ? undefined : await get(who)
  const held = Array.isArray(user?.['roles']) ? (user['roles'] as unknown[]) : []
  if (roles.some((role) => held.includes(role))) return undefined
  return refusal('not_permitted', 'DS-27.7', [], { author: who, roles })
}

/**
 * CL-6.8: why a revision is forbidden, or undefined: its author may not write it, or the node that sent it may not
 * write as that author. A node that is not trusted writes only as its owner; a trusted one as anyone. A node with no
 * `core:node` neuron yet is not judged as a node.
 */
export async function forbidden(get: Get, revision: Readonly<Record<string, unknown>>, sender: { readonly owner: string | null; readonly trusted: boolean } | undefined): Promise<Refusal | undefined> {
  const author = typeof revision['@updated_by'] === 'string' ? revision['@updated_by'] : null
  const reason = await notPermitted(get, revision, author)
  if (reason !== undefined) return reason
  if (sender === undefined || sender.trusted || author === sender.owner) return undefined
  return refusal('not_permitted', 'CL-6.8', [], { author, owner: sender.owner, reason: 'a node writes only as its owner' })
}

/** The roles the nearest definition of a chain names, from the definition given up to `core:neuron`; undefined for none. */
async function writtenByRoles(get: Get, start: string): Promise<string[] | undefined> {
  let current: string | undefined = start
  const seen = new Set<string>()
  while (current !== undefined && !seen.has(current)) {
    seen.add(current)
    const definition: Readonly<Record<string, unknown>> | undefined = current.startsWith('core:') ? library.storedForm(current) : await get(current)
    if (definition === undefined) return undefined
    const roles = definition['@written_by_roles']
    if (Array.isArray(roles)) return roles.filter((role): role is string => typeof role === 'string')
    if (current === 'core:neuron') return undefined
    current = typeof definition['@extends'] === 'string' ? definition['@extends'] : 'core:neuron'
  }
  return undefined
}
