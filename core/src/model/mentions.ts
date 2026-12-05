import { idForm } from '../neurons/ids.js'
import { isCoreName, isMemberName } from '../neurons/names.js'
import type { Parsed } from './paths.js'

/**
 * `core:neuron-string` (dataset.md DS-21.27): text with marks that name data neurons, `{{id}}` or `{{id.field}}`, and
 * `{{{{` for a `{{` that is text. Offsets count characters, which are code points (DS-21.2).
 */
export type NeuronStringPart = { readonly kind: 'text'; readonly text: string } | { readonly kind: 'mark'; readonly id: string; readonly field: string | null }

/** The most marks one value holds (DS-21.27). */
export const MAX_MARKS = 256

const OPEN = '{{'
const ESCAPED = '{{{{'
const CLOSE = '}}'

/** A mark as it is written: `{{id}}`, or `{{id.field}}` for a field of it other than its name. */
export function markOf(id: string, field: string | null = null): string {
  return `${OPEN}${id}${field === null || field === '@name' ? '' : `.${field}`}${CLOSE}`
}

/** Text as a neuron string writes it: each `{{` doubled, so no mark starts in it. */
export function escapeNeuronText(text: string): string {
  return text.split(OPEN).join(ESCAPED)
}

/** Its parts, in order: texts, with `{{{{` read as `{{`, and marks; or where it breaks the form. */
export function parseNeuronString(value: string): Parsed<NeuronStringPart[]> {
  const parts: NeuronStringPart[] = []
  let text = ''
  let marks = 0
  let index = 0
  while (index < value.length) {
    if (value.startsWith(ESCAPED, index)) {
      text += OPEN
      index += ESCAPED.length
      continue
    }
    if (!value.startsWith(OPEN, index)) {
      text += value[index]
      index += 1
      continue
    }
    const end = value.indexOf(CLOSE, index + OPEN.length)
    if (end === -1) return { ok: false, reason: 'a mark that does not close', at: index }
    const inside = value.slice(index + OPEN.length, end)
    const dot = inside.indexOf('.')
    const id = dot === -1 ? inside : inside.slice(0, dot)
    const field = dot === -1 ? null : inside.slice(dot + 1)
    if (idForm(id) !== 'data') return { ok: false, reason: 'a mark that names no data neuron', at: index }
    if (field !== null && !isMemberName(field) && !isCoreName(field)) return { ok: false, reason: 'a mark whose field is no name', at: index }
    if (++marks > MAX_MARKS) return { ok: false, reason: `more than ${MAX_MARKS} marks`, at: index }
    if (text !== '') parts.push({ kind: 'text', text })
    text = ''
    parts.push({ kind: 'mark', id, field })
    index = end + CLOSE.length
  }
  if (text !== '') parts.push({ kind: 'text', text })
  return { ok: true, value: parts }
}

/** The parts written back as a neuron string. */
export function writeNeuronString(parts: readonly NeuronStringPart[]): string {
  return parts.map((part) => (part.kind === 'text' ? escapeNeuronText(part.text) : markOf(part.id, part.field))).join('')
}

/** The ids it names, each once, in order. */
export function mentionedIds(parts: readonly NeuronStringPart[]): string[] {
  return [...new Set(parts.flatMap((part) => (part.kind === 'mark' ? [part.id] : [])))]
}

/** Its text without its marks. */
export function plainText(parts: readonly NeuronStringPart[]): string {
  return parts.map((part) => (part.kind === 'text' ? part.text : ' ')).join('')
}

/**
 * The value with a mark put at a place: `at` counts the characters of its texts and one for each mark, as a person sees
 * them, from 0 to that count. A place past the end is refused.
 */
export function insertMark(value: string, at: number, id: string, field: string | null = null): Parsed<string> {
  const parsed = parseNeuronString(value)
  if (!parsed.ok) return parsed
  if (parsed.value.filter((part) => part.kind === 'mark').length >= MAX_MARKS) return { ok: false, reason: `more than ${MAX_MARKS} marks`, at }
  const out: NeuronStringPart[] = []
  let left = at
  let placed = false
  const mark: NeuronStringPart = { kind: 'mark', id, field }
  for (const part of parsed.value) {
    if (placed) {
      out.push(part)
      continue
    }
    if (part.kind === 'mark') {
      if (left === 0) {
        out.push(mark)
        placed = true
      } else left -= 1
      out.push(part)
      continue
    }
    const characters = [...part.text]
    if (left <= characters.length) {
      const before = characters.slice(0, left).join('')
      const after = characters.slice(left).join('')
      if (before !== '') out.push({ kind: 'text', text: before })
      out.push(mark)
      if (after !== '') out.push({ kind: 'text', text: after })
      placed = true
      continue
    }
    left -= characters.length
    out.push(part)
  }
  if (!placed) {
    if (left !== 0) return { ok: false, reason: 'a place past the end', at }
    out.push(mark)
  }
  return { ok: true, value: writeNeuronString(out) }
}
