<script setup lang="ts">
import type { Element } from '@minderal/core'
import { computed } from 'vue'
import UiInput from './UiInput.vue'
import UiNeuronPicker from './UiNeuronPicker.vue'

/**
 * A value of a kind of field, to give (dataset.md DS-23.73): a neuron to pick for a relation, as a picker picks it, and
 * for any other kind the input of that kind.
 */
const props = defineProps<{ element: Element }>()
const AS: Record<string, string> = { text: 'core:ui-text-input', long_text: 'core:ui-text-input', number: 'core:ui-number-input', yes_no: 'core:ui-checkbox', date: 'core:ui-date-input', year_date: 'core:ui-year-date-input' }
const kind = computed(() => String(props.element.attributes['@kind'] ?? 'text'))
</script>

<template>
  <UiNeuronPicker v-if="kind === 'relation'" :element="element" />
  <UiInput v-else :key="kind" :element="element" :as="AS[kind] ?? 'core:ui-text-input'" />
</template>
