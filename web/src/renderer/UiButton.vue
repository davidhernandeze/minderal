<script setup lang="ts">
import type { Element } from '@minderal/core'
import { computed } from 'vue'
import { useRenderer } from './context'
import { opens } from './events'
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
const runnable = computed(() => (target.value !== undefined && target.value !== null) || (step.value && runs !== undefined))
function click(): void {
  if (typeof target.value === 'string') openNeuron(target.value)
  else if (step.value) runs?.run(props.element.attributes['@click'] ?? null)
}
</script>

<template>
  <button
    class="ui-button"
    :class="severityClass(element.attributes['@severity'])"
    :disabled="element.attributes['@disabled'] === true || !runnable || runs?.running.value === true"
    @click.stop="click"
  >
    {{ String(element.attributes['@text'] ?? '') }}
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
</style>
