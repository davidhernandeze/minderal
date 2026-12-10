import { codeRoles, deepestLevel, INDENT_STEP, indentLevel, listItem, MAX_LEVEL } from './lines.js'

/**
 * What a markdown editor does as a person types (dataset.md DS-30.9, core-ui.md §8): each action reads the text and the
 * selection and gives the edit to make, or null to let the key do what it does. An edit replaces the text from `from`
 * to `to` with `insert`, then selects `selection`. Offsets count UTF-16 code units, as an editor's do.
 */
export interface Edit {
  readonly from: number
  readonly to: number
  readonly insert: string
  readonly selection: readonly [number, number]
}

/** A selection: where it starts and ends, and whether it was made backward, so its moving end is `start`. */
export interface Selection {
  readonly start: number
  readonly end: number
  readonly backward?: boolean
}

interface Line {
  readonly start: number
  readonly end: number
  readonly text: string
}

/** The line a position is in. */
export function lineAt(text: string, at: number): Line {
  const start = at === 0 ? 0 : text.lastIndexOf('\n', at - 1) + 1
  const found = text.indexOf('\n', at)
  const end = found < 0 ? text.length : found
  return { start, end, text: text.slice(start, end) }
}

/** The index of the line a position is in, from 0. */
export function lineIndex(text: string, at: number): number {
  let count = 0
  for (let found = text.indexOf('\n'); found !== -1 && found < at; found = text.indexOf('\n', found + 1)) count++
  return count
}

const edit = (from: number, to: number, insert: string, start: number, end = start): Edit => ({ from, to, insert, selection: [start, end] })

/** Whether a position is on a line of a code block, its fences included, where lines are taken as written. */
function inCode(text: string, at: number): boolean {
  return codeRoles(text.split('\n'))[lineIndex(text, at)] !== null
}

/**
 * Enter (DS-30.9): on a list item, a new item at the same level, a number counting up; on an empty item, the list ends
 * and the line is left empty. Anywhere else, and inside code, a plain line break.
 */
export function enter(text: string, start: number, end: number): Edit | null {
  if (start !== end) return null
  const line = lineAt(text, start)
  const item = listItem(line.text)
  if (item === null || start < line.start + item.head || inCode(text, start)) return null
  if (item.body.trim() === '') return edit(line.start, line.end, '', line.start)
  const numbered = /^(\d+)([.)])$/.exec(item.marker)
  const marker = numbered === null ? item.marker : `${Number(numbered[1]) + 1}${numbered[2]}`
  const next = `\n${item.indent}${marker} `
  // the spaces right after the caret go, so the new item starts clean
  const spaces = /^ */.exec(text.slice(start, line.end))?.[0].length ?? 0
  return edit(start, start + spaces, next, start + next.length)
}

/** The characters that open a pair, and what closes each (DS-30.9). */
const PAIRS: Readonly<Record<string, string>> = { '(': ')', '[': ']', '{': '}', '`': '`', "'": "'", '"': '"', '*': '*', _: '_' }
/** The marks that nest inside an empty pair of their own: `*` then `*` is `**|**`. */
const NESTS = new Set(['*', '_', '`'])
const WORD_CHARACTER = /[\p{L}\p{N}]/u
/** What a pair may open in front of, besides the end of a line. */
const PAIR_BEFORE = /[\s)\]}>,.;:!?'"`*_]/

/**
 * Backspace (DS-30.9): inside an empty pair, both go; right after a list item's marker, a nested item goes up a level,
 * and an item at the top loses its marker.
 */
export function backspace(text: string, start: number, end: number): Edit | null {
  if (start !== end) return null
  if (start > 0 && PAIRS[text[start - 1]!] !== undefined && PAIRS[text[start - 1]!] === text[start]) return edit(start - 1, start + 1, '', start - 1)
  const line = lineAt(text, start)
  const item = listItem(line.text)
  if (item === null || start !== line.start + item.head) return null
  if (item.level > 0) return indent(text, start, end, -1)
  return edit(line.start, line.start + item.head, '', line.start)
}

/**
 * A character typed (DS-30.9): an opener adds its closer after the caret, and wraps a selection, still selected; a
 * closer in front of the same one steps over it; inside an empty `*|*`, `_|_` or a pair of backticks, another nests.
 * A mark of one character does not open right after a letter or a digit, nothing opens right before a word, and the
 * third backtick at the start of a line opens a code block with its closing fence.
 */
export function typed(text: string, start: number, end: number, character: string): Edit | null {
  const close = PAIRS[character]
  if (start !== end) return close === undefined ? null : edit(start, end, character + text.slice(start, end) + close, start + 1, end + 1)
  const before = text[start - 1]
  const after = text[start]
  if (character === '`') {
    const line = lineAt(text, start)
    const head = text.slice(line.start, start)
    if (/^\s*``$/.test(head) && text.slice(start, line.end) === '``') {
      const spaces = /^\s*/.exec(head)?.[0] ?? ''
      return edit(line.start, line.end, `${head}\`\n${spaces}\`\`\``, start + 1)
    }
  }
  // "* " at the start of a line is a list marker, not an opening *: its closer goes
  if (character === ' ' && after === '*' && /^\s*\*$/.test(text.slice(lineAt(text, start).start, start))) return edit(start, start + 1, ' ', start + 1)
  if ((character === ')' || character === ']' || character === '}' || close === character) && after === character) {
    // nested only inside an empty pair, the one before the caret having opened it
    if (NESTS.has(character) && before === character && !WORD_CHARACTER.test(text[start - 2] ?? '')) return edit(start, start, character + character, start + 1)
    return edit(start, start, '', start + 1)
  }
  if (close === undefined) return null
  if (after !== undefined && after !== '\n' && !PAIR_BEFORE.test(after)) return null
  if (close === character && before !== undefined && WORD_CHARACTER.test(before)) return null
  return edit(start, start, character + close, start + 1)
}

/**
 * Indent or outdent (DS-30.9): each list item the selection touches goes `delta` levels, never deeper than one below the
 * line above it, nor past 8, nor above 0. Null when none moves.
 */
export function indent(text: string, start: number, end: number, delta: number): Edit | null {
  const from = lineAt(text, start).start
  const to = lineAt(text, end).end
  const rows = text.slice(from, to).split('\n')
  let previous = from > 0 ? lineAt(text, from - 1).text : null
  let first = 0
  let total = 0
  const moved = rows.map((row, index) => {
    const item = listItem(row)
    let next = row
    if (item !== null) {
      const level = Math.max(0, Math.min(deepestLevel(previous), item.level + delta))
      if ((delta > 0 && level > item.level) || (delta < 0 && level < item.level)) next = ' '.repeat(level * INDENT_STEP) + row.slice(item.indent.length)
    }
    const change = next.length - row.length
    if (index === 0) first = change
    total += change
    previous = next
    return next
  })
  if (moved.every((row, index) => row === rows[index])) return null
  const caret = Math.max(from, start + first)
  return edit(from, to, moved.join('\n'), caret, start === end ? caret : Math.max(caret, end + total))
}

/** Tab and Shift+Tab (DS-30.9): indent or outdent the list items; Tab elsewhere writes two spaces. */
export function tab(text: string, start: number, end: number, outdent: boolean): Edit | null {
  const moved = indent(text, start, end, outdent ? -1 : 1)
  if (moved !== null || outdent || listItem(lineAt(text, start).text) !== null) return moved
  return edit(start, end, '  ', start + 2)
}

/** Lines from `lo` to `hi` written again as `moved`, the caret at `caret`. */
function rewrite(rows: readonly string[], moved: readonly string[], lo: number, hi: number, caret: number): Edit {
  let from = 0
  for (let row = 0; row < lo; row++) from += rows[row]!.length + 1
  const old = rows.slice(lo, hi + 1).join('\n')
  return edit(from, from + old.length, moved.slice(lo, hi + 1).join('\n'), caret)
}

/** Where a column of line `row` of `rows` is, in the text they make. */
function offsetOf(rows: readonly string[], row: number, column: number): number {
  let at = 0
  for (let index = 0; index < row; index++) at += rows[index]!.length + 1
  return at + Math.max(0, Math.min(column, rows[row]!.length))
}

/**
 * Move the caret's line one step up or down (DS-30.9), never into a run of deeper lines: it goes past them, the last
 * line at its own level of the block it reaches.
 */
export function move(text: string, start: number, direction: -1 | 1): Edit | null {
  const rows = text.split('\n')
  const index = lineIndex(text, start)
  const column = start - lineAt(text, start).start
  const level = indentLevel(rows[index]!)
  const deeper = (row: string): boolean => row.trim() !== '' && indentLevel(row) > level
  let to: number
  if (direction > 0) {
    if (index >= rows.length - 1) return null
    let next = index + 2
    while (next < rows.length && deeper(rows[next]!)) next++
    to = next - 1
  } else {
    if (index === 0) return null
    let next = index - 1
    while (next > 0 && deeper(rows[next]!)) next--
    to = next
  }
  const moved = rows.slice()
  const [row] = moved.splice(index, 1)
  moved.splice(to, 0, row!)
  return rewrite(rows, moved, Math.min(index, to), Math.max(index, to), offsetOf(moved, to, column))
}

/**
 * Move the caret's line one line up or down into the block it enters (DS-30.9): it swaps with its neighbour, and a list
 * item takes the level of the item it meets, the one past it in the way it moved, else the one it left.
 */
export function moveInto(text: string, start: number, direction: -1 | 1): Edit | null {
  const rows = text.split('\n')
  const index = lineIndex(text, start)
  const to = index + direction
  if (to < 0 || to >= rows.length) return null
  const column = start - lineAt(text, start).start
  const moved = rows.slice()
  ;[moved[index], moved[to]] = [moved[to]!, moved[index]!]
  let row = moved[to]!
  const item = listItem(row)
  if (item !== null) {
    const at = (line: number): string | null => (line >= 0 && line < moved.length && moved[line]!.trim() !== '' ? moved[line]! : null)
    const ahead = at(to + direction)
    const behind = at(to - direction)
    const pick = ahead !== null && listItem(ahead) !== null ? listItem(ahead) : behind !== null && listItem(behind) !== null ? listItem(behind) : null
    if (pick !== null) {
      const level = Math.min(pick.level, deepestLevel(at(to - 1)))
      row = ' '.repeat(level * INDENT_STEP) + row.slice(item.indent.length)
      moved[to] = row
    }
  }
  const shift = row.length - rows[index]!.length
  return rewrite(rows, moved, Math.min(index, to), Math.max(index, to), offsetOf(moved, to, column + shift))
}

/** Copy the lines the selection touches below them, the selection going to the copy, or above them, staying (DS-30.9). */
export function duplicate(text: string, start: number, end: number, direction: -1 | 1): Edit {
  const from = lineAt(text, start).start
  const to = lineAt(text, end).end
  const block = text.slice(from, to)
  if (direction > 0) return edit(to, to, `\n${block}`, start + block.length + 1, end + block.length + 1)
  return edit(from, from, `${block}\n`, start, end)
}

/** Delete the lines the selection touches (DS-30.9): the caret goes to the next line, or the one above at the end. */
export function deleteLines(text: string, start: number, end: number): Edit {
  const from = lineAt(text, start).start
  const to = lineAt(text, end).end
  const column = start - from
  if (to < text.length) {
    const next = lineAt(text, to + 1)
    return edit(from, to + 1, '', from + Math.min(column, next.end - next.start))
  }
  if (from > 0) {
    const previous = lineAt(text, from - 1)
    return edit(from - 1, to, '', previous.start + Math.min(column, previous.end - previous.start))
  }
  return edit(from, to, '', 0)
}

/**
 * Home and End (DS-30.9): Home goes to the first character that is not a space, then to the start of the line; End to
 * its end; with `whole`, to the start or the end of the text; with `extend`, the selection grows from where it stood.
 */
export function homeEnd(text: string, selection: Selection, toEnd: boolean, extend: boolean, whole: boolean): Selection {
  const focus = selection.backward === true ? selection.start : selection.end
  const anchor = selection.backward === true ? selection.end : selection.start
  let target: number
  if (whole) target = toEnd ? text.length : 0
  else {
    const line = lineAt(text, focus)
    const first = line.start + (/^\s*/.exec(line.text)?.[0].length ?? 0)
    target = toEnd ? line.end : focus === first ? line.start : first
  }
  if (!extend) return { start: target, end: target }
  return { start: Math.min(anchor, target), end: Math.max(anchor, target), backward: target < anchor }
}

/** Whether the bar's outdent and indent apply to the caret's line (DS-30.9): a list item that may go up, or down. */
export function canIndent(text: string, at: number): { readonly outdent: boolean; readonly indent: boolean } {
  const line = lineAt(text, at)
  const item = listItem(line.text)
  if (item === null) return { outdent: false, indent: false }
  const previous = line.start > 0 ? lineAt(text, line.start - 1).text : null
  return { outdent: item.level > 0, indent: item.level < Math.min(MAX_LEVEL, deepestLevel(previous)) }
}
