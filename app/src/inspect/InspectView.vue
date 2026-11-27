<script setup lang="ts">
import type { Core } from '@minderal/core'
import { ref } from 'vue'
import CopyPane from './CopyPane.vue'
import LibraryPane from './LibraryPane.vue'

defineProps<{ core: Core }>()

const pane = ref<'copy' | 'library'>('copy')
</script>

<template>
  <main class="inspect">
    <nav class="panes" aria-label="Inspect">
      <button class="chip" :class="{ on: pane === 'copy' }" @click="pane = 'copy'">The copy</button>
      <button class="chip" :class="{ on: pane === 'library' }" @click="pane = 'library'">Core library</button>
    </nav>
    <CopyPane v-if="pane === 'copy'" :core="core" />
    <LibraryPane v-else :core="core" />
  </main>
</template>

<style scoped>
.inspect {
  padding: 16px 20px;
}
.panes {
  display: flex;
  gap: 6px;
  margin-bottom: 14px;
}
.chip {
  background: var(--chip);
  color: var(--text);
  font-size: 13px;
  padding: 4px 11px;
}
.chip.on {
  background: var(--accent);
  color: var(--on-accent);
}
</style>
