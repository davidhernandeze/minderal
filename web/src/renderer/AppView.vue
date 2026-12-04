<script setup lang="ts">
import type { Core, HoldsFor, Json, Size, Theme, UiPart } from '@minderal/core'
import { computed, onBeforeUnmount, onMounted, provide, ref, watch } from 'vue'
import { rendererKey, spaceKey, useWatchedReads } from './context'
import ElementView from './ElementView.vue'
import { baseSize, doesNotFit, measure, sameSize, windowSetting, within } from './sizes'
import { themeKey, themeStyle } from './theme'
import { createRuns, describeRun, runsKey } from './runs'

/**
 * The App tab: the app neuron drawn from the elements its core works out (dataset.md §23, core-ui.md §4).
 * What is open, what was open before it, and the base size are UI state for this dataset on this device
 * (DS-4.6, core-ui.md UI-4.5, UI-4.6, UI-5.2). The stage below the bar is the window: it holds the app as a
 * grid with `@scroll_y` does (DS-23.46), and its size in rem is what the app's grid is asked for at
 * (DS-23.42, UI-5.4, UI-5.7).
 */
const props = defineProps<{ core: Core }>()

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
const addressed = new URLSearchParams(location.search).get('neuron')
if (addressed !== null && addressed !== '') {
  void openNeuron(addressed, true).finally(() => {
    const url = new URL(location.href)
    url.searchParams.delete('neuron')
    history.replaceState(history.state, '', url)
  })
}

provide(rendererKey, { core: props.core, openNeuron: (id: string, router?: string) => void openNeuron(id, false, router) })

/** Dev: one more pane, or one less, as the app's own functions do (DS-29.16): its layout follows. */
async function changePanes(step: 'add_pane()' | 'remove_pane()'): Promise<void> {
  await props.core.dataset.runStep(props.core.ui.appId, { '@extends': step })
}


/** Events that run steps and their reports (DS-23.24, UI-4.7). */
const runs = createRuns(props.core)
provide(runsKey, runs)

/** The base size scales every length the renderer draws, which are all in rem (UI-5.3): 20 px unless a person chose another. */
const DEFAULT_BASE = 20
const base = ref<number | null>(typeof state.value.base === 'number' ? state.value.base : null)
watch(
  base,
  (value) => {
    const valid = typeof value === 'number' && value >= 4 && value <= 400 ? value : null
    document.documentElement.style.fontSize = `${valid ?? DEFAULT_BASE}px`
    state.value = { ...state.value, base: valid }
    save()
    queueMicrotask(resized)
  },
  { immediate: true },
)
onBeforeUnmount(() => {
  document.documentElement.style.fontSize = ''
})

/**
 * The theme: the one picked on this device, or none, and the system setting (dataset.md DS-7.5). Asked for again
 * when either changes, or a neuron it read does (UI-2.2, UI-4.4).
 */
const picked = ref<string | null>(typeof state.value.theme === 'string' ? state.value.theme : null)
const dark = window.matchMedia('(prefers-color-scheme: dark)')
const system = ref<'light' | 'dark'>(dark.matches ? 'dark' : 'light')
const followSystem = (event: MediaQueryListEvent): void => {
  system.value = event.matches ? 'dark' : 'light'
}
dark.addEventListener('change', followSystem)
onBeforeUnmount(() => dark.removeEventListener('change', followSystem))
const theme = ref<Theme>()
const themes = ref<readonly Omit<Theme, 'picked'>[]>([])
provide(themeKey, theme)
const followTheme = useWatchedReads(props.core, () => void loadTheme())
async function loadTheme(): Promise<void> {
  try {
    const [next, offered] = await Promise.all([props.core.ui.theme({ picked: picked.value, system: system.value }), props.core.ui.themes()])
    theme.value = next
    themes.value = offered.themes
    followTheme({ neurons: [...next.reads.neurons, ...offered.reads.neurons], parents: [...next.reads.parents, ...offered.reads.parents] })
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
const stageStyle = computed(() => ({
  ...(theme.value === undefined ? {} : themeStyle(theme.value)),
  ...(fixedWindow ? { width: `${fixedWindow.width}px`, height: `${fixedWindow.height}px` } : {}),
}))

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
  if (stage.value === undefined) return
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
  <main class="app-view">
    <nav class="bar" aria-label="App">
      <button class="quiet" @click="openNeuron(core.ui.appId)">Home</button>
      <button class="quiet" title="One more pane, up to 4, with a tab on the home (dataset.md DS-29.16)" @click="changePanes('add_pane()')">+ Pane</button>
      <button class="quiet" title="The last pane closed, with its tabs, down to 1 (dataset.md DS-29.16)" @click="changePanes('remove_pane()')">− Pane</button>
      <span class="spacer" />
      <label class="setting" title="The base size: 1 rem, in CSS pixels (core-ui.md UI-5.2)">
        Base size
        <input v-model.number="base" class="base" type="number" min="4" max="400" step="1" placeholder="20" />
        px
      </label>
      <button class="quiet" :disabled="base === null" @click="base = null">Reset</button>
      <label class="setting" title="The theme on this device (dataset.md DS-7.5, core-ui.md UI-2.2)">
        Theme
        <select v-model="picked" class="theme">
          <option :value="null">System{{ theme && !theme.picked ? ` (${theme.title})` : '' }}</option>
          <option v-for="one in themes" :key="one.id" :value="one.id">{{ one.title }}</option>
        </select>
      </label>
      <span v-if="size" class="open mono size" :title="fixedWindow ? 'set by ?window= in the address (UI-5.6)' : 'the window, measured'">
        {{ size.width.toFixed(1) }} × {{ size.height.toFixed(1) }} rem{{ fixedWindow ? ' · ?window' : '' }}
      </span>
    </nav>
    <div v-if="runs.last.value !== undefined || runs.running.value" class="runs" role="status">
      <span v-if="runs.running.value" class="muted">Running…</span>
      <template v-else-if="runs.last.value">
        <span class="report" :class="{ failed: !runs.last.value.ok }">{{ describeRun(runs.last.value) }}</span>
        <button class="quiet" @click="runs.last.value = undefined">Dismiss</button>
      </template>
    </div>
    <div ref="stage" class="stage" :class="{ fixed: fixedWindow }" :style="stageStyle" :data-theme="theme?.id">
      <ElementView v-if="part" :element="part.element" />
      <p v-if="failure" class="failure">{{ failure }}</p>
    </div>
  </main>
</template>

<style scoped>
.app-view {
  display: flex;
  flex-direction: column;
  height: calc(100dvh - 58px);
  box-sizing: border-box;
}
/* the dev controls keep their room; the window below them reaches every edge */
.bar {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 12px 20px 10px;
  flex-wrap: wrap;
}
.spacer {
  flex: 1;
}
.setting {
  color: var(--muted);
  font-size: 12px;
  display: flex;
  align-items: center;
  gap: 4px;
}
.base {
  width: 78px;
}
.open {
  color: var(--muted);
  font-size: 11px;
}
.mono {
  font-family: var(--mono);
}
/* the window: it scrolls down as a grid with @scroll_y does (dataset.md DS-23.46) */
.stage {
  flex: 1;
  min-height: 0;
  /* text is a multiple of the base size too (core-ui.md UI-5.3) */
  font-size: 0.875rem;
  overflow-x: hidden;
  overflow-y: auto;
  position: relative;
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
