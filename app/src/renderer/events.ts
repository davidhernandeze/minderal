import type { Json } from '@minderal/core'

/** The neuron an event opens (dataset.md DS-23.24), or undefined when it is a step, which runs from phase 12. */
export function opens(event: Json | undefined): string | null | undefined {
  if (event === null || typeof event !== 'object' || Array.isArray(event) || !Object.hasOwn(event, '@open')) return undefined
  const id = (event as Record<string, Json>)['@open']
  return typeof id === 'string' ? id : null
}
