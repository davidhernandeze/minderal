<script setup lang="ts">
import type { Element } from '@minderal/core'
import { computed } from 'vue'

/**
 * The context for editing (dataset.md DS-23.26): a box to write in or to check. What a person types is
 * UI state until it edits an instance (core-ui.md UI-4.5); inputs edit their field from phase 10, so here
 * they show the value only.
 */
const props = defineProps<{ element: Element; as?: string }>()
const value = computed(() => props.element.attributes['@value'])
const text = computed(() => (value.value === null || value.value === undefined ? '' : typeof value.value === 'string' ? value.value : JSON.stringify(value.value)))
</script>

<template>
  <input v-if="as === 'core:ui-checkbox'" type="checkbox" :checked="value === true" disabled :aria-label="element.label" />
  <input v-else class="ui-input" type="text" :value="text" readonly :aria-label="element.label" :disabled="element.attributes['@disabled'] === true" />
</template>

<style scoped>
.ui-input {
  min-width: 0;
  width: 100%;
}
</style>
