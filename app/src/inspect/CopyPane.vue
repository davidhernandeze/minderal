<script setup lang="ts">
import type { Core, NeuronInstance, State } from '@minderal/core'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { describe } from '../composables/useCore'
import { describeMissing, describeRefusal, states, titleOf } from './classify'
import ChildrenPanel from './ChildrenPanel.vue'
import CreateForm from './CreateForm.vue'
import NeuronActions from './NeuronActions.vue'
import PathConsole from './PathConsole.vue'
import RunPanel from './RunPanel.vue'
import DefinerPanel from './DefinerPanel.vue'

const props = defineProps<{ core: Core }>()

type Role = 'definition' | 'data'
const instances = ref<NeuronInstance[]>([])
const state = ref<State | 'all'>('all')
const role = ref<Role | 'all'>('all')
const selected = ref<string>()
const error = ref<string>()
let stopWatching: (() => void) | undefined
let reloading: ReturnType<typeof setTimeout> | undefined

async function reload(): Promise<void> {
  try {
    instances.value = await props.core.dataset.readAll()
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

const count = (wanted: State): number => instances.value.filter((instance) => instance.state === wanted).length
const shown = computed(() =>
  instances.value.filter((instance) => (state.value === 'all' || instance.state === state.value) && (role.value === 'all' || instance.role === role.value)),
)
const current = computed(() => instances.value.find((instance) => instance.id === selected.value))
const names = computed(() => new Map(instances.value.map((instance) => [instance.id, titleOf(instance)])))
const nameOf = (id: string): string => (id.startsWith('core:') ? id : (names.value.get(id) ?? id))
const values = computed(() => Object.entries(current.value?.values ?? {}).sort(([a], [b]) => Number(a.startsWith('@')) - Number(b.startsWith('@')) || a.localeCompare(b)))
const json = (value: unknown): string => JSON.stringify(value)
/** An outdated relation reads a draft: a theoretical neuron, shown by its own form (DS-14.19, DS-18.7). */
const isDraft = (value: unknown): boolean => value !== null && typeof value === 'object' && !Array.isArray(value)
/** A value that names a neuron of the copy, which the table shows as a link to it. */
const linked = (value: unknown): string | undefined => (typeof value === 'string' && names.value.has(value) ? value : undefined)
const creating = ref(false)

/** After a write: read the copy again, and keep the written neuron selected while it exists. */
async function written(id: string | undefined): Promise<void> {
  await reload()
  selected.value = id
  creating.value = false
}
</script>

<template>
  <section class="pane">
    <div class="list">
      <header>
        <h2>The copy <span class="count">{{ instances.length }}</span></h2>
        <p class="muted small">Every neuron of this core's copy, read through its definitions (§3, §18).</p>
        <button class="quiet new" @click="creating = !creating">{{ creating ? 'Close' : 'New neuron' }}</button>
      </header>
      <CreateForm v-if="creating" :core="core" :instances="instances" @created="written" />
      <div class="chips">
        <button class="chip" :class="{ on: state === 'all' }" @click="state = 'all'">All {{ instances.length }}</button>
        <button
          v-for="entry in states"
          :key="entry.state"
          class="chip"
          :class="[entry.state, { on: state === entry.state }]"
          :title="entry.note"
          @click="state = entry.state"
        >
          {{ entry.label }} {{ count(entry.state) }}
        </button>
      </div>
      <div class="chips">
        <button class="chip" :class="{ on: role === 'all' }" @click="role = 'all'">Every role</button>
        <button class="chip" :class="{ on: role === 'definition' }" @click="role = 'definition'">Definitions</button>
        <button class="chip" :class="{ on: role === 'data' }" @click="role = 'data'">Data neurons</button>
      </div>
      <p v-if="error" class="error">{{ error }}</p>
      <ul>
        <li v-for="instance in shown" :key="instance.id" :class="{ selected: instance.id === selected }" @click="selected = instance.id">
          <span class="title">
            <strong>{{ titleOf(instance) }}</strong>
            <small class="mono">{{ instance.role === 'definition' ? 'definition' : nameOf(instance.extends) }}</small>
          </span>
          <span class="tags">
            <span v-if="instance.deleted" class="tag deleted">deleted</span>
            <span class="tag" :class="instance.state">{{ instance.state }}</span>
          </span>
        </li>
      </ul>
      <p v-if="shown.length === 0" class="muted small">Nothing here.</p>
    </div>

    <div class="detail">
      <template v-if="current">
        <h3 class="mono">{{ current.id }}</h3>
        <p class="small">
          <span class="tag" :class="current.state">{{ current.state }}</span>
          {{ current.role ?? 'unknown role' }} · rev {{ current.rev.split('-')[0] }}
          <span v-if="current.chain.length > 0"> · {{ current.chain.map(nameOf).join(' → ') }}</span>
        </p>

        <div v-if="current.state === 'unresolved'" class="generic">
          <strong>This neuron cannot be shown</strong>
          <p v-for="missing in current.missing" :key="missing.id">{{ describeMissing(missing) }}</p>
        </div>
        <ul v-if="current.broken.length > 0" class="refusals">
          <li v-for="(refusal, index) in current.broken" :key="index">{{ describeRefusal(refusal) }}</li>
        </ul>
        <p v-if="current.textError" class="small error">No text: {{ current.textError.map(describeRefusal).join('; ') }}</p>
        <p v-if="current.dangling.length > 0" class="small warn">Dangling: {{ current.dangling.join(', ') }} (DS-12.9)</p>
        <NeuronActions :core="core" :instance="current" @written="written" />
        <DefinerPanel v-if="current.state !== 'unresolved' && !current.deleted" :core="core" :instance="current" @written="written" />
        <RunPanel v-if="current.state === 'valid' && !current.deleted" :core="core" :instance="current" @written="written" />
        <PathConsole v-if="current.state !== 'unresolved'" :core="core" :id="current.id" @open="(id) => (selected = id)" />
        <ChildrenPanel v-if="current.state !== 'unresolved'" :core="core" :instance="current" :instances="instances" :name-of="nameOf" @open="(id) => (selected = id)" />

        <table v-if="values.length > 0" class="values">
          <tr v-for="[name, read] in values" :key="name" :class="{ core: name.startsWith('@') }">
            <th class="mono">{{ name }}</th>
            <td class="mono">
              <button v-if="linked(read.value)" class="link" @click="selected = linked(read.value)">{{ nameOf(read.value as string) }}</button>
              <template v-else>{{ json(read.value) }}</template>
            </td>
            <td class="from muted">
              <template v-if="read.from === 'default'">default</template>
              <span v-else-if="read.from === 'outdated'" class="outdated" :title="`stored as ${json(read.stored)}, which a write replaces (DS-14.21)`">
                {{ isDraft(read.value) ? 'theoretical' : 'outdated' }}<template v-if="read.throughNull"> · through core:null</template><template v-if="read.dangling"> · dangling</template>
              </span>
            </td>
          </tr>
        </table>
        <details>
          <summary class="small muted">Stored</summary>
          <pre>{{ JSON.stringify(current.stored, null, 2) }}</pre>
        </details>
      </template>
      <p v-else class="muted">Pick a neuron.</p>
    </div>
  </section>
</template>

<style scoped>
.outdated {
  color: var(--warn);
  cursor: help;
}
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
.chips {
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
.chip.invalid:not(.on) {
  color: var(--danger);
}
.chip.unresolved:not(.on) {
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
  align-items: center;
  gap: 8px;
  padding: 6px 4px;
  border-bottom: 1px solid var(--border);
  cursor: pointer;
}
.list li.selected {
  background: var(--flash);
}
.title {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.title strong {
  font-weight: 500;
  font-size: 13px;
}
.title small {
  color: var(--muted);
  font-size: 11px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tag {
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--chip);
  color: var(--ok);
}
.tag.invalid {
  color: var(--danger);
}
.tag.unresolved,
.tag.deleted {
  color: var(--warn);
}
.tags {
  display: flex;
  gap: 4px;
  flex-shrink: 0;
}
.new {
  margin-bottom: 8px;
}
.generic {
  border: 1px dashed var(--warn);
  border-radius: 8px;
  padding: 8px 10px;
  font-size: 13px;
  margin-bottom: 8px;
}
.generic p {
  margin: 4px 0 0;
}
.refusals li {
  color: var(--danger);
  font-family: var(--mono);
  font-size: 12px;
}
.values {
  border-collapse: collapse;
  width: 100%;
  font-size: 12px;
  margin: 8px 0;
}
.values th,
.values td {
  text-align: left;
  padding: 3px 6px;
  border-bottom: 1px solid var(--border);
  vertical-align: top;
  word-break: break-word;
}
.values th {
  font-weight: 500;
  white-space: nowrap;
}
.values tr.core th {
  color: var(--muted);
}
.from {
  width: 1%;
  white-space: nowrap;
}
pre {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 10px;
  font-size: 11px;
  overflow: auto;
  max-height: 420px;
}
.error {
  color: var(--danger);
  font-size: 12px;
}
.warn {
  color: var(--warn);
}
.link {
  background: none;
  color: var(--accent);
  padding: 0;
  font: inherit;
  text-align: left;
}
@media (max-width: 900px) {
  .pane {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
