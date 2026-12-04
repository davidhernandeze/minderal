import type { Json } from '../../neurons/format.js'
import { refusal, type Refusal } from '../../neurons/refusals.js'
import type { ConversionCode, ConversionPipe, ParserCode, SelfPipe } from '../../parsing/code.js'

export function parser(name: string, reads: readonly string[], rule: string, run: (pipe: SelfPipe) => void): ParserCode {
  return { name, reads, rule, run }
}

export function conversion(
  key: string,
  reads: readonly string[],
  rule: string,
  run: (pipe: ConversionPipe) => void,
  returns?: readonly string[],
): ConversionCode {
  return returns === undefined ? { key, reads, rule, run } : { key, reads, rule, returns, run }
}

export const isString = (value: Json): value is string => typeof value === 'string'
export const isNumber = (value: Json): value is number => typeof value === 'number' && Number.isFinite(value)
export const isPlainObject = (value: Json): value is Readonly<Record<string, Json>> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

/** How deep a value is: a list or an object inside another is one level more (DS-21.24). */
export function depth(value: Json): number {
  let deepest = 0
  const stack: { value: Json; level: number }[] = [{ value, level: 0 }]
  while (stack.length > 0) {
    const { value: current, level } = stack.pop() as { value: Json; level: number }
    if (current === null || typeof current !== 'object') continue
    const inner = level + 1
    if (inner > deepest) deepest = inner
    for (const child of Object.values(current)) stack.push({ value: child as Json, level: inner })
  }
  return deepest
}

export function utf8Bytes(value: Json): number {
  return new TextEncoder().encode(JSON.stringify(value)).length
}

/** A parameter set where a rule does not allow it, such as `@slice` on an email (DS-21.11). */
export function notAllowed(rule: string, parameter: string): Refusal {
  return refusal('not_allowed', rule, [parameter], { rule })
}
