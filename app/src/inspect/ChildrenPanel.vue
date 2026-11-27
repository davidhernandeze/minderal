<script setup lang="ts">
import type { Core, LeftOut, ListItem, NeuronInstance, Page } from '@minderal/core'
import { computed, ref, watch } from 'vue'
import { describe } from '../composables/useCore'

/**
 * The children of a neuron, or the items of a list, a page at a time (dataset.md DS-20.15, DS-22.14,
 * DS-22.15), with what a list leaves out and why (DS-22.3), and the lists a neuron is in (DS-22.16).
 */
const props = defineProps<{ core: Core; instance: NeuronInstance; instances: readonly NeuronInstance[]; nameOf: (id: string) => string }>()
const emit = defineEmits<{ open: [id: string] }>()

const PAGE = 10
const isList = computed(() => props.instance.role === 'data' && props.instance.chain.includes('core:list') && !props.instance.deleted)
const page = ref<Page<ListItem | { id: string; position: string | null }>>()
const leftOut = ref<LeftOut[]>([])
const lists = ref<string[]>([])
const adding = ref('')
const error = ref<string>()
let cursor: { after?: string; before?: string } = {}

const reasons: Record<LeftOut['reason'], string> = {
  definition: 'a definition: items are data neurons',
  unresolved: 'its definitions are missing, so it cannot be told whether it fits',
  does_not_fit: "it does not implement the list's @items_extend",
  dangling: 'its entry names a neuron that is missing or deleted',
  not_its_entry: 'an entry whose id is not the one derived from its list and item',
  child_too: 'a child of the list too: it counts once, as the child',
}

/** Data neurons that fit the list, and are not in it yet: what Add offers. */
const candidates = computed(() => {
  const itemsExtend = props.instance.values['@items_extend']?.value
  const shown = new Set((page.value?.items ?? []).map((item) => item.id))
  return props.instances.filter(
    (one) =>
      one.role === 'data' &&
      !one.deleted &&
      one.state === 'valid' &&
      !shown.has(one.id) &&
      (itemsExtend === 'core:neuron' || one.chain.includes(itemsExtend as string)) &&
      !one.chain.includes('core:list-entry'),
  )
})

async function load(): Promise<void> {
  error.value = undefined
  try {
    const dataset = props.core.dataset
    page.value = isList.value ? await dataset.items(props.instance.id, { limit: PAGE, ...cursor }) : await dataset.children(props.instance.id, { limit: PAGE, ...cursor })
    leftOut.value = isList.value ? await dataset.leftOut(props.instance.id) : []
    lists.value = props.instance.role === 'data' ? await dataset.listsOf(props.instance.id) : []
  } catch (failure) {
    error.value = describe(failure)
  }
}

watch(
  () => props.instance.id,
  () => {
    cursor = {}
    void load()
  },
  { immediate: true },
)
watch(
  () => props.instances,
  () => void load(),
)

function turn(to: { after?: string; before?: string }): void {
  cursor = to
  void load()
}

async function act(action: () => Promise<unknown>): Promise<void> {
  error.value = undefined
  try {
    await action()
    await load()
  } catch (failure) {
    error.value = describe(failure)
  }
}

const add = async (): Promise<void> => act(async () => props.core.dataset.add(props.instance.id, adding.value))
const remove = async (id: string): Promise<void> => act(async () => props.core.dataset.remove(props.instance.id, id))
async function toTop(item: ListItem | { id: string }): Promise<void> {
  const child = 'entry' in item && item.entry !== null ? item.entry : item.id
  const read = await props.core.dataset.read(child)
  if (read !== undefined) await act(async () => props.core.dataset.move(child, read.rev, 'first'))
}
</script>

<template>
  <div class="children">
    <template v-if="isList || (page && page.items.length > 0)">
      <h4>{{ isList ? 'Items' : 'Children' }} <span class="muted">a page of {{ PAGE }}</span></h4>
      <ol v-if="page && page.items.length > 0">
        <li v-for="item in page.items" :key="item.id">
          <button class="link" @click="emit('open', item.id)">{{ nameOf(item.id) }}</button>
          <small class="muted mono">
            {{ 'entry' in item ? (item.entry === null ? 'child' : 'entry') : '' }} {{ item.position ?? 'no position' }}
          </small>
          <span class="actions">
            <button class="quiet" title="Move to the first place (DS-20.14)" @click="toTop(item)">first</button>
            <button v-if="isList" class="quiet" title="Take it out of the list (DS-22.10)" @click="remove(item.id)">remove</button>
          </span>
        </li>
      </ol>
      <p v-else class="muted small">No items.</p>
      <p class="pager">
        <button class="quiet" :disabled="!page?.previous" @click="turn({ before: page?.previous as string })">← previous</button>
        <button class="quiet" :disabled="!page?.next" @click="turn({ after: page?.next as string })">next →</button>
      </p>
      <form v-if="isList" class="add" @submit.prevent="add">
        <select v-model="adding" aria-label="Neuron to add">
          <option value="" disabled>Add a neuron…</option>
          <option v-for="one in candidates" :key="one.id" :value="one.id">{{ nameOf(one.id) }}</option>
        </select>
        <button type="submit" :disabled="adding === ''">Add</button>
      </form>
      <template v-if="leftOut.length > 0">
        <h4>Left out <span class="muted">(DS-22.3)</span></h4>
        <ul class="left">
          <li v-for="one in leftOut" :key="one.child">
            <button class="link" @click="emit('open', one.child)">{{ nameOf(one.child) }}</button>
            <span v-if="one.item && one.item !== one.child" class="muted"> for {{ nameOf(one.item) }}</span>
            <small class="muted">: {{ reasons[one.reason] }}</small>
          </li>
        </ul>
      </template>
    </template>
    <p v-if="lists.length > 0" class="small">
      In lists:
      <template v-for="(list, index) in lists" :key="list">
        <span v-if="index > 0">, </span>
        <button class="link" @click="emit('open', list)">{{ nameOf(list) }}</button>
      </template>
    </p>
    <p v-if="error" class="error">{{ error }}</p>
  </div>
</template>

<style scoped>
.children {
  border-top: 1px solid var(--border);
  margin: 8px 0;
  padding-top: 8px;
}
h4 {
  font-size: 12px;
  margin: 4px 0;
}
ol,
.left {
  margin: 4px 0;
  padding-left: 22px;
  font-size: 12px;
}
li {
  margin: 2px 0;
}
.actions {
  margin-left: 6px;
}
.actions button,
.pager button {
  font-size: 11px;
  padding: 1px 6px;
}
.pager {
  display: flex;
  gap: 6px;
  margin: 4px 0;
}
.add {
  display: flex;
  gap: 6px;
  margin: 6px 0;
}
.add select {
  flex: 1;
  min-width: 0;
  font-size: 12px;
}
.link {
  background: none;
  color: var(--accent);
  padding: 0;
}
.small {
  font-size: 12px;
}
.error {
  color: var(--danger);
  font-family: var(--mono);
  font-size: 12px;
}
</style>
