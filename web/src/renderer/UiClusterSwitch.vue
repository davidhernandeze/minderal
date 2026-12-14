<script setup lang="ts">
import type { Element } from '@minderal/core'
import { computed, inject, onBeforeUnmount, ref } from 'vue'
import { settingsKey, useRenderer } from './context'
import UiGlyph from './UiGlyph.vue'

/**
 * The cloud and its switch (core-ui.md UI-7.1): on while the dataset is in a cluster, and then it cannot be turned off
 * yet, a click opening the cluster's view; off, a click starts one. The view that draws the app does either. While on and its orchestrator cannot be reached,
 * as the channel tells, it says the cluster is offline. It writes no neuron itself.
 */
defineProps<{ element: Element }>()
const settings = inject(settingsKey, undefined)
const { core } = useRenderer()
const tick = ref(0)
const stop = core.cluster.subscribe(() => (tick.value += 1))
onBeforeUnmount(stop)
/** In a cluster, and its orchestrator not reached: this core's channel to it is down. */
const offline = computed(() => {
  void tick.value
  const orchestrator = core.cluster.orchestrator
  return settings?.clustered.value === true && orchestrator !== undefined && !core.cluster.isOnline(orchestrator.id)
})
</script>

<template>
  <button
    type="button"
    class="cluster-switch"
    role="switch"
    :aria-checked="settings?.clustered.value === true"
    :disabled="settings === undefined"
    :title="offline ? 'In a cluster, offline: its orchestrator cannot be reached' : settings?.clustered.value ? 'Open the cluster' : 'Start a cluster'"
    :data-offline="offline"
    aria-label="Cluster"
    @click.stop="settings?.openCluster()"
  >
    <span class="icon-button" :class="{ on: settings?.clustered.value }"><UiGlyph name="cloud" /></span>
    <span class="track" :class="{ on: settings?.clustered.value, offline }"><span class="knob" /></span>
    <span v-if="offline" class="offline-label" role="status">Offline</span>
  </button>
</template>

<style scoped>
.cluster-switch {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0;
  font: inherit;
  background: none;
  border: none;
  cursor: pointer;
}
.cluster-switch:disabled {
  cursor: default;
}
.cluster-switch .icon-button {
  pointer-events: none;
}
.cluster-switch:hover:not(:disabled) .icon-button {
  color: var(--icon-hover, var(--text));
}
/* the switch: a track and its knob, at the end when on */
.track {
  position: relative;
  width: 2em;
  height: 1.125em;
  border-radius: 1em;
  background: var(--border);
  transition: background 0.15s;
}
.track.on {
  background: var(--icon-on, var(--accent));
}
.knob {
  position: absolute;
  top: 0.125em;
  left: 0.125em;
  width: 0.875em;
  height: 0.875em;
  border-radius: 50%;
  background: var(--bg, #fff);
  transition: left 0.15s;
}
.track.on .knob {
  left: 1em;
}
/* the cluster cannot be reached: the switch stays on, in the danger color, and says so */
.track.on.offline {
  background: var(--danger, #b4443a);
}
.offline-label {
  font-size: 0.875em;
  color: var(--danger, #b4443a);
}
</style>
