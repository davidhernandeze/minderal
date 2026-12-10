<script setup lang="ts">
import type { Element } from '@minderal/core'
import { computed, ref, toRef, watch } from 'vue'
import Emoji from './Emoji.vue'
import { useFieldSave } from './useFieldSave'

/**
 * The context for editing (dataset.md DS-23.26, DS-23.61): a box to write text or a number in, a box to check, or one of
 * a few options, as a list or, with `@buttons`, a row of buttons, the chosen one marked, each read as its label with its
 * icon, and one that chooses none, its placeholder, last. A box shows where it is, its border and background, and its
 * `@placeholder` while it is empty, a checkbox beside it; with `@invalid`, a red border while it is empty. It edits the
 * field it edits (DS-23.19), saved as a person goes: a check or a choice at once, what is written a moment after they
 * stop and when they leave it.
 */
const props = defineProps<{ element: Element; as?: string }>()
const value = computed(() => props.element.attributes['@value'])
const text = computed(() => (value.value === null || value.value === undefined ? '' : typeof value.value === 'string' ? value.value : JSON.stringify(value.value)))
const placeholder = computed(() => (typeof props.element.attributes['@placeholder'] === 'string' ? props.element.attributes['@placeholder'] : undefined))
const options = computed(() => (Array.isArray(props.element.attributes['@options']) ? (props.element.attributes['@options'] as unknown[]).filter((one): one is string => typeof one === 'string') : []))
const listed = (name: string): unknown[] => (Array.isArray(props.element.attributes[name]) ? (props.element.attributes[name] as unknown[]) : [])
const labelOf = (index: number, option: string): string => (typeof listed('@labels')[index] === 'string' ? (listed('@labels')[index] as string) : option)
const iconOf = (index: number): string | undefined => (typeof listed('@icons')[index] === 'string' ? (listed('@icons')[index] as string) : undefined)
const buttons = computed(() => props.element.attributes['@buttons'] === true)
const missing = computed(() => props.element.attributes['@invalid'] === true && (value.value === null || value.value === undefined || value.value === ''))
const { editable, refused, focused, pending, save, later, flush } = useFieldSave(toRef(props, 'element'))
const typed = ref(text.value)
// what is stored comes in whenever nothing written here waits to be saved, in focus too, so another's save shows;
// once a save is done, the latest stored value
watch([text, pending], ([next, waits]) => {
  if (!waits && typed.value !== next) typed.value = next
})

/** A number as it is written: empty is null, anything else what it reads as. */
function numberOf(written: string): unknown {
  if (written.trim() === '') return null
  const number = Number(written)
  return Number.isFinite(number) ? number : written
}
function write(): void {
  later(props.as === 'core:ui-number-input' ? numberOf(typed.value) : typed.value)
}
function leave(): void {
  focused.value = false
  void flush()
}
</script>

<template>
  <span class="input">
    <label v-if="as === 'core:ui-checkbox'" class="check">
      <input type="checkbox" :checked="value === true" :disabled="!editable" :aria-label="element.label ?? placeholder" @change="save(($event.target as HTMLInputElement).checked)" />
      <span v-if="placeholder" class="beside">{{ placeholder }}</span>
    </label>
    <span v-else-if="as === 'core:ui-choice' && buttons" class="choices" role="radiogroup" :aria-label="element.label ?? placeholder">
      <button
        v-for="(option, index) in options"
        :key="option"
        type="button"
        role="radio"
        class="choice"
        :class="{ chosen: value === option }"
        :aria-checked="value === option"
        :disabled="!editable"
        @click="save(option)"
      >
        <Emoji v-if="iconOf(index)" :name="iconOf(index)" />{{ labelOf(index, option) }}
      </button>
      <button v-if="placeholder" type="button" role="radio" class="choice" :class="{ chosen: value === null || value === undefined }" :aria-checked="value === null || value === undefined" :disabled="!editable" @click="save(null)">
        {{ placeholder }}
      </button>
    </span>
    <select
      v-else-if="as === 'core:ui-choice'"
      class="box"
      :class="{ empty: value === null || value === undefined }"
      :value="value ?? ''"
      :disabled="!editable"
      :aria-label="element.label ?? placeholder"
      @change="save(($event.target as HTMLSelectElement).value)"
    >
      <option value="">{{ placeholder ?? '' }}</option>
      <option v-for="option in options" :key="option" :value="option">{{ option }}</option>
    </select>
    <input
      v-else
      v-model="typed"
      class="box"
      :class="{ invalid: missing }"
      :type="as === 'core:ui-number-input' ? 'number' : as === 'core:ui-date-input' ? 'date' : 'text'"
      :placeholder="placeholder"
      :readonly="!editable"
      :aria-label="element.label ?? placeholder"
      :aria-invalid="refused !== undefined"
      @focus="focused = true"
      @input="write"
      @blur="leave"
    />
    <span v-if="refused" class="refused">{{ refused }}</span>
  </span>
</template>

<style scoped>
.input {
  display: inline-flex;
  flex-direction: column;
  gap: 0.125rem;
  min-width: 0;
  width: 100%;
}
/* a box that shows where it is: a border and a background, a stronger border in focus */
.box {
  box-sizing: border-box;
  min-width: 0;
  width: 100%;
  margin: 0;
  padding: 0.375rem 0.5rem;
  border: 1px solid var(--border);
  border-radius: 0.375rem;
  outline: none;
  box-shadow: none;
  background: var(--surface);
  color: inherit;
  font: inherit;
}
.box:focus {
  border-color: var(--accent);
}
.box.invalid {
  border-color: var(--danger, #c0392b);
  box-shadow: 0 0 0 1px var(--danger, #c0392b);
}
/* options as buttons, on as many lines as they take, the chosen one marked */
.choices {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}
.choice {
  display: inline-flex;
  align-items: center;
  gap: 0.35em;
  padding: 0.3rem 0.75rem;
  font: inherit;
  font-size: 0.875rem;
  color: inherit;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 999px;
  cursor: pointer;
}
.choice:hover:not(:disabled) {
  border-color: var(--accent);
}
.choice.chosen {
  color: var(--on-accent, #fff);
  background: var(--accent);
  border-color: var(--accent);
}
.box::placeholder {
  color: var(--muted);
}
select.box {
  appearance: none;
  cursor: pointer;
}
select.box.empty {
  color: var(--muted);
}
.check {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
}
.beside {
  color: var(--muted);
}
.refused {
  color: var(--danger);
  font-size: 0.6875rem;
}
</style>
