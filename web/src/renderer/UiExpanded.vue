<script setup lang="ts">
import type { Element } from '@minderal/core'
import ElementView from './ElementView.vue'

/** The inside of an open node (dataset.md DS-23.23): its children, one under another. */
defineProps<{ element: Element }>()
</script>

<template>
  <div class="expanded">
    <ElementView v-for="child in element.children" :key="child.key ?? ''" :element="child" />
  </div>
</template>

<style scoped>
.expanded {
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
  padding: 0.25rem 0;
}
</style>
