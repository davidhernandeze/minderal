<script setup lang="ts">
import type { Element } from '@minderal/core'
import { computed, onBeforeUnmount, onMounted } from 'vue'
import { sizeText, storage } from '../storage'

/**
 * What this device keeps (core-ui.md UI-9.1): the space the app takes here, and, while the browser may clear it to
 * make room, a warning; a click on it asks the browser to keep it (app.md APP-12.5). Nothing where the browser does not
 * say.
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
  atRisk.value
    ? `${size.value} on this device. The browser may clear it to make room: click to ask it to keep it. Installing the app helps.`
    : `${size.value} on this device, kept until you clear it`,
)
</script>

<template>
  <button v-if="storage.supported && storage.usage.value !== undefined" type="button" class="storage" :class="{ 'at-risk': atRisk }" :title="title" :disabled="!atRisk" @click.stop="storage.keep()">
    <span class="size">{{ size }}</span>
    <span v-if="atRisk" class="warning" role="status">may be cleared</span>
  </button>
</template>

<style scoped>
.storage {
  display: inline-flex;
  align-items: baseline;
  gap: 0.375em;
  padding: 0;
  font: inherit;
  color: var(--muted);
  white-space: nowrap;
  background: none;
  border: none;
  cursor: pointer;
}
.storage:disabled {
  cursor: default;
}
.warning {
  font-size: 0.8em;
  color: var(--warn, #946200);
}
.storage.at-risk:hover .warning {
  text-decoration: underline;
}
</style>
