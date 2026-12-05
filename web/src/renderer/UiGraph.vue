<script setup lang="ts">
import type { Element } from '@minderal/core'
import { computed, onBeforeUnmount, ref } from 'vue'
import { useRenderer } from './context'
import Emoji from './Emoji.vue'

/**
 * A graph (dataset.md DS-23.69): its center in the middle and its nodes around it, each linked to it, spread evenly on a
 * circle, each its icon and name, which a click opens. With `@presence`, a node that has a `node_id` shows whether it is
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

/** Each node at its place on the circle, in percent of the graph's box, from the top, clockwise. */
const placed = computed(() => {
  void tick.value
  const count = graph.value.nodes.length
  return graph.value.nodes.map((node, index) => {
    const angle = -Math.PI / 2 + (2 * Math.PI * index) / Math.max(count, 1)
    const known = node.node_id !== undefined && core.cluster.nodes.some((one) => one.id === node.node_id)
    return {
      ...node,
      x: 50 + 36 * Math.cos(angle),
      y: 50 + 36 * Math.sin(angle),
      status: !presence.value || node.node_id === undefined ? undefined : { online: known && core.cluster.isOnline(node.node_id), publisher: core.cluster.publisher?.id === node.node_id },
    }
  })
})
</script>

<template>
  <div class="graph" role="group" :aria-label="graph.center?.name ?? 'Graph'">
    <svg class="links" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <line v-for="node in placed" :key="node.id" x1="50" y1="50" :x2="node.x" :y2="node.y" :class="{ online: node.status?.online }" />
    </svg>
    <button v-if="graph.center" type="button" class="node center" :style="{ left: '50%', top: '50%' }" :title="graph.center.name" @click="openNeuron(graph.center.id)">
      <Emoji :name="graph.center.icon" /><span class="name">{{ graph.center.name }}</span>
    </button>
    <button
      v-for="node in placed"
      :key="node.id"
      type="button"
      class="node"
      :class="{ online: node.status?.online, offline: node.status !== undefined && !node.status.online }"
      :style="{ left: `${node.x}%`, top: `${node.y}%` }"
      :title="node.name"
      :data-node="node.node_id"
      :data-online="node.status?.online"
      @click="openNeuron(node.id)"
    >
      <span v-if="node.status" class="dot" aria-hidden="true" />
      <Emoji :name="node.icon" /><span class="name">{{ node.name }}</span>
      <span v-if="node.status?.publisher" class="publisher">Publisher</span>
    </button>
    <p v-if="graph.nodes.length === 0" class="empty">No nodes yet.</p>
  </div>
</template>

<style scoped>
.graph {
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 12rem;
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
  max-width: 40%;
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
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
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
