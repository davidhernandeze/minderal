<script setup lang="ts">
import type { Element } from '@minderal/core'
import { computed, reactive } from 'vue'
import ElementView from './ElementView.vue'
import GenericElement from './GenericElement.vue'
import TreeOpen from './TreeOpen.vue'
import { useItems } from './useItems'

/**
 * One level of a tree: its nodes, a page at a time as items are, each its own part (dataset.md DS-23.23, DS-23.30). A
 * node a person opens shows its branches, and what it shows open. Which nodes are open is UI state (core-ui.md UI-4.5).
 */
const props = defineProps<{ holder: Element; depth: number }>()
const { page, failure, turn } = useItems(computed(() => props.holder))
const opened = reactive(new Set<string>())

const keyOf = (address: { steps: readonly unknown[] }): string => JSON.stringify(address.steps.at(-1))
function toggle(key: string): void {
  if (opened.has(key)) opened.delete(key)
  else opened.add(key)
}
/** The branches of a node, as the holder of the next level. */
const branchesOf = (node: Element): Element => ({ ...node, items: { address: node.node!.branches, page_size: 50 } })
</script>

<template>
  <div class="tree-level">
    <GenericElement v-if="page?.error" :element="page.error" />
    <ul v-else-if="page && page.items.length > 0" class="nodes" :role="depth === 0 ? 'tree' : 'group'">
      <li v-for="item in page.items" :key="keyOf(item.address)" role="treeitem" :aria-expanded="item.element.node && !item.element.node.leaf ? opened.has(keyOf(item.address)) : undefined">
        <div class="node">
          <button
            v-if="item.element.node && (!item.element.node.leaf || item.element.node.expanded)"
            class="toggle quiet"
            :aria-label="opened.has(keyOf(item.address)) ? 'Close' : 'Open'"
            @click="toggle(keyOf(item.address))"
          >
            {{ opened.has(keyOf(item.address)) ? '▾' : '▸' }}
          </button>
          <span v-else class="toggle-space" />
          <ElementView :element="item.element" />
        </div>
        <div v-if="item.element.node && opened.has(keyOf(item.address))" class="inside">
          <TreeOpen v-if="item.element.node.expanded" :address="item.element.node.expanded" />
          <TreeLevel v-if="!item.element.node.leaf" :holder="branchesOf(item.element)" :depth="depth + 1" />
        </div>
      </li>
    </ul>
    <p v-else-if="page && depth === 0" class="empty">No nodes.</p>
    <p v-if="page && (page.next || page.previous)" class="pager">
      <button class="quiet" :disabled="!page.previous" @click="turn({ before: page.previous as string })">← previous</button>
      <button class="quiet" :disabled="!page.next" @click="turn({ after: page.next as string })">next →</button>
    </p>
    <p v-if="failure" class="failure">{{ failure }}</p>
  </div>
</template>

<style scoped>
.nodes {
  list-style: none;
  margin: 0;
  padding: 0;
}
.node {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  padding: 0.125rem 0;
}
.toggle,
.toggle-space {
  width: 1.5rem;
  flex: 0 0 1.5rem;
  padding: 0;
  text-align: center;
}
.inside {
  margin-left: 1.5rem;
  border-left: 1px solid var(--border);
  padding-left: 0.5rem;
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
