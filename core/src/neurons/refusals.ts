/** The codes of DS-19.34, in its order. A code never changes its meaning; a library version may add codes. */
export const REFUSAL_CODES = [
  'wrong_form',
  'too_short',
  'too_long',
  'out_of_range',
  'not_an_option',
  'not_valid',
  'required',
  'unknown_key',
  'no_conversion',
  'missing_definition',
  'check_failed',
  'nothing_there',
  'unknown_function',
  'timed_out',
  'cancelled',
  'not_permitted',
  'unavailable',
  'needs_index',
  'missing_target',
  'too_deep',
  'too_many_steps',
  'behind',
  'not_allowed',
  'integrity',
] as const

export type RefusalCode = (typeof REFUSAL_CODES)[number]

/** One step into a JSON value: an object key or an array index. */
export type PathStep = string | number

/**
 * One refusal (DS-19.34): its code, where it happened, the rule behind it, and the values that explain it.
 * Core UIs write the sentence; code and AI agents act on the code and the values.
 */
export interface Refusal {
  readonly code: RefusalCode
  /** Where in the neuron or the input: keys and indexes from its root. Empty for the whole of it. */
  readonly at: readonly PathStep[]
  /** The rule that refused, such as `DS-5.5`. */
  readonly rule: string
  readonly values: Readonly<Record<string, unknown>>
}

export function refusal(code: RefusalCode, rule: string, at: readonly PathStep[] = [], values: Record<string, unknown> = {}): Refusal {
  return { code, rule, at, values }
}
