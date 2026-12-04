<script setup lang="ts">
import type { Element } from '@minderal/core'
import { onBeforeUnmount, provide, ref } from 'vue'
import InspectorPanel from './inspector/InspectorPanel.vue'
import AppView from './renderer/AppView.vue'
import { elementMapKey } from './renderer/inspector'
import { useDataset } from './useDataset'

/**
 * Minderal in this browser: its dataset's app, filling the window. A development build also offers the inspector beside
 * it, whose divider is dragged to try other sizes; with Pick on, a click picks the element under it.
 */
const { core, error, startOver } = useDataset()
const develop = import.meta.env.DEV
const inspecting = ref(false)
const picking = ref(false)
const picked = ref<Element>()
const elements = new WeakMap<globalThis.Element, Element>()
provide(elementMapKey, elements)

function pick(event: MouseEvent): void {
  if (!picking.value) return
  let node = event.target instanceof globalThis.Element ? event.target : null
  while (node !== null && !elements.has(node)) node = node.parentElement
  if (node === null) return
  event.preventDefault()
  event.stopPropagation()
  picked.value = elements.get(node)
}

/** The width of the app beside the inspector, in px, kept on this device. */
const KEY = 'minderal-web:split'
const split = ref(Number(stored(KEY)) || 900)
const dragging = ref(false)
const container = ref<HTMLElement>()
function startDrag(event: PointerEvent): void {
  dragging.value = true
  ;(event.target as HTMLElement).setPointerCapture(event.pointerId)
}
function drag(event: PointerEvent): void {
  if (!dragging.value || container.value === undefined) return
  const box = container.value.getBoundingClientRect()
  split.value = Math.min(Math.max(event.clientX - box.left, 240), box.width - 200)
}
function stopDrag(): void {
  if (!dragging.value) return
  dragging.value = false
  store(KEY, String(Math.round(split.value)))
}
function stored(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function store(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {
    // a convenience: without storage the divider starts where it was
  }
}
onBeforeUnmount(stopDrag)
</script>

<template>
  <section class="web">
    <p v-if="develop" class="bar">
      <span v-if="core" class="mono muted">{{ core.datasetId.slice(0, 8) }}</span>
      <span class="spacer" />
      <label class="check"><input v-model="inspecting" type="checkbox" /> Inspect</label>
      <label v-if="inspecting" class="check"><input v-model="picking" type="checkbox" /> Pick an element</label>
      <button class="quiet" @click="startOver">Start over</button>
    </p>
    <p v-if="error" class="error">{{ error }}</p>
    <div
      v-if="core"
      ref="container"
      class="split"
      :class="{ picking, dragging }"
      :style="{ gridTemplateColumns: inspecting ? `${split}px 10px minmax(200px, 1fr)` : '1fr' }"
    >
      <div class="stage" @click.capture="pick">
        <AppView :key="core.datasetId" :core="core" />
      </div>
      <template v-if="inspecting">
        <div class="divider" role="separator" aria-orientation="vertical" title="Drag to resize" @pointerdown="startDrag" @pointermove="drag" @pointerup="stopDrag" @pointercancel="stopDrag" />
        <InspectorPanel :key="core.datasetId" :core="core" :element="picked" />
      </template>
    </div>
    <p v-else-if="!error" class="center muted">Opening…</p>
  </section>
</template>

<style scoped>
.web {
  display: flex;
  flex-direction: column;
  height: 100vh;
}
.bar {
  display: flex;
  gap: 12px;
  align-items: center;
  margin: 0;
  padding: 6px 16px;
  font-size: 12px;
  border-bottom: 1px solid var(--border);
}
.spacer {
  flex: 1;
}
.split {
  flex: 1;
  min-height: 0;
  display: grid;
}
.stage {
  min-height: 0;
  min-width: 0;
  overflow: auto;
}
.picking .stage {
  cursor: crosshair;
}
.divider {
  cursor: col-resize;
  background: var(--border);
  touch-action: none;
}
.divider:hover,
.dragging .divider {
  background: var(--accent, #7fa6ff);
}
.dragging {
  user-select: none;
}
.error {
  color: var(--danger);
  padding: 0 16px;
}
.center {
  text-align: center;
  margin-top: 20vh;
}
</style>
