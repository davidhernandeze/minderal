<script setup lang="ts">
import type { Element } from '@minderal/core'
import { toRef } from 'vue'
import ElementView from './ElementView.vue'
import GenericElement from './GenericElement.vue'
import { useItems } from './useItems'

/** The items of a list, each its own part, read a page at a time (dataset.md DS-23.20, DS-23.30). */
const props = defineProps<{ element: Element }>()
const { page, failure, turn } = useItems(toRef(props, 'element'))
</script>

<template>
  <div class="list">
    <GenericElement v-if="page?.error" :element="page.error" />
    <ul v-else-if="page && page.items.length > 0" class="items">
      <li v-for="item in page.items" :key="JSON.stringify(item.address.steps.at(-1))">
        <ElementView :element="item.element" />
      </li>
    </ul>
    <p v-else-if="page" class="empty">No items.</p>
    <p v-if="page && (page.next || page.previous)" class="pager">
      <button class="quiet" :disabled="!page.previous" @click="turn({ before: page.previous as string })">← previous</button>
      <button class="quiet" :disabled="!page.next" @click="turn({ after: page.next as string })">next →</button>
    </p>
    <p v-if="failure" class="failure">{{ failure }}</p>
  </div>
</template>

<style scoped>
.list {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  min-width: 0;
}
.items {
  list-style: none;
  margin: 0;
  padding: 0;
}
.items li {
  border-bottom: 1px solid var(--border);
  padding: 0.375rem 0.125rem;
}
.empty {
  color: var(--muted);
  font-size: 0.8125rem;
  margin: 0.25rem 0;
}
.pager {
  display: flex;
  gap: 0.375rem;
  margin: 0.25rem 0;
}
.failure {
  color: var(--danger);
  font-size: 0.75rem;
}
</style>
