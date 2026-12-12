<script setup lang="ts">
import type { Element } from '@minderal/core'
import { computed, nextTick, onBeforeUnmount, ref, toRef, watch } from 'vue'
import { useRenderer } from './context'
import Emoji from './Emoji.vue'
import PickerChoices from './PickerChoices.vue'
import { useFieldSave } from './useFieldSave'

/**
 * A neuron picker (dataset.md DS-23.62): the neuron a field names, by its icon and name, which a click opens, × empties;
 * and a searchable dropdown: a box to write in, which shows the neurons it may name, narrowed as a person writes, each
 * a row to choose, that sets the field, or with `@adds` adds it to the list the field names. Where a name alone makes
 * one (`@create`), its last option is Create, which makes one of that name and chooses it. A required one that is
 * empty is marked red (`@invalid`). The list stands over everything, under its box, so no part of the layout hides it.
 */
const props = defineProps<{ element: Element }>()
const { core, openNeuron } = useRenderer()
interface Target {
  readonly id: string
  readonly name: string
  readonly icon: string | undefined
}
const target = computed<Target | undefined>(() => {
  const value = props.element.attributes['@target']
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const { id, name, icon } = value as Record<string, unknown>
  if (typeof id !== 'string') return undefined
  return { id, name: typeof name === 'string' ? name : id, icon: typeof icon === 'string' ? icon : undefined }
})
const placeholder = computed(() => (typeof props.element.attributes['@placeholder'] === 'string' ? props.element.attributes['@placeholder'] : 'Search…'))
const adds = computed(() => props.element.attributes['@adds'] === true)
const creates = computed(() => (typeof props.element.attributes['@create'] === 'string' ? props.element.attributes['@create'] : undefined))
const invalid = computed(() => props.element.attributes['@invalid'] === true && target.value === undefined)
const editable = computed(() => props.element.edits !== undefined)
const choices = computed(() => props.element.children[0])
/** A small button that opens its choices, their search box in the list, in place of a box as wide as it is. */
const compact = computed(() => props.element.attributes['@compact'] === true)
const action = computed(() => (adds.value ? 'Add' : target.value ? 'Change' : 'Choose'))
const trigger = ref<HTMLButtonElement>()
const { save } = useFieldSave(toRef(props, 'element'))
const open = ref(false)
const text = ref('')
const root = ref<HTMLElement>()
const box = ref<HTMLInputElement>()
const list = ref<HTMLElement>()
/** Where the list stands: under its box, as wide, in the window, kept there as the page scrolls or resizes. */
const place = ref<Record<string, string>>({})
function placeList(): void {
  const rect = (compact.value ? trigger.value : box.value)?.getBoundingClientRect()
  if (rect === undefined) return
  const below = window.innerHeight - rect.bottom - 8
  const above = rect.top - 8
  const up = below < 160 && above > below
  // a compact one's list is wider than its button, kept inside the window
  const width = compact.value ? Math.min(Math.max(rect.width, 256), window.innerWidth - 16) : rect.width
  const left = compact.value ? Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)) : rect.left
  place.value = {
    left: `${left}px`,
    width: `${width}px`,
    maxHeight: `${Math.min(256, up ? above : below)}px`,
    ...(up ? { bottom: `${window.innerHeight - rect.top + 4}px` } : { top: `${rect.bottom + 4}px` }),
  }
}
/** The app view it stands in, whose theme colors the list too; the page when there is none. */
const layer = ref<HTMLElement | string>('body')
watch(open, async (shown) => {
  if (!shown) return
  layer.value = root.value?.closest<HTMLElement>('.app-view') ?? 'body'
  await nextTick()
  placeList()
  // a compact one writes in the box at the top of its list
  if (compact.value) box.value?.focus()
})
/** Its button opens the list, or closes it. */
function toggle(): void {
  if (open.value) close()
  else open.value = true
}
window.addEventListener('resize', placeList)
window.addEventListener('scroll', placeList, true)
onBeforeUnmount(() => {
  window.removeEventListener('resize', placeList)
  window.removeEventListener('scroll', placeList, true)
})

function close(): void {
  open.value = false
  text.value = ''
}
// a choice sets the field: the dropdown closes when what it names changes
watch(
  () => target.value?.id,
  () => close(),
)
// a click outside it closes it
function outside(event: PointerEvent): void {
  if (open.value && !root.value?.contains(event.target as Node) && !list.value?.contains(event.target as Node)) close()
}
window.addEventListener('pointerdown', outside)
onBeforeUnmount(() => window.removeEventListener('pointerdown', outside))
/** A row chosen: its own click sets or adds it; then the dropdown closes. */
function chosen(): void {
  setTimeout(close, 0)
}

/** Create: a neuron of what it picks, named as written, then chosen as a row is. */
async function create(): Promise<void> {
  const definition = creates.value
  const edits = props.element.edits
  const name = text.value.trim()
  if (definition === undefined || edits === undefined || name === '') return
  const made = await core.dataset.create(definition, { '@name': name })
  if (adds.value) await core.dataset.runStep(edits.neuron, { '@extends': '@add_item()', '@field': edits.field, '@item': made.id })
  else await save(made.id)
  close()
}

async function clear(): Promise<void> {
  await save(null)
}
</script>

<template>
  <div ref="root" class="picker" :class="{ invalid }">
    <div v-if="target" class="line">
      <button type="button" class="target" :title="target.name || target.icon" @click="openNeuron(target.id)">
        <Emoji :name="target.icon" /><span v-if="target.name !== ''" class="name">{{ target.name }}</span>
      </button>
      <button v-if="editable && !adds" type="button" class="quiet" :aria-label="`Empty ${placeholder}`" title="Empty" @click="clear">×</button>
    </div>
    <div v-if="editable && choices && compact" class="dropdown compact">
      <button ref="trigger" type="button" class="action" :aria-expanded="open" :aria-label="`${action} ${element.label ?? ''}`.trim()" @click="toggle">{{ action }}</button>
      <Teleport :to="layer">
        <div v-if="open" ref="list" class="picker-options" :style="place">
          <input
            ref="box"
            v-model="text"
            class="search inside"
            autocomplete="off"
            type="search"
            role="combobox"
            aria-expanded="true"
            :placeholder="placeholder"
            :aria-label="element.label ?? placeholder"
            @keydown.esc.prevent="close"
            @keydown.enter.prevent="creates && text.trim() !== '' ? create() : undefined"
          />
          <ul class="choices" role="listbox" @click="chosen">
            <PickerChoices :element="choices" :text="text" />
            <li v-if="creates && text.trim() !== ''" class="create" role="option" @click.stop="create">Create “{{ text.trim() }}”</li>
          </ul>
        </div>
      </Teleport>
    </div>
    <div v-else-if="editable && choices" class="dropdown">
      <input
        ref="box"
        v-model="text"
        class="search"
        autocomplete="off"
        type="search"
        role="combobox"
        :aria-expanded="open"
        :placeholder="target ? 'Change…' : placeholder"
        :aria-label="element.label ?? placeholder"
        @focus="open = true"
        @keydown.esc.prevent="close"
        @keydown.enter.prevent="creates && text.trim() !== '' ? create() : undefined"
      />
      <Teleport :to="layer">
        <ul v-if="open" ref="list" class="picker-options" role="listbox" :style="place" @click="chosen">
          <PickerChoices :element="choices" :text="text" />
          <li v-if="creates && text.trim() !== ''" class="create" role="option" @click.stop="create">Create “{{ text.trim() }}”</li>
        </ul>
      </Teleport>
    </div>
    <span v-else-if="!target" class="empty">{{ placeholder }}</span>
  </div>
</template>

<style scoped>
.picker {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
  min-width: 0;
}
.line {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  min-width: 0;
}
.target {
  display: inline-flex;
  align-items: center;
  gap: 0.35em;
  min-width: 0;
  font: inherit;
  color: inherit;
  background: none;
  border: none;
  padding: 0;
  cursor: pointer;
}
.name {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.target:hover .name {
  text-decoration: underline;
}
.empty {
  color: var(--muted);
}
.quiet {
  font: inherit;
  color: var(--muted);
  background: none;
  border: none;
  padding: 0;
  cursor: pointer;
}
.quiet:hover {
  color: var(--text, inherit);
}
.dropdown {
  position: relative;
}
/* a box that shows where it is, as an input's */
.search {
  box-sizing: border-box;
  width: 100%;
  padding: 0.375rem 0.5rem;
  font: inherit;
  color: inherit;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 0.375rem;
  outline: none;
}
.search:focus {
  border-color: var(--accent);
}
.invalid .search {
  border-color: var(--danger, #c0392b);
  box-shadow: 0 0 0 1px var(--danger, #c0392b);
}
.compact {
  align-self: flex-start;
}
/* a small button, as a widget's options are */
.action {
  padding: 0.125rem 0.5rem;
  font: inherit;
  font-size: 0.8125rem;
  font-weight: 600;
  color: var(--accent);
  background: none;
  border: 1px solid var(--border);
  border-radius: 0.375rem;
  cursor: pointer;
}
.action:hover {
  background: color-mix(in srgb, var(--accent) 10%, transparent);
}
.invalid .action {
  border-color: var(--danger, #c0392b);
}
/* its search box at the top of its list */
.search.inside {
  display: block;
  width: calc(100% - 0.5rem);
  margin: 0.125rem 0.25rem 0.25rem;
}
.choices {
  margin: 0;
  padding: 0;
  list-style: none;
}
.picker-options {
  position: fixed;
  z-index: 1000;
  box-sizing: border-box;
  overflow-y: auto;
  margin: 0;
  padding: 0.25rem 0;
  list-style: none;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 0.375rem;
  box-shadow: 0 0.5rem 1.5rem rgb(0 0 0 / 0.12);
}
.create {
  padding: 0.375rem 0.625rem;
  color: var(--accent);
  font-weight: 600;
  cursor: pointer;
  border-top: 1px solid var(--border);
}
.create:hover {
  background: color-mix(in srgb, var(--accent) 10%, transparent);
}
</style>
