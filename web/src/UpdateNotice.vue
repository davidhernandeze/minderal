<script setup lang="ts">
import { ref } from 'vue'
import type { Updates } from './updates'

/** A new build waits (app.md APP-12.4): said at the bottom, over the app, until the person reloads into it. */
const props = defineProps<{ updates: Updates }>()
const busy = ref(false)
async function reload(): Promise<void> {
  busy.value = true
  await props.updates.apply()
}
</script>

<template>
  <div v-if="updates.ready.value" class="update" role="status">
    <span>A new version is ready</span>
    <button type="button" :disabled="busy" @click="reload">{{ busy ? 'Saving…' : 'Reload' }}</button>
  </div>
</template>

<style scoped>
.update {
  position: fixed;
  z-index: 2500;
  left: 50%;
  bottom: calc(1rem + env(safe-area-inset-bottom));
  transform: translateX(-50%);
  display: flex;
  gap: 0.75rem;
  align-items: center;
  padding: 0.5rem 0.5rem 0.5rem 1rem;
  font-size: 0.875rem;
  white-space: nowrap;
  background: var(--surface);
  color: var(--text);
  border: 1px solid var(--border);
  border-radius: 0.5rem;
  box-shadow: var(--shadow);
}
.update button {
  padding: 0.25rem 0.75rem;
}
</style>
