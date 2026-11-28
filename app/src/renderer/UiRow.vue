<script setup lang="ts">
import type { Element } from '@minderal/core'
import { computed } from 'vue'
import { useRenderer } from './context'
import ElementView from './ElementView.vue'
import { opens } from './events'

/** Children side by side (dataset.md DS-23.26), every one in its order (core-ui.md UI-4.3); a fluid row wraps. */
const props = defineProps<{ element: Element; as?: string }>()
const { openNeuron } = useRenderer()
const target = computed(() => opens(props.element.attributes['@click']))
function click(): void {
  if (typeof target.value === 'string') openNeuron(target.value)
}
</script>

<template>
  <div
    class="row"
    :class="{ fluid: as === 'core:ui-row-fluid', options: as === 'core:ui-row-options', clickable: typeof target === 'string' }"
    :role="typeof target === 'string' ? 'button' : undefined"
    :tabindex="typeof target === 'string' ? 0 : undefined"
    @click="click"
    @keydown.enter="click"
  >
    <ElementView v-for="child in element.children" :key="child.key ?? ''" :element="child" />
  </div>
</template>

<style scoped>
.row {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  min-width: 0;
}
.fluid {
  flex-wrap: wrap;
}
.options {
  margin-left: auto;
  gap: 0.25rem;
}
.clickable {
  cursor: pointer;
}
.clickable:hover {
  color: var(--accent);
}
</style>
