<script setup lang="ts">
import { NeuronRefusedError, type Core, type NeuronInstance, type Refusal } from '@minderal/core'
import { computed, ref } from 'vue'
import { describe } from '../composables/useCore'
import { describeRefusal, titleOf } from './classify'

/** Creates a neuron through the core's rules: the core gives its id and @created_at (DS-11.6, DS-20.2). */
const props = defineProps<{ core: Core; instances: readonly NeuronInstance[] }>()
const emit = defineEmits<{ created: [id: string] }>()

const definition = ref('core:neuron')
const as = ref<'data' | 'definition'>('data')
const values = ref('{\n  "@fields": { "title": "core:string" },\n  "title": "A new neuron"\n}')
const refusals = ref<readonly Refusal[]>([])
const error = ref<string>()
const busy = ref(false)

/** What a neuron can extend: custom definitions that are valid, and core definitions that are not inline. */
const definitions = computed(() => {
  const custom = props.instances.filter((instance) => instance.role === 'definition' && instance.state === 'valid' && !instance.deleted)
  const core = props.core.library.ids().filter((id) => !props.core.library.chain(id).includes('core:inline') && id !== 'core:def')
  return [...core.map((id) => ({ id, label: id })), ...custom.map((instance) => ({ id: instance.id, label: `${titleOf(instance)} · ${instance.id.slice(0, 12)}…` }))]
})

async function create(): Promise<void> {
  refusals.value = []
  error.value = undefined
  let parsed: unknown
  try {
    parsed = JSON.parse(values.value)
  } catch (failure) {
    error.value = `Not JSON: ${failure instanceof Error ? failure.message : String(failure)}`
    return
  }
  busy.value = true
  try {
    const created = await props.core.dataset.create(definition.value, parsed, { as: as.value })
    emit('created', created.id)
  } catch (failure) {
    if (failure instanceof NeuronRefusedError) refusals.value = failure.refusals
    else error.value = describe(failure)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section class="create">
    <h3>New neuron</h3>
    <div class="row">
      <label>
        Extends
        <select v-model="definition">
          <option v-for="entry in definitions" :key="entry.id" :value="entry.id">{{ entry.label }}</option>
        </select>
      </label>
      <label>
        As
        <select v-model="as">
          <option value="data">data neuron</option>
          <option value="definition">definition</option>
        </select>
      </label>
    </div>
    <label>
      Values, as JSON
      <textarea v-model="values" rows="5" spellcheck="false" />
    </label>
    <button :disabled="busy" @click="create">Create</button>
    <ul v-if="refusals.length > 0" class="refusals">
      <li v-for="(refusal, index) in refusals" :key="index">{{ describeRefusal(refusal) }}</li>
    </ul>
    <p v-if="error" class="error">{{ error }}</p>
  </section>
</template>

<style scoped>
.create {
  display: flex;
  flex-direction: column;
  gap: 8px;
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 10px;
  margin-bottom: 12px;
}
h3 {
  font-size: 13px;
  margin: 0;
}
.row {
  display: flex;
  gap: 8px;
}
.row label:first-child {
  flex: 1;
  min-width: 0;
}
label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
}
textarea {
  font-family: var(--mono);
  font-size: 12px;
  background: var(--surface);
  color: var(--text);
  border: 1px solid var(--border);
  border-radius: 7px;
  padding: 6px 9px;
  resize: vertical;
}
button {
  align-self: flex-start;
}
.refusals {
  margin: 0;
  padding-left: 18px;
}
.refusals li,
.error {
  color: var(--danger);
  font-family: var(--mono);
  font-size: 12px;
}
</style>
