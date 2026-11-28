<script setup lang="ts">
import type { Element } from '@minderal/core'
import { computed } from 'vue'
import { useRenderer } from './context'
import { opens } from './events'
import { severityClass } from './registry'

/**
 * A button (dataset.md DS-23.26). Only a person clicking runs its event (DS-23.24): opening a neuron
 * writes nothing; a step waits for functions, in phase 12.
 */
const props = defineProps<{ element: Element }>()
const { openNeuron } = useRenderer()
const target = computed(() => opens(props.element.attributes['@click']))
const runnable = computed(() => target.value !== undefined && target.value !== null)
function click(): void {
  if (typeof target.value === 'string') openNeuron(target.value)
}
</script>

<template>
  <button
    class="ui-button"
    :class="severityClass(element.attributes['@severity'])"
    :disabled="element.attributes['@disabled'] === true || !runnable"
    :title="runnable ? undefined : 'Functions run from phase 12'"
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
  white-space: pre-wrap;
}
</style>
