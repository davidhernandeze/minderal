<script setup lang="ts">
import type { Core } from '@minderal/core'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { describe } from '../composables/useCore'
import { classify, describeRefusal, kinds, type Classified, type Kind } from './classify'

const props = defineProps<{ core: Core }>()

const classified = ref<Classified[]>([])
const kind = ref<Kind | 'all'>('all')
const selected = ref<string>()
const error = ref<string>()
let stopWatching: (() => void) | undefined
let reloading: ReturnType<typeof setTimeout> | undefined

async function reload(): Promise<void> {
  try {
    classified.value = (await props.core.dataset.list()).map(classify)
    error.value = undefined
  } catch (failure) {
    error.value = describe(failure)
  }
}

watch(
  () => props.core,
  (core) => {
    stopWatching?.()
    void reload()
    stopWatching = core.dataset.watch(() => {
      clearTimeout(reloading)
      reloading = setTimeout(() => void reload(), 150)
    })
  },
  { immediate: true },
)
onBeforeUnmount(() => {
  stopWatching?.()
  clearTimeout(reloading)
})

const counts = computed(() => {
  const counts = new Map<Kind, number>()
  for (const entry of classified.value) counts.set(entry.kind, (counts.get(entry.kind) ?? 0) + 1)
  return counts
})
const shown = computed(() => (kind.value === 'all' ? classified.value : classified.value.filter((entry) => entry.kind === kind.value)))
const current = computed(() => classified.value.find((entry) => entry.document._id === selected.value))
const json = computed(() => (current.value === undefined ? '' : JSON.stringify(current.value.document, null, 2)))
const label = (value: Kind): string => kinds.find((entry) => entry.kind === value)?.label ?? value
</script>

<template>
  <section class="pane">
    <div class="list">
      <header>
        <h2>The copy <span class="count">{{ classified.length }}</span></h2>
        <p class="muted small">Every document of this core's copy, by what its id says (§8, §11).</p>
      </header>
      <div class="kinds" role="tablist">
        <button class="chip" :class="{ on: kind === 'all' }" @click="kind = 'all'">All {{ classified.length }}</button>
        <button
          v-for="entry in kinds"
          v-show="(counts.get(entry.kind) ?? 0) > 0 || entry.kind === 'definition' || entry.kind === 'data'"
          :key="entry.kind"
          class="chip"
          :class="{ on: kind === entry.kind, warn: entry.kind !== 'definition' && entry.kind !== 'data' }"
          :title="entry.note"
          @click="kind = entry.kind"
        >
          {{ entry.label }} {{ counts.get(entry.kind) ?? 0 }}
        </button>
      </div>
      <p v-if="error" class="error">{{ error }}</p>
      <ul>
        <li
          v-for="entry in shown"
          :key="entry.document._id"
          :class="{ selected: entry.document._id === selected }"
          @click="selected = entry.document._id"
        >
          <span class="mono id">{{ entry.document._id }}</span>
          <span class="tags">
            <span class="tag" :class="entry.kind">{{ label(entry.kind) }}</span>
            <span v-if="entry.format.length > 0" class="tag bad">format</span>
          </span>
        </li>
      </ul>
      <p v-if="shown.length === 0" class="muted small">Nothing here.</p>
    </div>

    <div class="detail">
      <template v-if="current">
        <h3 class="mono">{{ current.document._id }}</h3>
        <p class="muted small">{{ kinds.find((entry) => entry.kind === current?.kind)?.note }}</p>
        <ul v-if="current.format.length > 0" class="refusals">
          <li v-for="(refusal, index) in current.format" :key="index">{{ describeRefusal(refusal) }}</li>
        </ul>
        <p v-else class="muted small">Follows the format beneath every neuron (§5).</p>
        <pre>{{ json }}</pre>
      </template>
      <p v-else class="muted">Pick a document.</p>
    </div>
  </section>
</template>

<style scoped>
.pane {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr);
  gap: 16px;
  min-height: 0;
}
h2 {
  font-size: 15px;
  margin: 0;
}
h3 {
  font-size: 13px;
  margin: 0 0 4px;
  word-break: break-all;
}
.count {
  color: var(--muted);
  font-weight: normal;
}
.small {
  font-size: 12px;
  margin: 4px 0 8px;
}
.kinds {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 8px;
}
.chip {
  background: var(--chip);
  color: var(--text);
  font-size: 12px;
  padding: 3px 9px;
}
.chip.on {
  background: var(--accent);
  color: var(--on-accent);
}
.chip.warn:not(.on) {
  color: var(--warn);
}
ul {
  list-style: none;
  margin: 0;
  padding: 0;
}
.list ul {
  border-top: 1px solid var(--border);
  max-height: 560px;
  overflow-y: auto;
}
.list li {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 4px;
  border-bottom: 1px solid var(--border);
  cursor: pointer;
}
.list li.selected {
  background: var(--flash);
}
.id {
  font-size: 11px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tags {
  display: flex;
  gap: 4px;
  flex-shrink: 0;
}
.tag {
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--chip);
  color: var(--muted);
}
.tag.malformed,
.tag.unknown-form,
.tag.core-id,
.tag.bad {
  color: var(--warn);
}
.refusals li {
  color: var(--danger);
  font-family: var(--mono);
  font-size: 12px;
}
pre {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 10px;
  font-size: 11px;
  overflow: auto;
  max-height: 560px;
}
.error {
  color: var(--danger);
  font-size: 12px;
}
@media (max-width: 900px) {
  .pane {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
