import { CORE_ID, DATASET_ID } from '../neurons/ids.js'
import { isMemberName } from '../neurons/names.js'

/**
 * The grammars of member paths (dataset.md DS-16.16), input paths (DS-17.23) and string templates
 * (DS-16.19). Each is parsed by walking its grammar, character by character; nothing is ever translated
 * into code (DS-13.4).
 */

export type Index = number | string

/** One segment of a member path: a name, a core name or an id, and the indexes after it. */
export interface Segment {
  readonly kind: 'name' | 'core-name' | 'id'
  readonly name: string
  readonly indexes: readonly Index[]
}

export type Parsed<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly reason: string; readonly at: number }

const INTEGER = /^(0|-?[1-9][0-9]*)$/

class Cursor {
  index = 0
  constructor(readonly text: string) {}
  get done(): boolean {
    return this.index >= this.text.length
  }
  peek(): string {
    return this.text[this.index] ?? ''
  }
}

/** Reads an index, `[ integer ]` or `[ "json string" ]`, at the cursor. */
function readIndex(cursor: Cursor, allowNegative: boolean): Parsed<Index> {
  const start = cursor.index
  cursor.index += 1
  if (cursor.peek() === '"') {
    const end = closingQuote(cursor.text, cursor.index)
    if (end === -1) return { ok: false, reason: 'unclosed string', at: cursor.index }
    let value: unknown
    try {
      value = JSON.parse(cursor.text.slice(cursor.index, end + 1))
    } catch {
      return { ok: false, reason: 'not a JSON string', at: cursor.index }
    }
    cursor.index = end + 1
    if (cursor.peek() !== ']') return { ok: false, reason: 'expected ]', at: cursor.index }
    cursor.index += 1
    return { ok: true, value: value as string }
  }
  const close = cursor.text.indexOf(']', cursor.index)
  if (close === -1) return { ok: false, reason: 'expected ]', at: start }
  const digits = cursor.text.slice(cursor.index, close)
  if (!INTEGER.test(digits) || (!allowNegative && digits.startsWith('-'))) return { ok: false, reason: 'not an index', at: cursor.index }
  cursor.index = close + 1
  return { ok: true, value: Number(digits) }
}

/** The index of the `"` that closes the JSON string opening at `open`, or -1. */
function closingQuote(text: string, open: number): number {
  for (let index = open + 1; index < text.length; index += 1) {
    if (text[index] === '\\') index += 1
    else if (text[index] === '"') return index
  }
  return -1
}

/** Parses a member path (DS-16.16): segments of names, core names and ids joined by `.`, each with indexes. */
export function parseMemberPath(text: string): Parsed<Segment[]> {
  const cursor = new Cursor(text)
  const segments: Segment[] = []
  while (true) {
    const start = cursor.index
    while (!cursor.done && cursor.peek() !== '.' && cursor.peek() !== '[') cursor.index += 1
    const word = text.slice(start, cursor.index)
    let kind: Segment['kind']
    if (word.startsWith('@') && isMemberName(word.slice(1))) kind = 'core-name'
    else if (isMemberName(word)) kind = 'name'
    else if (CORE_ID.test(word) || (word.startsWith('def:') && DATASET_ID.test(word))) kind = 'id'
    else return { ok: false, reason: `not a name or an id: ${word}`, at: start }
    const indexes: Index[] = []
    while (cursor.peek() === '[') {
      const index = readIndex(cursor, true)
      if (!index.ok) return index
      indexes.push(index.value)
    }
    segments.push({ kind, name: word, indexes })
    if (cursor.done) return { ok: true, value: segments }
    if (cursor.peek() !== '.') return { ok: false, reason: 'expected .', at: cursor.index }
    cursor.index += 1
  }
}

/** One step of an input path (DS-17.23): a key of a JSON object, an item of an array, or an id that converts. */
export type InputStep = { readonly kind: 'key'; readonly key: string } | { readonly kind: 'index'; readonly index: number } | { readonly kind: 'id'; readonly id: string }

const KEY = /^[A-Za-z_][A-Za-z0-9_-]*$/

/**
 * Parses an input path (DS-17.23): `@` alone or followed by ids, or keys and indexes into a JSON value.
 * The first step is `@`, a key, or `["key"]`. `@created_at` is not `@` followed by anything: a step
 * after `@` comes after a dot.
 */
export function parseInputPath(text: string): Parsed<{ readonly input: boolean; readonly steps: InputStep[] }> {
  const cursor = new Cursor(text)
  const steps: InputStep[] = []
  let input = false
  if (text === '@' || text.startsWith('@.')) {
    input = true
    cursor.index = 1
    if (cursor.done) return { ok: true, value: { input, steps } }
    cursor.index += 1
  }
  let first = true
  while (true) {
    if (cursor.peek() === '[' && !input) {
      const index = readIndex(cursor, false)
      if (!index.ok) return index
      if (first && typeof index.value === 'number') return { ok: false, reason: 'a path starts with a key', at: 0 }
      steps.push(typeof index.value === 'number' ? { kind: 'index', index: index.value } : { kind: 'key', key: index.value })
    } else {
      const start = cursor.index
      while (!cursor.done && cursor.peek() !== '.' && cursor.peek() !== '[') cursor.index += 1
      const word = text.slice(start, cursor.index)
      if (CORE_ID.test(word) || (word.startsWith('def:') && DATASET_ID.test(word))) steps.push({ kind: 'id', id: word })
      else if (!input && KEY.test(word)) steps.push({ kind: 'key', key: word })
      else return { ok: false, reason: `not a key: ${word}`, at: start }
    }
    first = false
    if (cursor.done) return { ok: true, value: { input, steps } }
    if (cursor.peek() === '[') continue
    if (cursor.peek() !== '.') return { ok: false, reason: 'expected .', at: cursor.index }
    cursor.index += 1
  }
}

/** One part of a template: literal text, or a path whose text replaces it (DS-16.19). */
export type TemplatePart = { readonly kind: 'text'; readonly text: string } | { readonly kind: 'path'; readonly path: string }

/**
 * Parses a string template (DS-16.19): literal text, `${path}`, and `$${` for a literal `${`. A `}` inside
 * the string of an index does not close the `${`. The path's grammar is checked by whoever evaluates it,
 * since a template holds member paths or input paths depending on where it stands.
 */
export function parseTemplate(expression: string): Parsed<TemplatePart[]> {
  const parts: TemplatePart[] = []
  let text = ''
  let index = 0
  while (index < expression.length) {
    if (expression.startsWith('$${', index)) {
      text += '${'
      index += 3
      continue
    }
    if (!expression.startsWith('${', index)) {
      text += expression[index]
      index += 1
      continue
    }
    const start = index + 2
    let cursor = start
    let closed = -1
    while (cursor < expression.length) {
      const character = expression[cursor]
      if (character === '"') {
        const end = closingQuote(expression, cursor)
        if (end === -1) break
        cursor = end + 1
        continue
      }
      if (character === '}') {
        closed = cursor
        break
      }
      cursor += 1
    }
    if (closed === -1) return { ok: false, reason: '${ has no closing }', at: index }
    const path = expression.slice(start, closed)
    if (!parseMemberPath(path).ok && !parseInputPath(path).ok) return { ok: false, reason: `not a path: ${path}`, at: start }
    if (text !== '') parts.push({ kind: 'text', text })
    text = ''
    parts.push({ kind: 'path', path })
    index = closed + 1
  }
  if (text !== '') parts.push({ kind: 'text', text })
  return { ok: true, value: parts }
}

/**
 * The label of a member (DS-16.20): its `@label`, or one derived from its name by removing a leading `@`,
 * splitting at `_`, and capitalizing the first letter of each word.
 */
export function labelOf(name: string, declaration?: unknown): string {
  if (declaration !== null && typeof declaration === 'object' && !Array.isArray(declaration)) {
    const label = (declaration as Record<string, unknown>)['@label']
    if (typeof label === 'string') return label
  }
  return name
    .replace(/^@/, '')
    .split('_')
    .filter((word) => word !== '')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
}
