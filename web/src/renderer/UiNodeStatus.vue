<script setup lang="ts">
import type { Element } from '@minderal/core'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRenderer } from './context'

/**
 * A node's status (core-ui.md UI-7.2): online or not, since when, and whether its copy publishes, as this core knows from
 * what the orchestrator tells over the channel. None of it is in the dataset: it is read from the core's view of its
 * cluster, and drawn again whenever that changes.
 */
const props = defineProps<{ element: Element }>()
const { core } = useRenderer()
const nodeId = ref<string>()
watch(
  () => props.element.attributes['@node'],
  async (id) => {
    const read = typeof id === 'string' ? (await core.dataset.read(id))?.stored['node_id'] : undefined
    nodeId.value = typeof read === 'string' ? read : undefined
  },
  { immediate: true },
)
const tick = ref(0)
const stop = core.cluster.subscribe(() => (tick.value += 1))
onBeforeUnmount(stop)
const status = computed(() => {
  void tick.value
  const id = nodeId.value
  if (id === undefined) return undefined
  const known = core.cluster.nodes.some((node) => node.id === id)
  const online = known && core.cluster.isOnline(id)
  const since = online ? core.cluster.onlineSince(id) : undefined
  return { known, online, since, publisher: core.cluster.publisher?.id === id }
})
const sinceText = computed(() => (status.value?.since === undefined ? '' : new Date(status.value.since).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })))
</script>

<template>
  <span v-if="status" class="node-status" :class="{ online: status.online }" :data-online="status.online" :data-publisher="status.publisher">
    <span class="dot" aria-hidden="true" />
    <span class="label">{{ !status.known ? 'Gone' : status.online ? (sinceText ? `Online since ${sinceText}` : 'Online') : 'Offline' }}</span>
    <span v-if="status.publisher" class="publisher">Publisher</span>
  </span>
</template>

<style scoped>
.node-status {
  display: inline-flex;
  align-items: center;
  gap: 0.375em;
  font-size: 0.8125em;
  color: var(--muted);
}
.dot {
  width: 0.5em;
  height: 0.5em;
  border-radius: 50%;
  background: var(--border);
}
.online .dot {
  background: var(--ok, #2f7d4f);
}
.publisher {
  padding: 0 0.4em;
  border-radius: 0.3em;
  background: color-mix(in srgb, var(--accent) 14%, transparent);
  color: var(--text);
}
</style>
