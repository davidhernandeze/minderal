<script setup lang="ts">
import { computed } from 'vue'
import { qrCode } from './qr'

/**
 * A QR code of a text, such as a join link (core-ui.md UI-7.3): dark modules on white with a quiet zone of four, in every
 * theme, so any camera reads it.
 */
const props = defineProps<{ text: string; label: string }>()
const QUIET = 4
const code = computed(() => qrCode(props.text))
const side = computed(() => code.value.size + QUIET * 2)
const path = computed(() => {
  const parts: string[] = []
  code.value.modules.forEach((row, y) => row.forEach((dark, x) => dark && parts.push(`M${x + QUIET} ${y + QUIET}h1v1h-1z`)))
  return parts.join('')
})
</script>

<template>
  <svg class="qr" :viewBox="`0 0 ${side} ${side}`" role="img" :aria-label="label" shape-rendering="crispEdges" :data-size="code.size">
    <rect :width="side" :height="side" fill="#fff" />
    <path :d="path" fill="#000" />
  </svg>
</template>

<style scoped>
.qr {
  display: block;
  width: min(14rem, 100%);
  height: auto;
  margin: 0 auto;
  border-radius: 0.375rem;
}
</style>
