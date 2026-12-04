<script setup lang="ts">
import type { Element } from '@minderal/core'
import { severityClass } from './registry'

/** A short mark, in the variable of its severity (dataset.md DS-23.26). */
defineProps<{ element: Element }>()
</script>

<template>
  <span class="flag" :class="severityClass(element.attributes['@severity'])">{{ String(element.attributes['@text'] ?? '') }}</span>
</template>

<style scoped>
.flag {
  border: 1px solid currentColor;
  border-radius: 0.5625rem;
  font-size: 0.6875rem;
  padding: 0 0.4375rem;
  white-space: pre-wrap;
}
</style>
