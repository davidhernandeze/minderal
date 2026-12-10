import type { CodeToken, Piece } from './inline.js'

/**
 * Code colours (dataset.md DS-30.6): inside a block whose fence names JavaScript, TypeScript or JSON, its words by what
 * they are. A line reads on from where the one above it left off: inside a block comment, or a template string.
 */

/** The languages whose blocks are coloured (DS-30.6). */
export const SCRIPT_LANGUAGES: ReadonlySet<string> = new Set(['js', 'javascript', 'jsx', 'mjs', 'cjs', 'ts', 'typescript', 'tsx', 'json'])

/** Where a line of code starts: outside anything, inside a `/* … *\/` comment, or inside a template string. */
export type CodeState = '' | 'comment' | 'template'

const KEYWORDS = new Set(
  (
    'await break case catch class const continue debugger default delete do else export extends finally for from function get if ' +
    'import in instanceof let new of return set static super switch throw try typeof var void while with yield async as interface ' +
    'type enum implements private public protected readonly declare namespace keyof satisfies'
  ).split(' '),
)
const LITERALS = new Set('true false null undefined NaN Infinity this'.split(' '))
const NUMBER = /^(?:0[xXbBoO][\da-fA-F_]+|\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?)n?/
const NAME = /^[A-Za-z_$][\w$]*/

/** Where a template string that starts before `from` ends, past escaped characters; -1 when it goes on. */
function templateEnd(line: string, from: number): number {
  for (let at = from; at < line.length; at++) {
    if (line[at] === '\\') at++
    else if (line[at] === '`') return at
  }
  return -1
}

/** The pieces of one line of code, and the state the next line starts in (DS-30.6). */
export function codePieces(line: string, start: CodeState): { readonly pieces: Piece[]; readonly state: CodeState } {
  const pieces: Piece[] = []
  const token = (kind: CodeToken, text: string): void => {
    if (text !== '') pieces.push({ kind: 'token', token: kind, text })
  }
  const text = (written: string): void => {
    const before = pieces.at(-1)
    if (before?.kind === 'text') pieces[pieces.length - 1] = { kind: 'text', text: before.text + written }
    else pieces.push({ kind: 'text', text: written })
  }
  let at = 0
  let state: CodeState = ''
  if (start === 'comment') {
    const end = line.indexOf('*/')
    if (end < 0) return { pieces: line === '' ? [] : [{ kind: 'token', token: 'comment', text: line }], state: 'comment' }
    token('comment', line.slice(0, end + 2))
    at = end + 2
  } else if (start === 'template') {
    const end = templateEnd(line, 0)
    if (end < 0) return { pieces: line === '' ? [] : [{ kind: 'token', token: 'string', text: line }], state: 'template' }
    token('string', line.slice(0, end + 1))
    at = end + 1
  }
  while (at < line.length) {
    const character = line[at]!
    const rest = line.slice(at)
    if (character === '/' && line[at + 1] === '/') {
      token('comment', rest)
      break
    }
    if (character === '/' && line[at + 1] === '*') {
      const end = line.indexOf('*/', at + 2)
      if (end < 0) {
        token('comment', rest)
        state = 'comment'
        break
      }
      token('comment', line.slice(at, end + 2))
      at = end + 2
      continue
    }
    if (character === '"' || character === "'") {
      let end = at + 1
      while (end < line.length && line[end] !== character) end += line[end] === '\\' ? 2 : 1
      token('string', line.slice(at, end + 1))
      at = end + 1
      continue
    }
    if (character === '`') {
      const end = templateEnd(line, at + 1)
      if (end < 0) {
        token('string', rest)
        state = 'template'
        break
      }
      token('string', line.slice(at, end + 1))
      at = end + 1
      continue
    }
    // a number, unless it ends a name
    const number = /[\w$]/.test(line[at - 1] ?? '') ? null : NUMBER.exec(rest)
    if (number !== null) {
      token('number', number[0])
      at += number[0].length
      continue
    }
    const name = NAME.exec(rest)
    if (name !== null) {
      const word = name[0]
      if (KEYWORDS.has(word)) token('keyword', word)
      else if (LITERALS.has(word)) token('literal', word)
      else if (/^\s*\(/.test(line.slice(at + word.length))) token('call', word)
      else text(word)
      at += word.length
      continue
    }
    text(character)
    at++
  }
  return { pieces, state }
}
