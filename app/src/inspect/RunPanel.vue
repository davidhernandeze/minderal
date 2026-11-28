<script setup lang="ts">
import type { Core, Json, JsonObject, NeuronInstance, RunReport } from '@minderal/core'
import { ref, watch } from 'vue'
import { describe } from '../composables/useCore'
import { describeRefusal } from './classify'

/**
 * Runs any function of a neuron (dataset.md DS-24.14), with the inputs and parameters given as JSON, and shows its
 * report (DS-24.21): what it wrote, what it skipped, or the step that failed. It writes as a whole or not at all.
 */
const props = defineProps<{ core: Core; instance: NeuronInstance }>()
const emit = defineEmits<{ written: [id: string | undefined] }>()

const names = ref<string[]>([])
const name = ref('')
const inputs = ref('{}')
const report = ref<RunReport>()
const error = ref<string>()
const busy = ref(false)

watch(
  () => props.instance.id,
  async (id) => {
    report.value = undefined
    error.value = undefined
    names.value = await props.core.dataset.functions(id)
    name.value = names.value[0] ?? ''
  },
  { immediate: true },
)

async function run(): Promise<void> {
  let given: Json
  try {
    given = JSON.parse(inputs.value) as Json
  } catch (failure) {
    error.value = `Not JSON: ${failure instanceof Error ? failure.message : String(failure)}`
    return
  }
  if (given === null || typeof given !== 'object' || Array.isArray(given)) {
    error.value = 'Inputs are an object of names to values'
    return
  }
  busy.value = true
  error.value = undefined
  try {
    report.value = await props.core.dataset.run(props.instance.id, name.value, given as JsonObject)
    if (report.value.ok && report.value.written.length > 0) emit('written', props.instance.id)
  } catch (failure) {
    error.value = describe(failure)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <details class="run">
    <summary class="small">Run a function <span class="muted">({{ names.length }})</span></summary>
    <div class="form">
      <select v-model="name" aria-label="Function">
        <option v-for="one in names" :key="one" :value="one">{{ one }}</option>
      </select>
      <textarea v-model="inputs" rows="3" spellcheck="false" aria-label="Inputs, as JSON" />
      <button :disabled="busy || name === ''" @click="run">Run</button>
    </div>
    <p v-if="error" class="error">{{ error }}</p>
    <div v-if="report" class="report small">
      <strong :class="report.ok ? 'ok' : 'error'">{{ report.ok ? report.report ?? 'Done' : 'Failed: nothing was written' }}</strong>
      <p v-if="report.ok">Result <span class="mono">{{ JSON.stringify(report.result) }}</span> · wrote {{ report.written.length }}</p>
      <p v-for="(one, index) in report.skipped" :key="`s${index}`" class="muted">Skipped {{ one.step }}: {{ one.refusals.map(describeRefusal).join('; ') }}</p>
      <p v-if="report.failed" class="error">At {{ report.failed.step }}: {{ report.failed.refusals.map(describeRefusal).join('; ') }}</p>
    </div>
  </details>
</template>

<style scoped>
.run {
  margin: 8px 0;
}
.form {
  display: grid;
  grid-template-columns: minmax(0, 12rem) minmax(0, 1fr) auto;
  gap: 6px;
  align-items: start;
  margin-top: 6px;
}
select,
textarea {
  font-family: var(--mono);
  font-size: 12px;
  background: var(--surface);
  color: var(--text);
  border: 1px solid var(--border);
  border-radius: 7px;
  padding: 4px 8px;
}
.small {
  font-size: 12px;
}
.report p {
  margin: 4px 0 0;
}
.ok {
  color: var(--ok);
}
.error {
  color: var(--danger);
  font-family: var(--mono);
  font-size: 12px;
}
</style>
