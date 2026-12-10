<script setup lang="ts">
import type { Element } from '@minderal/core'
import { toRef, watch } from 'vue'
import ElementView from './ElementView.vue'
import GenericElement from './GenericElement.vue'
import { useItems } from './useItems'

/** The neurons a picker may name, as its text box narrows them (dataset.md DS-23.52, DS-23.62), each a row to choose. */
const props = defineProps<{ element: Element; text: string }>()
// its items stand in what holds it, with no box of its own: attributes given to it are not its own
defineOptions({ inheritAttrs: false })
const { page, search } = useItems(toRef(props, 'element'))
watch(
  () => props.text,
  (text) => {
    search.value = text
  },
  { immediate: true },
)
</script>

<template>
  <GenericElement v-if="page?.error" :element="page.error" />
  <template v-else-if="page">
    <li v-for="item in page.items" :key="JSON.stringify(item.address.steps.at(-1))" class="option" role="option">
      <ElementView :element="item.element" />
    </li>
    <li v-if="page.items.length === 0" class="none">Nothing found</li>
  </template>
</template>

<style scoped>
.option {
  padding: 0.375rem 0.625rem;
  cursor: pointer;
}
.option:hover {
  background: color-mix(in srgb, var(--accent) 10%, transparent);
}
.none {
  padding: 0.375rem 0.625rem;
  color: var(--muted);
}
</style>
