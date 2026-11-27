<script setup lang="ts">
import type { Core, UiPart } from '@minderal/core'
import { computed, provide, ref } from 'vue'
import { rendererKey, useWatchedReads } from './context'
import ElementView from './ElementView.vue'

/**
 * The App tab: the app neuron drawn from the elements its core works out (dataset.md §23, core-ui.md §4).
 * What is open, and what was open before it, is UI state for this dataset on this device (DS-4.6,
 * core-ui.md UI-4.5, UI-4.6).
 */
const props = defineProps<{ core: Core }>()

interface State {
  open: string | null
  history: (string | null)[]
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
  state.value = { open: next, history: [...state.value.history, state.value.open].slice(-50) }
  save()
}
function back(): void {
  const history = [...state.value.history]
  const previous = history.pop()
  state.value = { open: previous ?? null, history }
  save()
}

provide(rendererKey, { core: props.core, open, openNeuron })

const part = ref<UiPart>()
const failure = ref<string>()
const follow = useWatchedReads(props.core, () => void load())
async function load(): Promise<void> {
  try {
    const next = await props.core.ui.app()
    part.value = next
    failure.value = undefined
    follow(next.reads)
  } catch (error) {
    failure.value = error instanceof Error ? error.message : String(error)
  }
}
void load()
</script>

<template>
  <main class="app-view">
    <nav class="bar" aria-label="App">
      <button class="quiet" :disabled="state.history.length === 0" @click="back">← Back</button>
      <button class="quiet" :disabled="open === null" @click="openNeuron(core.ui.appId)">Home</button>
      <span v-if="open" class="open mono">{{ open }}</span>
    </nav>
    <ElementView v-if="part" :element="part.element" />
    <p v-if="failure" class="failure">{{ failure }}</p>
  </main>
</template>

<style scoped>
.app-view {
  padding: 16px 20px;
}
.bar {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 14px;
}
.open {
  color: var(--muted);
  font-size: 11px;
}
.mono {
  font-family: var(--mono);
}
.failure {
  color: var(--danger);
}
</style>
