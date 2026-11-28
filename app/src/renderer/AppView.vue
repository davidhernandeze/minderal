<script setup lang="ts">
import type { Core, HoldsFor, Size, Theme, UiPart } from '@minderal/core'
import { computed, onBeforeUnmount, onMounted, provide, ref, watch } from 'vue'
import { rendererKey, spaceKey, useWatchedReads } from './context'
import ElementView from './ElementView.vue'
import { baseSize, doesNotFit, measure, sameSize, windowSetting, within } from './sizes'
import { themeKey, themeStyle } from './theme'
import { createEditors, editorsKey } from './editing'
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
  open: string | null
  history: (string | null)[]
  /** The base size in CSS px a person chose, or null for the browser's default text size (UI-5.1, UI-5.2). */
  base?: number | null
  /** The theme a person picked on this device, or null for none: then the system setting decides (DS-7.5, UI-2.2). */
  theme?: string | null
}
const storageKey = `minderal-app:ui:${props.core.datasetId}`

function restoreState(): State {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null') as State | null
    if (saved !== null && (typeof saved.open === 'string' || saved.open === null) && Array.isArray(saved.history)) return saved
  } catch {
    // a state that does not read starts afresh
  }
  return { open: null, history: [] }
}

const state = ref<State>(restoreState())
/** Why the app, or its theme, could not be asked for. */
const failure = ref<string>()
const open = computed(() => state.value.open)
function save(): void {
  try {
    localStorage.setItem(storageKey, JSON.stringify(state.value))
  } catch {
    // UI state is a convenience: without storage it lasts until the page reloads
  }
}

/** Opening a neuron makes it the content; opening the app neuron leaves none open (DS-23.32, UI-4.6). */
function openNeuron(id: string): void {
  const next = id === props.core.ui.appId ? null : id
  if (next === state.value.open) return
  state.value = { ...state.value, open: next, history: [...state.value.history, state.value.open].slice(-50) }
  save()
}
function back(): void {
  const history = [...state.value.history]
  const previous = history.pop()
  state.value = { ...state.value, open: previous ?? null, history }
  save()
}

provide(rendererKey, { core: props.core, open, openNeuron })

/** The instances a person edits here, read by every part, saved together (DS-18.9, DS-18.10, DS-23.19). */
const editors = createEditors(props.core)
provide(editorsKey, editors)
onBeforeUnmount(() => editors.stop())
/** Events that run steps, their questions and their reports (DS-23.24, UI-4.7). */
const runs = createRuns(props.core, editors)
provide(runsKey, runs)
const preview = ref<string>()
async function showPlan(): Promise<void> {
  const plans = await editors.plans()
  preview.value = plans
    .map(({ id, plan }) => [
      `${id}:`,
      ...plan.replace.map((one) => `  ${one.field}: ${JSON.stringify(one.old ?? null)} → ${JSON.stringify(one.value)}`),
      ...plan.create.map((one) => `  new ${one.definition} at ${one.path}: ${JSON.stringify(one.values)}`),
    ].join('\n'))
    .join('\n')
}
async function saveEdits(): Promise<void> {
  preview.value = undefined
  await editors.save()
}
function discardEdits(): void {
  preview.value = undefined
  editors.discard()
}
const unsavedCount = computed(() => editors.unsaved.value.reduce((count, one) => count + Object.keys(one.edits).length, 0))

/** The base size scales every length the renderer draws, which are all in rem (UI-5.3). */
const base = ref<number | null>(typeof state.value.base === 'number' ? state.value.base : null)
watch(
  base,
  (value) => {
    const valid = typeof value === 'number' && value >= 4 && value <= 400 ? value : null
    document.documentElement.style.fontSize = valid === null ? '' : `${valid}px`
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
async function load(): Promise<void> {
  try {
    let next = await props.core.ui.app(size.value, { overlay: editors.overlay.value })
    holds.value = next.holds_for
    // a part no threshold fits is drawn as the thing's button, at the same size (core-ui.md UI-4.10)
    if (doesNotFit(next.element)) next = await props.core.ui.element(next.element.thing ?? props.core.ui.appId, 'core:ui-button', size.value, { overlay: editors.overlay.value })
    part.value = next
    failure.value = undefined
    follow(next.reads)
  } catch (error) {
    failure.value = error instanceof Error ? error.message : String(error)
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
// an edit, a saving or a discard changes what the parts read (DS-18.7)
watch(editors.version, () => void load())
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
      <button class="quiet" :disabled="state.history.length === 0" @click="back">← Back</button>
      <button class="quiet" :disabled="open === null" @click="openNeuron(core.ui.appId)">Home</button>
      <span v-if="open" class="open mono">{{ open }}</span>
      <span class="spacer" />
      <label class="setting" title="The base size: 1 rem, in CSS pixels (core-ui.md UI-5.2)">
        Base size
        <input v-model.number="base" class="base" type="number" min="4" max="400" step="1" placeholder="default" />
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
    <div v-if="unsavedCount > 0 || editors.messages.value.length > 0" class="edits" role="status">
      <span v-if="unsavedCount > 0" class="unsaved">{{ unsavedCount }} unsaved edit{{ unsavedCount === 1 ? '' : 's' }}</span>
      <button v-if="unsavedCount > 0" class="quiet" @click="showPlan">Preview</button>
      <button v-if="unsavedCount > 0" @click="saveEdits">Save</button>
      <button v-if="unsavedCount > 0" class="quiet" @click="discardEdits">Discard</button>
      <span v-for="(message, index) in editors.messages.value" :key="index" class="message mono">{{ message }}</span>
      <pre v-if="preview" class="plan mono">{{ preview }}</pre>
    </div>
    <div v-if="runs.asking.value !== undefined || runs.last.value !== undefined || runs.running.value" class="runs" role="status">
      <template v-if="runs.asking.value !== undefined">
        <span>It runs on a neuron with unsaved edits.</span>
        <button @click="runs.answer(true)">Save and run</button>
        <button class="quiet" @click="runs.answer(false)">Cancel</button>
      </template>
      <span v-else-if="runs.running.value" class="muted">Running…</span>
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
  padding: 12px 20px 16px;
  box-sizing: border-box;
}
.bar {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 10px;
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
  /* text is a multiple of the base size too (core-ui.md UI-5.3); 0.875 rem is the dev app's 14 px at 16 */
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
/* unsaved edits, what saving would do, and what an adapting gave way (DS-18.11, DS-18.14) */
.runs {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-bottom: 8px;
  font-size: 12px;
}
.runs .report {
  color: var(--ok);
}
.runs .report.failed {
  color: var(--danger);
}
.edits {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-bottom: 8px;
  font-size: 12px;
}
.unsaved {
  color: var(--warn);
}
.message {
  color: var(--muted);
  font-size: 11px;
}
.plan {
  flex-basis: 100%;
  margin: 0;
  font-size: 11px;
  white-space: pre-wrap;
}
</style>
