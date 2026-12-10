<script setup lang="ts">
import { SPACING, type Cell, type Element } from '@minderal/core'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import ElementView from './ElementView.vue'

/**
 * A grid, drawn with CSS grid from the output of the calculator (core-ui.md §6, dataset.md DS-23.50). It
 * places nothing by itself: each child goes to the cells the output gives it (UI-6.1), and its content
 * fills it (DS-23.34). Fixed children lie on an overlay that does not scroll, and lets input through where
 * none is (UI-6.4).
 */
const props = defineProps<{ element: Element }>()

const layout = computed(() => props.element.layout)
/** A grid that folds and did (dataset.md DS-23.70): one column, its children as wide as it. */
const folded = computed(() => {
  const tracks = layout.value?.x_tracks
  return props.element.attributes['@fold'] === true && (tracks === 1 || (Array.isArray(tracks) && tracks.length === 1))
})
/**
 * Folded with `@fold_toggle` (DS-23.70): its children behind a chevron, an icon button alone, closed at first; opened,
 * one under another in a panel below it, over what follows. Whether it is open is UI state of this view, never written.
 */
const toggled = computed(() => folded.value && props.element.attributes['@fold_toggle'] === true)
/** A row of buttons that folds, across: each its own width, at the end of its cell, so the row stands at the end of its line. */
const buttonRow = computed(() => !folded.value && props.element.attributes['@fold_toggle'] === true)
const unfolded = ref(false)
/** The panel, drawn over the page so nothing around the chevron clips it, below it and aligned to its end. */
const chevron = ref<HTMLButtonElement>()
const menuPlace = ref<Record<string, string>>({})
/** Where the panel is drawn: the view of the app, whose theme it takes (core-ui.md UI-2.3); the page while there is none. */
const menuHost = ref<HTMLElement>()
function placeMenu(): void {
  const box = chevron.value?.getBoundingClientRect()
  if (box === undefined) return
  // as tall as its buttons, as wide as 18 rem but never past the window, and scrolling past the window's bottom
  const right = Math.max(8, window.innerWidth - box.right)
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
  menuPlace.value = {
    top: `${box.bottom + 4}px`,
    right: `${right}px`,
    width: `${Math.min(18 * rem, window.innerWidth - right - 8)}px`,
    height: 'auto',
    maxHeight: `${Math.max(0, window.innerHeight - box.bottom - 12)}px`,
    overflowY: 'auto',
  }
}
function toggleMenu(): void {
  menuHost.value = (chevron.value?.closest('.app-view') as HTMLElement | null) ?? undefined
  unfolded.value = !unfolded.value
  if (unfolded.value) placeMenu()
}
/** A click elsewhere, Escape, or a run from one of its buttons closes it. */
function outside(event: Event): void {
  const target = event.target as Node | null
  if (target !== null && (chevron.value?.contains(target) === true || menu.value?.contains(target) === true)) return
  unfolded.value = false
}
function escape(event: KeyboardEvent): void {
  if (event.key === 'Escape') unfolded.value = false
}
const menu = ref<HTMLElement>()
watch(unfolded, (open) => {
  for (const [name, listener] of [['pointerdown', outside], ['keydown', escape], ['resize', placeMenu]] as const) {
    if (open) window.addEventListener(name, listener as EventListener)
    else window.removeEventListener(name, listener as EventListener)
  }
})
onBeforeUnmount(() => {
  for (const [name, listener] of [['pointerdown', outside], ['keydown', escape], ['resize', placeMenu]] as const) window.removeEventListener(name, listener as EventListener)
})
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
/** A child that scrolls down, on an axis that grows, is as tall as its `@height` and scrolls what is more (DS-23.46). */
function held(child: Element): Record<string, string> {
  const height = child.attributes['@height']
  return Array.isArray(layout.value?.y_tracks) && child.attributes['@scroll_y'] === true && typeof height === 'number' ? { height: `${height}rem` } : {}
}
const overlayStyle = computed(() => ({
  gridTemplateColumns: `repeat(${attributes.value['@x_fixed_slots'] ?? 12}, minmax(0, 1fr))`,
  gridTemplateRows: `repeat(${attributes.value['@y_fixed_slots'] ?? 12}, minmax(0, 1fr))`,
}))
</script>

<template>
  <div ref="frame" class="grid-frame" :class="{ folded, toggled, unfolded: toggled && unfolded, 'button-row': buttonRow }" :data-grid="element.key ?? undefined" :style="frameStyle">
    <button v-if="toggled" ref="chevron" type="button" class="fold-toggle" :aria-expanded="unfolded" :aria-label="unfolded ? 'Hide' : 'Show more'" :title="unfolded ? 'Hide' : 'Show more'" @click.stop="toggleMenu">
      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 6l4.5 4.5L12.5 6" /></svg>
    </button>
    <Teleport :to="menuHost ?? 'body'" :disabled="!toggled">
    <div v-show="!toggled || unfolded" ref="menu" class="grid" :class="{ barless, 'fold-menu': toggled }" :style="toggled ? { ...gridStyle, ...menuPlace } : gridStyle">
      <div v-if="content" class="cell content-cell" :class="{ 'grows-y': scrollY }">
        <ElementView :element="content" />
      </div>
      <div v-for="child in placed" :key="child.key ?? ''" class="cell" :data-cell="child.key ?? undefined" :style="{ ...place(layout?.children[child.key ?? '']), ...held(child) }">
        <ElementView :element="child" />
      </div>
    </div>
    </Teleport>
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
/* folded behind a chevron (dataset.md DS-23.70): an icon button alone at the end of its cell, turned up while open;
   opened, its children in a panel below it, aligned to its end, over what follows */
.toggled {
  display: flex;
  align-items: center;
  justify-content: flex-end;
}
.fold-toggle {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0.25rem;
  font-size: 1em;
  line-height: 1;
  color: var(--icon, var(--muted));
  background: none;
  border: none;
  border-radius: 0.375rem;
  cursor: pointer;
}
.fold-menu {
  position: fixed;
  z-index: 3000;
  padding: 0.5rem;
  background: var(--bg);
  border: 1px solid var(--border);
  border-radius: 0.5rem;
  box-shadow: 0 0.25rem 1rem rgb(0 0 0 / 0.15);
}
.fold-toggle:hover {
  color: var(--icon-hover, var(--text));
}
.fold-toggle svg {
  width: 1.1em;
  height: 1.1em;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
  transition: transform 0.15s;
}
.unfolded .fold-toggle svg {
  transform: rotate(180deg);
}
/* folded (dataset.md DS-23.70): one under another, each button as wide as the column, its text centered; an item
   stands in a grid of its own, so the button is further in */
.folded > .grid > .cell :deep(.ui-button),
.folded > .grid > .cell :deep(.invite),
.folded > .grid > .cell :deep(.invite > .start),
.fold-menu > .cell :deep(.ui-button),
.fold-menu > .cell :deep(.invite),
.fold-menu > .cell :deep(.invite > .start) {
  width: 100%;
}
/* across, each button its own width, at the end of its cell: the row stands at the end of its line */
.button-row > .grid > .cell :deep(.content-cell),
.button-row > .grid > .cell :deep(.invite) {
  display: flex;
  justify-content: flex-end;
}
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
/* a content that scrolls down is as tall as it takes, at least what one sees: never pressed into it (DS-23.46) */
.grows-y > :deep(.element > .grid-frame) {
  height: auto;
  min-height: 100%;
  display: flex;
  flex-direction: column;
}
.grows-y > :deep(.element > .grid-frame > .grid) {
  height: auto;
  flex: 1 0 auto;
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
  /* over what it lies on, the lines a person drags between panes too (DS-23.59), under a menu (3000) */
  z-index: 10;
  display: grid;
  pointer-events: none;
}
.fixed {
  pointer-events: auto;
}
</style>
