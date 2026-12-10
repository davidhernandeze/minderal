<script setup lang="ts">
import type { Element } from '@minderal/core'
import { computed } from 'vue'
import { EMOJIS, LINES, UI_ICONS } from './emojis'
import Emoji from './Emoji.vue'
import { runsStep, useRuns } from './runs'
import UiGlyph from './UiGlyph.vue'

/**
 * A picture from this core UI's own set (dataset.md DS-23.26, DS-23.58): an emoji for the icon of a widget, in its own
 * colors, a line in the text's color for a control, such as a check, or a UI icon in the theme's `@icon`. What it is read as is given to assistive
 * technology, and shown when this core UI has no picture of that name (core-ui.md UI-4.2).
 */
const props = defineProps<{ element: Element }>()
const paths = LINES
const icon = computed(() => String(props.element.attributes['@icon'] ?? ''))
const text = computed(() => String(props.element.attributes['@text'] ?? ''))
/** With `@click`, a button of the picture alone, no background, read as its text (DS-23.58). */
const runs = useRuns()
const click = computed(() => props.element.attributes['@click'] ?? null)
const clickable = computed(() => runs !== undefined && runsStep(click.value))
</script>

<template>
  <button v-if="clickable" type="button" class="icon-click" :aria-label="text || icon" :title="text || icon" @click.stop="runs?.run(click)">
    <Emoji v-if="EMOJIS[icon]" :name="icon" />
    <UiGlyph v-else-if="UI_ICONS[icon]" :name="icon" />
    <span v-else class="icon-text">{{ text }}</span>
  </button>
  <!-- else the icon alone, one root still: of a widget, an emoji in its own colors (DS-23.58); a control, lines; a UI icon, solid -->
  <Emoji v-else-if="EMOJIS[icon]" :name="icon" :label="text || icon" />
  <svg v-else-if="paths[icon]" class="icon" viewBox="0 0 16 16" role="img" :aria-label="text">
    <title>{{ text }}</title>
    <path :d="paths[icon]" />
  </svg>
  <span v-else-if="UI_ICONS[icon]" class="ui-icon" role="img" :aria-label="text || icon"><UiGlyph :name="icon" /></span>
  <span v-else class="icon-text">{{ text }}</span>
</template>

<style scoped>
.icon-click {
  display: inline-flex;
  padding: 0.125rem;
  font: inherit;
  background: none;
  border: none;
  border-radius: 0.375rem;
  cursor: pointer;
}
.icon-click:hover,
.icon-click:focus-visible {
  background: var(--chip);
}
.ui-icon {
  display: inline-flex;
  color: var(--icon);
}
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
