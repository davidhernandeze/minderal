import { checkStoredNeuron, idForm, isMalformed, type Refusal, type StoredDocument } from '@minderal/core'

/** What the id of a stored document says about it (dataset.md DS-8.2, DS-8.4). */
export type Kind = 'definition' | 'data' | 'core-id' | 'malformed' | 'unknown-form'

export interface Classified {
  readonly document: StoredDocument
  readonly kind: Kind
  /** Refusals of the format beneath every neuron (§5). */
  readonly format: readonly Refusal[]
}

export const kinds: readonly { readonly kind: Kind; readonly label: string; readonly note: string }[] = [
  { kind: 'definition', label: 'Definitions', note: 'def: ids (DS-8.2)' },
  { kind: 'data', label: 'Data neurons', note: 'data: ids (DS-8.2)' },
  { kind: 'core-id', label: 'Core ids', note: 'a dataset stores no core: id (DS-8.4)' },
  { kind: 'malformed', label: 'Malformed ids', note: 'def: or data: without a lowercase uuid (DS-11.1)' },
  { kind: 'unknown-form', label: 'Unknown id form', note: 'unresolved: a form this library does not define (DS-8.4)' },
]

export function classify(document: StoredDocument): Classified {
  const id = document._id
  const form = idForm(id)
  let kind: Kind
  if (form === 'core') kind = 'core-id'
  else if (form === 'def') kind = 'definition'
  else if (form === 'data') kind = 'data'
  else kind = isMalformed(id) ? 'malformed' : 'unknown-form'
  return { document, kind, format: checkStoredNeuron(document) }
}

/** One line for a refusal: its code, rule, where, and the values that explain it (DS-19.34). */
export function describeRefusal(refusal: Refusal): string {
  const where = refusal.at.length === 0 ? '' : ` at ${refusal.at.join('.')}`
  const { refusals: _inner, ...values } = refusal.values as Record<string, unknown>
  const explained = Object.keys(values).length === 0 ? '' : ` ${JSON.stringify(values)}`
  return `${refusal.code} (${refusal.rule})${where}${explained}`
}
