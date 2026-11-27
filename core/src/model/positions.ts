/**
 * Positions among the children of a parent (DS-20.14–20.16): base-36 fractions written as their digits
 * after the point, so text order is number order. A new position goes between two others without writing
 * any other child.
 */

/** A position: 1 to 256 characters of `0`–`9` and `a`–`z`, the last not `0` (DS-20.16). */
export const POSITION = /^[0-9a-z]{0,255}[1-9a-z]$/
/** The longest position (DS-20.16). */
export const MAX_POSITION_LENGTH = 256
/** The longest position a neuron placed at an end gets, when there is room (DS-20.16). */
const END_LENGTH = 8
const BASE = 36n

const digits = (text: string): bigint => [...text].reduce((total, character) => total * BASE + BigInt(Number.parseInt(character, 36)), 0n)

/** The value of a position at `length` digits, rounded down, or up, when it has more digits than that. */
function scaled(position: string, length: number, roundUp: boolean): bigint {
  if (position.length <= length) return digits(position) * BASE ** BigInt(length - position.length)
  // the digits it has beyond `length` are never all 0, since its last digit is not (DS-20.16)
  return digits(position.slice(0, length)) + (roundUp ? 1n : 0n)
}

/** The position of `value` / 36^length, without its trailing zeros; undefined for 0. */
function written(value: bigint, length: number): string | undefined {
  if (value <= 0n) return undefined
  return value.toString(36).padStart(length, '0').replace(/0+$/, '')
}

/** The middle one, or the lower of the two in the middle, of the positions with the fewest digits between `after` and `before`. */
function middle(after: string | null, before: string | null): string | undefined {
  for (let length = 1; length <= MAX_POSITION_LENGTH; length += 1) {
    const top = BASE ** BigInt(length)
    // a missing lower bound counts as 0, and a missing upper one as 1 (DS-20.16)
    const low = (after === null ? 0n : scaled(after, length, false)) + 1n
    const high = (before === null ? top : scaled(before, length, true)) - 1n
    if (low <= high) return written(low + (high - low) / 2n, length)
  }
  return undefined
}

/**
 * The position of a neuron placed after `after` and before `before`, either one null when there is no
 * child on that side (DS-20.16). Undefined when the position would be longer than 256 characters, which
 * is refused.
 */
export function positionBetween(after: string | null, before: string | null): string | undefined {
  if (after === null && before === null) return 'i'
  if (before === null && after !== null) {
    // the lowest position of up to 8 characters above `after`
    const value = scaled(after, END_LENGTH, false) + 1n
    if (value < BASE ** BigInt(END_LENGTH)) return written(value, END_LENGTH)
  }
  if (after === null && before !== null) {
    // the highest position of up to 8 characters below `before`
    const found = written(scaled(before, END_LENGTH, true) - 1n, END_LENGTH)
    if (found !== undefined) return found
  }
  return middle(after, before)
}
