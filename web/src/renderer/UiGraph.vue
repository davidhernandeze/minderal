<script setup lang="ts">
import type { Element } from '@minderal/core'
import { computed, onBeforeUnmount, ref } from 'vue'
import { useRenderer } from './context'
import Emoji from './Emoji.vue'

/**
 * A graph (dataset.md DS-23.69): its center in the middle and its nodes around it, each linked to it, spread evenly on a
 * circle, each its icon and its whole name, which a click opens. The circle grows with the nodes, so each has the space it
 * takes, in rem, whatever the base size. It stands centered in its box, which never scrolls: a person moves it freely
 * inside, holding the right button of a mouse, or two fingers on a touch screen, one finger scrolling the page as ever. With `@presence`, a node that has a `node_id` shows whether it is
 * online and whether it publishes, as the core knows from the channel (core-ui.md UI-7.2), drawn again as that changes.
 */
interface GraphNode {
  readonly id: string
  readonly name: string
  readonly icon?: string
  readonly node_id?: string
}
const props = defineProps<{ element: Element }>()
const { core, openNeuron } = useRenderer()
const graph = computed(() => {
  const value = props.element.attributes['@graph'] as { center?: GraphNode | null; nodes?: GraphNode[] } | null | undefined
  return { center: value?.center ?? null, nodes: Array.isArray(value?.nodes) ? value.nodes : [] }
})
const presence = computed(() => props.element.attributes['@presence'] === true)
const tick = ref(0)
const stop = core.cluster.subscribe(() => (tick.value += 1))
onBeforeUnmount(stop)

/**
 * Where the graph stands in its box, in px from centered: (0, 0) until a person moves it. The right button of a mouse,
 * or two fingers, by the point between them, hold it and move it; its menu does not open there. It moves no further than
 * keeps its center in the box.
 */
const box = ref<HTMLElement>()
const pan = ref({ x: 0, y: 0 })
const dragging = ref(false)
let from: { x: number; y: number; pan: { x: number; y: number } } | undefined
function grab(event: PointerEvent): void {
  if (event.button !== 2 || event.pointerType === 'touch') return
  event.preventDefault()
  from = { x: event.clientX, y: event.clientY, pan: { ...pan.value } }
  dragging.value = true
  box.value?.setPointerCapture(event.pointerId)
}
function moveTo(x: number, y: number): void {
  if (from === undefined || box.value === undefined) return
  const half = { x: box.value.clientWidth / 2, y: box.value.clientHeight / 2 }
  const clamp = (value: number, limit: number): number => Math.max(-limit, Math.min(limit, value))
  pan.value = { x: clamp(from.pan.x + x - from.x, half.x), y: clamp(from.pan.y + y - from.y, half.y) }
}
function move(event: PointerEvent): void {
  if (event.pointerType !== 'touch') moveTo(event.clientX, event.clientY)
}
/** Two fingers: the point between them holds the graph; one finger is the page's, to scroll. */
const between = (touches: TouchList): { x: number; y: number } => ({ x: (touches[0]!.clientX + touches[1]!.clientX) / 2, y: (touches[0]!.clientY + touches[1]!.clientY) / 2 })
function touchStart(event: TouchEvent): void {
  if (event.touches.length !== 2) return
  event.preventDefault()
  const point = between(event.touches)
  from = { ...point, pan: { ...pan.value } }
  dragging.value = true
}
function touchMove(event: TouchEvent): void {
  if (event.touches.length !== 2 || from === undefined) return
  event.preventDefault()
  const point = between(event.touches)
  moveTo(point.x, point.y)
}
function touchEnd(event: TouchEvent): void {
  if (event.touches.length >= 2) return
  from = undefined
  dragging.value = false
}
function drop(event: PointerEvent): void {
  if (from === undefined) return
  from = undefined
  dragging.value = false
  if (box.value?.hasPointerCapture(event.pointerId) === true) box.value.releasePointerCapture(event.pointerId)
}

/** A node as it is drawn, at most, in rem: its name whole, on one line, and the space around it. */
const NODE_WIDTH = 11
const NODE_HEIGHT = 2.5
/** The graph's size in rem: a circle long enough for each node to take its width along it, and the nodes around it. */
const size = computed(() => {
  const count = graph.value.nodes.length
  const radius = Math.max(6, (count * NODE_WIDTH) / (2 * Math.PI))
  return { radius, width: 2 * radius + NODE_WIDTH + 2, height: 2 * radius + NODE_HEIGHT + 2 }
})
/** Each node at its place on the circle, in rem from the graph's top left, from the top, clockwise. */
const placed = computed(() => {
  void tick.value
  const count = graph.value.nodes.length
  const { radius, width, height } = size.value
  return graph.value.nodes.map((node, index) => {
    const angle = -Math.PI / 2 + (2 * Math.PI * index) / Math.max(count, 1)
    const known = node.node_id !== undefined && core.cluster.nodes.some((one) => one.id === node.node_id)
    return {
      ...node,
      x: width / 2 + radius * Math.cos(angle),
      y: height / 2 + radius * Math.sin(angle),
      status: !presence.value || node.node_id === undefined ? undefined : { online: known && core.cluster.isOnline(node.node_id), publisher: core.cluster.publisher?.id === node.node_id },
    }
  })
})
</script>

<template>
  <div
    ref="box"
    class="graph"
    :class="{ dragging }"
    role="group"
    :aria-label="graph.center?.name ?? 'Graph'"
    @pointerdown="grab"
    @pointermove="move"
    @pointerup="drop"
    @pointercancel="drop"
    @touchstart="touchStart"
    @touchmove="touchMove"
    @touchend="touchEnd"
    @touchcancel="touchEnd"
    @contextmenu.prevent
  >
    <div class="canvas" :style="{ width: `${size.width}rem`, height: `${size.height}rem`, transform: `translate(calc(-50% + ${pan.x}px), calc(-50% + ${pan.y}px))` }">
    <svg class="links" :viewBox="`0 0 ${size.width} ${size.height}`" aria-hidden="true">
      <line v-for="node in placed" :key="node.id" :x1="size.width / 2" :y1="size.height / 2" :x2="node.x" :y2="node.y" :class="{ online: node.status?.online }" />
    </svg>
    <button v-if="graph.center" type="button" class="node center" :style="{ left: `${size.width / 2}rem`, top: `${size.height / 2}rem` }" :title="graph.center.name" @click="openNeuron(graph.center.id)">
      <Emoji :name="graph.center.icon" /><span class="name">{{ graph.center.name }}</span>
    </button>
    <button
      v-for="node in placed"
      :key="node.id"
      type="button"
      class="node"
      :class="{ online: node.status?.online, offline: node.status !== undefined && !node.status.online }"
      :style="{ left: `${node.x}rem`, top: `${node.y}rem` }"
      :title="node.name"
      :data-node="node.node_id"
      :data-online="node.status?.online"
      @click="openNeuron(node.id)"
    >
      <span v-if="node.status" class="dot" aria-hidden="true" />
      <Emoji :name="node.icon" /><span class="name">{{ node.name }}</span>
      <span v-if="node.status?.publisher" class="publisher">Publisher</span>
    </button>
    </div>
    <p v-if="graph.nodes.length === 0" class="empty">No nodes yet.</p>
  </div>
</template>

<style scoped>
/* as large as its cell, never scrolling: the canvas centered, moved by a person within it; one finger scrolls the page,
   two move the graph, and pinching does not zoom the page there */
.graph {
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 12rem;
  overflow: hidden;
  touch-action: pan-x pan-y;
  /* where it may be moved, just visible */
  border: 1px solid color-mix(in srgb, var(--border) 40%, transparent);
  border-radius: 0.5rem;
}
.graph.dragging {
  cursor: grabbing;
}
.canvas {
  position: absolute;
  top: 50%;
  left: 50%;
}
.links {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.links line {
  stroke: var(--border);
  stroke-width: 0.4;
  vector-effect: non-scaling-stroke;
}
.links line.online {
  stroke: var(--ok, #2f7d4f);
}
.node {
  position: absolute;
  transform: translate(-50%, -50%);
  display: inline-flex;
  align-items: center;
  gap: 0.3em;
  padding: 0.25em 0.6em;
  font: inherit;
  font-size: 0.8125em;
  color: var(--text);
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 1em;
  cursor: pointer;
  white-space: nowrap;
}
.node.center {
  font-weight: 600;
  border-color: var(--accent);
}
.node.offline {
  color: var(--muted);
}
.name {
  white-space: nowrap;
}
.dot {
  flex-shrink: 0;
  width: 0.5em;
  height: 0.5em;
  border-radius: 50%;
  background: var(--border);
}
.online .dot {
  background: var(--ok, #2f7d4f);
}
.publisher {
  padding: 0 0.35em;
  border-radius: 0.3em;
  font-size: 0.85em;
  background: color-mix(in srgb, var(--accent) 14%, transparent);
}
.empty {
  position: absolute;
  inset: auto 0 0;
  margin: 0;
  text-align: center;
  color: var(--muted);
}
</style>
