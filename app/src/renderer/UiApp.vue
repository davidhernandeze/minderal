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
  grid-template-columns: minmax(180px, 240px) minmax(0, 1fr);
  grid-template-areas: 'header header' 'menu content';
  gap: 12px 20px;
  align-items: start;
}
.area {
  grid-column: 1 / -1;
  min-width: 0;
}
.area-header {
  grid-area: header;
  border-bottom: 1px solid var(--border);
  font-size: 17px;
  font-weight: 600;
  padding-bottom: 8px;
}
.area-menu {
  grid-area: menu;
}
.area-content {
  grid-area: content;
}
@media (max-width: 700px) {
  .app-frame {
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas: 'header' 'menu' 'content';
  }
}
</style>
