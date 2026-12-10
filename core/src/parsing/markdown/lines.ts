/**
 * Markdown lines (dataset.md DS-30.2 to DS-30.4): what each line of a `core:markdown` text is. A text is its lines, split
 * at U+000A. Offsets here and in the rest of this module count UTF-16 code units, as an editor's do.
 */

/** A heading: one to three `#`, then a space (DS-30.2). */
const HEADING = /^(#{1,3}) +/
/** A list item: its indent, a marker, then a space or the end of the line (DS-30.2). */
const ITEM = /^( *)([-*+]|\d{1,4}[.)])( +|$)/
/** A fence: three backticks, after any indent (DS-30.3). */
const FENCE = /^\s*```/

/** The indent one list level takes, and the deepest level (DS-30.2). */
export const INDENT_STEP = 2
export const MAX_LEVEL = 8

/** A line's place in a code block (DS-30.3): its opening or closing fence, a line inside it, or none. */
export type CodeRole = 'open' | 'in' | 'close' | null

/** The level of a heading, 1 to 3, or 0 for a line that is none (DS-30.2). */
export function headingLevel(line: string): 0 | 1 | 2 | 3 {
  const found = HEADING.exec(line)
  return found === null ? 0 : (found[1]!.length as 1 | 2 | 3)
}

/** The marker of a heading as written, `## ` included its spaces, or null. */
export function headingMarker(line: string): string | null {
  return HEADING.exec(line)?.[0] ?? null
}

/** A list item: its indent in spaces, its level, its marker, and where its text starts. */
export interface ListItem {
  readonly indent: string
  readonly level: number
  readonly marker: string
  readonly space: string
  /** Where its text starts: the length of its indent, marker and space. */
  readonly head: number
  readonly body: string
}

/** The list item a line is, or null (DS-30.2). */
export function listItem(line: string): ListItem | null {
  const found = ITEM.exec(line)
  if (found === null) return null
  const indent = found[1]!
  return { indent, level: Math.floor(indent.length / INDENT_STEP), marker: found[2]!, space: found[3]!, head: found[0].length, body: line.slice(found[0].length) }
}

/** The level of any line: its leading spaces, in steps (DS-30.2). */
export function indentLevel(line: string): number {
  return Math.floor((/^ */.exec(line)?.[0].length ?? 0) / INDENT_STEP)
}

/** Whether a line is a fence (DS-30.3). */
export function isFence(line: string): boolean {
  return FENCE.test(line)
}

/** The language a fence names, in lower case: ` ```js ` is `js`; `''` for none. */
export function fenceLanguage(line: string): string {
  return (/^\s*```\s*([\w+#.-]*)/.exec(line)?.[1] ?? '').toLowerCase()
}

/**
 * Each line's role in a code block (DS-30.3): a fence opens one, and the next fence closes it. A fence that is folded,
 * its block hidden with its closing fence (DS-30.11), opens one that closes at once.
 */
export function codeRoles(lines: readonly string[], folded: readonly boolean[] = []): CodeRole[] {
  const roles: CodeRole[] = []
  let open = false
  lines.forEach((line, index) => {
    if (!isFence(line)) roles.push(open ? 'in' : null)
    else if (!open && folded[index] === true) roles.push('open')
    else {
      roles.push(open ? 'close' : 'open')
      open = !open
    }
  })
  return roles
}

/** The deepest level a list item may take below `previous`, the line above it: one more than an item, else 0. */
export function deepestLevel(previous: string | null): number {
  const item = previous === null ? null : listItem(previous)
  return Math.min(MAX_LEVEL, item === null ? 0 : item.level + 1)
}
