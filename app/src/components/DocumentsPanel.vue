<script setup lang="ts">
import { roleOf, type Core, type StoredDocument } from '@minderal/core'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { describe } from '../composables/useCore'

const props = defineProps<{ core: Core }>()

const documents = ref<StoredDocument[]>([])
const filter = ref<string>('all')
const title = ref('')
const error = ref<string>()
const flashed = ref(new Set<string>())
let stopWatching: (() => void) | undefined
let reloading: ReturnType<typeof setTimeout> | undefined

async function reload(): Promise<void> {
  try {
    documents.value = (await props.core.dataset.readAll())
      .filter((instance) => !instance.deleted)
      .map((instance) => instance.stored)
      .sort((a, b) => String(b['@created_at'] ?? '').localeCompare(String(a['@created_at'] ?? '')))
  } catch (failure) {
    error.value = describe(failure)
  }
}

watch(
  () => props.core,
  (core) => {
    stopWatching?.()
    void reload()
    stopWatching = core.dataset.watch((change) => {
      flashed.value = new Set([...flashed.value, change.id])
      setTimeout(() => {
        const next = new Set(flashed.value)
        next.delete(change.id)
        flashed.value = next
      }, 1500)
      clearTimeout(reloading)
      reloading = setTimeout(() => void reload(), 100)
    })
  },
  { immediate: true },
)
onBeforeUnmount(() => {
  stopWatching?.()
  clearTimeout(reloading)
})

/** What a document is: `definition`, or the definition a data neuron extends (DS-8.5), by its name. */
const kindOf = (document: StoredDocument): string => {
  if (roleOf(document._id) === 'definition') return 'definition'
  return String(document['@extends'] ?? 'core:neuron')
}
const names = computed(() => new Map(documents.value.map((document) => [document._id, String(document['@name'] ?? document._id)])))
const labelOf = (kind: string): string => (kind === 'definition' ? 'definitions' : kind === 'core:neuron' ? 'self-evolved' : (names.value.get(kind) ?? kind))
const types = computed(() => ['all', ...new Set(documents.value.map(kindOf))])
const shown = computed(() => (filter.value === 'all' ? documents.value : documents.value.filter((document) => kindOf(document) === filter.value)))
const titleOf = (document: StoredDocument): string => {
  if (typeof document.title === 'string') return document.title
  if (typeof document['@name'] === 'string') return document['@name']
  if (typeof document.first_name === 'string') return `${document.first_name} ${String(document.last_name ?? '')}`.trim()
  return document._id
}

async function addNeuron(): Promise<void> {
  const text = title.value.trim()
  if (text === '') return
  error.value = undefined
  try {
    // a self-evolved neuron (DS-8.22): it declares its own fields; the core gives it its id and @created_at
    await props.core.dataset.create('core:neuron', {
      '@fields': {
        title: 'core:string',
        body: { '@extends': 'core:string', '@multiline': true, '@max': 2000 },
        tags: { '@extends': 'core:inline-list', '@items_extend': 'core:string', '@max_items': 10 },
      },
      title: text,
      body: `Written in ${props.core.cluster.self?.name ?? 'the browser'}.`,
      tags: ['browser'],
    })
    title.value = ''
  } catch (failure) {
    error.value = describe(failure)
  }
}

async function toggle(document: StoredDocument): Promise<void> {
  try {
    await props.core.dataset.update(document._id, document._rev, { done: document.done !== true })
  } catch (failure) {
    error.value = describe(failure)
  }
}
</script>

<template>
  <section class="panel">
    <header>
      <h2>Documents <span class="count">{{ documents.length }}</span></h2>
      <select v-model="filter" aria-label="Filter by type">
        <option v-for="type in types" :key="type" :value="type">{{ type === 'all' ? 'all' : labelOf(type) }}</option>
      </select>
    </header>
    <form @submit.prevent="addNeuron">
      <input v-model="title" placeholder="New neuron title" aria-label="New neuron title" />
      <button type="submit">Add</button>
    </form>
    <p v-if="error" class="error">{{ error }}</p>
    <ul>
      <li v-for="document in shown" :key="document._id" :class="{ flash: flashed.has(document._id) }">
        <input v-if="typeof document.done === 'boolean'" type="checkbox" :checked="document.done === true" @change="toggle(document)" />
        <div>
          <strong>{{ titleOf(document) }}</strong>
          <small>{{ document._id }} · rev {{ document._rev.split('-')[0] }}</small>
        </div>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.panel {
  display: flex;
  flex-direction: column;
  min-height: 0;
}
header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
h2 {
  font-size: 15px;
  margin: 0;
}
.count {
  color: var(--muted);
  font-weight: normal;
}
form {
  display: flex;
  gap: 6px;
  margin: 10px 0;
}
form input {
  flex: 1;
  min-width: 0;
}
ul {
  list-style: none;
  padding: 0;
  margin: 0;
  overflow-y: auto;
  max-height: 520px;
  border-top: 1px solid var(--border);
}
li {
  display: flex;
  gap: 8px;
  align-items: flex-start;
  padding: 7px 4px;
  border-bottom: 1px solid var(--border);
  transition: background 0.6s;
}
li.flash {
  background: var(--flash);
  transition: none;
}
li div {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
strong {
  font-weight: 500;
  font-size: 13px;
}
small {
  color: var(--muted);
  font-family: var(--mono);
  font-size: 11px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.error {
  color: var(--danger);
  font-size: 12px;
}
</style>
