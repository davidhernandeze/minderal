<script setup lang="ts">
import type { Element } from '@minderal/core'
import { computed } from 'vue'
import { useRenderer } from './context'
import { EMOJIS, LINES, UI_ICONS } from './emojis'
import { opens } from './events'
import Emoji from './Emoji.vue'
import UiGlyph from './UiGlyph.vue'
import { runsStep, useRuns } from './runs'

/**
 * An icon button (dataset.md DS-23.66): its short text, such as +, then its icon, with no border. A UI icon, or a control
 * such as `times` drawn as lines (DS-23.58), is drawn in the theme's `@icon`, `@icon_hover` under the pointer, and `@icon_on` while it is on; an emoji with no UI form in its
 * own colors. It is read as its `@label`, and runs its event as a button does (DS-23.24).
 */
const props = defineProps<{ element: Element }>()
const { openNeuron } = useRenderer()
const runs = useRuns()
const icon = computed(() => (typeof props.element.attributes['@icon'] === 'string' ? props.element.attributes['@icon'] : undefined))
const text = computed(() => String(props.element.attributes['@text'] ?? ''))
const label = computed(() => (typeof props.element.attributes['@label'] === 'string' ? props.element.attributes['@label'] : (icon.value ?? '')))
const on = computed(() => props.element.attributes['@on'] === true)
const target = computed(() => opens(props.element.attributes['@click']))
const step = computed(() => runsStep(props.element.attributes['@click']))
const runnable = computed(() => (target.value !== undefined && target.value !== null) || (step.value && runs !== undefined))
function click(): void {
  if (typeof target.value === 'string') openNeuron(target.value)
  else if (step.value) void runs?.run(props.element.attributes['@click'] ?? null)
}
</script>

<template>
  <button
    type="button"
    class="icon-button"
    :class="{ on }"
    :aria-label="label"
    :title="label"
    :aria-pressed="on ? 'true' : undefined"
    :disabled="element.attributes['@disabled'] === true || !runnable || runs?.running.value === true"
    @click.stop="click"
  >
    <span v-if="text !== ''" class="text">{{ text }}</span>
    <UiGlyph v-if="icon && UI_ICONS[icon]" :name="icon" />
    <svg v-else-if="icon && LINES[icon]" class="icon-line" viewBox="0 0 16 16" aria-hidden="true"><path :d="LINES[icon]" /></svg>
    <Emoji v-else-if="icon && EMOJIS[icon]" :name="icon" />
  </button>
</template>

<!-- not scoped: the zoom and theme buttons are icon buttons too, and draw with these -->
<style>/* an icon button (dataset.md DS-23.66): its text and icon, no border, in the icon colors of the theme */
.icon-button {
  display: inline-flex;
  align-items: center;
  gap: 0.15em;
  padding: 0.25rem;
  font: inherit;
  font-size: 1.125em;
  font-weight: 600;
  line-height: 1;
  color: var(--icon, var(--muted));
  background: none;
  border: none;
  border-radius: 0.375rem;
  cursor: pointer;
}
.icon-button:hover:not(:disabled),
.icon-button:focus-visible {
  color: var(--icon-hover, var(--text));
}
.icon-button.on {
  color: var(--icon-on, var(--accent));
}
.icon-button .icon-line {
  width: 1em;
  height: 1em;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
}
.icon-button:disabled {
  opacity: 0.35;
  cursor: default;
}
</style>
