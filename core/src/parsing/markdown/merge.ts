/**
 * Merging two edits of one markdown text (dataset.md DS-30.14): what one person wrote and what is stored now, both
 * from the text they started from, merged line by line. A part only one of them changed takes their change; a part
 * both changed the same way is taken once; a part both changed differently keeps both, what is stored first, so no
 * one's words are lost.
 */

/** Pairs of lines that stay, in order: index in `a` and index in `b` (a longest common subsequence). */
function common(a: readonly string[], b: readonly string[]): [number, number][] {
  // what stays the same at the start and at the end needs no table
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  let end = 0
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++
  const n = a.length - start - end
  const m = b.length - start - end
  const lengths: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lengths[i]![j] = a[start + i] === b[start + j] ? lengths[i + 1]![j + 1]! + 1 : Math.max(lengths[i + 1]![j]!, lengths[i]![j + 1]!)
    }
  }
  const pairs: [number, number][] = []
  for (let k = 0; k < start; k++) pairs.push([k, k])
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (a[start + i] === b[start + j]) {
      pairs.push([start + i, start + j])
      i++
      j++
    } else if (lengths[i + 1]![j]! >= lengths[i]![j + 1]!) i++
    else j++
  }
  for (let k = end; k > 0; k--) pairs.push([a.length - k, b.length - k])
  return pairs
}

/** A change of one side: base lines `start` to `end` (none for an insertion) become `lines`. */
interface Hunk {
  readonly start: number
  readonly end: number
  readonly lines: readonly string[]
}

/** What `edited` changed of `base`, in order. */
function hunks(base: readonly string[], edited: readonly string[]): Hunk[] {
  const found: Hunk[] = []
  let [b, e] = [0, 0]
  for (const [nextB, nextE] of [...common(base, edited), [base.length, edited.length] as [number, number]]) {
    if (nextB > b || nextE > e) found.push({ start: b, end: nextB, lines: edited.slice(e, nextE) })
    ;[b, e] = [nextB + 1, nextE + 1]
  }
  return found
}

/** Whether a change touches lines of the base another reaches, or adds lines where the other adds too. */
const overlaps = (hunk: Hunk, start: number, end: number): boolean => (hunk.start < end && start < hunk.end) || (hunk.start === hunk.end && start === end && hunk.start === start)

/** The base from `start` to `end` with changes that fall within it applied. */
function apply(base: readonly string[], start: number, end: number, changes: readonly Hunk[]): string[] {
  const out: string[] = []
  let at = start
  for (const change of changes) {
    out.push(...base.slice(at, change.start), ...change.lines)
    at = change.end
  }
  out.push(...base.slice(at, end))
  return out
}

const same = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((line, index) => line === b[index])

/** `mine` and `theirs`, each an edit of `base`, merged (DS-30.14). */
export function mergeText(base: string, mine: string, theirs: string): string {
  if (mine === theirs || theirs === base) return mine
  if (mine === base) return theirs
  const original = base.split('\n')
  const ours = hunks(original, mine.split('\n'))
  const others = hunks(original, theirs.split('\n'))
  const merged: string[] = []
  let at = 0
  let [o, t] = [0, 0]
  while (o < ours.length || t < others.length) {
    // the next change, an insertion before a replacement at the same line, and the changes that overlap it
    const next = (one?: Hunk, other?: Hunk): boolean => other === undefined || (one !== undefined && (one.start < other.start || (one.start === other.start && one.end <= other.end)))
    const first = next(ours[o], others[t]) ? ours[o]! : others[t]!
    let [start, end] = [first.start, first.end]
    const [o0, t0] = [o, t]
    let grew = true
    while (grew) {
      grew = false
      for (const [list, index] of [
        [ours, o],
        [others, t],
      ] as const) {
        const hunk = list[index]
        if (hunk === undefined || !(hunk === first || overlaps(hunk, start, end))) continue
        start = Math.min(start, hunk.start)
        end = Math.max(end, hunk.end)
        if (list === ours) o++
        else t++
        grew = true
      }
    }
    merged.push(...original.slice(at, start))
    const left = apply(original, start, end, ours.slice(o0, o))
    const right = apply(original, start, end, others.slice(t0, t))
    if (o === o0) merged.push(...right)
    else if (t === t0 || same(left, right)) merged.push(...left)
    else merged.push(...right, ...left)
    at = end
  }
  merged.push(...original.slice(at))
  return merged.join('\n')
}
