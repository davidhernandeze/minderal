<script setup lang="ts">
import type { Element } from '@minderal/core'
import { computed } from 'vue'
import { useRenderer } from './context'
import { opens } from './events'
import { EMOJIS, LINES, UI_ICONS } from './emojis'
import Emoji from './Emoji.vue'
import UiGlyph from './UiGlyph.vue'
import { severityClass } from './registry'
import { runsStep, useRuns } from './runs'

/**
 * A button (dataset.md DS-23.26). Only a person clicking runs its event (DS-23.24): opening a neuron writes
 * nothing; a step runs its function, and its report is shown (core-ui.md UI-4.7).
 */
const props = defineProps<{ element: Element }>()
const { openNeuron } = useRenderer()
const runs = useRuns()
const target = computed(() => opens(props.element.attributes['@click']))
const step = computed(() => runsStep(props.element.attributes['@click']))
const icon = computed(() => (typeof props.element.attributes['@icon'] === 'string' ? props.element.attributes['@icon'] : undefined))
const text = computed(() => String(props.element.attributes['@text'] ?? ''))
/** What a button with an icon and no text is read as, by its icon (core-ui.md UI-4.2). */
const ICON_LABELS: Record<string, string> = { menu: 'Menu', times: 'Close', plus: 'Add', minus: 'Remove', check: 'Done' }
const runnable = computed(() => (target.value !== undefined && target.value !== null) || (step.value && runs !== undefined))
function click(): void {
  if (typeof target.value === 'string') openNeuron(target.value)
  else if (step.value) void runs?.run(props.element.attributes['@click'] ?? null)
}
</script>

<template>
  <button
    class="ui-button"
    :class="severityClass(element.attributes['@severity'])"
    :disabled="element.attributes['@disabled'] === true || !runnable || runs?.running.value === true"
    :aria-label="text === '' && icon ? ICON_LABELS[icon] ?? icon : undefined"
    :title="text === '' && icon ? ICON_LABELS[icon] ?? icon : undefined"
    @click.stop="click"
  >
    <!-- its icon before its text (DS-23.58) -->
    <Emoji v-if="icon && EMOJIS[icon]" :name="icon" />
    <svg v-else-if="icon && LINES[icon]" class="line" :class="{ spaced: text !== '' }" viewBox="0 0 16 16" aria-hidden="true"><path :d="LINES[icon]" /></svg>
    <UiGlyph v-else-if="icon && UI_ICONS[icon]" class="glyph" :class="{ spaced: text !== '' }" :name="icon" />
    {{ text }}
  </button>
</template>

<style scoped>
.ui-button {
  background: var(--surface);
  border: 1px solid currentColor;
  border-radius: 0.4375rem;
  font-size: 0.8125rem;
  padding: 0.1875rem 0.625rem;
  /* a few words: one line, whole */
  white-space: nowrap;
}
.glyph {
  vertical-align: -0.25em;
}
.glyph.spaced,
.line.spaced {
  margin-right: 0.25em;
}
.line {
  width: 1em;
  height: 1em;
  vertical-align: -0.125em;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
}
</style>
