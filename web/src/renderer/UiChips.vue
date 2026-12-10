<script setup lang="ts">
import type { Element } from '@minderal/core'
import { computed } from 'vue'
import Emoji from './Emoji.vue'

/** The kinds a neuron is, nearest first (dataset.md DS-23.74, DS-28.14): each a small chip of its icon and name. */
const props = defineProps<{ element: Element }>()
interface Chip {
  readonly id: string
  readonly name: string
  readonly icon?: string
}
const chips = computed<Chip[]>(() => (Array.isArray(props.element.attributes['@chips']) ? (props.element.attributes['@chips'] as unknown as Chip[]) : []))
</script>

<template>
  <span class="chips" aria-label="Kinds">
    <span v-for="chip in chips" :key="chip.id" class="chip" :data-kind="chip.id"><Emoji v-if="chip.icon" :name="chip.icon" />{{ chip.name }}</span>
  </span>
</template>

<style scoped>
.chips {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.375rem;
  min-width: 0;
}
.chip {
  display: inline-flex;
  align-items: center;
  gap: 0.3em;
  padding: 0.0625rem 0.5rem;
  font-size: 0.75rem;
  line-height: 1.5;
  color: var(--muted);
  background: color-mix(in srgb, var(--border) 35%, transparent);
  border-radius: 999px;
  white-space: nowrap;
}
</style>
