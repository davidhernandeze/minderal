import { codeRoles, headingLevel, type CodeRole } from './lines.js'

/**
 * Markdown sections (dataset.md DS-30.7, DS-30.8): a heading opens a section that runs to the next heading of the same
 * or a higher level, so sections nest; a section and a code block fold. A text is split into sections at every
 * heading, for its parts to be stored one per neuron, and put back together whole.
 */

/** Whether a line outside code closes a section of `level`: a heading of that level or a higher one. */
function closes(line: string, role: CodeRole, level: number): boolean {
  const own = role === null ? headingLevel(line) : 0
  return own > 0 && own <= level
}

/**
 * Where what folds under line `index` ends, past its last line; -1 when nothing folds there (DS-30.7): a heading folds
 * its section, and a code block's opening fence the block, closing fence included.
 */
export function foldEnd(lines: readonly string[], index: number, roles: readonly CodeRole[] = codeRoles(lines)): number {
  if (roles[index] === 'open') {
    let end = index + 1
    while (end < lines.length && roles[end] !== 'close') end++
    return end < lines.length ? end + 1 : lines.length
  }
  const level = roles[index] === null ? headingLevel(lines[index] ?? '') : 0
  if (level === 0) return -1
  let end = index + 1
  while (end < lines.length && !closes(lines[end]!, roles[end] ?? null, level)) end++
  return end > index + 1 ? end : -1
}

/**
 * A text split into sections (DS-30.8): each heading outside code, of any level, starts one, and the lines before the
 * first heading are one of their own when there are any. Put back together with `joinSections`, they are the text.
 */
export function splitSections(text: string): string[] {
  const lines = text.split('\n')
  const roles = codeRoles(lines)
  const sections: string[][] = []
  lines.forEach((line, index) => {
    const opens = roles[index] === null && headingLevel(line) > 0
    if (opens || sections.length === 0) sections.push([line])
    else sections.at(-1)!.push(line)
  })
  return sections.map((section) => section.join('\n'))
}

/** Sections put back together, in order (DS-30.8). */
export function joinSections(sections: readonly string[]): string {
  return sections.join('\n')
}

/** A section's first line: its heading, or the first line of the text before any. */
const firstLine = (section: string): string => section.slice(0, section.indexOf('\n') === -1 ? undefined : section.indexOf('\n'))

/**
 * Which of the sections there were each new section takes the place of (DS-30.8), or null for one that is new: those
 * that stay the same at the start and at the end first, then, in between and in order, one with the same first line,
 * then one at the same place whose first line was edited. A section none takes is gone.
 */
export function matchSections(before: readonly string[], after: readonly string[]): (number | null)[] {
  const matched: (number | null)[] = after.map(() => null)
  const used = new Set<number>()
  let start = 0
  while (start < before.length && start < after.length && before[start] === after[start]) {
    matched[start] = start
    used.add(start)
    start++
  }
  let end = 0
  while (end < before.length - start && end < after.length - start && before[before.length - 1 - end] === after[after.length - 1 - end]) {
    matched[after.length - 1 - end] = before.length - 1 - end
    used.add(before.length - 1 - end)
    end++
  }
  // in between: the same first line, wherever it moved
  for (let index = start; index < after.length - end; index++) {
    for (let old = start; old < before.length - end; old++) {
      if (used.has(old) || firstLine(before[old]!) !== firstLine(after[index]!)) continue
      matched[index] = old
      used.add(old)
      break
    }
  }
  // then the same place, its first line edited
  for (let index = start; index < after.length - end; index++) {
    if (matched[index] === null && index < before.length - end && !used.has(index)) {
      matched[index] = index
      used.add(index)
    }
  }
  return matched
}
