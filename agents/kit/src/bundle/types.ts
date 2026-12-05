import type { JsonObject } from '@minderal/core'

/**
 * A bundle: neurons as `dataset.md` specifies them, with `$name` references in place of ids the core has not given
 * yet (DS-11.6), and a list of operations (agents.md §2). The compiler removes both before anything is written.
 *
 * A reference is a string `$name` (`name`: lowercase letters, digits and `_`, starting with a letter) that some
 * `create` declares as its `ref`, or one of the predefined references: `$app`, the app neuron, and `$home`, the list
 * holding the widgets of the app's home. It may stand anywhere an id may, keys of `values` included. A string that
 * starts with `$$` is the same string with one `$` less, for text that starts with `$`.
 */
export type Bundle = readonly BundleOp[]

/** Where a neuron goes among its siblings, or in a list (DS-20.14, DS-22.6). */
export type Place = 'first' | 'last' | { readonly before: string } | { readonly after: string }

/** Creates a data neuron of `create`, or with `as: "definition"` a definition extending it; `in` adds it to a list. */
export interface CreateOp {
  readonly ref?: string
  readonly create: string
  readonly as?: 'data' | 'definition'
  readonly values?: JsonObject
  readonly place?: Place
  readonly in?: string
}

/** Sets the fields `values` names, and only those (DS-18.16); `rev` is the revision it starts from, read when left out. */
export interface UpdateOp {
  readonly update: string
  readonly rev?: string
  readonly values: JsonObject
  readonly place?: Place
}

export interface AddOp {
  readonly add: string
  readonly item: string
  readonly place?: Place
}

export interface RemoveOp {
  readonly remove: string
  readonly item: string
}

export interface MoveOp {
  readonly move: string
  readonly rev?: string
  readonly place: Place
}

export interface DeleteOp {
  readonly delete: string
  readonly rev?: string
}

export interface RestoreOp {
  readonly restore: string
  readonly rev?: string
}

export type BundleOp = CreateOp | UpdateOp | AddOp | RemoveOp | MoveOp | DeleteOp | RestoreOp

export type OpKind = 'create' | 'update' | 'add' | 'remove' | 'move' | 'delete' | 'restore'

export const OP_KINDS: readonly OpKind[] = ['create', 'update', 'add', 'remove', 'move', 'delete', 'restore']

/** A mistake in a bundle found before anything ran: where (`[op index, …path]`) and what. */
export interface CompileError {
  readonly at: readonly (string | number)[]
  readonly message: string
}

export function kindOf(op: BundleOp): OpKind {
  for (const kind of OP_KINDS) if (Object.hasOwn(op, kind)) return kind
  throw new TypeError('An operation names none of create, update, add, remove, move, delete, restore')
}
