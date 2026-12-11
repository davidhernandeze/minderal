<script setup lang="ts">
import type { Element } from '@minderal/core'
import { computed, onBeforeUnmount, ref } from 'vue'
import { HINTS, install } from '../install'
import UiGlyph from './UiGlyph.vue'

/**
 * Installing the app (core-ui.md UI-9.2, app.md APP-12.7): an icon button where this browser can install it and it is
 * not installed yet. It opens the browser's prompt, or, where the browser has none, says how to install it by hand.
 * Nothing elsewhere.
 */
defineProps<{ element: Element }>()
const hint = ref(false)
const text = computed(() => (install.way.value === 'ios' || install.way.value === 'mac-safari' ? HINTS[install.way.value] : ''))
async function click(): Promise<void> {
  if (install.way.value === 'prompt') await install.prompt()
  else hint.value = !hint.value
}
// a click anywhere else, or Escape, closes the hint
const close = (event: Event): void => {
  if (event instanceof KeyboardEvent ? event.key === 'Escape' : !(event.target instanceof Node && root.value?.contains(event.target))) hint.value = false
}
const root = ref<HTMLElement>()
document.addEventListener('pointerdown', close, true)
document.addEventListener('keydown', close, true)
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', close, true)
  document.removeEventListener('keydown', close, true)
})
</script>

<template>
  <span v-if="install.way.value" ref="root" class="install">
    <button type="button" class="icon-button" title="Install the app" aria-label="Install the app" :aria-expanded="install.way.value === 'prompt' ? undefined : hint" @click.stop="click">
      <UiGlyph name="install" />
    </button>
    <span v-if="hint" class="hint" role="dialog" aria-label="How to install the app">{{ text }}</span>
  </span>
</template>

<style scoped>
.install {
  position: relative;
  display: inline-flex;
}
.hint {
  position: absolute;
  z-index: 3000;
  top: calc(100% + 0.375rem);
  left: 0;
  width: max-content;
  max-width: 14rem;
  padding: 0.5rem 0.75rem;
  font-size: 0.75rem;
  line-height: 1.4;
  color: var(--text);
  background: var(--bg);
  border: 1px solid var(--border);
  border-radius: 0.5rem;
  box-shadow: 0 0.25rem 1rem rgb(0 0 0 / 0.15);
}
</style>
