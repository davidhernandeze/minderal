<script setup lang="ts">
import { NeuronRefusedError, type Element } from '@minderal/core'
import { computed, nextTick, onMounted, ref } from 'vue'
import { useRenderer } from './context'

/**
 * A title a person clicks to edit (dataset.md DS-23.57): the text of a field, or its stand-in while the field is
 * empty. Enter or leaving the box saves the field at once; Escape leaves it as it was. Emptied, the field is null.
 */
const props = defineProps<{ element: Element }>()
const { core } = useRenderer()
const text = computed(() => (typeof props.element.attributes['@text'] === 'string' ? props.element.attributes['@text'] : ''))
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

async function commit(): Promise<void> {
  const edits = props.element.edits
  if (!editing.value || saving || edits === undefined) return
  if (edits.local === true) {
    await setLocal()
    editing.value = false
    return
  }
  const next = typed.value.trim()
  if (next === text.value) {
    editing.value = false
    return
  }
  saving = true
  try {
    const one = await core.dataset.edit(edits.neuron)
    if (one === undefined) throw new Error('nothing_there')
    const set = await one.set(edits.field, next === '' ? null : next)
    if (!set.ok) {
      refused.value = set.refusals.map((refusal) => `${refusal.code} (${refusal.rule})`).join(', ')
      one.discard()
      return
    }
    await one.save()
    editing.value = false
  } catch (error) {
    refused.value = error instanceof NeuronRefusedError ? error.refusals.map((refusal) => `${refusal.code} (${refusal.rule})`).join(', ') : String(error)
  } finally {
    saving = false
  }
}

// one that is open is written in as soon as it shows, as a name being given (dataset.md DS-23.57)
onMounted(() => {
  if (props.element.attributes['@open'] === true) void start()
})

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
  <span class="title-input">
    <input
      v-if="editing"
      ref="box"
      v-model="typed"
      class="box"
      type="text"
      :style="style"
      :placeholder="placeholder"
      :aria-label="element.label ?? placeholder"
      :aria-invalid="refused !== undefined"
      @keydown.enter.prevent.stop="commit()"
      @keydown.esc.prevent.stop="cancel()"
      @input="setLocal()"
      @blur="commit()"
      @click.stop
    />
    <span
      v-else
      class="shown"
      :class="{ empty: text === '', blank: text === '' && placeholder === '', editable }"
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
</style>
