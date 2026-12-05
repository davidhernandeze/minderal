<script setup lang="ts">
import { SPACING, type Cell, type Element } from '@minderal/core'
import { computed, ref, watch } from 'vue'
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
/** It scrolls the same, with no scrollbar shown (dataset.md DS-23.46). */
const barless = computed(() => attributes.value['@scrollbar_hidden'] === true)

/**
 * A resizable grid (dataset.md DS-23.59): a person drags the lines between its divided columns and lines. How far is UI
 * state (core-ui.md UI-4.5): kept by this browser for the grid, its thing and its counts, never in the dataset.
 */
const resizable = computed(() => attributes.value['@resizable'] === true && content.value === undefined)
const counts = computed(() => ({ x: typeof layout.value?.x_tracks === 'number' ? layout.value.x_tracks : 0, y: typeof layout.value?.y_tracks === 'number' ? layout.value.y_tracks : 0 }))
const splitKey = computed(() => `minderal-app:split:${props.element.thing?.kind === 'neuron' ? props.element.thing.id : ''}:${props.element.key ?? ''}:${counts.value.x}x${counts.value.y}`)
const shares = ref<{ x: number[]; y: number[] }>({ x: [], y: [] })
const even = (count: number): number[] => Array.from({ length: count }, () => 1 / count)
function loadShares(): void {
  const fallback = { x: even(counts.value.x), y: even(counts.value.y) }
  try {
    const kept = JSON.parse(localStorage.getItem(splitKey.value) ?? 'null') as { x: number[]; y: number[] } | null
    shares.value = kept !== null && kept.x?.length === counts.value.x && kept.y?.length === counts.value.y ? kept : fallback
  } catch {
    shares.value = fallback
  }
}
watch(splitKey, loadShares, { immediate: true })
/**
 * The lines a person drags: after each column and line but the last, where they end now, along each track of the
 * other axis that no cell spans across them, as a cell over two columns has no line through it.
 */
const lines = computed(() => {
  if (!resizable.value) return []
  const cells = Object.values(layout.value?.children ?? {})
  const found: { axis: 'x' | 'y'; index: number; at: number; from: number; to: number }[] = []
  for (const axis of ['x', 'y'] as const) {
    const other = axis === 'x' ? 'y' : 'x'
    let at = 0
    shares.value[axis].slice(0, -1).forEach((share, index) => {
      at += share
      let from = 0
      shares.value[other].forEach((length, track) => {
        const crossed = cells.some((cell) => {
          const start = axis === 'x' ? cell.x : cell.y
          const span = axis === 'x' ? cell.x_span : cell.y_span
          const on = axis === 'x' ? cell.y : cell.x
          const onSpan = axis === 'x' ? cell.y_span : cell.x_span
          return start <= index && start + span > index + 1 && on <= track && on + onSpan > track
        })
        if (!crossed) found.push({ axis, index, at, from, to: from + length })
        from += length
      })
    })
  }
  return found
})
const frame = ref<HTMLElement>()
/** Never wider than its `@max_width`, centered across where it stands (dataset.md DS-23.64). */
const frameStyle = computed(() => {
  const most = attributes.value['@max_width']
  return typeof most === 'number' ? { maxWidth: `${most}rem`, marginInline: 'auto' } : undefined
})
function drag(event: PointerEvent, axis: 'x' | 'y', index: number): void {
  const box = frame.value?.getBoundingClientRect()
  if (box === undefined) return
  const handle = event.currentTarget as HTMLElement
  handle.setPointerCapture(event.pointerId)
  const move = (moved: PointerEvent): void => {
    const length = axis === 'x' ? box.width : box.height
    const offset = ((axis === 'x' ? moved.clientX - box.left : moved.clientY - box.top) / length) as number
    const next = [...shares.value[axis]]
    const before = next.slice(0, index).reduce((sum, one) => sum + one, 0)
    const pair = (next[index] ?? 0) + (next[index + 1] ?? 0)
    // neither side goes below a tenth of the whole
    const first = Math.min(Math.max(offset - before, 0.1), pair - 0.1)
    next[index] = first
    next[index + 1] = pair - first
    shares.value = { ...shares.value, [axis]: next }
  }
  const done = (): void => {
    handle.removeEventListener('pointermove', move)
    handle.removeEventListener('pointerup', done)
    handle.removeEventListener('pointercancel', done)
    try {
      localStorage.setItem(splitKey.value, JSON.stringify(shares.value))
    } catch {
      // without storage, the split lasts until the page reloads
    }
  }
  handle.addEventListener('pointermove', move)
  handle.addEventListener('pointerup', done)
  handle.addEventListener('pointercancel', done)
}

/** A divided axis shares the length less its gaps; an axis that grows has tracks of at least their least length (UI-6.2, UI-6.5). */
function tracks(value: number | readonly (number | 'fill')[] | undefined, split?: readonly number[]): string {
  if (value === undefined) return 'minmax(0, 1fr)'
  if (typeof value === 'number' && split !== undefined && split.length === value) return split.map((share) => `minmax(0, ${share}fr)`).join(' ')
  if (typeof value === 'number') return `repeat(${value}, minmax(0, 1fr))`
  // a track that fills takes what the others leave (DS-23.44)
  return value.length === 0 ? 'none' : value.map((least) => (least === 'fill' ? 'minmax(0, 1fr)' : `minmax(${least}rem, auto)`)).join(' ')
}

const gridStyle = computed(() => {
  const output = layout.value
  // the theme's standard padding, which the core laid out inside (dataset.md DS-23.54)
  const sides = attributes.value['@padding']
  const across = sides === 'x' || sides === 'both' ? SPACING['@padding_x'] : 0
  const down = sides === 'y' || sides === 'both' ? SPACING['@padding_y'] : 0
  const padding = across === 0 && down === 0 ? undefined : `${down}rem ${across}rem`
  // where children and content stand in their cells (dataset.md DS-23.55)
  const alignment = { justifyItems: align(attributes.value['@align_x']), alignItems: align(attributes.value['@align_y']) }
  // a content that scrolls has no limit on that axis, and is at least what the grid shows (DS-23.46)
  if (content.value !== undefined) {
    return {
      gridTemplateColumns: scrollX.value ? 'minmax(100%, max-content)' : 'minmax(0, 1fr)',
      gridTemplateRows: scrollY.value ? 'minmax(100%, max-content)' : 'minmax(0, 1fr)',
      overflowX: scrollX.value ? 'auto' : 'hidden',
      overflowY: scrollY.value ? 'auto' : 'hidden',
      padding,
      ...alignment,
    } as const
  }
  return {
    gridTemplateColumns: tracks(output?.x_tracks, resizable.value ? shares.value.x : undefined),
    gridTemplateRows: tracks(output?.y_tracks, resizable.value ? shares.value.y : undefined),
    gap: `${typeof attributes.value['@gap'] === 'number' ? attributes.value['@gap'] : 1}rem`,
    overflowX: scrollX.value ? 'auto' : 'hidden',
    overflowY: scrollY.value ? 'auto' : 'hidden',
    padding,
    ...alignment,
  } as const
})

/** An alignment as CSS: one of its four options, or stretch, its default. */
function align(value: unknown): 'start' | 'center' | 'end' | 'stretch' {
  return value === 'start' || value === 'center' || value === 'end' ? value : 'stretch'
}

const place = (cell: Cell | undefined) => (cell === undefined ? {} : { gridColumn: `${cell.x + 1} / span ${cell.x_span}`, gridRow: `${cell.y + 1} / span ${cell.y_span}` })
const overlayStyle = computed(() => ({
  gridTemplateColumns: `repeat(${attributes.value['@x_fixed_slots'] ?? 12}, minmax(0, 1fr))`,
  gridTemplateRows: `repeat(${attributes.value['@y_fixed_slots'] ?? 12}, minmax(0, 1fr))`,
}))
</script>

<template>
  <div ref="frame" class="grid-frame" :data-grid="element.key ?? undefined" :style="frameStyle">
    <div class="grid" :class="{ barless }" :style="gridStyle">
      <div v-if="content" class="cell content-cell" :class="{ 'grows-y': scrollY }">
        <ElementView :element="content" />
      </div>
      <div v-for="child in placed" :key="child.key ?? ''" class="cell" :data-cell="child.key ?? undefined" :style="place(layout?.children[child.key ?? ''])">
        <ElementView :element="child" />
      </div>
    </div>
    <div
      v-for="line in lines"
      :key="`${line.axis}${line.index}:${line.from}`"
      class="split-line"
      :class="line.axis"
      :style="
        line.axis === 'x'
          ? { left: `${line.at * 100}%`, top: `${line.from * 100}%`, height: `${(line.to - line.from) * 100}%` }
          : { top: `${line.at * 100}%`, left: `${line.from * 100}%`, width: `${(line.to - line.from) * 100}%` }
      "
      role="separator"
      :aria-orientation="line.axis === 'x' ? 'vertical' : 'horizontal'"
      @pointerdown.prevent="drag($event, line.axis, line.index)"
    />
    <div v-if="element.fixed && element.fixed.length > 0" class="overlay" :style="overlayStyle">
      <div v-for="child in element.fixed" :key="child.key ?? ''" class="cell fixed" :data-fixed="child.key ?? undefined" :style="place(layout?.fixed[child.key ?? ''])">
        <ElementView :element="child" />
      </div>
    </div>
  </div>
</template>

<style scoped>
/* scrolls by touch, wheel or keys, with no scrollbar (dataset.md DS-23.46) */
.grid.barless {
  scrollbar-width: none;
}
.grid.barless::-webkit-scrollbar {
  display: none;
}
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
/* a content that scrolls down has no limit down (dataset.md DS-23.46): a grid it is takes the height it needs, at
   least what the grid shows, so what is longer scrolls rather than squeezes */
.grows-y > :deep(.element > .grid-frame) {
  height: auto;
  min-height: 100%;
  display: flex;
  flex-direction: column;
}
.grows-y > :deep(.element > .grid-frame > .grid) {
  flex: 1 0 auto;
  height: auto;
}
/* the lines a person drags between the columns and lines of a resizable grid: thin, wider to grab */
.split-line {
  position: absolute;
  z-index: 2;
  touch-action: none;
}
.split-line::after {
  content: '';
  position: absolute;
  background: var(--border);
}
.split-line.x {
  width: 9px;
  margin-left: -4px;
  cursor: col-resize;
}
.split-line.x::after {
  left: 4px;
  top: 0;
  bottom: 0;
  width: 1px;
}
.split-line.y {
  height: 9px;
  margin-top: -4px;
  cursor: row-resize;
}
.split-line.y::after {
  top: 4px;
  left: 0;
  right: 0;
  height: 1px;
}
.split-line:hover::after {
  background: var(--accent, #7fa6ff);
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
