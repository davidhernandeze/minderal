<script setup lang="ts">
import type { Element } from '@minderal/core'
import { computed, onBeforeUnmount, onMounted } from 'vue'
import { sizeText, storage } from '../storage'

/**
 * What this device keeps (core-ui.md UI-9.1): the space the app takes here, and, while the browser may clear it to
 * make room, a warning. Nothing where the browser does not say.
 */
defineProps<{ element: Element }>()
const AGAIN = 30_000
let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  void storage.refresh()
  timer = setInterval(() => void storage.refresh(), AGAIN)
})
onBeforeUnmount(() => clearInterval(timer))
const size = computed(() => (storage.usage.value === undefined ? '' : sizeText(storage.usage.value)))
const atRisk = computed(() => storage.persisted.value === false)
const title = computed(() =>
  atRisk.value ? `${size.value} on this device. The browser may clear it to make room; installing the app keeps it.` : `${size.value} on this device, kept until you clear it`,
)
</script>

<template>
  <span v-if="storage.supported && storage.usage.value !== undefined" class="storage" :class="{ 'at-risk': atRisk }" :title="title">
    <span class="size">{{ size }}</span>
    <span v-if="atRisk" class="warning" role="status">may be cleared</span>
  </span>
</template>

<style scoped>
.storage {
  display: inline-flex;
  align-items: baseline;
  gap: 0.375em;
  font-size: 0.8em;
  color: var(--muted);
  white-space: nowrap;
  cursor: default;
}
.warning {
  color: var(--warn, #946200);
}
</style>
