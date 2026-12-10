import { codePieces, SCRIPT_LANGUAGES, type CodeState } from './code.js'
import { inlinePieces, type Piece } from './inline.js'
import { codeRoles, fenceLanguage, headingLevel, headingMarker, listItem } from './lines.js'

/**
 * A markdown text as it is drawn (dataset.md DS-30.2 to DS-30.6): each line, what it is, and its pieces, which put
 * together are the line, so a renderer draws them over the text a person types, each character in its place.
 */
export interface LineView {
  readonly kind: 'heading' | 'item' | 'fence' | 'code' | 'text' | 'blank'
  /** A heading's level, 1 to 3; a list item's, from 0. */
  readonly level: number
  /** For a fence and the code in its block: the language it names, `''` for none. */
  readonly language?: string
  readonly pieces: readonly Piece[]
}

/** Pieces with text next to text made one. */
function merged(pieces: readonly Piece[]): Piece[] {
  const out: Piece[] = []
  for (const piece of pieces) {
    const before = out.at(-1)
    if (piece.kind === 'text' && before?.kind === 'text') out[out.length - 1] = { kind: 'text', text: before.text + piece.text }
    else out.push(piece)
  }
  return out
}

/** One line outside code: a heading, a list item, text, or blank (DS-30.2). */
export function proseLine(line: string): LineView {
  if (line === '') return { kind: 'blank', level: 0, pieces: [] }
  const marker = headingMarker(line)
  if (marker !== null) return { kind: 'heading', level: headingLevel(line), pieces: [{ kind: 'marker', text: marker }, ...inlinePieces(line.slice(marker.length))] }
  const item = listItem(line)
  if (item !== null) {
    const pieces: Piece[] = []
    if (item.indent !== '') pieces.push({ kind: 'text', text: item.indent })
    pieces.push({ kind: 'bullet', text: item.marker })
    if (item.space !== '') pieces.push({ kind: 'text', text: item.space })
    return { kind: 'item', level: item.level, pieces: merged([...pieces, ...inlinePieces(item.body)]) }
  }
  return { kind: 'text', level: 0, pieces: inlinePieces(line) }
}

/** Every line of a text, as drawn (DS-30.2 to DS-30.6); those folded drawn with what they hide taken out (DS-30.11). */
export function markdownLines(lines: readonly string[], folded: readonly boolean[] = []): LineView[] {
  const roles = codeRoles(lines, folded)
  const views: LineView[] = []
  let language = ''
  let state: CodeState = ''
  lines.forEach((line, index) => {
    const role = roles[index]
    if (role === 'open' || role === 'close') {
      if (role === 'open') {
        language = fenceLanguage(line)
        state = ''
      }
      views.push({ kind: 'fence', level: 0, language: role === 'open' ? language : '', pieces: line === '' ? [] : [{ kind: 'marker', text: line }] })
      return
    }
    if (role === 'in') {
      if (SCRIPT_LANGUAGES.has(language)) {
        const coloured = codePieces(line, state)
        state = coloured.state
        views.push({ kind: 'code', level: 0, language, pieces: coloured.pieces })
      } else views.push({ kind: 'code', level: 0, language, pieces: line === '' ? [] : [{ kind: 'text', text: line }] })
      return
    }
    views.push(proseLine(line))
  })
  return views
}

/** What the pieces of a line cover, put together: the line itself (DS-30.5). */
export function piecesText(pieces: readonly Piece[]): string {
  return pieces.map((piece) => piece.text).join('')
}
