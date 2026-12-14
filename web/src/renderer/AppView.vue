<script setup lang="ts">
import type { Core, HoldsFor, Json, Size, Theme, UiPart } from '@minderal/core'
import { computed, nextTick, onBeforeUnmount, onMounted, provide, ref, watch } from 'vue'
import { rendererKey, settingsKey, spaceKey, useWatchedReads } from './context'
import ElementView from './ElementView.vue'
import { baseSize, doesNotFit, measure, sameSize, windowSetting, within } from './sizes'
import { themeKey, themeStyle, themeValue } from './theme'
import { createRuns, describeRun, runsKey } from './runs'
import ClusterForm from './ClusterForm.vue'
import { attachAlone, inCluster, type Attach } from '../cluster'
import { routeOf, stepOf } from '../routes'

/**
 * The App tab: the app neuron drawn from the elements its core works out (dataset.md §23, core-ui.md §4).
 * What is open, what was open before it, and the base size are UI state for this dataset on this device
 * (DS-4.6, core-ui.md UI-4.5, UI-4.6, UI-5.2). The stage below the bar is the window: it holds the app as a
 * grid with `@scroll_y` does (DS-23.46), and its size in rem is what the app's grid is asked for at
 * (DS-23.42, UI-5.4, UI-5.7).
 */
/**
 * `active`: whether it is the dataset in front (app.md APP-3.1). Several are drawn at once, each its own view; only the one
 * in front sets the page's base size and follows the window's, and one put in front measures it again.
 */
const props = withDefaults(defineProps<{ core: Core; home?: string; active?: boolean; attach?: Attach }>(), { active: true, home: undefined, attach: undefined })
/** How starting a cluster attaches this dataset: the page's manager of datasets, else this core by itself (UI-7.1). */
const attaching = computed<Attach>(() => props.attach ?? attachAlone(props.core, props.home === undefined ? {} : { home: props.home }))
/** A cluster was started (core-ui.md UI-7.1): the member core this view's core became, which the page draws from now on. */
const emit = defineEmits<{ clustered: [member: Core] }>()

interface State {
  /** The base size in CSS px a person chose, or null for the renderer's default, DEFAULT_BASE (UI-5.1, UI-5.2). */
  base?: number | null
  /** The theme a person picked on this device, or null for none: then the system setting decides (DS-7.5, UI-2.2). */
  theme?: string | null
}
const storageKey = `minderal-app:ui:${props.core.datasetId}`

function restoreState(): State {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null') as State | null
    if (saved !== null && typeof saved === 'object') return saved
  } catch {
    // a state that does not read starts afresh
  }
  return {}
}

const state = ref<State>(restoreState())
/** Why the app, or its theme, could not be asked for. */
const failure = ref<string>()
function save(): void {
  try {
    localStorage.setItem(storageKey, JSON.stringify(state.value))
  } catch {
    // UI state is a convenience: without storage it lasts until the page reloads
  }
}

/**
 * Opening a neuron (DS-23.24) navigates the app's router to it (DS-29.7): a local value of this device, which the router
 * shows. Opening the app neuron shows the router's default again.
 */
async function openNeuron(id: string, trace = false, given?: string): Promise<void> {
  // the workspace asked for, else the one the focused pane shows (DS-23.31, DS-29.16): its router shows the neuron
  const router = given ?? (await props.core.ui.panes()).workspace ?? undefined
  if (router === undefined) return
  // the app neuron shows the router's default again, with no breadcrumb (DS-23.24, DS-29.10)
  const step: Record<string, Json> = { '@extends': '@navigate()', '@router': router, '@neuron': id === props.core.ui.appId ? null : id }
  // a neuron opened from the address has no way there: the core traces one back to the default (DS-29.11)
  if (trace) step['@trace'] = true
  await props.core.dataset.runStep(router, step)
}

/**
 * The address MAY name a neuron to open, as `?neuron=<id>` (DS-23.32): it opens once, with its breadcrumb traced, and
 * leaves the address, so a reload resumes where the person went from there (DS-29.10).
 */
const addressed = props.active ? new URLSearchParams(location.search).get('neuron') : null
if (addressed !== null && addressed !== '') {
  void openNeuron(addressed, true).finally(() => {
    const url = new URL(location.href)
    url.searchParams.delete('neuron')
    history.replaceState(history.state, '', url)
  })
}

/**
 * The app opened at a route (app.md APP-12.6), from a shortcut of its icon or another app's share: its step runs once on
 * the app neuron, and the address goes back to the app's own, `/`, so a reload does not run it again.
 */
const routed = props.active ? routeOf(new URL(location.href)) : undefined
if (routed !== undefined) {
  history.replaceState(history.state, '', '/')
  void props.core.dataset.runStep(props.core.ui.appId, stepOf(routed))
}

provide(rendererKey, { core: props.core, openNeuron: (id: string, router?: string) => void openNeuron(id, false, router) })

/** Events that run steps and their reports (DS-23.24, UI-4.7). */
const runs = createRuns(props.core)
provide(runsKey, runs)

/**
 * The base size scales every length the renderer draws, which are all in rem (UI-5.3): 20 px unless a person chose
 * another. Zooming in or out takes it a step of a quarter up or down, from 4 to 400 px; reset goes back to the default.
 */
const DEFAULT_BASE = 22
const ZOOM = 1.25
function zoom(by: number): void {
  const next = Math.round((base.value ?? DEFAULT_BASE) * by)
  base.value = Math.min(Math.max(next, 4), 400)
}
const base = ref<number | null>(typeof state.value.base === 'number' ? state.value.base : null)
watch(
  base,
  (value) => {
    const valid = typeof value === 'number' && value >= 4 && value <= 400 ? value : null
    if (props.active) document.documentElement.style.fontSize = `${valid ?? DEFAULT_BASE}px`
    state.value = { ...state.value, base: valid }
    save()
    queueMicrotask(resized)
  },
  { immediate: true },
)
// put in front: its base size is the page's, and the window is measured again for it
watch(
  () => props.active,
  (now) => {
    if (!now) return
    const value = base.value
    document.documentElement.style.fontSize = `${typeof value === 'number' && value >= 4 && value <= 400 ? value : DEFAULT_BASE}px`
    queueMicrotask(resized)
  },
)
onBeforeUnmount(() => {
  if (props.active) document.documentElement.style.fontSize = ''
})

/**
 * The theme: the one picked on this device, or none, and the system setting (dataset.md DS-7.5). Asked for again
 * when either changes, or a neuron it read does (UI-2.2, UI-4.4).
 */
const picked = ref<string | null>(typeof state.value.theme === 'string' ? state.value.theme : null)
/** Light or dark, the other of the one shown: the app's theme for it, else the core's, as DS-7.5 chooses one (UI-2.2). */
async function switchTheme(): Promise<void> {
  const other = theme.value?.mode === 'dark' ? 'light' : 'dark'
  picked.value = (await props.core.ui.theme({ picked: null, system: other })).id
}
const dark = window.matchMedia('(prefers-color-scheme: dark)')
const system = ref<'light' | 'dark'>(dark.matches ? 'dark' : 'light')
const followSystem = (event: MediaQueryListEvent): void => {
  system.value = event.matches ? 'dark' : 'light'
}
dark.addEventListener('change', followSystem)
onBeforeUnmount(() => dark.removeEventListener('change', followSystem))
const theme = ref<Theme>()
provide(themeKey, theme)
const followTheme = useWatchedReads(props.core, () => void loadTheme())
async function loadTheme(): Promise<void> {
  try {
    const next = await props.core.ui.theme({ picked: picked.value, system: system.value })
    theme.value = next
    followTheme(next.reads)
  } catch (error) {
    failure.value = error instanceof Error ? error.message : String(error)
  }
}
watch(
  [picked, system],
  () => {
    state.value = { ...state.value, theme: picked.value }
    save()
    void loadTheme()
  },
  { immediate: true },
)
/**
 * UI-4.11: a favorite, or the cluster (UI-7.1), opened from the sidebar that lies over the whole frame, its fixed child, closes it once the open has
 * run; the sidebar beside the main column stays open.
 */
function openedFromSidebar(event: MouseEvent): void {
  const target = event.target instanceof Element ? event.target : null
  if (target?.closest('[data-fixed="sidebar"] :is([data-cell="favorites"], [data-cell="presets"], [data-cell="cloud"] [aria-checked="true"])') == null) return
  void (async () => {
    await nextTick()
    while (runs.running.value) await new Promise((resolve) => setTimeout(resolve, 30))
    await props.core.dataset.runStep(props.core.ui.appId, { '@extends': '@set_local()', '@neuron': props.core.ui.appId, '@values': { '@sidebar_hidden': true } })
  })()
}

/** Whether the dataset is in a cluster, and the form that starts one while it is not (UI-7.1). */
const clustered = ref(inCluster(props.core))
const clusterForm = ref(false)
function started(member: Core): void {
  clusterForm.value = false
  clustered.value = true
  emit('clustered', member)
}
/**
 * UI-7.1: off, the form that starts a cluster; on, the cluster's own view (DS-28.13), opened as a favorite is, once the
 * main node has written its `core:cluster` neuron.
 */
async function openCluster(): Promise<void> {
  if (!clustered.value) {
    clusterForm.value = true
    return
  }
  const [cluster] = (await props.core.dataset.query({ '@extends': 'core:query-table', '@from': 'core:cluster', '@limit': 1 })).ids
  if (cluster !== undefined) await props.core.dataset.runStep(props.core.ui.appId, { '@extends': 'open()', neuron: cluster } as never)
}
/** The settings of this device that the app places in its sidebar (core-ui.md UI-2.2, UI-5.2, UI-7.1). */
provide(settingsKey, {
  zoom: (direction) => zoom(direction === 'in' ? ZOOM : 1 / ZOOM),
  canZoom: (direction) => (direction === 'in' ? (base.value ?? DEFAULT_BASE) < 400 : (base.value ?? DEFAULT_BASE) > 4),
  mode: computed(() => theme.value?.mode ?? 'light'),
  switchTheme: () => void switchTheme(),
  clustered,
  openCluster: () => void openCluster(),
})
/** The theme colors the whole view, its bar of controls and the window below it (UI-2.2, UI-2.3). */
const themed = computed(() => (theme.value === undefined ? {} : themeStyle(theme.value)))
/** The window around the app, its title bar or the phone's status bar, in the background of the theme shown (app.md APP-12.2). */
watch(
  [theme, () => props.active],
  ([shown, active]) => {
    if (!active || shown === undefined) return
    const background = themeValue(shown, '@background')
    for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) meta.content = background
  },
  { immediate: true },
)
const stageStyle = computed(() => (fixedWindow ? { width: `${fixedWindow.width}px`, height: `${fixedWindow.height}px` } : {}))

/** A window size given at start draws as for that size, whatever the device (UI-5.6). */
const fixedWindow = windowSetting(location.search)
const stage = ref<HTMLElement>()
const size = ref<Size>()

provide(spaceKey, size)

const part = ref<UiPart>()
/** The sizes the app holds for: those of the part the core gave, even when it is drawn as its button (UI-4.1). */
const holds = ref<HoldsFor>()
const follow = useWatchedReads(props.core, () => void load())
// only the latest ask is shown: an older one that answers after it would show what was before (core-ui.md UI-4.4)
let asked = 0
async function load(): Promise<void> {
  const ask = ++asked
  try {
    let next = await props.core.ui.app(size.value)
    if (ask !== asked) return
    holds.value = next.holds_for
    // a part no threshold fits is drawn as the thing's button, at the same size (core-ui.md UI-4.10)
    if (doesNotFit(next.element)) next = await props.core.ui.element(next.element.thing ?? props.core.ui.appId, 'core:ui-button', size.value)
    if (ask !== asked) return
    part.value = next
    failure.value = undefined
    follow(next.reads)
  } catch (error) {
    if (ask === asked) failure.value = error instanceof Error ? error.message : String(error)
  }
}

/**
 * When the window changes size, or the base size does, the app is asked for again, keeping the UI state, unless
 * the new size is within the range the app holds for (UI-5.7).
 */
function resized(): void {
  // one behind is not drawn, so it has no size of its own to ask for
  if (stage.value === undefined || !props.active) return
  const next = measure(stage.value, baseSize())
  if (size.value !== undefined && sameSize(size.value, next)) return
  size.value = next
  if (part.value !== undefined && within(next, holds.value)) return
  void load()
}
let observer: ResizeObserver | undefined
onMounted(() => {
  observer = new ResizeObserver(() => resized())
  if (stage.value !== undefined) observer.observe(stage.value)
  resized()
})
onBeforeUnmount(() => observer?.disconnect())
</script>

<template>
  <main class="app-view" :style="themed">
    <div v-if="!runs.running.value && runs.last.value && describeRun(runs.last.value) !== null" class="runs" role="status">
      <span class="report" :class="{ failed: !runs.last.value.ok }">{{ describeRun(runs.last.value) }}</span>
    </div>
    <div ref="stage" class="stage" :class="{ fixed: fixedWindow }" :style="stageStyle" :data-theme="theme?.id" @click.capture="openedFromSidebar">
      <ElementView v-if="part" :element="part.element" />
      <p v-if="failure" class="failure">{{ failure }}</p>
    </div>
    <ClusterForm v-if="clusterForm" :attach="attaching" @close="clusterForm = false" @started="started" />
  </main>
</template>

<style scoped>
.app-view {
  background: var(--bg);
  color: var(--text);
  display: flex;
  flex-direction: column;
  /* the window, or the container it is drawn in when that is smaller */
  height: 100dvh;
  max-height: 100%;
  box-sizing: border-box;
  /* drawn to the edges of the screen, clear of a notch, rounded corners and the home bar (app.md APP-12.2) */
  padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);
}
/* the window: it scrolls down as a grid with @scroll_y does (dataset.md DS-23.46) */
.stage {
  flex: 1;
  min-height: 0;
  /* text is a multiple of the base size too (core-ui.md UI-5.3) */
  font-size: 0.9375rem;
  overflow-x: hidden;
  overflow-y: auto;
  position: relative;
}
/* the sidebar of the frame (dataset.md DS-23.31): its text a step smaller than the rest, as the tabs are */
.stage :deep([data-cell='sidebar']),
.stage :deep([data-fixed='sidebar']) {
  font-size: 0.75rem;
}
/* its lists, the favorites and the presets, closer together than elsewhere: their rows and the icon buttons in them
   with little room above and below */
.stage :deep(:is([data-cell='sidebar'], [data-fixed='sidebar']) .items li) {
  padding-block: 0.0625rem;
}
.stage :deep(:is([data-cell='sidebar'], [data-fixed='sidebar']) .items .icon-button) {
  padding-block: 0.0625rem;
}
/* its text buttons, as Create preset, a step smaller than elsewhere, as the rest of it is */
.stage :deep(:is([data-cell='sidebar'], [data-fixed='sidebar']) .ui-button.text-button) {
  font-size: 0.6875rem;
}
.stage.fixed {
  flex: none;
  outline: 1px dashed var(--border);
}
.failure {
  color: var(--danger);
}
/* what a run did (DS-24.21) */
.runs {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 0 20px 8px;
  font-size: 12px;
}
.runs .report {
  color: var(--ok);
}
.runs .report.failed {
  color: var(--danger);
}
</style>
