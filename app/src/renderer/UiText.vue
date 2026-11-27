<script setup lang="ts">
import type { Element } from '@minderal/core'
import { computed } from 'vue'
import { useRenderer } from './context'
import { safeHref } from './safe'

/** Text (dataset.md DS-23.26), always as text (core-ui.md UI-3.1); a URL value is a link only on an allowed scheme (UI-3.2). */
const props = defineProps<{ element: Element }>()
const { core } = useRenderer()
const text = computed(() => String(props.element.attributes['@text'] ?? ''))
const href = computed(() => {
  const thing = props.element.thing
  if (thing?.kind !== 'value' || !core.library.chain(thing.type).includes('core:url')) return undefined
  return safeHref(thing.value)
})
</script>

<template>
  <a v-if="href" class="text" :href="href" target="_blank" rel="noopener noreferrer">{{ text }}</a>
  <span v-else class="text">{{ text }}</span>
</template>

<style scoped>
.text {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>
