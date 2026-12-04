import type { Json } from '../neurons/format.js'
import { CORE_ID, DATASET_ID } from '../neurons/ids.js'
import { isMemberName } from '../neurons/names.js'
import { parseTypeExpression } from '../neurons/types.js'

/**
 * The grammars of member paths (dataset.md DS-16.16), input paths (DS-17.23) and string templates
 * (DS-16.19). Each is parsed by walking its grammar, character by character; nothing is ever translated
 * into code (DS-13.4).
 */

export type Index = number | string

/** A literal argument, or a path that starts where the path holding it starts (DS-16.16). */
export type ArgumentValue = { readonly kind: 'literal'; readonly value: Json } | { readonly kind: 'path'; readonly path: string }

/** One argument of a call: its name and its value. */
export interface Argument {
  readonly name: string
  readonly value: ArgumentValue
}

/**
 * One segment of a member path: a name, a core name or an id, a call when it computes, and the indexes after
 * it. A segment without a call reads; one with a call converts, or is a function (DS-16.16, DS-16.17).
 */
export interface Segment {
  readonly kind: 'name' | 'core-name' | 'id'
  readonly name: string
  /** The arguments of its call, `[]` for `()`; undefined when it reads. */
  readonly call?: readonly Argument[]
  readonly indexes: readonly Index[]
}

export type Parsed<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly reason: string; readonly at: number }

const INTEGER = /^(0|-?[1-9][0-9]*)$/
const NUMBER = /^-?(0|[1-9][0-9]*)(\.[0-9]+)?([eE][+-]?[0-9]+)?$/

class Cursor {
  index = 0
  constructor(readonly text: string) {}
  get done(): boolean {
    return this.index >= this.text.length
  }
  peek(): string {
    return this.text[this.index] ?? ''
  }
  spaces(): void {
    while (this.peek() === ' ') this.index += 1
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

/** Where a word of a path ends: at `.`, `[`, `(`, `)`, `,`, a space, or the end. */
const WORD_END = new Set(['.', '[', '(', ')', ',', ' '])

function readWord(cursor: Cursor): string {
  const start = cursor.index
  while (!cursor.done && !WORD_END.has(cursor.peek())) cursor.index += 1
  return cursor.text.slice(start, cursor.index)
}

const isId = (word: string): boolean => CORE_ID.test(word) || (word.startsWith('def:') && DATASET_ID.test(word))

/**
 * Reads a call, `( name: value, … )`, at the cursor: each value a JSON literal, or a member path. Spaces MAY
 * stand around its tokens (DS-16.16).
 */
function readCall(cursor: Cursor): Parsed<Argument[]> {
  cursor.index += 1
  const args: Argument[] = []
  cursor.spaces()
  if (cursor.peek() === ')') {
    cursor.index += 1
    return { ok: true, value: args }
  }
  while (true) {
    cursor.spaces()
    const at = cursor.index
    while (/[a-z0-9_]/.test(cursor.peek())) cursor.index += 1
    const name = cursor.text.slice(at, cursor.index)
    if (!isMemberName(name)) return { ok: false, reason: `not an argument name: ${name}`, at }
    if (args.some((one) => one.name === name)) return { ok: false, reason: `${name} is given twice`, at }
    cursor.spaces()
    if (cursor.peek() !== ':') return { ok: false, reason: 'expected :', at: cursor.index }
    cursor.index += 1
    cursor.spaces()
    const value = readArgumentValue(cursor)
    if (!value.ok) return value
    args.push({ name, value: value.value })
    cursor.spaces()
    if (cursor.peek() === ')') {
      cursor.index += 1
      return { ok: true, value: args }
    }
    if (cursor.peek() !== ',') return { ok: false, reason: 'expected , or )', at: cursor.index }
    cursor.index += 1
  }
}

/** A literal (a JSON string, a JSON number, `true`, `false` or `null`), or a member path. */
function readArgumentValue(cursor: Cursor): Parsed<ArgumentValue> {
  const start = cursor.index
  if (cursor.peek() === '"') {
    const end = closingQuote(cursor.text, cursor.index)
    if (end === -1) return { ok: false, reason: 'unclosed string', at: start }
    try {
      const value = JSON.parse(cursor.text.slice(start, end + 1)) as string
      cursor.index = end + 1
      return { ok: true, value: { kind: 'literal', value } }
    } catch {
      return { ok: false, reason: 'not a JSON string', at: start }
    }
  }
  const word = readWordWithDots(cursor)
  if (NUMBER.test(word)) return { ok: true, value: { kind: 'literal', value: Number(word) } }
  if (word === 'true' || word === 'false') return { ok: true, value: { kind: 'literal', value: word === 'true' } }
  if (word === 'null') return { ok: true, value: { kind: 'literal', value: null } }
  cursor.index = start
  const segments = readSegments(cursor)
  if (!segments.ok) return segments
  return { ok: true, value: { kind: 'path', path: cursor.text.slice(start, cursor.index) } }
}

/** A word that MAY hold `.`, for a number such as `37.5`; the cursor is put back by the caller when it is a path. */
function readWordWithDots(cursor: Cursor): string {
  const start = cursor.index
  while (!cursor.done && !WORD_END.has(cursor.peek())) cursor.index += 1
  if (cursor.peek() === '.' && /^-?[0-9]+$/.test(cursor.text.slice(start, cursor.index))) {
    cursor.index += 1
    while (!cursor.done && !WORD_END.has(cursor.peek())) cursor.index += 1
  }
  return cursor.text.slice(start, cursor.index)
}

/** Reads segments joined by `.` until a character that ends a path where it stands: the end, `,`, `)` or a space. */
function readSegments(cursor: Cursor): Parsed<Segment[]> {
  const segments: Segment[] = []
  while (true) {
    const start = cursor.index
    let word = readWord(cursor)
    let kind: Segment['kind']
    // `T[]` and `V<K>` name the fields keyed by them (DS-14.8), and are read, never called
    let collection = false
    if (isId(word) && cursor.text.startsWith('[]', cursor.index)) {
      cursor.index += 2
      word += '[]'
      collection = true
    } else if (parseTypeExpression(word)?.kind === 'dictionary') collection = true
    if (collection) kind = 'id'
    else if (word.startsWith('@') && isMemberName(word.slice(1))) kind = 'core-name'
    else if (isMemberName(word)) kind = 'name'
    else if (isId(word)) kind = 'id'
    else return { ok: false, reason: `not a name or an id: ${word}`, at: start }
    let call: Argument[] | undefined
    if (cursor.peek() === '(' && collection) return { ok: false, reason: `${word} is a field, read without ()`, at: cursor.index }
    if (cursor.peek() === '(') {
      const read = readCall(cursor)
      if (!read.ok) return read
      call = read.value
    }
    const indexes: Index[] = []
    while (cursor.peek() === '[') {
      const index = readIndex(cursor, true)
      if (!index.ok) return index
      indexes.push(index.value)
    }
    segments.push(call === undefined ? { kind, name: word, indexes } : { kind, name: word, call, indexes })
    if (cursor.peek() !== '.') return { ok: true, value: segments }
    cursor.index += 1
  }
}

/**
 * Parses a member path (DS-16.16): segments of names, core names and ids joined by `.`, each with a call when
 * it computes and indexes. `@` alone is the thing the path starts at, and has no segments.
 */
export function parseMemberPath(text: string): Parsed<Segment[]> {
  if (text === '@') return { ok: true, value: [] }
  const cursor = new Cursor(text)
  const segments = readSegments(cursor)
  if (!segments.ok) return segments
  if (!cursor.done) return { ok: false, reason: 'expected .', at: cursor.index }
  return segments
}

/** One step of an input path (DS-17.23): a key of a JSON object, an item of an array, or an id that converts, with its call. */
export type InputStep =
  | { readonly kind: 'key'; readonly key: string }
  | { readonly kind: 'index'; readonly index: number }
  | { readonly kind: 'id'; readonly id: string; readonly call: readonly Argument[] }

const KEY = /^[A-Za-z_][A-Za-z0-9_-]*$/

/**
 * Parses an input path (DS-17.23): `@` alone or followed by ids, or keys and indexes into a JSON value. An id
 * converts, and is always called (DS-16.16). The first step is `@`, a key, or `["key"]`. `@created_at` is not
 * `@` followed by anything: a step after `@` comes after a dot.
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
      const word = readWord(cursor)
      if (isId(word)) {
        if (cursor.peek() !== '(') return { ok: false, reason: `an id converts with (): ${word}`, at: cursor.index }
        const call = readCall(cursor)
        if (!call.ok) return call
        steps.push({ kind: 'id', id: word, call: call.value })
      } else if (!input && KEY.test(word)) steps.push({ kind: 'key', key: word })
      else return { ok: false, reason: `not a key: ${word}`, at: start }
    }
    first = false
    if (cursor.done) return { ok: true, value: { input, steps } }
    if (cursor.peek() === '[') continue
    if (cursor.peek() !== '.') return { ok: false, reason: 'expected .', at: cursor.index }
    cursor.index += 1
  }
}

/**
 * The last segment of a path that ends with a call on an id, as a string entry does (DS-23.6): the path before
 * it, `''` when there is none, and the id with its arguments. Undefined when the path ends otherwise.
 */
export function lastCall(path: string): { readonly prefix: string; readonly id: string; readonly call: readonly Argument[] } | undefined {
  const value = path.startsWith('@.') ? parseInputPath(path) : parseMemberPath(path)
  if (!value.ok) return undefined
  // the last `.` outside a call, an index or a string
  let depth = 0
  let cut = -1
  for (let index = 0; index < path.length; index += 1) {
    const character = path[index]
    if (character === '"') {
      index = closingQuote(path, index)
      if (index === -1) return undefined
    } else if (character === '(' || character === '[') depth += 1
    else if (character === ')' || character === ']') depth -= 1
    else if (character === '.' && depth === 0) cut = index
  }
  const last = path.slice(cut + 1)
  const cursor = new Cursor(last)
  const id = readWord(cursor)
  if (!isId(id) || cursor.peek() !== '(') return undefined
  const call = readCall(cursor)
  if (!call.ok || !cursor.done) return undefined
  return { prefix: cut === -1 ? '' : path.slice(0, cut), id, call: call.value }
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
 * splitting at `_`, and capitalizing the first letter of each word. A field keyed by a type is labelled by the
 * text of each definition in it (DS-16.21), which `textOf` gives, or else by the id.
 */
export function labelOf(name: string, declaration?: unknown, textOf?: (id: string) => string | undefined): string {
  if (declaration !== null && typeof declaration === 'object' && !Array.isArray(declaration)) {
    const label = (declaration as Record<string, unknown>)['@label']
    if (typeof label === 'string') return label
  }
  // a field keyed by a type: each id in it read as the text of its definition, `Person[]`, `core:number<core:email>`
  if (parseTypeExpression(name) !== undefined) return name.replace(/(core|def):[^<>[\]]+/g, (id) => textOf?.(id) ?? id)
  return name
    .replace(/^@/, '')
    .split('_')
    .filter((word) => word !== '')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
}
