import { codeRoles, headingLevel, isFence } from './lines.js'
import { foldEnd } from './sections.js'

/**
 * Folds (dataset.md DS-30.11): what a heading or a code block's opening fence folds is taken out of the lines a person
 * edits and kept with the line that folds it, its own folds with it, so a section folded inside one stays folded when
 * that one opens again. The text is always the lines with every fold put back, so folding never changes it.
 */
export interface Folded {
  /** The lines shown. */
  readonly lines: readonly string[]
  /** For each line shown, what it folds, or null. */
  readonly hidden: readonly (Folded | null)[]
}

/** How many lines a fold holds, its own folds' included. */
export function foldSize(fold: Folded | null): number {
  return fold === null ? 0 : fold.lines.length + fold.hidden.reduce((sum, one) => sum + foldSize(one), 0)
}

/** Every line of the text, each fold put back where it is. */
function expanded(view: Folded, out: string[] = []): string[] {
  view.lines.forEach((line, index) => {
    out.push(line)
    const fold = view.hidden[index]
    if (fold) expanded(fold, out)
  })
  return out
}

/** The text: the lines shown with every fold put back. */
export function unfolded(view: Folded): string {
  return expanded(view).join('\n')
}

/** The lines that fold, as written, nested folds included: what a device keeps to fold them again. */
export function foldedLines(view: Folded, out: string[] = []): string[] {
  view.lines.forEach((line, index) => {
    const fold = view.hidden[index]
    if (!fold) return
    out.push(line)
    foldedLines(fold, out)
  })
  return out
}

/** Lines `from` to `to` of a text, each line that is one of `folds` folding what it may; what folds ends within. */
function folding(lines: readonly string[], roles: ReturnType<typeof codeRoles>, from: number, to: number, folds: ReadonlySet<string>): Folded {
  const shown: string[] = []
  const hidden: (Folded | null)[] = []
  for (let index = from; index < to;) {
    const line = lines[index]!
    const end = folds.has(line) ? Math.min(foldEnd(lines, index, roles), to) : -1
    shown.push(line)
    hidden.push(end > index + 1 ? folding(lines, roles, index + 1, end, folds) : null)
    index = end > index + 1 ? end : index + 1
  }
  return { lines: shown, hidden }
}

/** A text as shown with the lines `folds` names folded (DS-30.11), nested ones too. */
export function fold(text: string, folds: Iterable<string>): Folded {
  const lines = text.split('\n')
  return folding(lines, codeRoles(lines), 0, lines.length, new Set(folds))
}

/** Whether each line shown is folded. */
export function foldedFlags(view: Folded): boolean[] {
  return view.hidden.map((one) => one !== null)
}

/** Where a line and column shown are after a change of the lines shown. */
export type Shift = (line: number, column: number) => readonly [number, number]

/**
 * The line at `index` folded, or opened again when it is folded; null when nothing folds there. With it, where each
 * place shown goes: into a fold, to the end of the line that folds it.
 */
export function toggleFold(view: Folded, index: number): { readonly view: Folded; readonly shift: Shift } | null {
  if (index < 0 || index >= view.lines.length) return null
  const lines = [...view.lines]
  const hidden = [...view.hidden]
  const open = hidden[index]
  if (open) {
    const count = open.lines.length
    lines.splice(index + 1, 0, ...open.lines)
    hidden.splice(index + 1, 0, ...open.hidden)
    hidden[index] = null
    return {
      view: { lines, hidden },
      shift: (line, column) => (line > index ? [line + count, column] : [line, column]),
    }
  }
  const end = foldEnd(lines, index, codeRoles(lines, foldedFlags(view)))
  const count = end - index - 1
  if (count <= 0) return null
  hidden[index] = {
    lines: lines.splice(index + 1, count),
    hidden: hidden.splice(index + 1, count),
  }
  const at = lines[index]!.length
  return {
    view: { lines, hidden },
    shift: (line, column) => (line > index && line < end ? [index, at] : line >= end ? [line - count, column] : [line, column]),
  }
}

/** Whether a line may hold a fold whose line was edited in its place: a heading, or a fence. */
const folds = (line: string): boolean => headingLevel(line) > 0 || isFence(line)

/**
 * The lines shown after an edit, each fold carried to where the line that folds it went: the same line, or one at the
 * same place edited while the count of lines stays. A fold whose line is gone is put back as lines, right after what
 * changed, so no text is lost; `back` says how many lines, and from where, so a caret there moves down past them.
 */
export function refold(
  view: Folded,
  next: readonly string[],
): {
  readonly view: Folded
  readonly back: { readonly at: number; readonly count: number } | null
} {
  const old = view.lines
  if (!view.hidden.some(Boolean))
    return {
      view: { lines: [...next], hidden: next.map(() => null) },
      back: null,
    }
  let start = 0
  while (start < next.length && start < old.length && next[start] === old[start]) start++
  let end = 0
  while (end < next.length - start && end < old.length - start && next[next.length - 1 - end] === old[old.length - 1 - end]) end++
  const middle: (Folded | null)[] = new Array<Folded | null>(next.length - end - start).fill(null)
  const used = new Set<number>()
  const orphans: Folded[] = []
  for (let index = start; index < old.length - end; index++) {
    const held = view.hidden[index]
    if (!held) continue
    let found = -1
    for (let at = start; at < next.length - end; at++) {
      if (!used.has(at) && next[at] === old[index]) {
        found = at
        break
      }
    }
    if (found === -1 && old.length === next.length && !used.has(index) && folds(next[index] ?? '')) found = index
    if (found === -1) orphans.push(held)
    else {
      used.add(found)
      middle[found - start] = held
    }
  }
  const lines = [...next]
  const hidden = [...view.hidden.slice(0, start), ...middle, ...view.hidden.slice(old.length - end)]
  if (orphans.length === 0) return { view: { lines, hidden }, back: null }
  const at = next.length - end
  const backLines = orphans.flatMap((one) => one.lines)
  lines.splice(at, 0, ...backLines)
  hidden.splice(at, 0, ...orphans.flatMap((one) => one.hidden))
  return { view: { lines, hidden }, back: { at, count: backLines.length } }
}

/** The number each line shown has in the text, from 1, counting the lines folds hold. */
export function lineNumbers(view: Folded): number[] {
  const numbers: number[] = []
  let at = 1
  view.hidden.forEach((one) => {
    numbers.push(at)
    at += 1 + foldSize(one)
  })
  return numbers
}

/** Whether each line shown folds something, or might: folded, or a heading or a fence opening a block with lines under it. */
export function foldable(view: Folded): boolean[] {
  const flags = foldedFlags(view)
  const roles = codeRoles(view.lines, flags)
  return view.lines.map((_, index) => flags[index] === true || foldEnd(view.lines, index, roles) > index + 1)
}
