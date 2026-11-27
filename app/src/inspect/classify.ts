import type { Missing, NeuronInstance, Refusal, State } from '@minderal/core'

export const states: readonly { readonly state: State; readonly label: string; readonly note: string }[] = [
  { state: 'valid', label: 'Valid', note: 'follows every definition in its chain (DS-3.9)' },
  { state: 'invalid', label: 'Invalid', note: 'breaks a rule of a definition in its chain, or of the format (DS-3.9)' },
  { state: 'unresolved', label: 'Unresolved', note: 'misses a definition, a core key or an id form (DS-3.9)' },
]

/** One line for a refusal: its code, rule, where, and the values that explain it (DS-19.34). */
export function describeRefusal(refusal: Refusal): string {
  const where = refusal.at.length === 0 ? '' : ` at ${refusal.at.join('.')}`
  if (refusal.values['reason'] === 'changed_by_pipeline') {
    const becomes = refusal.values['becomes']
    const into = becomes === null ? 'null' : JSON.stringify(becomes)
    return `not valid as stored${where}: the ${String(refusal.values['type'])} pipeline turns it into ${into}, and a stored value must come out unchanged (${refusal.rule})`
  }
  const { refusals: _inner, ...values } = refusal.values as Record<string, unknown>
  const explained = Object.keys(values).length === 0 ? '' : ` ${JSON.stringify(values)}`
  return `${refusal.code} (${refusal.rule})${where}${explained}`
}

/** What the generic element says about something an unresolved neuron misses (DS-3.16). */
export function describeMissing(missing: Missing): string {
  if (missing.reason === 'deleted') return `${missing.id} was deleted. Restore it to read this neuron.`
  if (missing.reason === 'absent') return `${missing.id} is missing from the dataset.`
  if (missing.id.startsWith('@')) return `It holds ${missing.id}, which this core library does not define. Update the core library.`
  if (missing.id.startsWith('core:')) return `It needs ${missing.id}, which this core library does not have. Update the core library.`
  return `Its id ${missing.id} has a form this core library does not define. Update the core library.`
}

/** A neuron's title in a list: its text (DS-16.10), which is its id when nothing gives it another. */
export function titleOf(instance: NeuronInstance): string {
  return instance.text ?? instance.id
}
