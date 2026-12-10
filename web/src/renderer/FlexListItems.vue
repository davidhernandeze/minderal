<script setup lang="ts">
import type { Element } from '@minderal/core'
import { toRef } from 'vue'
import ElementView from './ElementView.vue'
import GenericElement from './GenericElement.vue'
import { useItems } from './useItems'

/**
 * A list among the children of a flex (dataset.md DS-23.72): its items stand as children of the flex, in its place, each
 * as wide as it needs up to the most an item is, as the flex's other children are. It adds no box of its own.
 */
const props = defineProps<{ element: Element; max: number | null }>()
// its items stand in what holds it, with no box of its own: attributes given to it are not its own
defineOptions({ inheritAttrs: false })
const { page } = useItems(toRef(props, 'element'))
</script>

<template>
  <GenericElement v-if="page?.error" :element="page.error" />
  <template v-else-if="page">
    <div v-for="item in page.items" :key="JSON.stringify(item.address.steps.at(-1))" class="item" :style="max === null ? {} : { maxWidth: `${max}rem` }">
      <ElementView :element="item.element" />
    </div>
  </template>
</template>

<style scoped>
.item {
  display: flex;
  flex: 0 0 auto;
  min-width: 0;
}
</style>
