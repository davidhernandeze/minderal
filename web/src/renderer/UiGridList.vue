<script setup lang="ts">
import type { Element } from '@minderal/core'
import { toRef } from 'vue'
import ElementView from './ElementView.vue'
import GenericElement from './GenericElement.vue'
import { useItems } from './useItems'

/** The items of a list, each its own part, read a page at a time (dataset.md DS-23.20, DS-23.30). */
const props = defineProps<{ element: Element }>()
const { page, failure, turn, search } = useItems(toRef(props, 'element'))
</script>

<template>
  <div class="list">
    <input v-if="element.attributes['@search'] === true" v-model="search" class="search" type="search" placeholder="Search" aria-label="Search" />
    <GenericElement v-if="page?.error" :element="page.error" />
    <ul v-else-if="page && page.items.length > 0" class="items" :class="{ dense: element.attributes['@dense'] === true }">
      <li v-for="item in page.items" :key="JSON.stringify(item.address.steps.at(-1))">
        <ElementView :element="item.element" />
      </li>
    </ul>
    <p v-else-if="page" class="empty">No items.</p>
    <p v-if="page && (page.behind || page.missed)" class="query-marks" role="status">
      <span v-if="page.behind" class="behind" title="Its rows are being emitted again after a write (dataset.md DS-25.24)">May be behind</span>
      <span v-if="page.missed" class="missed" title="Some values could not be indexed, or rows were left out (dataset.md DS-25.13, DS-25.20)">May have missed some</span>
    </p>
    <p v-if="page && (page.next || page.previous)" class="pager">
      <button class="quiet" :disabled="!page.previous" @click="turn({ before: page.previous as string })">← previous</button>
      <button class="quiet" :disabled="!page.next" @click="turn({ after: page.next as string })">next →</button>
    </p>
    <p v-if="failure" class="failure">{{ failure }}</p>
  </div>
</template>

<style scoped>
.query-marks {
  display: flex;
  gap: 0.5rem;
  font-size: 0.75rem;
  margin: 0.25rem 0 0;
  color: var(--warn);
}
.search {
  width: 100%;
  margin-bottom: 0.25rem;
}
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
  padding: 0.375rem 0.125rem;
}
/* dense: close together, little room around each (dataset.md DS-23.20) */
.items.dense li {
  padding-block: 0.0625rem;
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
