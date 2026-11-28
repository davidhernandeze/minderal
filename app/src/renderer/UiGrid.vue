<script setup lang="ts">
import type { Cell, Element } from '@minderal/core'
import { computed } from 'vue'
import ElementView from './ElementView.vue'

/**
 * A grid, drawn with CSS grid from the output of the calculator (core-ui.md §6, dataset.md DS-23.50). It
 * places nothing by itself: each child goes to the cells the output gives it (UI-6.1), and its content
 * fills it (DS-23.34). Fixed children lie on an overlay that does not scroll, and lets input through where
 * none is (UI-6.4).
 */
const props = defineProps<{ element: Element }>()

const layout = computed(() => props.element.layout)
const attributes = computed(() => props.element.attributes)
const placed = computed(() => props.element.children.filter((child) => child.key !== null && layout.value?.children[child.key] !== undefined))
/** The content: the one child the output gives no cells, which fills the grid. */
const content = computed(() => props.element.children.find((child) => child.key === null || layout.value?.children[child.key] === undefined))
const scrollX = computed(() => attributes.value['@scroll_x'] === true)
const scrollY = computed(() => attributes.value['@scroll_y'] === true)

/** A divided axis shares the length less its gaps; an axis that grows has tracks of at least their least length (UI-6.2, UI-6.5). */
function tracks(value: number | readonly number[] | undefined): string {
  if (value === undefined) return 'minmax(0, 1fr)'
  if (typeof value === 'number') return `repeat(${value}, minmax(0, 1fr))`
  return value.length === 0 ? 'none' : value.map((least) => `minmax(${least}rem, auto)`).join(' ')
}

const gridStyle = computed(() => {
  const output = layout.value
  // a content that scrolls has no limit on that axis, and is at least what the grid shows (DS-23.46)
  if (content.value !== undefined) {
    return {
      gridTemplateColumns: scrollX.value ? 'minmax(100%, max-content)' : 'minmax(0, 1fr)',
      gridTemplateRows: scrollY.value ? 'minmax(100%, max-content)' : 'minmax(0, 1fr)',
      overflowX: scrollX.value ? 'auto' : 'hidden',
      overflowY: scrollY.value ? 'auto' : 'hidden',
    } as const
  }
  return {
    gridTemplateColumns: tracks(output?.x_tracks),
    gridTemplateRows: tracks(output?.y_tracks),
    gap: `${typeof attributes.value['@gap'] === 'number' ? attributes.value['@gap'] : 1}rem`,
    overflowX: scrollX.value ? 'auto' : 'hidden',
    overflowY: scrollY.value ? 'auto' : 'hidden',
  } as const
})

const place = (cell: Cell | undefined) => (cell === undefined ? {} : { gridColumn: `${cell.x + 1} / span ${cell.x_span}`, gridRow: `${cell.y + 1} / span ${cell.y_span}` })
const overlayStyle = computed(() => ({
  gridTemplateColumns: `repeat(${attributes.value['@x_fixed_slots'] ?? 12}, minmax(0, 1fr))`,
  gridTemplateRows: `repeat(${attributes.value['@y_fixed_slots'] ?? 12}, minmax(0, 1fr))`,
}))
</script>

<template>
  <div class="grid-frame" :data-grid="element.key ?? undefined">
    <div class="grid" :style="gridStyle">
      <div v-if="content" class="cell content-cell">
        <ElementView :element="content" />
      </div>
      <div v-for="child in placed" :key="child.key ?? ''" class="cell" :data-cell="child.key ?? undefined" :style="place(layout?.children[child.key ?? ''])">
        <ElementView :element="child" />
      </div>
    </div>
    <div v-if="element.fixed && element.fixed.length > 0" class="overlay" :style="overlayStyle">
      <div v-for="child in element.fixed" :key="child.key ?? ''" class="cell fixed" :data-fixed="child.key ?? undefined" :style="place(layout?.fixed[child.key ?? ''])">
        <ElementView :element="child" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.grid-frame {
  position: relative;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
}
.grid {
  display: grid;
  width: 100%;
  height: 100%;
  box-sizing: border-box;
  align-content: start;
  justify-content: start;
}
.cell {
  min-width: 0;
  min-height: 0;
}
.content-cell {
  display: flex;
  flex-direction: column;
}
/* fixed children: an overlay of the area the grid shows, over what it holds, the later over the earlier (UI-6.4) */
.overlay {
  position: absolute;
  inset: 0;
  display: grid;
  pointer-events: none;
}
.fixed {
  pointer-events: auto;
}
</style>
