/**
 * Markdown inline pieces (dataset.md DS-30.4, DS-30.5): what a line that is not code says inside it. Every piece keeps its
 * characters, marker characters included, so the pieces of a line, put together, are the line: a renderer draws them
 * over the text a person types, each character in its place.
 */

/** A piece of a line, in order. `text` is the characters it covers, always. */
export type Piece =
  | { readonly kind: 'text'; readonly text: string }
  /** A character of the syntax, shown dimmed: `**`, `#`, a backtick, a fence. */
  | { readonly kind: 'marker'; readonly text: string }
  | { readonly kind: 'bold'; readonly text: string; readonly pieces: readonly Piece[] }
  | { readonly kind: 'italic'; readonly text: string; readonly pieces: readonly Piece[] }
  | { readonly kind: 'code'; readonly text: string }
  | { readonly kind: 'link'; readonly text: string; readonly href: string }
  /** A mark of a `core:neuron-string` (DS-21.27), as written. */
  | { readonly kind: 'mark'; readonly text: string; readonly id: string; readonly field: string | null }
  /** A list item's marker, `-` or `1.`. */
  | { readonly kind: 'bullet'; readonly text: string }
  /** A word of code, by what it is (DS-30.6). */
  | { readonly kind: 'token'; readonly text: string; readonly token: CodeToken }

/** What a word of code is (DS-30.6). */
export type CodeToken = 'keyword' | 'string' | 'comment' | 'number' | 'literal' | 'call'

/** A letter, a digit or `_`: what an `_` mark may not touch from outside (DS-30.4). */
const WORD = String.raw`[\p{L}\p{N}_]`
const INLINE = new RegExp(
  [
    // 1 `{{{{`, a `{{` that is text; 2 a mark `{{…}}` (DS-21.27)
    String.raw`(\{\{\{\{)`,
    String.raw`(\{\{[^{}]*\}\})`,
    // 3 **bold**, 4 __bold__, 5 *italic*, 6 _italic_
    String.raw`\*\*(?=\S)(.+?)(?<=\S)\*\*`,
    String.raw`(?<!${WORD})__(?=\S)(.+?)(?<=\S)__(?!${WORD})`,
    String.raw`\*(?=[^\s*])(.+?)(?<=[^\s*])\*`,
    String.raw`(?<!${WORD})_(?=[^\s_])(.+?)(?<=[^\s_])_(?!${WORD})`,
    // 7 a link: http(s)://…, localhost…, or a host or an IPv4 address and a port
    String.raw`(?<=^|[\s(\[])((?:https?:\/\/|localhost(?=[:\/]|$|\s))\S*|(?:[A-Za-z][\w-]*(?:\.[\w-]+)*|\d{1,3}(?:\.\d{1,3}){3}):\d{1,5}(?:\/\S*)?)`,
    // 8, 9 `code`, or ``code with ` in it``: as written, nothing inside it read
    String.raw`(\x60+)(?!\x60)(.+?)(?<!\x60)\8(?!\x60)`,
  ].join('|'),
  'gu',
)

/** How deep bold and italic nest: past it, what is inside is text (DS-30.4). */
const MAX_DEPTH = 2
/** What ends a link but is not part of it: punctuation after it. */
const LINK_TAIL = /[.,;:!?)\]'"]+$/

/** Where a link goes: as written when it says its scheme, else `http://` and it. */
export function linkHref(written: string): string {
  return /^https?:\/\//i.test(written) ? written : `http://${written}`
}

/** The pieces of the text of a line (DS-30.4), its marks among them. */
export function inlinePieces(text: string, depth = 0): Piece[] {
  if (text === '') return []
  if (depth > MAX_DEPTH) return [{ kind: 'text', text }]
  const pieces: Piece[] = []
  // text next to text is one piece
  const words = (written: string): void => {
    const before = pieces.at(-1)
    if (written === '') return
    if (before?.kind === 'text') pieces[pieces.length - 1] = { kind: 'text', text: before.text + written }
    else pieces.push({ kind: 'text', text: written })
  }
  const plain = (from: number, to: number): void => words(text.slice(from, to))
  const wrapped = (kind: 'bold' | 'italic', marker: string, inside: string): void => {
    pieces.push({ kind: 'marker', text: marker }, { kind, text: inside, pieces: inlinePieces(inside, depth + 1) }, { kind: 'marker', text: marker })
  }
  let last = 0
  for (const found of text.matchAll(INLINE)) {
    const at = found.index
    plain(last, at)
    last = at + found[0].length
    if (found[1] !== undefined) pieces.push({ kind: 'marker', text: '{{' }, { kind: 'text', text: '{{' })
    else if (found[2] !== undefined) {
      const inside = found[2].slice(2, -2)
      const dot = inside.indexOf('.')
      pieces.push({ kind: 'mark', text: found[2], id: dot === -1 ? inside : inside.slice(0, dot), field: dot === -1 ? null : inside.slice(dot + 1) })
    } else if (found[3] !== undefined) wrapped('bold', '**', found[3])
    else if (found[4] !== undefined) wrapped('bold', '__', found[4])
    else if (found[5] !== undefined) wrapped('italic', '*', found[5])
    else if (found[6] !== undefined) wrapped('italic', '_', found[6])
    else if (found[8] !== undefined) pieces.push({ kind: 'marker', text: found[8] }, { kind: 'code', text: found[9]! }, { kind: 'marker', text: found[8] })
    else {
      // punctuation right after a link is not part of it
      const written = found[7]!
      const tail = LINK_TAIL.exec(written)?.[0] ?? ''
      const link = tail === '' ? written : written.slice(0, -tail.length)
      pieces.push({ kind: 'link', text: link, href: linkHref(link) })
      words(tail)
    }
  }
  plain(last, text.length)
  return pieces
}
