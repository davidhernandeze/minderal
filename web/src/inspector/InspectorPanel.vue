<script setup lang="ts">
import { library, type Core, type Element } from '@minderal/core'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import NeuronJson from './NeuronJson.vue'

/**
 * The inspector: a neuron as it is stored, starting at the app neuron, with every neuron id a link
 * to that neuron; its local values on this device (dataset.md §29); and, when an element of the app was picked, what
 * that element is made of.
 */
const props = defineProps<{ core: Core; element: Element | undefined }>()

const history = ref<string[]>([])
const current = ref(props.core.ui.appId)
const stored = ref<unknown>()
const locals = ref<Record<string, unknown>>({})
const definition = ref<unknown>()
/** Its @to: each key, its own or inherited along its chain, the nearest first, with where it comes from (DS-9.6). */
const representations = ref<Record<string, { from: string; entry: unknown }>>({})

async function storedForm(id: string): Promise<unknown> {
  if (id.startsWith('core:')) return library.storedForm(id) ?? null
  return (await props.core.dataset.read(id))?.stored ?? null
}

async function load(id: string): Promise<void> {
  stored.value = await storedForm(id)
  representations.value = await toOf(id, stored.value as Record<string, unknown> | null)
  const instance = id.startsWith('core:') ? undefined : await props.core.dataset.read(id)
  locals.value = Object.fromEntries(Object.entries(instance?.values ?? {}).filter(([, read]) => read.from === 'local').map(([name, read]) => [name, read.value]))
}

/** The @to a neuron has: its own, then each definition's along its chain, up to core:neuron; the nearest wins. */
async function toOf(id: string, own: Record<string, unknown> | null): Promise<Record<string, { from: string; entry: unknown }>> {
  const found: Record<string, { from: string; entry: unknown }> = {}
  const take = (from: string, form: Record<string, unknown> | null): void => {
    const to = form?.['@to']
    if (to === null || typeof to !== 'object' || Array.isArray(to)) return
    for (const [key, entry] of Object.entries(to as Record<string, unknown>)) if (!(key in found)) found[key] = { from, entry }
  }
  take(id, own)
  const seen = new Set<string>([id])
  let next = typeof own?.['@extends'] === 'string' ? (own['@extends'] as string) : id === 'core:neuron' ? undefined : 'core:neuron'
  while (next !== undefined && !seen.has(next)) {
    seen.add(next)
    const form = (await storedForm(next)) as Record<string, unknown> | null
    take(next, form)
    next = next === 'core:neuron' ? undefined : typeof form?.['@extends'] === 'string' ? (form['@extends'] as string) : 'core:neuron'
  }
  return found
}

function open(id: string): void {
  if (id === current.value) return
  history.value = [...history.value, current.value].slice(-50)
  current.value = id
}
function back(): void {
  const previous = history.value.at(-1)
  if (previous === undefined) return
  history.value = history.value.slice(0, -1)
  current.value = previous
}
function toApp(): void {
  open(props.core.ui.appId)
}

watch(current, (id) => void load(id), { immediate: true })
// what the app shows changes: the neuron is read again
const stop = props.core.dataset.watch(() => void load(current.value))
onBeforeUnmount(stop)

// a picked element shows the neuron it shows, and its own make-up
watch(
  () => props.element,
  async (element) => {
    if (element === undefined) return
    if (element.thing?.kind === 'neuron') open(element.thing.id)
    definition.value = element.ui === null ? null : await storedForm(element.ui)
  },
)

const own = computed(() => {
  if (props.element === undefined) return undefined
  const { children: _children, ...rest } = props.element
  return rest
})
</script>

<template>
  <aside class="inspector">
    <p class="nav">
      <button class="quiet" :disabled="history.length === 0" @click="back">← Back</button>
      <button class="quiet" :disabled="current === core.ui.appId" @click="toApp">App neuron</button>
      <span class="mono muted">{{ current }}</span>
    </p>
    <pre class="json"><NeuronJson :value="stored" @open="open" /></pre>
    <template v-if="Object.keys(representations).length > 0">
      <h4>Its @to, own and inherited</h4>
      <pre class="json"><NeuronJson :value="representations" @open="open" /></pre>
    </template>
    <template v-if="Object.keys(locals).length > 0">
      <h4>Its local values on this device</h4>
      <pre class="json"><NeuronJson :value="locals" @open="open" /></pre>
    </template>
    <template v-if="element">
      <h4>Picked: {{ element.ui ?? 'no UI' }} <span v-if="element.key" class="muted">“{{ element.key }}”</span></h4>
      <p class="muted small">{{ element.chain.join(' → ') }}</p>
      <pre class="json"><NeuronJson :value="element.attributes" @open="open" /></pre>
      <details>
        <summary class="muted small">Its UI definition</summary>
        <pre class="json"><NeuronJson :value="definition" @open="open" /></pre>
      </details>
      <details>
        <summary class="muted small">The whole element</summary>
        <pre class="json"><NeuronJson :value="own" @open="open" /></pre>
      </details>
    </template>
  </aside>
</template>

<style scoped>
.inspector {
  overflow: auto;
  padding: 10px 14px;
  font-size: 12px;
  min-width: 0;
}
.nav {
  display: flex;
  gap: 8px;
  align-items: center;
  margin: 0 0 8px;
}
.nav .mono {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
h4 {
  font-size: 12px;
  margin: 12px 0 4px;
}
.json {
  font-family: var(--mono);
  font-size: 11px;
  white-space: pre-wrap;
  word-break: break-all;
  margin: 0;
}
</style>
