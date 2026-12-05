<script setup lang="ts">
import { computed } from 'vue'
import { UI_ICONS } from './emojis'

/**
 * A UI icon of this core UI by its name (dataset.md DS-23.58): solid, in tones of the color it stands in, drawn from its
 * shapes as SVG elements, never parsed from markup (core-ui.md UI-3.1); nothing for one it has not.
 */
const props = defineProps<{ name: string | undefined }>()
const shapes = computed(() => (props.name === undefined ? undefined : UI_ICONS[props.name]))
</script>

<template>
  <svg v-if="shapes" class="glyph" viewBox="0 0 32 32" :data-icon="name" aria-hidden="true">
    <component :is="shape.tag" v-for="(shape, index) in shapes" :key="index" v-bind="shape.attrs" />
  </svg>
</template>

<style scoped>
.glyph {
  width: 1.25em;
  height: 1.25em;
  flex-shrink: 0;
}
</style>
