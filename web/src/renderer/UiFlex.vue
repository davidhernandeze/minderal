<script setup lang="ts">
import type { Element } from '@minderal/core'
import { computed } from 'vue'
import ElementView from './ElementView.vue'
import FlexListItems from './FlexListItems.vue'

/**
 * A flex (dataset.md DS-23.72, core-ui.md UI-6.7): its children one after another, in their order, each as wide as it
 * needs up to `@item_max_width`, its text cut past it. This core UI lays them out itself, by the space its container
 * gives: wrapping, on as many lines as that takes, scrolling down past its height; not wrapping, on one line that grows
 * across, scrolling across past its width. A list among its children stands as its items, in its place.
 */
const props = defineProps<{ element: Element }>()
const number = (name: string, fallback: number | null): number | null => {
  const value = props.element.attributes[name]
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}
const wrap = computed(() => props.element.attributes['@wrap'] !== false)
const max = computed(() => number('@item_max_width', null))
const JUSTIFY: Record<string, string> = { start: 'flex-start', center: 'center', end: 'flex-end' }
const style = computed(() => ({
  flexWrap: wrap.value ? ('wrap' as const) : ('nowrap' as const),
  gap: `${number('@gap', 0.5)}rem`,
  justifyContent: JUSTIFY[String(props.element.attributes['@align'])] ?? 'flex-start',
  overflowX: wrap.value ? ('hidden' as const) : ('auto' as const),
  overflowY: wrap.value ? ('auto' as const) : ('hidden' as const),
}))
</script>

<template>
  <div class="flex" :class="{ wrap }" :style="style">
    <template v-for="child in element.children" :key="child.key ?? ''">
      <FlexListItems v-if="child.items !== undefined" :element="child" :max="max" />
      <div v-else class="item" :data-key="child.key ?? undefined" :style="max === null ? {} : { maxWidth: `${max}rem` }">
        <ElementView :element="child" />
      </div>
    </template>
  </div>
</template>

<style scoped>
/* as large as the cell it stands in, which sets its size */
.flex {
  display: flex;
  align-items: center;
  align-content: flex-start;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
}
.item {
  display: flex;
  flex: 0 0 auto;
  min-width: 0;
}
</style>
