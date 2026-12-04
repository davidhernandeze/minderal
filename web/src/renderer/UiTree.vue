<script setup lang="ts">
import type { Element } from '@minderal/core'
import TreeLevel from './TreeLevel.vue'

/** A tree (dataset.md DS-23.23): its first nodes, each opening to its branches and what it shows open. */
defineProps<{ element: Element }>()
</script>

<template>
  <div class="tree">
    <TreeLevel :holder="element" :depth="0" />
  </div>
</template>

<style scoped>
.tree {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
</style>
