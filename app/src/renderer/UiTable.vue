<script setup lang="ts">
import type { Element } from '@minderal/core'
import { computed, toRef } from 'vue'
import ElementView from './ElementView.vue'
import GenericElement from './GenericElement.vue'
import { useItems } from './useItems'

/**
 * Items in rows, their children in the columns the core gives (dataset.md DS-23.21). A cell stays empty
 * when its row leaves that child out.
 */
const props = defineProps<{ element: Element }>()
const { page, failure, turn } = useItems(toRef(props, 'element'))
const columns = computed(() => props.element.items?.columns ?? [])
const cell = (row: Element, key: string): Element | undefined => row.children.find((child) => child.key === key)
</script>

<template>
  <div class="table-wrap">
    <GenericElement v-if="page?.error" :element="page.error" />
    <table v-else>
      <thead>
        <tr>
          <th v-for="column in columns" :key="column.key">{{ column.header ?? '' }}</th>
        </tr>
      </thead>
      <tbody v-if="page">
        <tr v-for="item in page.items" :key="JSON.stringify(item.address.steps.at(-1))">
          <template v-if="item.element.ui === null">
            <td :colspan="columns.length"><ElementView :element="item.element" /></td>
          </template>
          <template v-else>
            <td v-for="column in columns" :key="column.key">
              <ElementView v-if="cell(item.element, column.key)" :element="cell(item.element, column.key) as Element" />
            </td>
          </template>
        </tr>
      </tbody>
    </table>
    <p v-if="page && (page.next || page.previous)" class="pager">
      <button class="quiet" :disabled="!page.previous" @click="turn({ before: page.previous as string })">← previous</button>
      <button class="quiet" :disabled="!page.next" @click="turn({ after: page.next as string })">next →</button>
    </p>
    <p v-if="failure" class="failure">{{ failure }}</p>
  </div>
</template>

<style scoped>
.table-wrap {
  overflow-x: auto;
}
table {
  border-collapse: collapse;
  font-size: 0.8125rem;
  width: 100%;
}
th,
td {
  border-bottom: 1px solid var(--border);
  padding: 0.3125rem 0.5rem;
  text-align: left;
}
th {
  color: var(--muted);
  font-weight: 600;
}
.pager {
  display: flex;
  gap: 0.375rem;
}
.failure {
  color: var(--danger);
  font-size: 0.75rem;
}
</style>
