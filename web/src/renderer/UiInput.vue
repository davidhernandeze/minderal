<script setup lang="ts">
import type { Element } from '@minderal/core'
import { computed, ref, toRef, watch } from 'vue'
import Emoji from './Emoji.vue'
import { safeHref } from './safe'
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
/** A place reads as its two numbers (dataset.md DS-21.28). */
const place = (stored: unknown): string | undefined => {
  if (stored === null || typeof stored !== 'object' || Array.isArray(stored)) return undefined
  const { lat, lng } = stored as Record<string, unknown>
  return typeof lat === 'number' && typeof lng === 'number' ? `${lat}, ${lng}` : undefined
}
const text = computed(() =>
  value.value === null || value.value === undefined ? '' : typeof value.value === 'string' ? value.value : (place(value.value) ?? JSON.stringify(value.value)),
)
/** Where a place opens, in a map, only on a scheme allowed (core-ui.md UI-3.2). */
const href = computed(() => (props.as === 'core:ui-location' && typeof props.element.attributes['@href'] === 'string' ? safeHref(props.element.attributes['@href']) : undefined))
const placeholder = computed(() => (typeof props.element.attributes['@placeholder'] === 'string' ? props.element.attributes['@placeholder'] : undefined))
/** Its value alone, no box around it, still edited in place (dataset.md DS-23.61). */
const bare = computed(() => props.element.attributes['@bare'] === true)
const options = computed(() => (Array.isArray(props.element.attributes['@options']) ? (props.element.attributes['@options'] as unknown[]).filter((one): one is string => typeof one === 'string') : []))
const listed = (name: string): unknown[] => (Array.isArray(props.element.attributes[name]) ? (props.element.attributes[name] as unknown[]) : [])
const labelOf = (index: number, option: string): string => (typeof listed('@labels')[index] === 'string' ? (listed('@labels')[index] as string) : option)
const iconOf = (index: number): string | undefined => (typeof listed('@icons')[index] === 'string' ? (listed('@icons')[index] as string) : undefined)
const buttons = computed(() => props.element.attributes['@buttons'] === true)
const missing = computed(() => props.element.attributes['@invalid'] === true && (value.value === null || value.value === undefined || value.value === ''))
const { editable, refused, focused, pending, save, later, flush } = useFieldSave(toRef(props, 'element'))
const typed = ref(text.value)
// what is stored comes in as it changes, whenever nothing written here waits to be saved, in focus too, so another's
// save shows; never when a save ends, when what is stored is still what was before it, which would flash; a refused
// save leaves the field as it was, its stored value back
watch(text, (next) => {
  if (!pending.value && typed.value !== next) typed.value = next
})
watch(pending, (waits) => {
  if (!waits && refused.value !== undefined) typed.value = text.value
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
/** Where this device can say where it is, a place may be set to there (core-ui.md UI-9.3). */
const locates = computed(() => props.as === 'core:ui-location' && editable.value && typeof navigator !== 'undefined' && 'geolocation' in navigator)
const locating = ref(false)
const unlocated = ref<string>()
/** The device's position, as the browser gives it once the person allows it, saved as a place written. */
function here(): void {
  locating.value = true
  unlocated.value = undefined
  navigator.geolocation.getCurrentPosition(
    (position) => {
      locating.value = false
      typed.value = `${position.coords.latitude}, ${position.coords.longitude}`
      void save(typed.value)
    },
    (error) => {
      locating.value = false
      unlocated.value = error.code === error.PERMISSION_DENIED ? 'Location not allowed: let this site know where you are, in the browser' : 'Where you are could not be found'
    },
    { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 },
  )
}
/**
 * A day of every year (dataset.md DS-21.29): a month and a day of it, chosen apart, saved as `MM-DD` once both are; the
 * days those of the month chosen, February's 29 too. Either chosen as none empties it.
 */
const MONTHS = Array.from({ length: 12 }, (_, index) => new Intl.DateTimeFormat('en', { month: 'long', timeZone: 'UTC' }).format(Date.UTC(2000, index, 1)))
const two = (number: number): string => String(number).padStart(2, '0')
const stored = computed(() => (typeof value.value === 'string' && /^[0-9]{2}-[0-9]{2}$/.test(value.value) ? value.value.split('-') : ['', '']))
const month = ref(stored.value[0]!)
const day = ref(stored.value[1]!)
watch(stored, ([nextMonth, nextDay]) => {
  month.value = nextMonth!
  day.value = nextDay!
})
const days = computed(() => (month.value === '' ? 31 : new Date(Date.UTC(2000, Number(month.value), 0)).getUTCDate()))
function pick(part: 'month' | 'day', chosen: string): void {
  if (part === 'month') month.value = chosen
  else day.value = chosen
  if (month.value !== '' && Number(day.value) > days.value) day.value = ''
  if (month.value === '' || day.value === '') {
    if (value.value !== null && value.value !== undefined && chosen === '') void save(null)
    return
  }
  void save(`${month.value}-${day.value}`)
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
      :class="{ empty: value === null || value === undefined, bare }"
      :value="value ?? ''"
      :disabled="!editable"
      :aria-label="element.label ?? placeholder"
      @change="save(($event.target as HTMLSelectElement).value)"
    >
      <option value="">{{ placeholder ?? '' }}</option>
      <option v-for="option in options" :key="option" :value="option">{{ option }}</option>
    </select>
    <span v-else-if="as === 'core:ui-year-date-input'" class="line year-date" role="group" :aria-label="element.label ?? placeholder">
      <select
        class="box"
        :class="{ empty: month === '', bare, invalid: missing }"
        :value="month"
        :disabled="!editable"
        aria-label="Month"
        @change="pick('month', ($event.target as HTMLSelectElement).value)"
      >
        <option value="">{{ month === '' && day === '' ? (placeholder ?? 'Month') : 'Month' }}</option>
        <option v-for="(name, index) in MONTHS" :key="name" :value="two(index + 1)">{{ name }}</option>
      </select>
      <select
        class="box day"
        :class="{ empty: day === '', bare, invalid: missing }"
        :value="day"
        :disabled="!editable"
        aria-label="Day"
        @change="pick('day', ($event.target as HTMLSelectElement).value)"
      >
        <option value="">Day</option>
        <option v-for="number in days" :key="number" :value="two(number)">{{ number }}</option>
      </select>
    </span>
    <span v-else class="line">
      <input
        v-model="typed"
        class="box"
        :class="{ invalid: missing, bare }"
        :type="as === 'core:ui-number-input' ? 'number' : as === 'core:ui-date-input' ? 'date' : 'text'"
        :placeholder="placeholder"
        :readonly="!editable"
        :aria-label="element.label ?? placeholder"
        :aria-invalid="refused !== undefined"
        @focus="focused = true"
        @input="write"
        @blur="leave"
      />
      <button v-if="locates" type="button" class="pin here" :disabled="locating" :title="locating ? 'Finding where you are…' : 'Use current location'" aria-label="Use current location" @click="here">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /><circle cx="12" cy="12" r="8" /></svg>
      </button>
      <a v-if="href" class="pin" :href="href" target="_blank" rel="noopener noreferrer" title="Open in Google Maps" aria-label="Open in Google Maps">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12z" /><circle cx="12" cy="10" r="2.5" /></svg>
      </a>
    </span>
    <span v-if="refused" class="refused">{{ refused }}</span>
    <span v-else-if="unlocated" class="refused">{{ unlocated }}</span>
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
/* bare: its value alone, as text; a shade under the pointer and a line under it while written in tell it is edited */
/* the box, and beside it what opens it, as a place's pin */
.line {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  min-width: 0;
}
.pin {
  flex: none;
  display: inline-flex;
  padding: 0.25rem;
  color: var(--icon, var(--muted));
  border-radius: 0.375rem;
}
button.pin {
  font: inherit;
  background: none;
  border: none;
  cursor: pointer;
}
button.pin:disabled {
  cursor: progress;
  opacity: 0.5;
}
.pin:hover {
  color: var(--accent);
  background: color-mix(in srgb, var(--accent) 10%, transparent);
}
.pin svg {
  width: 1.125rem;
  height: 1.125rem;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linejoin: round;
}
.box.bare {
  padding-inline: 0.25rem;
  border-color: transparent;
  background: transparent;
}
.box.bare:hover:not(:read-only):not(:disabled) {
  background: color-mix(in srgb, var(--text) 5%, transparent);
}
.box.bare:focus {
  border-color: transparent;
  border-radius: 0.375rem 0.375rem 0 0;
  background: color-mix(in srgb, var(--text) 5%, transparent);
  box-shadow: inset 0 -2px 0 var(--accent);
}
.box.bare.invalid {
  border-color: transparent;
  box-shadow: inset 0 -2px 0 var(--danger, #c0392b);
}
.box.bare::placeholder,
select.box.bare.empty {
  color: var(--muted);
  font-style: italic;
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
/* a day of every year: its month, then its day, each as wide as its longest option, never filling a wide workspace */
.year-date {
  gap: 0.375rem;
}
.year-date .box {
  width: auto;
  max-width: 10rem;
  flex: 0 1 auto;
}
</style>
