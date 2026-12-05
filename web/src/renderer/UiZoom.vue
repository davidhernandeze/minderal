<script setup lang="ts">
import type { Element } from '@minderal/core'
import { computed, inject } from 'vue'
import { settingsKey } from './context'
import UiGlyph from './UiGlyph.vue'

/**
 * A button that makes everything larger or smaller on this device (core-ui.md UI-5.2): the base size a step in or out,
 * drawn as an icon button (dataset.md DS-23.66). It writes no neuron: the base size is UI state of this device.
 */
const props = defineProps<{ element: Element }>()
const settings = inject(settingsKey, undefined)
const direction = computed(() => (props.element.attributes['@direction'] === 'out' ? 'out' : 'in'))
const label = computed(() => (direction.value === 'in' ? 'Zoom in' : 'Zoom out'))
</script>

<template>
  <button type="button" class="icon-button" :class="`zoom-${direction}`" :title="label" :aria-label="label" :disabled="!settings?.canZoom(direction)" @click.stop="settings?.zoom(direction)">
    <UiGlyph :name="direction === 'in' ? 'zoom-in' : 'zoom-out'" />
  </button>
</template>
