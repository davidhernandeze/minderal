import type { Json, StoredNeuron } from '../neurons/format.js'
import { baseDefinitions } from './definitions/base.js'
import { listDefinitions } from './definitions/lists.js'
import { primitiveDefinitions } from './definitions/primitives.js'

/**
 * The core library: the core definitions of this version, in code form (DS-5.1, DS-10.1). Within one
 * version they all exist and never change (DS-10.2), so their stored forms are frozen once and shared.
 */
export class Library {
  private readonly definitions: ReadonlyMap<string, StoredNeuron>

  constructor(definitions: readonly StoredNeuron[]) {
    const map = new Map<string, StoredNeuron>()
    for (const definition of definitions) {
      if (map.has(definition._id)) throw new Error(`Core definition ${definition._id} is defined twice`)
      map.set(definition._id, deepFreeze(structuredClone(definition)))
    }
    this.definitions = map
  }

  /** Every core definition id, compared by code point. */
  ids(): string[] {
    return [...this.definitions.keys()].sort(byCodePoint)
  }

  has(id: string): boolean {
    return this.definitions.has(id)
  }

  /** A core definition's data in stored form, everything but its code (DS-5.3). */
  storedForm(id: string): StoredNeuron | undefined {
    return this.definitions.get(id)
  }

  /** The id a definition extends: its `@extends`, or `core:neuron` without one (DS-8.5, DS-10.8). */
  extendsOf(id: string): string | undefined {
    const definition = this.definitions.get(id)
    if (definition === undefined) return undefined
    if (id === 'core:neuron') return id
    const target = definition['@extends']
    return typeof target === 'string' ? target : 'core:neuron'
  }

  /** The extends chain of a core definition, from itself to `core:neuron` (DS-8.6, DS-10.9). */
  chain(id: string): string[] {
    const chain: string[] = []
    let current: string | undefined = id
    while (current !== undefined && !chain.includes(current)) {
      chain.push(current)
      if (current === 'core:neuron') break
      current = this.extendsOf(current)
    }
    return chain
  }
}

export function byCodePoint(a: string, b: string): number {
  // UTF-16 order differs from code point order only above U+FFFF; compare code points to be exact
  const left = [...a]
  const right = [...b]
  for (let index = 0; index < Math.min(left.length, right.length); index += 1) {
    const difference = (left[index]?.codePointAt(0) ?? 0) - (right[index]?.codePointAt(0) ?? 0)
    if (difference !== 0) return difference
  }
  return left.length - right.length
}

function deepFreeze<T extends Json>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const child of Object.values(value)) deepFreeze(child as Json)
    Object.freeze(value)
  }
  return value
}

/** This version's core library. */
export const library = new Library([...baseDefinitions, ...primitiveDefinitions, ...listDefinitions])
