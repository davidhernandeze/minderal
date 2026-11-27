<script setup lang="ts">
import type { Core } from '@minderal/core'
import { computed, ref } from 'vue'

const props = defineProps<{ core: Core }>()

const filter = ref('')
const selected = ref('core:neuron')

const ids = computed(() => props.core.library.ids())
const shown = computed(() => {
  const text = filter.value.trim().toLowerCase()
  if (text === '') return ids.value
  return ids.value.filter((id) => id.includes(text))
})
const stored = computed(() => props.core.library.storedForm(selected.value))
const chain = computed(() => props.core.library.chain(selected.value))
const json = computed(() => JSON.stringify(stored.value, null, 2))
/** What a core definition extends: core definitions hold no name, and show by their id (DS-16.11). */
const parentOf = (id: string): string => (id === 'core:neuron' ? 'itself' : (props.core.library.extendsOf(id) ?? ''))
</script>

<template>
  <section class="pane">
    <div class="list">
      <header>
        <h2>Core library <span class="count">{{ ids.length }}</span></h2>
        <p class="muted small">The core definitions of this library version, in stored form (DS-5.3).</p>
      </header>
      <input v-model="filter" placeholder="Filter by id" aria-label="Filter core definitions" />
      <ul>
        <li v-for="id in shown" :key="id" :class="{ selected: id === selected }" @click="selected = id">
          <span class="mono id">{{ id }}</span>
          <span class="muted name">{{ parentOf(id) }}</span>
        </li>
      </ul>
    </div>

    <div class="detail">
      <h3 class="mono">{{ selected }}</h3>
      <p class="chain small">
        <template v-for="(id, index) in chain" :key="id">
          <button class="link mono" @click="selected = id">{{ id }}</button>
          <span v-if="index < chain.length - 1" class="muted"> → </span>
        </template>
      </p>
      <pre>{{ json }}</pre>
    </div>
  </section>
</template>

<style scoped>
.pane {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr);
  gap: 16px;
}
h2 {
  font-size: 15px;
  margin: 0;
}
h3 {
  font-size: 13px;
  margin: 0 0 4px;
}
.count {
  color: var(--muted);
  font-weight: normal;
}
.small {
  font-size: 12px;
  margin: 4px 0 8px;
}
input {
  width: 100%;
  margin-bottom: 8px;
}
ul {
  list-style: none;
  margin: 0;
  padding: 0;
  border-top: 1px solid var(--border);
  max-height: 560px;
  overflow-y: auto;
}
li {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 4px;
  border-bottom: 1px solid var(--border);
  cursor: pointer;
}
li.selected {
  background: var(--flash);
}
.id {
  font-size: 12px;
}
.name {
  font-size: 12px;
}
.link {
  background: none;
  color: var(--accent);
  padding: 0;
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
@media (max-width: 900px) {
  .pane {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
