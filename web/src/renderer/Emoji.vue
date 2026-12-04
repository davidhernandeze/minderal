<script setup lang="ts">
import { EMOJIS } from './emojis'

/**
 * An emoji of this core UI by its icon's name (dataset.md DS-23.58), in its own colors, drawn from its shapes as SVG
 * elements, never parsed from markup (core-ui.md UI-3.1); nothing for one it has not.
 */
defineProps<{ name: string | undefined; label?: string }>()
</script>

<template>
  <svg v-if="name !== undefined && EMOJIS[name]" class="emoji" viewBox="0 0 32 32" :role="label ? 'img' : undefined" :aria-label="label" :aria-hidden="label ? undefined : 'true'">
    <component :is="shape.tag" v-for="(shape, index) in EMOJIS[name]" :key="index" v-bind="shape.attrs" />
  </svg>
</template>

<style scoped>
.emoji {
  width: 1.25em;
  height: 1.25em;
  flex-shrink: 0;
  vertical-align: -0.25em;
}
</style>
