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
  border-radius: 9px;
  font-size: 11px;
  padding: 0 7px;
  white-space: pre-wrap;
}
</style>
