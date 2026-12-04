<script setup lang="ts">
import type { Element } from '@minderal/core'
import { computed } from 'vue'
import { EMOJIS } from './emojis'
import Emoji from './Emoji.vue'

/**
 * A picture from this core UI's own set (dataset.md DS-23.26, DS-23.58): an emoji for the icon of a widget, in its own
 * colors, or a line in the text's color for a control, such as a check. What it is read as is given to assistive
 * technology, and shown when this core UI has no picture of that name (core-ui.md UI-4.2).
 */
const props = defineProps<{ element: Element }>()
const paths: Record<string, string> = {
  check: 'M3 8.5 6.5 12 13 4.5',
  times: 'M4 4l8 8M12 4l-8 8',
  plus: 'M8 3v10M3 8h10',
  minus: 'M3 8h10',
}
const icon = computed(() => String(props.element.attributes['@icon'] ?? ''))
const text = computed(() => String(props.element.attributes['@text'] ?? ''))
</script>

<template>
  <!-- the icon of a widget: an emoji, in its own colors (DS-23.58) -->
  <Emoji v-if="EMOJIS[icon]" :name="icon" :label="text || icon" />
  <svg v-else-if="paths[icon]" class="icon" viewBox="0 0 16 16" role="img" :aria-label="text">
    <title>{{ text }}</title>
    <path :d="paths[icon]" />
  </svg>
  <span v-else class="icon-text">{{ text }}</span>
</template>

<style scoped>
.icon {
  width: 1.1em;
  height: 1.1em;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
  vertical-align: -0.15em;
}
.icon-text {
  font-style: italic;
}
</style>
