<script setup lang="ts">
import { markdown, markOf, type Element, type Json, type UiPage } from '@minderal/core'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, toRef, watch } from 'vue'
import { useRenderer } from './context'
import { EMOJIS, emojiNode } from './emojis'
import { runsStep, useRuns } from './runs'
import { useFieldSave } from './useFieldSave'

/**
 * A markdown editor (dataset.md DS-23.78, §30; core-ui.md §8): a text box a person types in, transparent, over the same
 * text drawn as it reads, each character in its place. Only the lines that changed are drawn again, once a frame. The
 * keys of DS-30.9 edit it through the browser's own edits, so undo keeps them. A mark is a chip as wide as it is
 * written, which shows the mark itself while the caret is in it; a dot starting a word lists the neurons a mark may
 * name, as a neuron text does (DS-23.65). Ctrl or ⌘ and a click opens a link, or the neuron a mark names. It saves what
 * a person writes as a text input does (DS-23.61).
 *
 * What a heading or a code block folds is taken out of the text box and kept with its line, so the text is always the
 * text box with every fold put back (DS-30.11). The gutter has a toggle on each line that folds, and its number when
 * line numbers are on; the bar under it indents, moves lines, sizes the text and switches line numbers, without taking
 * the caret from the text, and stays above an on-screen keyboard. How it is shown is the widget's, on this device: the
 * core gives it, and the events that change it (DS-23.78).
 */
const props = defineProps<{ element: Element }>()
const { core } = useRenderer()
const runs = useRuns()
const { editable, refused, focused, pending, later, flush } = useFieldSave(toRef(props, 'element'))

interface MarkField {
  readonly name: string
  readonly label: string
  readonly value: string | null
  readonly target?: string
  readonly icon?: string
}
interface Mark {
  readonly mark: string
  readonly id: string
  readonly name: string | null
  readonly icon?: string
  readonly open?: Json
  readonly fields?: readonly MarkField[]
  readonly field?: string
  readonly label?: string
  readonly value?: string | null
}

const stored = computed(() => (typeof props.element.attributes['@value'] === 'string' ? (props.element.attributes['@value'] as string) : ''))
const placeholder = computed(() => (typeof props.element.attributes['@placeholder'] === 'string' ? (props.element.attributes['@placeholder'] as string) : ''))
/** What each mark of the stored text names, by the mark as written. */
const marks = computed(() => {
  const found = new Map<string, Mark>()
  const value = props.element.attributes['@parts']
  for (const part of Array.isArray(value) ? (value as unknown as (Mark | { text: string })[]) : []) if ('mark' in part) found.set(part.mark, part)
  return found
})
const neuronFields = computed<MarkField[]>(() => {
  const value = props.element.attributes['@neuron_fields']
  return Array.isArray(value) ? (value as unknown as MarkField[]) : []
})
const choices = computed(() => props.element.children.find((child) => child.key === 'choices'))
const canMention = computed(() => editable.value && choices.value?.items !== undefined)

const ed = ref<HTMLTextAreaElement>()
const view = ref<HTMLDivElement>()
const bar = ref<HTMLElement>()
const empty = ref(true)

// ---- how it is shown on this device (DS-23.78): the core reads it from the widget, and runs what changes it

const event = (name: string): Json | undefined => {
  const value = props.element.attributes[name]
  return runsStep(value as never) ? value : undefined
}
const lineNumbersOn = computed(() => props.element.attributes['@line_numbers'] === true)
const size = computed(() => (typeof props.element.attributes['@size'] === 'number' ? (props.element.attributes['@size'] as number) : 1))
/** Runs what changes how it is shown: no report to show, and nothing to save first. */
function change(name: string, given: Record<string, Json> = {}): Promise<unknown> {
  const step = event(name)
  return step === undefined ? Promise.resolve() : core.ui.run(step, given).catch(() => undefined)
}

// ---- folds (DS-30.11): what each line shown folds, the text box holding the rest

/** For each line of the text box, what it folds. */
let hidden: (markdown.Folded | null)[] = [null]
/** The lines of the text box as they were when `hidden` was last matched to them. */
let shown: string[] = ['']
/** The lines folded as the core keeps them for this field. */
let kept = new Set<string>()

const current = (): markdown.Folded => ({ lines: shown, hidden })
/** The text: the text box with every fold put back. */
function full(): string {
  const box = ed.value
  if (!box) return stored.value
  matchFolds()
  return hidden.some(Boolean) ? markdown.unfolded(current()) : box.value
}

/** The text box's lines after an edit, each fold carried to where its line went; one whose line is gone comes back. */
function matchFolds(): void {
  const box = ed.value
  if (!box) return
  const next = box.value.split('\n')
  if (next.length === shown.length && next.every((line, index) => line === shown[index])) return
  const { view: folded, back } = markdown.refold(current(), next)
  shown = [...folded.lines]
  hidden = [...folded.hidden]
  if (back === null) return
  const { selectionStart, selectionEnd } = box
  const at = shown.slice(0, back.at).reduce((sum, line) => sum + line.length + 1, 0)
  const added = shown.slice(back.at, back.at + back.count).reduce((sum, line) => sum + line.length + 1, 0)
  box.value = shown.join('\n')
  box.setSelectionRange(selectionStart >= at ? selectionStart + added : selectionStart, selectionEnd >= at ? selectionEnd + added : selectionEnd)
  void keepFolds()
}

/** What the core keeps made what the text box folds now: each fold added, each gone taken out. */
async function keepFolds(): Promise<void> {
  const key = props.element.attributes['@fold_key']
  const field = typeof key === 'string' ? key : undefined
  if (field === undefined) return
  const now = new Set(markdown.foldedLines(current()))
  for (const line of now) {
    if (kept.has(line)) continue
    kept.add(line)
    await change('@fold', { '@value': `${field} ${line}` })
  }
  for (const line of [...kept]) {
    if (now.has(line)) continue
    kept.delete(line)
    await change('@unfold', { '@value': `${field} ${line}` })
  }
}

/** The line at `index` folded, or opened; the caret where it was, or at the end of the line when it was inside. */
function toggle(index: number): void {
  const box = ed.value
  if (!box) return
  matchFolds()
  const made = markdown.toggleFold(current(), index)
  if (made === null) return
  const [start, end] = [box.selectionStart, box.selectionEnd].map((at) => {
    const place = placeOf(box.value, at)
    const [row, column] = made.shift(place.row, place.column)
    return made.view.lines.slice(0, row).reduce((sum, line) => sum + line.length + 1, 0) + Math.min(column, made.view.lines[row]?.length ?? 0)
  }) as [number, number]
  shown = [...made.view.lines]
  hidden = [...made.view.hidden]
  box.value = shown.join('\n')
  box.setSelectionRange(start, end)
  queue()
  void keepFolds()
}

/** The gutter: for each line shown, its number in the text, and whether it folds, open or folded. */
const gutter = ref<{ number: number; fold: 'open' | 'closed' | null }[]>([])
const caretRow = ref(0)

// ---- drawing: each line built node by node from its pieces, never from markup (core-ui.md UI-3.1)

/** The lines drawn, each by what decides how it is drawn. */
let drawn: string[] = []
let frame = 0
function queue(): void {
  if (frame === 0) frame = requestAnimationFrame(draw)
}

function pieceNodes(pieces: readonly markdown.Piece[], into: HTMLElement, column: { at: number }): void {
  for (const piece of pieces) {
    const start = column.at
    if (piece.kind === 'text') into.append(document.createTextNode(piece.text))
    else if (piece.kind === 'bold' || piece.kind === 'italic') {
      const node = document.createElement(piece.kind === 'bold' ? 'b' : 'i')
      pieceNodes(piece.pieces, node, column)
      into.append(node)
      continue
    } else if (piece.kind === 'mark') into.append(markNode(piece, start))
    else {
      const node = document.createElement(piece.kind === 'code' ? 'code' : 'span')
      node.textContent = piece.text
      if (piece.kind === 'marker') node.className = 'm'
      else if (piece.kind === 'bullet') node.className = 'li'
      else if (piece.kind === 'token') node.className = `t-${piece.token}`
      else if (piece.kind === 'link') {
        node.className = 'u'
        node.dataset.href = piece.href
        node.dataset.start = String(start)
        node.dataset.end = String(start + piece.text.length)
      }
      into.append(node)
    }
    column.at += piece.text.length
  }
}

/** A mark: as wide as it is written, its chip of the neuron's icon and name over it, or the field's value. */
function markNode(piece: Extract<markdown.Piece, { kind: 'mark' }>, start: number): HTMLElement {
  const node = document.createElement('span')
  node.className = 'mark'
  node.textContent = piece.text
  node.dataset.mark = piece.text
  node.dataset.start = String(start)
  node.dataset.end = String(start + piece.text.length)
  const chip = document.createElement('span')
  chip.className = 'chip'
  const known = marks.value.get(piece.text)
  if (known === undefined) chip.append(document.createTextNode('…'))
  else if (known.name === null) {
    chip.classList.add('unknown')
    chip.append(document.createTextNode('unknown'))
  } else if (known.field !== undefined) {
    chip.classList.add('reference')
    chip.append(document.createTextNode(known.value ?? `${known.name} · ${known.label ?? known.field}`))
  } else {
    const icon = emojiNode(known.icon)
    if (icon !== undefined) chip.append(icon)
    chip.append(document.createTextNode(known.name === '' ? '…' : known.name))
  }
  node.append(chip)
  return node
}

function lineNode(line: markdown.LineView, role: markdown.CodeRole, folded: number): HTMLDivElement {
  const node = document.createElement('div')
  node.className = `line ${line.kind}${line.kind === 'heading' ? ` h${line.level}` : ''}`
  if (line.pieces.length === 0 && folded === 0) node.append(document.createElement('br'))
  else pieceNodes(line.pieces, node, { at: 0 })
  // after what folds, past the end of its line: how many lines it holds
  if (folded > 0) {
    const more = document.createElement('span')
    more.className = 'more'
    more.textContent = `  ⋯ ${folded} line${folded === 1 ? '' : 's'}`
    node.append(more)
  }
  if (role === 'open') {
    const copy = document.createElement('button')
    copy.type = 'button'
    copy.className = 'copy'
    copy.tabIndex = -1
    copy.textContent = 'copy'
    node.append(copy)
  }
  return node
}

function draw(): void {
  frame = 0
  const root = view.value
  const box = ed.value
  if (!root || !box) return
  matchFolds()
  const lines = shown
  const flags = markdown.foldedFlags(current())
  const views = markdown.markdownLines(lines, flags)
  const roles = markdown.codeRoles(lines, flags)
  const counts = hidden.map((one) => markdown.foldSize(one))
  const keys = lines.map((line, index) => {
    const one = views[index]!
    return `${line}\u0000${one.kind}${one.level}${roles[index] ?? ''}\u0000${counts[index]}${one.kind === 'code' ? JSON.stringify(one.pieces) : ''}`
  })
  // what stays the same at the start and at the end is left as it is
  let start = 0
  while (start < keys.length && start < drawn.length && keys[start] === drawn[start]) start++
  let end = 0
  while (end < keys.length - start && end < drawn.length - start && keys[keys.length - 1 - end] === drawn[drawn.length - 1 - end]) end++
  const rows = root.children
  for (let index = drawn.length - end - 1; index >= start; index--) rows[index]?.remove()
  const before = rows[start] ?? null
  const made = document.createDocumentFragment()
  for (let index = start; index < keys.length - end; index++) made.append(lineNode(views[index]!, roles[index] ?? null, counts[index] ?? 0))
  root.insertBefore(made, before)
  drawn = keys
  const numbers = markdown.lineNumbers(current())
  const foldable = markdown.foldable(current())
  const next = lines.map((_, index) => ({
    number: numbers[index]!,
    fold: flags[index] ? ('closed' as const) : foldable[index] ? ('open' as const) : null,
  }))
  if (JSON.stringify(next) !== JSON.stringify(gutter.value)) gutter.value = next
  empty.value = box.value === ''
  // the text box never scrolls: what holds both does
  box.scrollLeft = 0
  box.scrollTop = 0
  caretMoved()
}

// ---- what is stored comes in while nothing written here waits to be saved

function setText(next: string): void {
  const box = ed.value
  if (!box || full() === next) return
  const { selectionStart, selectionEnd } = box
  // a caret at the end stays at the end of the new text; any other where it was, as far as the text goes
  const atEnd = selectionStart === selectionEnd && selectionEnd === box.value.length
  // what is folded now stays folded
  const folded = markdown.fold(next, markdown.foldedLines(current()))
  shown = [...folded.lines]
  hidden = [...folded.hidden]
  const text = shown.join('\n')
  box.value = text
  if (focused.value) {
    if (atEnd) box.setSelectionRange(text.length, text.length)
    else box.setSelectionRange(Math.min(selectionStart, text.length), Math.min(selectionEnd, text.length))
  }
  queue()
}
watch(stored, (next) => {
  if (!pending.value) setText(next)
})
// a mark's name, icon or value that changed: every line is drawn again, in place of the old ones at once, so the text
// never stands empty for a frame and nothing scrolled moves; the same marks, given again with each save, draw nothing
watch(marks, (now, before) => {
  if (JSON.stringify([...now]) === JSON.stringify([...before])) return
  drawn = drawn.map(() => '')
  queue()
})
onMounted(() => {
  // the lines the core keeps folded, folded
  const folds = props.element.attributes['@folds']
  kept = new Set(Array.isArray(folds) ? folds.filter((one): one is string => typeof one === 'string') : [])
  const folded = markdown.fold(stored.value, kept)
  shown = [...folded.lines]
  hidden = [...folded.hidden]
  if (ed.value) ed.value.value = shown.join('\n')
  draw()
  window.visualViewport?.addEventListener('resize', placeBar)
  window.visualViewport?.addEventListener('scroll', placeBar)
})
onBeforeUnmount(() => {
  if (frame !== 0) cancelAnimationFrame(frame)
  clearTimeout(timer)
  window.visualViewport?.removeEventListener('resize', placeBar)
  window.visualViewport?.removeEventListener('scroll', placeBar)
})
// the size changes where every character is: the lists placed by them follow
watch(size, () => nextTick(caretMoved))

// ---- writing: each change through the browser's own edits, so undo keeps it

let editing = false
function apply(change: markdown.Edit | null): boolean {
  const box = ed.value
  if (change === null || !box) return false
  editing = true
  if (document.activeElement !== box) box.focus({ preventScroll: true })
  box.setSelectionRange(change.from, change.to)
  let done = false
  try {
    done = change.insert !== '' ? document.execCommand('insertText', false, change.insert) : change.from === change.to || document.execCommand('delete')
  } catch {
    done = false
  }
  if (!done) {
    box.setRangeText(change.insert, change.from, change.to, 'end')
    box.dispatchEvent(new Event('input', { bubbles: true }))
  }
  box.setSelectionRange(change.selection[0], change.selection[1])
  editing = false
  return true
}

function input(): void {
  const box = ed.value
  if (!box) return
  later(full())
  queue()
  look()
}

let handled = false
function keydown(event: KeyboardEvent): void {
  handled = false
  const box = ed.value
  if (!box || event.isComposing || event.keyCode === 229) return
  if (listKeys(event)) return
  if (!editable.value) return
  const text = box.value
  const { selectionStart: start, selectionEnd: end } = box
  const mod = event.ctrlKey || event.metaKey
  const take = (change: markdown.Edit | null): void => {
    event.preventDefault()
    apply(change)
  }
  if (event.key === 'Tab' && !mod && !event.altKey) return take(markdown.tab(text, start, end, event.shiftKey))
  if (event.ctrlKey && !event.shiftKey && !event.altKey && !event.metaKey && event.key.toLowerCase() === 'd') return take(markdown.duplicate(text, start, end, 1))
  if (event.altKey && event.shiftKey && !mod && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) return take(markdown.duplicate(text, start, end, event.key === 'ArrowUp' ? -1 : 1))
  if (event.altKey && event.shiftKey && !mod && event.key === 'Backspace') return take(markdown.deleteLines(text, start, end))
  if ((event.key === 'Home' || event.key === 'End') && !event.altKey) {
    event.preventDefault()
    const next = markdown.homeEnd(text, { start, end, backward: box.selectionDirection === 'backward' }, event.key === 'End', event.shiftKey, mod)
    box.setSelectionRange(next.start, next.end, next.backward === true ? 'backward' : 'forward')
    caretMoved()
    return
  }
  if (event.ctrlKey && event.shiftKey && !event.altKey && !event.metaKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown'))
    return take(markdown.moveInto(text, start, event.key === 'ArrowUp' ? -1 : 1))
  if (event.altKey && !event.shiftKey && !mod && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) return take(markdown.move(text, start, event.key === 'ArrowUp' ? -1 : 1))
  let change: markdown.Edit | null = null
  if (event.key === 'Enter' && !event.shiftKey && !mod && !event.altKey) change = markdown.enter(text, start, end)
  else if (event.key === 'Backspace' && !mod && !event.altKey && !event.shiftKey) change = markdown.backspace(text, start, end)
  // Alt types { and [ on many layouts
  else if (event.key.length === 1 && !mod) change = markdown.typed(text, start, end, event.key)
  if (change !== null) {
    handled = true
    take(change)
  }
}

/** On-screen keyboards often say nothing of Enter and Backspace to keydown: they are caught as they write. */
function beforeinput(event: InputEvent): void {
  const box = ed.value
  if (!box || editing || handled || event.isComposing || !editable.value) return
  const { value, selectionStart: start, selectionEnd: end } = box
  let change: markdown.Edit | null = null
  if (event.inputType === 'insertLineBreak' || event.inputType === 'insertParagraph') change = markdown.enter(value, start, end)
  else if (event.inputType === 'deleteContentBackward') change = markdown.backspace(value, start, end)
  else if (event.inputType === 'insertText' && event.data !== null && event.data.length === 1) change = markdown.typed(value, start, end, event.data)
  if (change === null) return
  event.preventDefault()
  setTimeout(() => apply(change), 0)
}

// ---- where the caret is: the mark it is in shows as written, and a link it is on shows where it goes

const link = ref<{ href: string; row: number; column: number }>()
/** The row and column of a position, from 0. */
function placeOf(text: string, at: number): { row: number; column: number } {
  return {
    row: markdown.lineIndex(text, at),
    column: at - markdown.lineAt(text, at).start,
  }
}
/** The drawn link or mark of a row a column is in, its first and last characters excluded for a mark. */
function spanAt(row: number, column: number, selector: string, inside: boolean): HTMLElement | undefined {
  const line = view.value?.children[row]
  if (line === undefined) return undefined
  for (const span of line.querySelectorAll<HTMLElement>(selector)) {
    const start = Number(span.dataset.start)
    const end = Number(span.dataset.end)
    if (inside ? column > start && column < end : column >= start && column <= end) return span
  }
  return undefined
}
let raw: HTMLElement | undefined
function caretMoved(): void {
  const box = ed.value
  if (!box) return
  const { row, column } = placeOf(box.value, box.selectionStart)
  caretRow.value = row
  barState.value = barFor(box)
  const within = focused.value ? spanAt(row, column, '.mark', true) : undefined
  if (within !== raw) {
    raw?.classList.remove('raw')
    within?.classList.add('raw')
    raw = within
  }
  const on = focused.value && box.selectionStart === box.selectionEnd ? spanAt(row, column, '.u', false) : undefined
  link.value = on?.dataset.href === undefined ? undefined : { href: on.dataset.href, row, column: Number(on.dataset.start) }
}

/** Ctrl or ⌘ and a click: a link opens in a new window (core-ui.md UI-3.2), a mark opens its neuron. */
function click(event: MouseEvent): void {
  caretMoved()
  if (!(event.ctrlKey || event.metaKey)) return
  const box = ed.value
  if (!box) return
  const { row, column } = placeOf(box.value, box.selectionStart)
  const on = spanAt(row, column, '.u', false)
  if (on?.dataset.href !== undefined) {
    window.open(on.dataset.href, '_blank', 'noopener,noreferrer')
    return
  }
  const mark = spanAt(row, column, '.mark', false)
  const known = mark?.dataset.mark === undefined ? undefined : marks.value.get(mark.dataset.mark)
  if (known?.open !== undefined && known.name !== null && runsStep(known.open as never)) void runs?.run(known.open as never)
}

/** A code block's copy button: its lines, between its fences. */
function viewClick(event: MouseEvent): void {
  const button = event.target instanceof HTMLElement ? event.target.closest<HTMLButtonElement>('.copy') : null
  const box = ed.value
  if (button === null || !box || !view.value) return
  const row = [...view.value.children].indexOf(button.parentElement as HTMLElement)
  // a block folded: what it holds, but its closing fence
  const fold = hidden[row]
  const lines = fold ? [shown[row] ?? '', ...markdown.unfolded(fold).split('\n')] : shown
  const from = fold ? 0 : row
  const roles = markdown.codeRoles(lines)
  const code: string[] = []
  for (let index = from + 1; index < lines.length && roles[index] === 'in'; index++) code.push(lines[index]!)
  const done = (ok: boolean): void => {
    button.textContent = ok ? 'copied' : 'copy failed'
    setTimeout(() => (button.textContent = 'copy'), 1200)
  }
  if (navigator.clipboard?.writeText === undefined) return done(false)
  navigator.clipboard.writeText(code.join('\n')).then(
    () => done(true),
    () => done(false),
  )
}

function focus(): void {
  focused.value = true
  caretMoved()
  placeBar()
}

// ---- the bar: what it does acts on the caret's line, and never takes the caret from the text

const barState = ref({ outdent: false, indent: false, up: false, down: false })
function barFor(box: HTMLTextAreaElement): {
  outdent: boolean
  indent: boolean
  up: boolean
  down: boolean
} {
  if (!editable.value) return { outdent: false, indent: false, up: false, down: false }
  const text = box.value
  const line = markdown.lineAt(text, box.selectionStart)
  return {
    ...markdown.canIndent(text, box.selectionStart),
    up: line.start > 0,
    down: line.end < text.length,
  }
}
function act(what: 'outdent' | 'indent' | 'up' | 'down'): void {
  const box = ed.value
  if (!box || !barState.value[what]) return
  const { value: text, selectionStart: start, selectionEnd: end } = box
  if (what === 'outdent' || what === 'indent') apply(markdown.indent(text, start, end, what === 'indent' ? 1 : -1))
  else apply(markdown.move(text, start, what === 'up' ? -1 : 1))
  caretMoved()
}
/** Above an on-screen keyboard while it is open: as high as the keyboard takes from the window. */
const lift = ref(0)
function placeBar(): void {
  const viewport = window.visualViewport
  lift.value = focused.value && viewport ? Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop)) : 0
}
function blur(): void {
  focused.value = false
  close()
  caretMoved()
  placeBar()
  void flush()
  if (!pending.value) setText(stored.value)
}

// ---- the list of neurons a mark may name, or of the fields of a mark's neuron or of the neuron it edits

interface Option {
  readonly key: string
  readonly name: string
  readonly icon?: string
  readonly hint?: string
  readonly target?: string
}
const open = ref(false)
const kind = ref<'neurons' | 'fields'>('neurons')
const fieldsOf = ref<{ id: string; fields: readonly MarkField[] }>()
const fieldQuery = ref('')
const page = ref<UiPage>()
const active = ref(0)
const place = ref({ row: 0, column: 0 })
/** The dot and what follows it, a mark before it included when it lists that mark's fields. */
let typed: { from: number; to: number } | undefined
let dismissed: number | undefined
let timer: ReturnType<typeof setTimeout> | undefined
let asked = 0
const AFTER_MARK = /\{\{([^{}]*)\}\}\.((?!@)[^\s.]*)$/u
const AFTER_OWN = /(^|\s)\.@([^\s.]*)$/u
const AFTER_DOT = /(^|\s)\.((?!@)[^\s.]*)$/u

function look(): void {
  const box = ed.value
  typed = undefined
  if (!box || !canMention.value || box.selectionStart !== box.selectionEnd) return close()
  const at = box.selectionStart
  const line = markdown.lineAt(box.value, at)
  const before = box.value.slice(line.start, at)
  const show = (from: number, fields: { id: string; fields: readonly MarkField[] } | undefined, query: string): void => {
    if (dismissed === from) return
    dismissed = undefined
    typed = { from, to: at }
    place.value = placeOf(box.value, from)
    if (fields === undefined) {
      kind.value = 'neurons'
      return ask(query)
    }
    clearTimeout(timer)
    asked += 1
    kind.value = 'fields'
    fieldsOf.value = fields
    fieldQuery.value = query
    active.value = 0
    open.value = fieldOptions.value.length > 0
  }
  const afterMark = AFTER_MARK.exec(before)
  if (afterMark !== null) {
    const known = marks.value.get(`{{${afterMark[1]}}}`)
    if (known?.fields === undefined || known.fields.length === 0) return close()
    return show(line.start + afterMark.index, { id: known.id, fields: known.fields }, afterMark[2] ?? '')
  }
  const own = AFTER_OWN.exec(before)
  // the neuron it edits, or the widget that saves it when it is kept in sections
  const self = props.element.edits?.neuron ?? (props.element.thing?.kind === 'neuron' ? props.element.thing.id : undefined)
  if (own !== null) {
    if (self === undefined || neuronFields.value.length === 0) return close()
    return show(line.start + own.index + (own[1]?.length ?? 0), { id: self, fields: neuronFields.value }, own[2] ?? '')
  }
  const dot = AFTER_DOT.exec(before)
  if (dot === null) return close()
  show(line.start + dot.index + (dot[1]?.length ?? 0), undefined, dot[2] ?? '')
}

function ask(query: string): void {
  clearTimeout(timer)
  timer = setTimeout(
    () => {
      const items = choices.value?.items
      if (items === undefined) return
      const mine = ++asked
      void core.ui.items(items.address, { limit: 8, search: query }).then((next) => {
        if (mine !== asked || typed === undefined) return
        page.value = next
        active.value = 0
        open.value = next.items.length > 0
      })
    },
    query === '' ? 0 : 200,
  )
}

function close(): void {
  clearTimeout(timer)
  asked += 1
  open.value = false
}

const fieldOptions = computed<Option[]>(() => {
  const query = fieldQuery.value.toLocaleLowerCase()
  return (fieldsOf.value?.fields ?? [])
    .filter((field) => field.label.toLocaleLowerCase().includes(query) || field.name.toLocaleLowerCase().includes(query))
    .map((field) => ({
      key: field.name,
      name: field.label,
      ...(field.value === null
        ? {}
        : {
            hint: field.target === undefined ? field.value : `→ ${field.value}`,
          }),
      ...(field.target === undefined ? {} : { target: field.target }),
      ...(field.icon === undefined ? {} : { icon: field.icon }),
    }))
})
const options = computed<Option[]>(() => {
  if (kind.value === 'fields') return fieldOptions.value
  return (page.value?.items ?? []).flatMap((item) => {
    const thing = item.element.thing
    if (thing?.kind !== 'neuron') return []
    const icon = item.element.children.find((child) => child.ui === 'core:ui-icon')
    const name = icon?.attributes['@text']
    return [
      {
        key: thing.id,
        name: typeof name === 'string' && name !== '' ? name : thing.id,
        ...(typeof icon?.attributes['@icon'] === 'string' ? { icon: icon.attributes['@icon'] as string } : {}),
      },
    ]
  })
})

/** The mark chosen in place of the dot and what follows it, a mark before it included: written, then saved. */
function choose(index: number): void {
  const option = options.value[index]
  const at = typed
  close()
  if (option === undefined || at === undefined) return
  const fields = kind.value === 'fields' ? fieldsOf.value : undefined
  const mark = fields === undefined ? markOf(option.key) : option.target !== undefined ? markOf(option.target) : markOf(fields.id, option.key)
  apply({
    from: at.from,
    to: at.to,
    insert: mark,
    selection: [at.from + mark.length, at.from + mark.length],
  })
  void flush()
}

/** The keys of the list while it is open. */
function listKeys(event: KeyboardEvent): boolean {
  if (!open.value) return false
  const count = options.value.length
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    active.value = (active.value + (event.key === 'ArrowDown' ? 1 : count - 1)) % count
    return true
  }
  if (event.key === 'Enter' || event.key === 'Tab') {
    event.preventDefault()
    choose(active.value)
    return true
  }
  if (event.key === 'Escape') {
    event.preventDefault()
    dismissed = typed?.from
    close()
    return true
  }
  return false
}

function keyup(event: KeyboardEvent): void {
  if (!['ArrowDown', 'ArrowUp', 'Enter', 'Tab', 'Escape'].includes(event.key)) look()
  caretMoved()
}

const listId = `marks-${Math.random().toString(36).slice(2)}`
watch([open, active], async ([now]) => {
  if (!now) return
  await nextTick()
  document.getElementById(`${listId}-${active.value}`)?.scrollIntoView({ block: 'nearest' })
})
</script>

<template>
  <div class="markdown" :style="{ '--size': size }">
    <div class="body">
      <div class="gutter" :class="{ numbers: lineNumbersOn }" :style="{ '--digits': String(gutter.at(-1)?.number ?? 1).length }">
        <div v-for="(row, index) in gutter" :key="index" class="row" :class="{ cur: focused && index === caretRow }">
          <button
            v-if="row.fold"
            type="button"
            tabindex="-1"
            class="toggle"
            :class="row.fold"
            :aria-label="`${row.fold === 'closed' ? 'Unfold' : 'Fold'} line ${row.number}`"
            :aria-expanded="row.fold === 'open'"
            @mousedown.prevent
            @click="toggle(index)"
          >
            {{ row.fold === 'closed' ? '▸' : '▾' }}
          </button>
          <span v-if="lineNumbersOn" class="number" aria-hidden="true">{{ row.number }}</span>
        </div>
      </div>
      <div class="scroll">
        <div class="doc">
          <div
            ref="view"
            class="view"
            :class="{ empty }"
            :data-placeholder="placeholder"
            aria-hidden="true"
            @mousedown="($event.target as HTMLElement).closest('.copy') && $event.preventDefault()"
            @click="viewClick"
          />
          <textarea
            ref="ed"
            wrap="off"
            spellcheck="true"
            autocapitalize="sentences"
            autocomplete="off"
            :readonly="!editable"
            :aria-label="element.label ?? placeholder"
            :aria-invalid="refused !== undefined"
            :aria-autocomplete="canMention ? 'list' : undefined"
            :aria-controls="open ? listId : undefined"
            :aria-activedescendant="open ? `${listId}-${active}` : undefined"
            @input="input"
            @keydown="keydown"
            @keyup="keyup"
            @beforeinput="beforeinput"
            @click="click"
            @select="caretMoved"
            @focus="focus"
            @blur="blur"
          />
          <ul
            v-if="open"
            :id="listId"
            class="marks"
            role="listbox"
            :style="{
              left: `${place.column}ch`,
              top: `calc(${place.row + 1} * var(--row) + 0.25rem)`,
            }"
          >
            <li
              v-for="(option, index) in options"
              :id="`${listId}-${index}`"
              :key="option.key"
              role="option"
              :aria-selected="index === active"
              :class="{ active: index === active }"
              @mousedown.prevent="choose(index)"
              @mouseenter="active = index"
            >
              <svg v-if="option.icon && EMOJIS[option.icon]" class="emoji" viewBox="0 0 32 32" aria-hidden="true">
                <component :is="shape.tag" v-for="(shape, at) in EMOJIS[option.icon]" :key="at" v-bind="shape.attrs" />
              </svg>
              <span>{{ option.name }}</span>
              <span v-if="option.hint" class="hint">{{ option.hint }}</span>
            </li>
          </ul>
          <a
            v-if="link && !open"
            class="where"
            :href="link.href"
            target="_blank"
            rel="noopener noreferrer"
            :style="{
              left: `${link.column}ch`,
              top: `calc(${link.row + 1} * var(--row) + 0.25rem)`,
            }"
            @mousedown.prevent
            >↗ {{ link.href.replace(/^https?:\/\//, '') }}</a
          >
        </div>
      </div>
    </div>
    <span v-if="refused" class="refused">{{ refused }}</span>
    <nav ref="bar" class="bar" :class="{ lifted: lift > 0 }" :style="lift > 0 ? { transform: `translateY(${-lift}px)` } : undefined" aria-label="Markdown" @pointerdown.prevent @mousedown.prevent>
      <button type="button" tabindex="-1" aria-label="Outdent" title="Outdent" :disabled="!barState.outdent" @click="act('outdent')">⇤</button>
      <button type="button" tabindex="-1" aria-label="Indent" title="Indent" :disabled="!barState.indent" @click="act('indent')">⇥</button>
      <button type="button" tabindex="-1" aria-label="Move line up" title="Move line up" :disabled="!barState.up" @click="act('up')">↑</button>
      <button type="button" tabindex="-1" aria-label="Move line down" title="Move line down" :disabled="!barState.down" @click="act('down')">↓</button>
      <span class="gap" />
      <button type="button" tabindex="-1" class="size" aria-label="Smaller text" title="Smaller text" :disabled="!event('@smaller')" @click="change('@smaller')">A−</button>
      <button type="button" tabindex="-1" class="size" aria-label="Larger text" title="Larger text" :disabled="!event('@larger')" @click="change('@larger')">A+</button>
      <button
        type="button"
        tabindex="-1"
        class="numbers"
        :class="{ on: lineNumbersOn }"
        aria-label="Line numbers"
        title="Line numbers"
        :aria-pressed="lineNumbersOn"
        :disabled="!event('@toggle_line_numbers')"
        @click="change('@toggle_line_numbers')"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 6h1.5M4 12h1.5M4 18h1.5M9 6h11M9 12h11M9 18h11" />
        </svg>
      </button>
    </nav>
  </div>
</template>

<style scoped>
/* both layers lay the text out alike: one font, size and spacing, no wrapping, so each character is in the same place */
.markdown {
  --row: 1.65em;
  position: relative;
  width: 100%;
  font-family: ui-monospace, 'SF Mono', SFMono-Regular, Menlo, 'JetBrains Mono', 'Cascadia Mono', Consolas, 'Liberation Mono', monospace;
  font-size: calc(0.875rem * var(--size, 1));
  line-height: var(--row);
}
.body {
  display: flex;
  align-items: flex-start;
}
/* the gutter: as tall as each line, a toggle on each that folds and its number while they are on */
.gutter {
  flex: none;
  padding-top: 0.25rem;
  user-select: none;
  -webkit-user-select: none;
}
.gutter .row {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  height: var(--row);
  min-width: 1.25em;
  padding-right: 0.5em;
  color: var(--muted);
}
.gutter.numbers .row {
  min-width: calc(var(--digits) * 0.75ch + 1.75em);
}
.gutter .number {
  font-size: 0.75em;
  font-variant-numeric: tabular-nums;
  opacity: 0.7;
}
.gutter .row.cur .number {
  color: var(--accent);
  opacity: 1;
}
.gutter .toggle {
  position: absolute;
  left: 0;
  width: 1.25em;
  height: 100%;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--muted);
  font: inherit;
  font-size: 0.75em;
  cursor: pointer;
}
.gutter .toggle.closed,
.gutter .toggle:hover {
  color: var(--accent);
}
.scroll {
  flex: 1;
  min-width: 0;
}
/* lines never wrap: the text scrolls across */
.scroll {
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: thin;
}
.doc {
  position: relative;
  width: max-content;
  min-width: 100%;
}
.view,
textarea {
  font: inherit;
  line-height: var(--row);
  letter-spacing: 0;
  font-variant-ligatures: none;
  tab-size: 2;
  white-space: pre;
  overflow-wrap: normal;
  word-break: normal;
  margin: 0;
  border: 0;
  /* room on the right for a line that grows a frame before it is drawn */
  padding: 0.25rem 3rem 0.5rem 0;
}
.view {
  min-height: calc(3 * var(--row) + 0.75rem);
  pointer-events: none;
  color: var(--text);
}
.view.empty::before {
  position: absolute;
  content: attr(data-placeholder);
  color: var(--muted);
}
textarea {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  resize: none;
  overflow: hidden;
  background: transparent;
  color: transparent;
  -webkit-text-fill-color: transparent;
  caret-color: var(--accent);
  outline: none;
  appearance: none;
  border-radius: 0;
}
textarea::selection {
  background: color-mix(in srgb, var(--accent) 25%, transparent);
  color: transparent;
}
/* colours and weight only, never a width: each character stays where it is typed */
.view :deep(.m) {
  color: var(--muted);
}
.view :deep(.li) {
  color: var(--accent);
}
.view :deep(.heading) {
  font-weight: 700;
}
.view :deep(.h1) {
  color: var(--accent);
}
.view :deep(.h2) {
  color: var(--info, var(--accent));
}
.view :deep(.h3) {
  color: var(--ok, var(--text));
}
.view :deep(b) {
  font-weight: 700;
}
.view :deep(i) {
  font-style: italic;
}
.view :deep(code) {
  font: inherit;
  background: color-mix(in srgb, var(--border) 25%, transparent);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--border) 25%, transparent);
  border-radius: 3px;
}
.view :deep(.u) {
  color: var(--accent);
  text-decoration: underline;
  text-underline-offset: 3px;
}
.view :deep(.line.code) {
  background: color-mix(in srgb, var(--border) 18%, transparent);
}
.view :deep(.line.fence) {
  color: var(--muted);
}
.view :deep(.t-keyword) {
  color: var(--accent);
}
.view :deep(.t-string) {
  color: var(--ok, var(--text));
}
.view :deep(.t-comment) {
  color: var(--muted);
  font-style: italic;
}
.view :deep(.t-number),
.view :deep(.t-literal) {
  color: var(--warn, var(--text));
}
.view :deep(.t-call) {
  color: var(--info, var(--accent));
}
/* a mark keeps its width: what is written stays, unseen, under its chip */
.view :deep(.mark) {
  position: relative;
  color: transparent;
}
.view :deep(.mark .chip) {
  position: absolute;
  inset: 0.1em 0;
  display: flex;
  align-items: center;
  gap: 0.25em;
  padding: 0 0.35em;
  overflow: hidden;
  white-space: nowrap;
  border-radius: 0.35em;
  color: var(--accent);
  background: color-mix(in srgb, var(--accent) 14%, transparent);
  font-family: system-ui, sans-serif;
  font-weight: 400;
  line-height: 1;
}
.view :deep(.mark .chip.reference) {
  color: var(--text);
}
.view :deep(.mark .chip.unknown) {
  color: var(--muted);
  font-style: italic;
}
.view :deep(.mark .emoji) {
  width: 1.1em;
  height: 1.1em;
  flex-shrink: 0;
}
/* the caret in it: the mark as written */
.view :deep(.mark.raw) {
  color: var(--muted);
}
.view :deep(.mark.raw .chip) {
  display: none;
}
.view :deep(.line.fence) {
  position: relative;
}
/* after the fence, in the middle of its line */
.view :deep(.copy) {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  margin-left: 2ch;
  pointer-events: auto;
  font-family: inherit;
  font-size: 0.6875rem;
  font-weight: 600;
  line-height: 1;
  color: var(--muted);
  padding: 0.25em 0.6em;
  border: 1px solid var(--border);
  border-radius: 0.375rem;
  background: var(--surface);
  cursor: pointer;
}
.view :deep(.copy:hover) {
  color: var(--accent);
}
.where,
.marks {
  position: absolute;
  z-index: 5;
}
.where {
  font-size: 0.75rem;
  line-height: 1;
  color: var(--accent);
  text-decoration: none;
  padding: 0.35rem 0.6rem;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 999px;
  max-width: 20rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.marks {
  margin: 0;
  padding: 0.25rem;
  list-style: none;
  min-width: 12rem;
  max-width: 20rem;
  max-height: 16rem;
  overflow-y: auto;
  background: var(--surface);
  color: var(--text);
  border: 1px solid var(--border);
  border-radius: 0.375rem;
  box-shadow: 0 0.25rem 1rem rgb(0 0 0 / 0.15);
  font-family: system-ui, sans-serif;
}
.marks li {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  padding: 0.25rem 0.5rem;
  border-radius: 0.25rem;
  cursor: pointer;
}
.marks li.active {
  background: var(--hover, rgb(127 127 127 / 0.15));
}
.marks .emoji {
  width: 1.1em;
  height: 1.1em;
  flex-shrink: 0;
}
.marks .hint {
  margin-left: auto;
  padding-left: 0.75rem;
  color: var(--muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 10rem;
}
/* what a line folds: how many lines, after it */
.view :deep(.more) {
  color: var(--muted);
  font-weight: 400;
  font-style: normal;
}
/* the bar: under the text while it is in view, above an on-screen keyboard while one is open */
.bar {
  position: sticky;
  bottom: 0;
  z-index: 4;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.125rem;
  padding: 0.25rem 0.5rem;
  margin-top: 0.25rem;
  font-family: system-ui, sans-serif;
  font-size: 1rem;
  background: color-mix(in srgb, var(--surface) 88%, transparent);
  -webkit-backdrop-filter: blur(10px);
  backdrop-filter: blur(10px);
  border-top: 1px solid var(--border);
}
.bar.lifted {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 30;
}
.bar button {
  flex: 0 1 2.5rem;
  min-width: 2rem;
  height: 2.25rem;
  padding: 0;
  border: 0;
  border-radius: 0.5rem;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: 1.125rem;
  line-height: 1;
  cursor: pointer;
  touch-action: manipulation;
}
.bar button:hover:not(:disabled) {
  background: var(--hover, rgb(127 127 127 / 0.15));
}
.bar button:disabled {
  opacity: 0.35;
  cursor: default;
}
.bar button.size {
  font-size: 0.875rem;
  font-weight: 700;
}
.bar button svg {
  width: 1.25rem;
  height: 1.25rem;
  vertical-align: middle;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
}
.bar button.on {
  color: var(--accent);
  background: color-mix(in srgb, var(--accent) 14%, transparent);
}
.bar .gap {
  width: 0.75rem;
}
.refused {
  color: var(--danger);
  font-size: 0.6875rem;
}
</style>
