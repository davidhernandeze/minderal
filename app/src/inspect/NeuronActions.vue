<script setup lang="ts">
import { NeuronRefusedError, type Core, type Impact, type JsonObject, type NeuronInstance, type Refusal } from '@minderal/core'
import { computed, ref, watch } from 'vue'
import { describe } from '../composables/useCore'
import { describeRefusal } from './classify'

/** Writes on one neuron through the core's rules: update, delete, restore, purge (dataset.md §18, §20). */
const props = defineProps<{ core: Core; instance: NeuronInstance }>()
const emit = defineEmits<{ written: [id: string | undefined] }>()

const values = ref('')
const refusals = ref<readonly Refusal[]>([])
const error = ref<string>()
const busy = ref(false)

/** What an author would edit: the stored keys that are not storage keys or set only by the core. */
function editable(instance: NeuronInstance): JsonObject {
  const kept: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(instance.stored)) {
    if (key.startsWith('_') || ['@created_at', '@deleted_at', '@position', '@logs'].includes(key)) continue
    kept[key] = value
  }
  return kept as JsonObject
}

watch(
  () => props.instance,
  (instance) => {
    values.value = JSON.stringify(editable(instance), null, 2)
    refusals.value = []
    error.value = undefined
  },
  { immediate: true },
)

const canWrite = computed(() => props.instance.state !== 'unresolved' && props.instance.rev !== '')

async function run(write: () => Promise<NeuronInstance | undefined | void>, id: string | undefined): Promise<void> {
  busy.value = true
  refusals.value = []
  error.value = undefined
  try {
    await write()
    emit('written', id)
  } catch (failure) {
    if (failure instanceof NeuronRefusedError) refusals.value = failure.refusals
    else error.value = describe(failure)
  } finally {
    busy.value = false
  }
}

function update(): void {
  let parsed: unknown
  try {
    parsed = JSON.parse(values.value)
  } catch (failure) {
    error.value = `Not JSON: ${failure instanceof Error ? failure.message : String(failure)}`
    return
  }
  const { id, rev } = props.instance
  void run(async () => props.core.dataset.update(id, rev, parsed), id)
}

const impact = ref<Impact>()

/** DS-14.22: before a definition is updated, the neurons whose values would be outdated, invalid or unresolved. */
async function preview(): Promise<void> {
  let parsed: unknown
  try {
    parsed = JSON.parse(values.value)
  } catch (failure) {
    error.value = `Not JSON: ${failure instanceof Error ? failure.message : String(failure)}`
    return
  }
  refusals.value = []
  error.value = undefined
  try {
    impact.value = await props.core.dataset.impact(props.instance.id, props.instance.rev, parsed)
  } catch (failure) {
    impact.value = undefined
    if (failure instanceof NeuronRefusedError) refusals.value = failure.refusals
    else error.value = describe(failure)
  }
}
watch(
  () => props.instance,
  () => {
    impact.value = undefined
  },
)
/** The fields whose `@was` the update would add to (DS-14.18). */
const was = computed(() => {
  const fields = impact.value?.definition['@fields']
  if (fields === null || typeof fields !== 'object' || Array.isArray(fields)) return []
  return Object.entries(fields as Record<string, unknown>)
    .filter(([, declaration]) => declaration !== null && typeof declaration === 'object' && Array.isArray((declaration as Record<string, unknown>)['@was']))
    .map(([name, declaration]) => `${name}: ${((declaration as Record<string, unknown>)['@was'] as string[]).join(', ')}`)
})

const remove = (): void => void run(async () => props.core.dataset.delete(props.instance.id, props.instance.rev), props.instance.id)
const restore = (): void => void run(async () => props.core.dataset.restore(props.instance.id, props.instance.rev), props.instance.id)
const purge = (): void => void run(async () => props.core.dataset.purge(props.instance.id, props.instance.rev), undefined)
</script>

<template>
  <section class="actions">
    <template v-if="instance.deleted">
      <p class="small muted">Deleted: still stored and replicated, and missing for every other rule (DS-20.18).</p>
      <div class="buttons">
        <button :disabled="busy" @click="restore">Restore</button>
        <button class="danger" :disabled="busy" @click="purge">Purge for good</button>
      </div>
    </template>
    <template v-else-if="canWrite">
      <label class="small">
        Values to set, as JSON: an update changes only these (DS-18.16)
        <textarea v-model="values" rows="8" spellcheck="false" />
      </label>
      <div class="buttons">
        <button :disabled="busy" @click="update">Update</button>
        <button v-if="instance.role === 'definition'" class="quiet" :disabled="busy" @click="preview">Preview its effect</button>
        <button class="quiet" :disabled="busy" @click="remove">Delete</button>
      </div>
      <div v-if="impact" class="impact small">
        <strong>After this update (DS-14.22)</strong>
        <p v-if="was.length > 0">Earlier types kept in <span class="mono">@was</span>: {{ was.join('; ') }}</p>
        <p>Outdated: {{ impact.outdated.length === 0 ? 'none' : impact.outdated.map((one) => `${one.id} (${one.fields.join(', ')})`).join(', ') }}</p>
        <p>Invalid: {{ impact.invalid.length === 0 ? 'none' : impact.invalid.join(', ') }}</p>
        <p>Unresolved: {{ impact.unresolved.length === 0 ? 'none' : impact.unresolved.join(', ') }}</p>
      </div>
    </template>
    <p v-else class="small muted">{{ instance.rev === '' ? 'Not stored yet: its first write creates it (DS-2.9).' : 'An unresolved neuron is never updated or deleted (DS-3.14).' }}</p>
    <ul v-if="refusals.length > 0" class="refusals">
      <li v-for="(refusal, index) in refusals" :key="index">{{ describeRefusal(refusal) }}</li>
    </ul>
    <p v-if="error" class="error">{{ error }}</p>
  </section>
</template>

<style scoped>
.impact {
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 8px 10px;
  word-break: break-all;
}
.impact p {
  margin: 4px 0 0;
}
.actions {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 10px 0;
}
label {
  display: flex;
  flex-direction: column;
  gap: 4px;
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
.buttons {
  display: flex;
  gap: 6px;
}
button.danger {
  background: var(--danger);
}
.small {
  font-size: 12px;
  margin: 0;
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
