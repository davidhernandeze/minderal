<script setup lang="ts">
import type { Element } from '@minderal/core'
import { computed } from 'vue'
import Emoji from './Emoji.vue'
import { runsStep, useRuns } from './runs'

/**
 * The kinds a neuron is, nearest first (dataset.md DS-23.74, DS-28.14): each a small chip of its icon and name; one of a
 * preset a button that opens it in the preset editor (DS-28.16).
 */
const props = defineProps<{ element: Element }>()
interface Chip {
  readonly id: string
  readonly name: string
  readonly icon?: string
  readonly open?: unknown
}
const runs = useRuns()
const opens = (chip: Chip): boolean => chip.open !== undefined && chip.open !== null && runsStep(chip.open as never)
function open(chip: Chip): void {
  if (opens(chip)) void runs?.run(chip.open as never)
}
const chips = computed<Chip[]>(() => (Array.isArray(props.element.attributes['@chips']) ? (props.element.attributes['@chips'] as unknown as Chip[]) : []))
</script>

<template>
  <span class="chips" aria-label="Kinds">
    <template v-for="chip in chips" :key="chip.id">
      <button v-if="opens(chip)" type="button" class="chip opens" :data-kind="chip.id" :title="`Edit the ${chip.name} preset`" @click.stop="open(chip)"><Emoji v-if="chip.icon" :name="chip.icon" />{{ chip.name }}</button>
      <span v-else class="chip" :data-kind="chip.id"><Emoji v-if="chip.icon" :name="chip.icon" />{{ chip.name }}</span>
    </template>
  </span>
</template>

<style scoped>
.chips {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.25rem;
  min-width: 0;
}
.chip {
  display: inline-flex;
  align-items: center;
  gap: 0.3em;
  padding: 0 0.375rem;
  font-size: 0.6875rem;
  line-height: 1.5;
  color: var(--muted);
  background: color-mix(in srgb, var(--border) 35%, transparent);
  border-radius: 999px;
  white-space: nowrap;
}
.chip.opens {
  font-family: inherit;
  border: none;
  cursor: pointer;
}
.chip.opens:hover {
  color: var(--text, inherit);
  background: color-mix(in srgb, var(--border) 60%, transparent);
}
</style>
