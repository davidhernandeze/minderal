<script setup lang="ts">
import type { Element } from '@minderal/core'
import { computed } from 'vue'

/**
 * A value read (dataset.md DS-23.68): what it is, small, above it, and the value as the core gives it, as text, large; a
 * dash while there is none. Never edited.
 */
const props = defineProps<{ element: Element }>()
const label = computed(() => (typeof props.element.attributes['@label'] === 'string' ? props.element.attributes['@label'] : ''))
const value = computed(() => {
  const given = props.element.attributes['@value']
  return given === null || given === undefined || given === '' ? '—' : String(given)
})
</script>

<template>
  <span class="card">
    <span v-if="label" class="label">{{ label }}</span>
    <span class="readonly" :class="{ none: value === '—' }" :title="value">{{ value }}</span>
  </span>
</template>

<style scoped>
.card {
  display: flex;
  flex-direction: column;
  min-width: 0;
  width: 100%;
  padding: 0.25em 0;
}
.label {
  font-size: 0.75em;
  color: var(--muted);
}
.readonly {
  display: block;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 1.125em;
  font-weight: 600;
}
.none {
  color: var(--muted);
  font-weight: 400;
}
</style>
