<script setup lang="ts">
import { NeuronRefusedError, type Element } from '@minderal/core'
import { computed, nextTick, ref, watch } from 'vue'
import { useRenderer } from './context'
import { runsStep, useRuns } from './runs'

/**
 * A title a person clicks to edit (dataset.md DS-23.57): the text of a field, or its stand-in while the field is
 * empty. Enter or leaving the box saves the field at once; Escape leaves it as it was. Emptied, the field is null.
 * Enter then runs its `@enter`, once the field is saved. One open as a name being given that gives way to a plain
 * title of the same neuron, as a new widget's does once it has a kind, puts the first field of the widget in focus.
 */
const props = defineProps<{ element: Element }>()
const { core } = useRenderer()
const runs = useRuns()
const text = computed(() => (typeof props.element.attributes['@text'] === 'string' ? props.element.attributes['@text'] : ''))
/** DS-23.57: a name that must be given and was not: marked while it is empty. */
const missing = computed(() => props.element.attributes['@invalid'] === true && (editing.value ? typed.value.trim() === '' : text.value === ''))
const placeholder = computed(() => (typeof props.element.attributes['@placeholder'] === 'string' ? props.element.attributes['@placeholder'] : ''))
const editable = computed(() => props.element.edits !== undefined)
const WEIGHTS: Record<string, number> = { normal: 400, medium: 500, bold: 700 }
const style = computed(() => {
  const size = props.element.attributes['@font_size']
  const weight = props.element.attributes['@font_weight']
  return {
    fontSize: typeof size === 'number' && Number.isFinite(size) ? `${size}rem` : undefined,
    fontWeight: typeof weight === 'string' ? WEIGHTS[weight] : undefined,
  }
})
const editing = ref(false)
const typed = ref('')
const refused = ref<string>()
const box = ref<HTMLInputElement>()

async function start(): Promise<void> {
  if (!editable.value) return
  typed.value = text.value
  refused.value = undefined
  editing.value = true
  await nextTick()
  box.value?.focus()
  box.value?.select()
}

let saving = false
/**
 * A local field (dataset.md §29) is set as it is written, with `@set_local`, within its workspace (DS-29.14): what reads it
 * next, such as a button of the modal it titles, sees it.
 */
async function setLocal(): Promise<void> {
  const edits = props.element.edits
  if (edits?.local !== true) return
  const next = typed.value.trim()
  await core.dataset.runStep(edits.neuron, { '@extends': '@set_local()', '@neuron': edits.neuron, '@values': { [edits.field]: next === '' ? null : next } }, new Map(), edits.workspace === undefined ? {} : { workspace: edits.workspace })
}

/** Saves what is written; whether it was saved. */
async function commit(): Promise<boolean> {
  const edits = props.element.edits
  if (!editing.value || saving || edits === undefined) return false
  if (edits.local === true) {
    await setLocal()
    editing.value = false
    return true
  }
  const next = typed.value.trim()
  if (next === text.value) {
    editing.value = false
    return true
  }
  saving = true
  try {
    const one = await core.dataset.edit(edits.neuron)
    if (one === undefined) throw new Error('nothing_there')
    const set = await one.set(edits.field, next === '' ? null : next)
    if (!set.ok) {
      refused.value = set.refusals.map((refusal) => `${refusal.code} (${refusal.rule})`).join(', ')
      one.discard()
      return false
    }
    await one.save()
    editing.value = false
    return true
  } catch (error) {
    refused.value = error instanceof NeuronRefusedError ? error.refusals.map((refusal) => `${refusal.code} (${refusal.rule})`).join(', ') : String(error)
    return false
  } finally {
    saving = false
  }
}

const root = ref<HTMLElement>()
const FIELD = '[contenteditable="true"], textarea, input:not([type="checkbox"]):not([disabled])'
/** The first field of the widget whose title this is, in focus, once its content shows it; for a note, its text. */
async function focusFirstField(): Promise<void> {
  const started = performance.now()
  while (performance.now() - started < 3000) {
    const top = root.value?.closest('[data-cell="top"]')
    const field = top?.parentElement?.querySelector(':scope > [data-cell="content"]')?.querySelector<HTMLElement>(FIELD)
    if (field !== null && field !== undefined) {
      field.focus()
      return
    }
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
}

/** Enter saves, then runs `@enter` (DS-23.57). */
async function enter(): Promise<void> {
  if (!(await commit())) return
  const event = props.element.attributes['@enter'] ?? null
  if (runsStep(event)) await runs?.run(event)
}

// one that is open is written in as soon as it shows, as a name being given (dataset.md DS-23.57): also when it takes
// the place of another title, as the page of a new widget takes that of the list it was added from
watch(
  () => [props.element.attributes['@open'] === true, props.element.edits?.neuron, props.element.edits?.field] as const,
  ([open], before) => {
    if (open && (before === undefined || !before[0] || before[1] !== props.element.edits?.neuron || before[2] !== props.element.edits?.field)) void start()
    // a widget just given a kind (dataset.md DS-28.9): what a person writes next goes in its first field
    else if (!open && before !== undefined && before[0] && before[1] === props.element.edits?.neuron) void focusFirstField()
  },
  { immediate: true },
)

/** A click on an editable title edits it, and does not reach the row it is in; on one that is not, it does. */
function clicked(event: MouseEvent): void {
  if (!editable.value) return
  event.stopPropagation()
  void start()
}

function cancel(): void {
  editing.value = false
  refused.value = undefined
}
</script>

<template>
  <span ref="root" class="title-input">
    <input
      v-if="editing"
      ref="box"
      v-model="typed"
      class="box"
      :class="{ invalid: missing }"
      type="text"
      :style="style"
      :placeholder="placeholder"
      :aria-label="element.label ?? placeholder"
      :aria-invalid="refused !== undefined"
      @keydown.enter.prevent.stop="enter()"
      @keydown.esc.prevent.stop="cancel()"
      @input="setLocal()"
      @blur="commit()"
      @click.stop
    />
    <span
      v-else
      class="shown"
      :class="{ empty: text === '', blank: text === '' && placeholder === '', editable, invalid: missing }"
      :style="style"
      :role="editable ? 'button' : undefined"
      :tabindex="editable ? 0 : undefined"
      :title="editable ? 'Click to edit' : undefined"
      @click="clicked"
      @keydown.enter.prevent.stop="start()"
      >{{ text === '' ? placeholder : text }}</span
    >
    <span v-if="refused" class="refused">{{ refused }}</span>
  </span>
</template>

<style scoped>

/* it takes only the width of its text, as text does, so the rest of a row stays the row's */
.title-input {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  min-width: 0;
  max-width: 100%;
}
.shown {
  display: block;
  max-width: 100%;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  outline: none;
}
.shown.editable {
  cursor: text;
}
/* empty on purpose, with no stand-in: still room to click to name it */
.shown.blank.editable {
  min-width: 2em;
  min-height: 1.2em;
}
/* the stand-in text: not the value */
.shown.empty {
  color: var(--muted);
}
/* the box looks as the text did: no border, outline or highlight, as wide as what is typed */
.box {
  font: inherit;
  color: inherit;
  background: transparent;
  border: none;
  outline: none;
  box-shadow: none;
  padding: 0;
  margin: 0;
  min-width: 1ch;
  max-width: 100%;
  field-sizing: content;
}
.box::placeholder {
  color: var(--muted);
}
.refused {
  color: var(--danger);
  font-size: 0.6875rem;
}
/* a name that must be given and was not: a red border while it is empty (DS-23.57), over the box's own */
.title-input .box.invalid,
.title-input .shown.invalid {
  outline: 2px solid var(--danger, #c0392b);
  outline-offset: 2px;
  border-radius: 0.25rem;
}
</style>
