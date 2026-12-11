<script setup lang="ts">
import type { Element } from '@minderal/core'
import { computed } from 'vue'
import { useRenderer } from './context'
import { safeHref } from './safe'

/** Text (dataset.md DS-23.26), always as text (core-ui.md UI-3.1); a URL value is a link only on an allowed scheme (UI-3.2). */
const props = defineProps<{ element: Element }>()
const { core } = useRenderer()
const text = computed(() => String(props.element.attributes['@text'] ?? ''))
/** Its size in rem and its weight (dataset.md DS-23.56), each only as one of the values the core allows. */
const WEIGHTS: Record<string, number> = { normal: 400, medium: 500, bold: 700 }
const style = computed(() => {
  const size = props.element.attributes['@font_size']
  const weight = props.element.attributes['@font_weight']
  return {
    fontSize: typeof size === 'number' && Number.isFinite(size) ? `${size}rem` : undefined,
    fontWeight: typeof weight === 'string' ? WEIGHTS[weight] : undefined,
  }
})
/** What it shows on hover (dataset.md DS-23.56), as plain text. */
const tooltip = computed(() => (typeof props.element.attributes['@tooltip'] === 'string' ? props.element.attributes['@tooltip'] : undefined))
const href = computed(() => {
  const thing = props.element.thing
  if (thing?.kind !== 'value' || !core.library.chain(thing.type).includes('core:url')) return undefined
  return safeHref(thing.value)
})
</script>

<template>
  <a v-if="href" class="text" :style="style" :title="tooltip" :href="href" target="_blank" rel="noopener noreferrer">{{ text }}</a>
  <span v-else class="text" :class="{ hint: tooltip !== undefined }" :style="style" :title="tooltip">{{ text }}</span>
</template>

<style scoped>
.text {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.hint {
  cursor: help;
}
</style>
