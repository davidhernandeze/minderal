import type { Json } from '../neurons/format.js'
import type { RefusalCode } from '../neurons/refusals.js'

/** What one call of a parser or a conversion ended with. */
export type Outcome =
  | { readonly kind: 'next'; readonly value: Json; readonly type: string | undefined }
  | { readonly kind: 'accept'; readonly value: Json }
  | { readonly kind: 'reject'; readonly code: RefusalCode; readonly values: Record<string, unknown> }
  /** The code broke DS-19.25: no callback, a second one, or a throw. It has rejected the value. */
  | { readonly kind: 'misbehaved'; readonly reason: 'no_callback' | 'second_callback' | 'threw' }

/** Thrown when parsing runs out of its step budget (DS-19.17); it passes through parser code. */
export class OutOfSteps extends Error {}

interface Callbacks {
  next(value?: Json, type?: string): void
  accept(value?: Json): void
  reject(code: RefusalCode, values?: Record<string, unknown>): void
}

/**
 * Runs parser or conversion code and holds it to DS-19.25: exactly one callback, exactly once, before it
 * returns. Its return value means nothing.
 */
export function callOnce(input: Json, run: (callbacks: Callbacks) => void): Outcome {
  let outcome: Outcome | undefined
  let calls = 0
  const settle = (next: Outcome): void => {
    calls += 1
    if (calls === 1) outcome = next
  }
  // `arguments.length` tells `next()` from `next(undefined)`; both use the input, and `null` is a value
  const callbacks: Callbacks = {
    next(...given: [Json?, string?]) {
      const value = given.length === 0 || given[0] === undefined ? input : given[0]
      settle({ kind: 'next', value, type: given[1] })
    },
    accept(...given: [Json?]) {
      const value = given.length === 0 || given[0] === undefined ? input : given[0]
      settle({ kind: 'accept', value })
    },
    reject(code, values = {}) {
      settle({ kind: 'reject', code, values })
    },
  }
  try {
    run(callbacks)
  } catch (error) {
    if (error instanceof OutOfSteps) throw error
    return { kind: 'misbehaved', reason: 'threw' }
  }
  if (calls === 0 || outcome === undefined) return { kind: 'misbehaved', reason: 'no_callback' }
  if (calls > 1) return { kind: 'misbehaved', reason: 'second_callback' }
  return outcome
}
