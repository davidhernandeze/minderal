/**
 * Text helpers on code points (dataset.md DS-21.2: a character is a Unicode code point, and white space
 * is the property White_Space, of Unicode 16.0).
 */

const WHITE_SPACE_START = /^\p{White_Space}+/u
const WHITE_SPACE_END = /\p{White_Space}+$/u
const LINE_BREAKS = /\r\n|[\n\u000B\u000C\r\u0085\u2028\u2029]/g

export function codePoints(text: string): string[] {
  return Array.from(text)
}

export function length(text: string): number {
  let count = 0
  for (const _ of text) count += 1
  return count
}

export function slice(text: string, count: number): string {
  if (count <= 0) return ''
  let result = ''
  let taken = 0
  for (const character of text) {
    if (taken === count) break
    result += character
    taken += 1
  }
  return result
}

export function trim(text: string): string {
  return trimEnd(text.replace(WHITE_SPACE_START, ''))
}

export function trimEnd(text: string): string {
  return text.replace(WHITE_SPACE_END, '')
}

/** Each line break, CR LF counting as one, becomes `replacement` (DS-21.7 step 1). */
export function replaceLineBreaks(text: string, replacement: string): string {
  return text.replace(LINE_BREAKS, replacement)
}

/** Compares by code point, as the spec orders text (DS-20.15, DS-25.8). */
export function compareCodePoints(a: string, b: string): number {
  const left = a[Symbol.iterator]()
  const right = b[Symbol.iterator]()
  while (true) {
    const x = left.next()
    const y = right.next()
    if (x.done === true || y.done === true) return (x.done === true ? 0 : 1) - (y.done === true ? 0 : 1)
    const difference = (x.value.codePointAt(0) ?? 0) - (y.value.codePointAt(0) ?? 0)
    if (difference !== 0) return difference
  }
}
