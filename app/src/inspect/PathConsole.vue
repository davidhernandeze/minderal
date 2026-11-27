<script setup lang="ts">
import type { Core, Evaluation } from '@minderal/core'
import { ref, watch } from 'vue'
import { describe } from '../composables/useCore'
import { describeRefusal } from './classify'

/** Evaluates a member path from one neuron (dataset.md DS-16.16, DS-16.17). Nothing is written. */
const props = defineProps<{ core: Core; id: string }>()
const emit = defineEmits<{ open: [id: string] }>()

const path = ref('core:string')
const result = ref<Evaluation>()
const error = ref<string>()

watch(
  () => props.id,
  () => {
    result.value = undefined
    error.value = undefined
  },
)

async function evaluate(): Promise<void> {
  error.value = undefined
  try {
    result.value = await props.core.dataset.evaluate(props.id, path.value.trim())
  } catch (failure) {
    error.value = describe(failure)
  }
}
</script>

<template>
  <form class="console" @submit.prevent="evaluate">
    <label class="small">
      <span>Path from this neuron, such as <code>mother.core:string</code> or <code>born_at.core:year</code></span>
      <span class="row">
        <input v-model="path" class="mono" spellcheck="false" aria-label="Member path" />
        <button type="submit">Evaluate</button>
      </span>
    </label>
    <template v-if="result">
      <ul v-if="!result.ok" class="refusals">
        <li v-for="(refusal, index) in result.refusals" :key="index">{{ describeRefusal(refusal) }}</li>
      </ul>
      <p v-else-if="result.value === null" class="small muted">null: the path reached nothing</p>
      <p v-else-if="result.value.kind === 'neuron'" class="small">
        a neuron:
        <button class="link" type="button" @click="emit('open', (result.value as { id: string }).id)">{{ result.value.text ?? result.value.id }}</button>
      </p>
      <p v-else class="small">
        <span class="mono">{{ JSON.stringify(result.value.value) }}</span>
        <span class="muted"> · {{ result.value.type }}</span>
      </p>
    </template>
    <p v-if="error" class="error">{{ error }}</p>
  </form>
</template>

<style scoped>
.console {
  border-top: 1px solid var(--border);
  padding-top: 8px;
  margin: 8px 0;
}
label {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.row {
  display: flex;
  gap: 6px;
}
.row input {
  flex: 1;
  min-width: 0;
  font-size: 12px;
}
.small {
  font-size: 12px;
  margin: 4px 0;
}
.link {
  background: none;
  color: var(--accent);
  padding: 0;
}
.refusals {
  margin: 4px 0;
  padding-left: 18px;
}
.refusals li,
.error {
  color: var(--danger);
  font-family: var(--mono);
  font-size: 12px;
}
</style>
