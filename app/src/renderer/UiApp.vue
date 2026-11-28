<script setup lang="ts">
import type { Element } from '@minderal/core'
import ElementView from './ElementView.vue'

/** The frame of an app (dataset.md DS-23.31): its header, menu and content, and whatever else an app neuron adds. */
defineProps<{ element: Element }>()
</script>

<template>
  <div class="app-frame">
    <div v-for="child in element.children" :key="child.key ?? ''" class="area" :class="`area-${child.key}`">
      <ElementView :element="child" />
    </div>
  </div>
</template>

<style scoped>
.app-frame {
  display: grid;
  grid-template-columns: minmax(11.25rem, 15rem) minmax(0, 1fr);
  grid-template-areas: 'header header' 'menu content';
  gap: 0.75rem 1.25rem;
  align-items: start;
}
.area {
  grid-column: 1 / -1;
  min-width: 0;
}
.area-header {
  grid-area: header;
  border-bottom: 1px solid var(--border);
  font-size: 1.0625rem;
  font-weight: 600;
  padding-bottom: 0.5rem;
}
.area-menu {
  grid-area: menu;
}
.area-content {
  grid-area: content;
}
@media (max-width: 43.75rem) {
  .app-frame {
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas: 'header' 'menu' 'content';
  }
}
</style>
