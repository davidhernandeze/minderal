<script setup lang="ts">
import { escapeNeuronText, markOf, type Element, type Json, type UiPage } from '@minderal/core'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, toRef, watch } from 'vue'
import { useRenderer } from './context'
import { EMOJIS } from './emojis'
import { runsStep, useRuns } from './runs'
import { useFieldSave } from './useFieldSave'

/**
 * A neuron text (dataset.md DS-23.65): its parts, each mark a link that opens the neuron it names, written in place. A dot
 * a person types at the start of a word opens a list below it of the neurons at once, then of those whose name has what
 * they write after the dot, asked for a moment after they stop; arrows move in it, Enter or Tab puts the one chosen
 * there, by the element's `@mention`, and Escape closes it. A dot right after a link of a neuron's name lists its fields
 * instead, and choosing one makes the link a reference to that field, which shows its value, highlighted; choosing a
 * relation makes it a link of the neuron the relation names, whose fields a dot after it lists in turn. A dot and `@`
 * at the start of a word list the fields of the neuron it edits, so `.@email` puts a reference to its own email. It saves
 * what a person writes as a text input does (DS-23.61).
 */
const props = defineProps<{ element: Element }>()
const { core } = useRenderer()
const runs = useRuns()
const { editable, refused, focused, pending, later, flush, save } = useFieldSave(toRef(props, 'element'))

interface MarkField {
  readonly name: string
  readonly label: string
  readonly value: string | null
  /** A relation: the neuron it names, by its name (the value) and its icon. */
  readonly target?: string
  readonly icon?: string
}
interface Mark {
  readonly mark: string
  readonly id: string
  readonly name: string | null
  readonly icon?: string
  readonly open?: Json
  /** A mark of its name: the fields a mark of it may read. */
  readonly fields?: readonly MarkField[]
  /** A mark of a field: that field, its label, and its value. */
  readonly field?: string
  readonly label?: string
  readonly value?: string | null
}
type Part = { readonly text: string } | Mark

const parts = computed<Part[]>(() => {
  const value = props.element.attributes['@parts']
  return Array.isArray(value) ? (value as unknown as Part[]) : []
})
const placeholder = computed(() => (typeof props.element.attributes['@placeholder'] === 'string' ? props.element.attributes['@placeholder'] : ''))
const mention = computed(() => props.element.attributes['@mention'])
const choices = computed(() => props.element.children.find((child) => child.key === 'choices'))
/** The fields of the neuron it edits, which `.@` lists. */
const neuronFields = computed<MarkField[]>(() => {
  const value = props.element.attributes['@neuron_fields']
  return Array.isArray(value) ? (value as unknown as MarkField[]) : []
})
const canMention = computed(() => editable.value && runsStep(mention.value) && choices.value?.items !== undefined)

const editor = ref<HTMLDivElement>()
const host = ref<HTMLDivElement>()
/** Whether nothing is written, so its placeholder shows. */
const empty = ref(true)
const SVG = 'http://www.w3.org/2000/svg'
/** The mark each link draws. */
const marks = new WeakMap<Node, Mark>()

// ---- drawing: texts as text, marks as links, built as nodes, never parsed from markup (core-ui.md UI-3.1)

function iconOf(name: string | undefined): SVGSVGElement | undefined {
  const shapes = name === undefined ? undefined : EMOJIS[name]
  if (shapes === undefined) return undefined
  const svg = document.createElementNS(SVG, 'svg')
  svg.setAttribute('viewBox', '0 0 32 32')
  svg.setAttribute('aria-hidden', 'true')
  svg.classList.add('emoji')
  for (const shape of shapes) {
    const one = document.createElementNS(SVG, shape.tag)
    for (const [key, value] of Object.entries(shape.attrs)) one.setAttribute(key, value)
    svg.append(one)
  }
  return svg
}

/** A link: a neuron by its icon and name; a reference to a field by its value, highlighted; unknown when not here. */
function linkOf(part: Mark): HTMLElement {
  const link = document.createElement('a')
  const reference = part.field !== undefined
  link.className = part.name === null ? 'mention unknown' : reference ? 'mention reference' : 'mention'
  link.contentEditable = 'false'
  link.dataset.mark = part.mark
  link.href = '#'
  marks.set(link, part)
  if (part.name === null) {
    link.title = 'Not here'
    link.append(document.createTextNode('unknown'))
    return link
  }
  if (reference) {
    const source = `${part.name} · ${part.label ?? part.field}`
    link.title = source
    // a field with no value shows where it reads from, muted
    if (part.value === null || part.value === undefined) link.classList.add('no-value')
    link.append(document.createTextNode(part.value ?? source))
    return link
  }
  link.title = part.name
  const icon = iconOf(part.icon)
  if (icon !== undefined) link.append(icon)
  link.append(document.createTextNode(part.name === '' ? '…' : part.name))
  return link
}

/** The end of the text: a line break that only lets a last empty line show, never saved. */
function end(): HTMLBRElement {
  const br = document.createElement('br')
  br.dataset.end = ''
  return br
}

function paint(): void {
  const root = editor.value
  if (root === undefined) return
  root.replaceChildren(...parts.value.map((part) => ('text' in part ? document.createTextNode(part.text) : linkOf(part))), end())
  empty.value = parts.value.length === 0
}

// ---- reading what is written: texts escaped, links as their marks, line breaks as U+000A

function isEnd(node: Node): boolean {
  return node instanceof HTMLBRElement && node.dataset.end !== undefined
}

function written(root: Node): string {
  let out = ''
  root.childNodes.forEach((node, index) => {
    if (node.nodeType === Node.TEXT_NODE) out += escapeNeuronText(node.textContent ?? '')
    else if (node instanceof HTMLElement && node.dataset.mark !== undefined) out += node.dataset.mark
    else if (node instanceof HTMLBRElement) out += isEnd(node) ? '' : '\n'
    else if (node instanceof HTMLElement) out += (index > 0 && /^(DIV|P)$/.test(node.tagName) ? '\n' : '') + written(node)
  })
  return out
}

/** How many characters a person sees before a place: each code point of text, one for each link and line break. */
function seenBefore(root: Node, container: Node, offset: number): number {
  let count = 0
  let done = false
  const walk = (node: Node): void => {
    node.childNodes.forEach((child, index) => {
      if (done) return
      if (node === container && index === offset) {
        done = true
        return
      }
      if (child.nodeType === Node.TEXT_NODE) {
        const text = child.textContent ?? ''
        if (child === container) {
          count += [...text.slice(0, offset)].length
          done = true
          return
        }
        count += [...text].length
      } else if (child instanceof HTMLElement && child.dataset.mark !== undefined) count += 1
      else if (child instanceof HTMLBRElement) count += isEnd(child) ? 0 : 1
      else walk(child)
    })
    if (!done && node === container && offset >= node.childNodes.length) done = true
  }
  walk(root)
  return count
}

/** Puts the caret after that many characters a person sees. */
function placeCaret(root: HTMLElement, at: number): void {
  let left = at
  const range = document.createRange()
  for (const child of [...root.childNodes]) {
    if (child.nodeType === Node.TEXT_NODE) {
      const characters = [...(child.textContent ?? '')]
      if (left <= characters.length) {
        range.setStart(child, characters.slice(0, left).join('').length)
        left = -1
        break
      }
      left -= characters.length
      continue
    }
    if (isEnd(child)) break
    left -= 1
    if (left === 0) {
      range.setStartAfter(child)
      left = -1
      break
    }
  }
  if (left !== -1) range.setStartBefore(root.lastChild ?? root)
  range.collapse(true)
  const selection = window.getSelection()
  selection?.removeAllRanges()
  selection?.addRange(range)
}

// ---- what is stored comes in while a person is not writing, and once a mark they chose is saved

const countOf = (all: readonly Part[], mark: string): number => all.filter((part) => 'mark' in part && part.mark === mark).length
/** A mark being put: drawn, with the caret after it, once the parts that hold it come in. */
let awaited: { mark: string; count: number; caret: number; done: () => void } | undefined
watch(parts, (next) => {
  if (awaited !== undefined) {
    if (countOf(next, awaited.mark) < awaited.count) return
    const { caret, done } = awaited
    awaited = undefined
    paint()
    if (editor.value !== undefined) placeCaret(editor.value, caret)
    done()
    return
  }
  // nothing written here waits to be saved: what is stored shows, another's save too, the caret where it was
  if (!focused.value || (!pending.value && !open.value && !busy)) repaint()
  // while a person writes, the text stays as it is: only links whose neuron or value changed are drawn again, such as
  // a reference to a field of this widget that was edited a moment ago
  else refreshLinks(next)
})
// once what was written is saved, the latest stored text, which may hold another's save that came meanwhile
watch(pending, (waits) => {
  if (!waits && awaited === undefined && !busy && !open.value) repaint()
})

/** The stored text, as the parts give it, to compare with what is drawn. */
function storedText(): string {
  return parts.value.map((part) => ('text' in part ? escapeNeuronText(part.text) : part.mark)).join('')
}

/** Draws what is stored again, keeping the caret at the same place a person sees, when it was in the text. */
function repaint(): void {
  const root = editor.value
  // what is drawn is what is stored already, as a person's own save that comes back: nothing to draw
  if (root !== undefined && focused.value && written(root) === storedText()) return
  const selection = window.getSelection()
  const inside = root !== undefined && focused.value && selection !== null && selection.rangeCount > 0 && root.contains(selection.anchorNode)
  const at = inside && selection.anchorNode !== null ? seenBefore(root, selection.anchorNode, selection.anchorOffset) : undefined
  // a caret at the end stays at the end of the new text; any other where it was, as far as the text goes
  const atEnd = at !== undefined && root !== undefined && at >= seen(root)
  paint()
  if (root !== undefined && at !== undefined) placeCaret(root, atEnd ? seen(root) : Math.min(at, seen(root)))
}

/** How many characters a person sees in the whole text. */
function seen(root: HTMLElement): number {
  return seenBefore(root, root, root.childNodes.length)
}

/** Draws again each link whose part changed, in place, keeping the text and the caret. */
function refreshLinks(next: readonly Part[]): void {
  const root = editor.value
  if (root === undefined) return
  const waiting = new Map<string, Mark[]>()
  for (const part of next) if ('mark' in part) waiting.set(part.mark, [...(waiting.get(part.mark) ?? []), part])
  for (const link of [...root.querySelectorAll<HTMLElement>('a.mention')]) {
    const part = link.dataset.mark === undefined ? undefined : waiting.get(link.dataset.mark)?.shift()
    if (part === undefined || JSON.stringify(part) === JSON.stringify(marks.get(link))) continue
    const selection = window.getSelection()
    const caret = selection !== null && selection.rangeCount > 0 ? selection.getRangeAt(0).cloneRange() : undefined
    link.replaceWith(linkOf(part))
    if (caret !== undefined && selection !== null) {
      selection.removeAllRanges()
      selection.addRange(caret)
    }
  }
}
onMounted(paint)

// ---- writing

function changed(): void {
  const root = editor.value
  if (root === undefined) return
  if (root.lastChild === null || !isEnd(root.lastChild)) root.append(end())
  const value = written(root)
  empty.value = value === ''
  later(value)
  look()
}

/** Puts text where the caret is, in place of what is selected. */
function insertText(text: string): void {
  const selection = window.getSelection()
  if (selection === null || selection.rangeCount === 0) return
  const range = selection.getRangeAt(0)
  range.deleteContents()
  const node = document.createTextNode(text)
  range.insertNode(node)
  // the caret inside the text, at its end, so what looks before it finds a dot just written there; joining it to the
  // text beside it moves the caret with it
  range.setStart(node, node.length)
  range.collapse(true)
  selection.removeAllRanges()
  selection.addRange(range)
  editor.value?.normalize()
  changed()
}

function paste(event: ClipboardEvent): void {
  event.preventDefault()
  if (busy) return
  insertText(event.clipboardData?.getData('text/plain') ?? '')
}

function leave(): void {
  focused.value = false
  close()
  void flush()
}

// ---- the list of neurons a mark may name, or of the fields of the neuron a link names

const open = ref(false)
/** What the list holds: neurons to name, or the fields of a link's neuron. */
const kind = ref<'neurons' | 'fields'>('neurons')
/** Whose fields: the neuron a link names, which a choice replaces, or, with no link, the neuron it edits. */
const fieldsOf = ref<{ link?: HTMLElement; id: string; fields: readonly MarkField[] }>()
/** What follows the dot after a link. */
const fieldQuery = ref('')
const page = ref<UiPage>()
const active = ref(0)
const place = ref<{ left: number; top: number }>({ left: 0, top: 0 })
/** The dot and what follows it, where the caret is. */
let typed: { node: Text; start: number; end: number; query: string } | undefined
/** A dot whose list a person closed: it stays closed while they write after it. */
let dismissed: { node: Text; start: number } | undefined
let timer: ReturnType<typeof setTimeout> | undefined
let asked = 0
// a dot alone opens it; `.@` is the fields of the neuron it edits instead
const AFTER_DOT = /(^|\s)\.((?!@)[^\s.]*)$/u
// `.@` is never a link's fields: it lists the fields of the neuron it edits, wherever it starts a word
const AFTER_LINK = /^\.(?!@)([^\s.]*)$/u
const AFTER_OWN = /(^|\s)\.@([^\s.]*)$/u

/** Whether the caret is after a dot that starts a word, and what is written after the dot. */
function look(): void {
  typed = undefined
  const selection = window.getSelection()
  const node = selection?.anchorNode
  if (!canMention.value || selection === null || selection === undefined || !selection.isCollapsed || node?.nodeType !== Node.TEXT_NODE) return close()
  const text = (node.textContent ?? '').slice(0, selection.anchorOffset)
  // a dot right after a link of a neuron's name: its fields
  const before = node.previousSibling
  const linked = before instanceof HTMLElement ? marks.get(before) : undefined
  const afterLink = AFTER_LINK.exec(text)
  if (afterLink !== null && linked !== undefined) {
    if (linked.fields === undefined || linked.fields.length === 0 || before === null) return close()
    if (dismissed !== undefined && dismissed.node === node && dismissed.start === 0) return
    dismissed = undefined
    typed = { node: node as Text, start: 0, end: selection.anchorOffset, query: afterLink[1] ?? '' }
    fieldsOf.value = { link: before as HTMLElement, id: linked.id, fields: linked.fields }
    return showFields(node, 0, selection.anchorOffset)
  }
  // a dot and @ that start a word: the fields of the neuron it edits
  const own = AFTER_OWN.exec(text)
  const self = props.element.edits?.neuron
  if (own !== null) {
    if (self === undefined || neuronFields.value.length === 0) return close()
    const start = own.index + (own[1]?.length ?? 0)
    if (dismissed !== undefined && dismissed.node === node && dismissed.start === start) return
    dismissed = undefined
    typed = { node: node as Text, start, end: selection.anchorOffset, query: own[2] ?? '' }
    fieldsOf.value = { id: self, fields: neuronFields.value }
    return showFields(node, start, selection.anchorOffset)
  }
  const match = AFTER_DOT.exec(text)
  if (match === null) return close()
  const start = match.index + (match[1]?.length ?? 0)
  if (dismissed !== undefined && dismissed.node === node && dismissed.start === start) return
  dismissed = undefined
  typed = { node: node as Text, start, end: selection.anchorOffset, query: match[2] ?? '' }
  kind.value = 'neurons'
  placeBelow(node, start, selection.anchorOffset)
  ask(typed.query)
}

/** Shows the fields that hold what follows the dot, below it. */
function showFields(node: Node, start: number, end: number): void {
  clearTimeout(timer)
  asked += 1
  kind.value = 'fields'
  fieldQuery.value = typed?.query ?? ''
  placeBelow(node, start, end)
  active.value = 0
  open.value = fieldOptions.value.length > 0
}

/** The list stands below the dot and what follows it. */
function placeBelow(node: Node, start: number, end: number): void {
  const range = document.createRange()
  range.setStart(node, start)
  range.setEnd(node, end)
  const box = range.getBoundingClientRect()
  const frame = host.value?.getBoundingClientRect()
  place.value = { left: box.left - (frame?.left ?? 0), top: box.bottom - (frame?.top ?? 0) + 2 }
}

/** Asks for the neurons a moment after a person stops writing, so a word is one ask; for a dot alone, at once. */
function ask(query: string): void {
  clearTimeout(timer)
  timer = setTimeout(() => {
    const items = choices.value?.items
    if (items === undefined) return
    const mine = ++asked
    void core.ui.items(items.address, { limit: 8, search: query }).then((next) => {
      if (mine !== asked || typed === undefined) return
      page.value = next
      active.value = 0
      open.value = next.items.length > 0
    })
  }, query === '' ? 0 : 200)
}

function close(): void {
  clearTimeout(timer)
  asked += 1
  open.value = false
}

interface Option {
  readonly key: string
  readonly name: string
  readonly icon?: string
  /** A field's value, beside its label. */
  readonly hint?: string
  /** A relation: the neuron chosen in place of the link. */
  readonly target?: string
}

/** The fields whose label or name holds what follows the dot, as a person writes it. */
const fieldOptions = computed<Option[]>(() => {
  const query = fieldQuery.value.toLocaleLowerCase()
  return (fieldsOf.value?.fields ?? [])
    .filter((field) => field.label.toLocaleLowerCase().includes(query) || field.name.toLocaleLowerCase().includes(query))
    .map((field) => ({
      key: field.name,
      name: field.label,
      ...(field.value === null ? {} : { hint: field.target === undefined ? field.value : `→ ${field.value}` }),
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
    return [{ key: thing.id, name: typeof name === 'string' && name !== '' ? name : thing.id, ...(typeof icon?.attributes['@icon'] === 'string' ? { icon: icon.attributes['@icon'] as string } : {}) }]
  })
})

/** While a mark is being put, nothing else is written: what is written then would be saved over it. */
let busy = false
/** What a person types meanwhile, written once the mark is drawn. */
let typedMeanwhile = ''
function held(event: InputEvent): void {
  if (!busy) return
  event.preventDefault()
  if (event.inputType === 'insertText' && event.data !== null) typedMeanwhile += event.data
}

/** Takes the dot and what follows it away, saves the text, and runs `@mention` for the one chosen, where the dot was. */
async function choose(index: number): Promise<void> {
  const root = editor.value
  const option = options.value[index]
  const at = typed
  close()
  if (root === undefined || option === undefined || at === undefined || runs === undefined || busy) return
  const fields = kind.value === 'fields' ? fieldsOf.value : undefined
  busy = true
  typedMeanwhile = ''
  try {
    if (fields === undefined) await mentionAt(root, at, option.key, null)
    // a relation: the neuron it names, in place of the link; any other field: a reference to it
    else if (option.target !== undefined) await mentionAt(root, at, option.target, null, fields.link)
    else await mentionAt(root, at, fields.id, option.key, fields.link)
  } finally {
    busy = false
  }
  if (typedMeanwhile !== '') insertText(typedMeanwhile)
  typedMeanwhile = ''
}

/**
 * Takes the dot and what follows it away, and the link it follows when a field is chosen; saves the text; and runs
 * `@mention` for the neuron, and the field it reads, where they were.
 */
async function mentionAt(root: HTMLElement, at: { node: Text; start: number; end: number }, id: string, reads: string | null, replaced?: HTMLElement): Promise<void> {
  const range = document.createRange()
  range.setStart(at.node, at.start)
  range.setEnd(at.node, at.end)
  range.deleteContents()
  let where = seenBefore(root, at.node, at.start)
  if (replaced !== undefined) {
    range.setStartBefore(replaced)
    range.collapse(true)
    where = seenBefore(root, range.startContainer, range.startOffset)
    replaced.remove()
  }
  await save(written(root))
  // what is written next waits for the text that holds the mark, or a moment when it does not come
  const mark = markOf(id, reads)
  const drawn = new Promise<void>((done) => {
    awaited = { mark, count: countOf(parts.value, mark) + 1, caret: where + 1, done }
    setTimeout(done, 3000)
  })
  await runs?.run(mention.value ?? null, { '@target': id, '@at': where, ...(reads === null ? {} : { '@reads': reads }) })
  if (runs?.last.value?.ok === true) await drawn
  awaited = undefined
  root.focus()
}

/** A caret moved by a key looks again for a dot before it; the keys of the list do not. */
function moved(event: KeyboardEvent): void {
  if (!['ArrowDown', 'ArrowUp', 'Enter', 'Tab', 'Escape'].includes(event.key)) look()
}

function keydown(event: KeyboardEvent): void {
  if (busy) {
    if (event.key.length !== 1) event.preventDefault()
    return
  }
  if (open.value) {
    const count = options.value.length
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      active.value = (active.value + (event.key === 'ArrowDown' ? 1 : count - 1)) % count
      return
    }
    if (event.key === 'Enter' || event.key === 'Tab') {
      event.preventDefault()
      void choose(active.value)
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      if (typed !== undefined) dismissed = { node: typed.node, start: typed.start }
      close()
      return
    }
  }
  // a line break is a character of the text, never a block
  if (event.key === 'Enter') {
    event.preventDefault()
    insertText('\n')
  }
}

/** A click on a link opens the neuron it names, in a new tab of the pane in focus. */
function click(event: MouseEvent): void {
  const link = event.target instanceof Node ? (event.target instanceof HTMLElement ? event.target : event.target.parentElement)?.closest('.mention') : null
  if (link === null || link === undefined) return
  event.preventDefault()
  const opened = marks.get(link)?.open
  if (opened !== undefined && marks.get(link)?.name !== null) void runs?.run(opened)
}

const listId = `mentions-${Math.random().toString(36).slice(2)}`
const list = ref<HTMLUListElement>()
onBeforeUnmount(() => clearTimeout(timer))
// the list stays within the text's width: it moves left rather than past its right edge
watch([open, options], async ([now]) => {
  if (!now) return
  await nextTick()
  const width = host.value?.clientWidth ?? 0
  const shown = list.value?.offsetWidth ?? 0
  if (place.value.left + shown > width) place.value = { ...place.value, left: Math.max(0, width - shown) }
  document.getElementById(`${listId}-${active.value}`)?.scrollIntoView({ block: 'nearest' })
})
</script>

<template>
  <div ref="host" class="neuron-text">
    <div
      ref="editor"
      class="area"
      :class="{ empty }"
      role="textbox"
      aria-multiline="true"
      :contenteditable="editable ? 'true' : 'false'"
      :data-placeholder="placeholder"
      :aria-label="element.label ?? placeholder"
      :aria-invalid="refused !== undefined"
      :aria-autocomplete="canMention ? 'list' : undefined"
      :aria-controls="open ? listId : undefined"
      :aria-activedescendant="open ? `${listId}-${active}` : undefined"
      @focus="focused = true"
      @input="changed"
      @keyup="moved"
      @keydown="keydown"
      @beforeinput="held"
      @paste="paste"
      @blur="leave"
      @click="click"
    />
    <span v-if="refused" class="refused">{{ refused }}</span>
    <ul v-if="open" :id="listId" ref="list" class="mentions" role="listbox" :style="{ left: `${place.left}px`, top: `${place.top}px` }">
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
  </div>
</template>

<style scoped>
/* with no box around it: as tall as what is written, a few lines at least, or as its cell when that is set */
.neuron-text {
  position: relative;
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
}
.area {
  position: relative;
  flex: 1;
  min-height: 4.5em;
  width: 100%;
  outline: none;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  line-height: 1.5;
  overflow-y: auto;
  cursor: text;
}
.area[contenteditable='false'] {
  cursor: default;
}
/* its placeholder while nothing is written: only the end of the text is there */
.area.empty::before {
  position: absolute;
  content: attr(data-placeholder);
  color: var(--muted);
  pointer-events: none;
}
.area :deep(.mention) {
  color: var(--accent);
  text-decoration: underline;
  text-underline-offset: 0.15em;
  cursor: pointer;
}
.area :deep(.mention.reference) {
  padding: 0 0.3em;
  border-radius: 0.3em;
  background: color-mix(in srgb, var(--accent) 14%, transparent);
  color: var(--text);
  text-decoration: none;
}
.area :deep(.mention.reference.no-value) {
  color: var(--muted);
  font-style: italic;
}
.area :deep(.mention.unknown) {
  color: var(--muted);
  text-decoration: none;
  font-style: italic;
  cursor: default;
}
.area :deep(.emoji) {
  width: 1.1em;
  height: 1.1em;
  margin-right: 0.2em;
  vertical-align: -0.2em;
}
.mentions .emoji {
  width: 1.1em;
  height: 1.1em;
  flex-shrink: 0;
}
.refused {
  color: var(--danger);
  font-size: 0.6875rem;
}
/* the list of neurons a mark may name, below the dot: over what is around it, as a native list of suggestions shows */
.mentions {
  position: absolute;
  z-index: 1000;
  margin: 0;
  padding: 0.25rem;
  list-style: none;
  min-width: min(12rem, 100%);
  max-width: min(20rem, 100%);
  max-height: 16rem;
  overflow-y: auto;
  background: var(--surface);
  color: var(--text);
  border: 1px solid var(--border);
  border-radius: 0.375rem;
  box-shadow: 0 0.25rem 1rem rgb(0 0 0 / 0.15);
  font-size: 0.875rem;
}
.mentions li {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  padding: 0.25rem 0.5rem;
  border-radius: 0.25rem;
  cursor: pointer;
}
.mentions .hint {
  margin-left: auto;
  padding-left: 0.75rem;
  color: var(--muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 10rem;
}
.mentions li.active {
  background: var(--hover, rgb(127 127 127 / 0.15));
}
</style>
