<script setup lang="ts">
import type { Core, Element } from '@minderal/core'
import { onBeforeUnmount, provide, ref, shallowRef, watch } from 'vue'
import InspectorPanel from './inspector/InspectorPanel.vue'
import AppView from './renderer/AppView.vue'
import { elementMapKey } from './renderer/inspector'
import JoinScreen from './JoinScreen.vue'
import { saveAll } from './renderer/useFieldSave'
import UpdateNotice from './UpdateNotice.vue'
import { askToKeepOnFirstUse } from './storage'
import { useDatasets } from './useDatasets'
import { useUpdates } from './updates'

/**
 * Minderal in this browser: the apps of its open datasets, each its own view, the one in front filling the window
 * (app.md §3). While more than one is open, a small bar of their tabs on top switches between them. With
 * `?inspect=true` in the address, a bar on top offers the inspector beside it, whose divider is dragged to try other
 * sizes; with Pick on, a click picks the element under it.
 */
/** `home`: where this device keeps its datasets, the platform's default unless given, as a test gives its own. */
const props = defineProps<{ home?: string }>()
const datasets = useDatasets(props.home === undefined ? {} : { home: props.home })
const { cores, current: core, error, startOver } = datasets
/** A view per core: an attached dataset's member is another core of the same dataset, drawn afresh (UI-7.1). */
const keyOf = (one: Core): string => `${one.datasetId}:${one.nodeId}`
/** Each open dataset's name in its tab: its app's title, with its id's start where two read the same. */
const titles = shallowRef(new Map<string, string>())
watch(
  cores,
  async (all) => {
    const read = await Promise.all(all.map(async (one) => [one.datasetId, String((await one.dataset.read(one.ui.appId))?.values['@title']?.value ?? 'Minderal')] as const))
    const counts = new Map<string, number>()
    for (const [, title] of read) counts.set(title, (counts.get(title) ?? 0) + 1)
    titles.value = new Map(read.map(([id, title]) => [id, (counts.get(title) ?? 0) > 1 ? `${title} · ${id.slice(0, 4)}` : title]))
  },
  { immediate: true },
)
/**
 * A join link opened here (app.md APP-7.1), `#/join?…`: its screen, over the app, once this device's datasets are open;
 * done, the address goes back to the app's own, `/`.
 */
const joining = ref(location.hash.startsWith('#/join?') ? location.href : undefined)
function joined(): void {
  joining.value = undefined
  history.replaceState(history.state, '', `${location.pathname}${location.search}`)
}
/** The app kept on this device, built: a new build reloaded into once what waits to be saved is (app.md APP-12.3, APP-12.4). */
const updates = useUpdates(import.meta.env.PROD && 'serviceWorker' in navigator ? navigator.serviceWorker : undefined, { save: saveAll, reload: () => location.reload() })
/** The datasets kept here, kept for good: asked of the browser at the first click or key (app.md APP-12.5). */
onBeforeUnmount(askToKeepOnFirstUse(window))
const attachOf = (one: Core) => (invitation: string, admin: { username: string; password: string }) => datasets.attach(one.datasetId, invitation, admin)
const inspectable = new URLSearchParams(location.search).get('inspect') === 'true'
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
    <p v-if="inspectable" class="bar">
      <span v-if="core" class="mono muted">{{ core.datasetId.slice(0, 8) }}</span>
      <span class="spacer" />
      <label class="check"><input v-model="inspecting" type="checkbox" /> Inspect</label>
      <label v-if="inspecting" class="check"><input v-model="picking" type="checkbox" /> Pick an element</label>
      <button class="quiet" @click="startOver">Start over</button>
    </p>
    <!-- the open datasets, as tabs, while there is more than one (APP-3.1) -->
    <nav v-if="cores.length > 1" class="datasets" role="tablist" aria-label="Datasets">
      <button
        v-for="one in cores"
        :key="one.datasetId"
        type="button"
        role="tab"
        class="dataset"
        :class="{ active: one === core }"
        :aria-selected="one === core"
        @click="datasets.activate(one.datasetId)"
      >
        {{ titles.get(one.datasetId) ?? one.datasetId.slice(0, 8) }}
      </button>
    </nav>
    <p v-if="error" class="error">{{ error }}</p>
    <UpdateNotice :updates="updates" />
    <JoinScreen v-if="joining && cores.length > 0" :link="joining" :datasets="datasets" @done="joined" />
    <div
      v-if="core"
      ref="container"
      class="split"
      :class="{ picking, dragging }"
      :style="{ gridTemplateColumns: inspecting ? `${split}px 10px minmax(200px, 1fr)` : '1fr' }"
    >
      <div class="stage" @click.capture="pick">
        <!-- each open dataset's app runs at once; only the one in front shows -->
        <div v-for="one in cores" v-show="one === core" :key="keyOf(one)" class="app" :data-dataset="one.datasetId">
          <AppView :core="one" :active="one === core" :attach="attachOf(one)" />
        </div>
      </div>
      <template v-if="inspecting">
        <div class="divider" role="separator" aria-orientation="vertical" title="Drag to resize" @pointerdown="startDrag" @pointermove="drag" @pointerup="stopDrag" @pointercancel="stopDrag" />
        <InspectorPanel :key="keyOf(core)" :core="core" :element="picked" />
      </template>
    </div>
    <p v-else-if="!error" class="center muted">Opening…</p>
  </section>
</template>

<style scoped>
.web {
  display: flex;
  flex-direction: column;
  /* the window as it is, an on-screen keyboard or a phone's bars taken out */
  height: 100dvh;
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
/* the tabs of the open datasets: one small line, the one in front marked by its color alone */
.datasets {
  display: flex;
  gap: 2px;
  padding: 2px 8px 0;
  font-size: 12px;
  border-bottom: 1px solid var(--border);
  overflow-x: auto;
  scrollbar-width: none;
}
.dataset {
  padding: 3px 12px;
  font: inherit;
  color: var(--muted);
  background: none;
  border: none;
  cursor: pointer;
  white-space: nowrap;
}
/* the one in front: its text in the accent color, nothing around it */
.dataset.active {
  color: var(--accent, #7fa6ff);
}
.app {
  height: 100%;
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
