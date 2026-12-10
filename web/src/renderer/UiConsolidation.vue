<script setup lang="ts">
import type { Element } from '@minderal/core'
import { computed } from 'vue'
import Emoji from './Emoji.vue'
import { runsStep, useRuns } from './runs'

/**
 * A widget being consolidated (dataset.md DS-23.75, DS-28.15): its parents, nearest first, each a chip on or off, the
 * one that may be switched a button; and its fields by definition, the new definition's first, each with its type,
 * Required to switch and Remove, then each parent's, locked.
 */
const props = defineProps<{ element: Element }>()
const runs = useRuns()
interface Parent {
  readonly id: string
  readonly name: string
  readonly icon?: string
  readonly on: boolean
  readonly toggle: unknown
}
interface Row {
  readonly key: string
  readonly label: string
  readonly type: string
  readonly required: boolean
  readonly removed?: boolean
  readonly invalid?: boolean
  readonly remove?: unknown
  readonly require?: unknown
}
interface Group {
  readonly id: string | null
  readonly name: string
  readonly icon?: string
  readonly locked: boolean
  readonly fields: readonly Row[]
}
const listed = <T,>(name: string): T[] => (Array.isArray(props.element.attributes[name]) ? (props.element.attributes[name] as unknown as T[]) : [])
const parents = computed(() => listed<Parent>('@parents'))
const groups = computed(() => listed<Group>('@groups'))
function run(event: unknown): void {
  if (runsStep(event as never)) void runs?.run(event as never)
}
</script>

<template>
  <div class="consolidation">
    <div v-if="parents.length > 0" class="parents">
      <span class="label">Extends</span>
      <span class="chips">
        <button
          v-for="parent in parents"
          :key="parent.id"
          type="button"
          class="chip"
          :class="{ off: !parent.on }"
          :aria-pressed="parent.on"
          :disabled="!runsStep(parent.toggle as never)"
          :title="parent.on ? `Leave ${parent.name} out` : `Extend ${parent.name} again`"
          @click="run(parent.toggle)"
        >
          <Emoji v-if="parent.icon" :name="parent.icon" />{{ parent.name }}
        </button>
      </span>
    </div>
    <section v-for="group in groups" :key="group.id ?? 'new'" class="group" :class="{ locked: group.locked }">
      <h3 class="name"><Emoji v-if="group.icon" :name="group.icon" />{{ group.name }}<span v-if="group.locked" class="lock" title="From a parent it extends">🔒</span></h3>
      <p v-if="group.fields.length === 0" class="none">No fields</p>
      <div v-for="row in group.fields" :key="row.key" class="row" :class="{ removed: row.removed, invalid: row.invalid }" :data-field="row.key">
        <span class="field">{{ row.label }}</span>
        <span class="type">{{ row.type }}</span>
        <label class="required">
          <input type="checkbox" :checked="row.required" :disabled="group.locked || !runsStep(row.require as never)" @change="run(row.require)" />
          Required
        </label>
        <button v-if="!group.locked && runsStep(row.remove as never)" type="button" class="remove" @click="run(row.remove)">{{ row.removed ? 'Restore' : 'Remove' }}</button>
        <span v-else class="remove-space" />
      </div>
    </section>
  </div>
</template>

<style scoped>
.consolidation {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  min-width: 0;
}
.parents {
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
}
.label {
  font-size: 0.75rem;
  font-weight: 700;
}
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 0.375rem;
}
.chip {
  display: inline-flex;
  align-items: center;
  gap: 0.3em;
  padding: 0.2rem 0.625rem;
  font: inherit;
  font-size: 0.8125rem;
  color: inherit;
  background: var(--surface);
  border: 1px solid var(--accent);
  border-radius: 999px;
  cursor: pointer;
}
.chip.off {
  border-style: dashed;
  border-color: var(--border);
  color: var(--muted);
  text-decoration: line-through;
}
.chip:disabled {
  cursor: default;
  opacity: 0.6;
}
.group {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}
.group .name {
  display: flex;
  align-items: center;
  gap: 0.35em;
  margin: 0;
  font-size: 0.8125rem;
  font-weight: 700;
}
.lock {
  font-size: 0.75rem;
}
.none {
  margin: 0;
  color: var(--muted);
  font-size: 0.8125rem;
}
.row {
  display: grid;
  grid-template-columns: minmax(0, 2fr) minmax(0, 2fr) auto 4.5rem;
  align-items: center;
  gap: 0.5rem;
  padding: 0.375rem 0.5rem;
  border: 1px solid var(--border);
  border-radius: 0.375rem;
  background: var(--surface);
}
.locked .row {
  color: var(--muted);
  background: transparent;
}
.row.removed .field,
.row.removed .type {
  text-decoration: line-through;
  color: var(--muted);
}
.row.invalid {
  border-color: var(--danger, #c0392b);
  box-shadow: 0 0 0 1px var(--danger, #c0392b);
}
.field {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.type {
  color: var(--muted);
  font-size: 0.8125rem;
}
.required {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  font-size: 0.8125rem;
}
.remove {
  font: inherit;
  font-size: 0.8125rem;
  color: var(--accent);
  background: none;
  border: none;
  cursor: pointer;
}
</style>
