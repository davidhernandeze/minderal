<script setup lang="ts">
import { NeuronRefusedError, type Core, type Json, type NeuronInstance, type Refusal } from '@minderal/core'
import { ref, shallowRef, watch } from 'vue'
import { describe } from '../composables/useCore'
import { describeRefusal } from './classify'

/**
 * The definer values a neuron holds in its `@to` (dataset.md §26, core-ui.md UI-4.9): each with what its output is,
 * kept, so it follows the definer, or copied once, so the neuron owns the definition it gives (DS-26.6, DS-26.7).
 */
const props = defineProps<{ core: Core; instance: NeuronInstance }>()
const emit = defineEmits<{ written: [id: string | undefined] }>()

interface Found {
  readonly path: readonly string[]
  readonly definer: string
  readonly output?: Json
  readonly space?: boolean
  readonly refusals?: readonly Refusal[]
}

const found = shallowRef<Found[]>([])
const error = ref<string>()
const busy = ref(false)

const isObject = (value: unknown): value is Record<string, Json> => value !== null && typeof value === 'object' && !Array.isArray(value)

/** Objects with `@extends` in `@to`, as entries and as named children, which may be definer values. */
function candidates(to: Json | undefined): { path: string[]; definer: string }[] {
  const out: { path: string[]; definer: string }[] = []
  const visit = (value: Json, path: string[], depth: number): void => {
    if (!isObject(value) || depth > 4) return
    if (typeof value['@extends'] === 'string' && path.length > 1) out.push({ path, definer: value['@extends'] })
    for (const [key, inner] of Object.entries(value)) if (!key.startsWith('@') || key === '@children') visit(inner, [...path, key], depth + 1)
  }
  if (isObject(to)) for (const [key, entry] of Object.entries(to)) visit(entry, ['@to', key], 1)
  return out
}

async function load(): Promise<void> {
  error.value = undefined
  const list: Found[] = []
  for (const one of candidates(props.instance.stored['@to'] as Json | undefined)) {
    const result = await props.core.dataset.definerOutput(props.instance.id, one.path)
    if ('refusals' in result) {
      // not a definer value: an entry or a child as written
      if (result.refusals.some((refusal) => refusal.rule === 'DS-26.3' && refusal.values['reason'] === 'no definer value there')) continue
      list.push({ ...one, refusals: result.refusals })
    } else if ('space' in result) list.push({ ...one, space: true })
    else list.push({ ...one, output: result.output })
  }
  found.value = list
}
watch(() => props.instance, () => void load(), { immediate: true })

async function copy(path: readonly string[]): Promise<void> {
  busy.value = true
  error.value = undefined
  try {
    await props.core.dataset.copyDefiner(props.instance.id, props.instance.rev, path)
    emit('written', props.instance.id)
  } catch (failure) {
    error.value = failure instanceof NeuronRefusedError ? failure.refusals.map(describeRefusal).join('; ') : describe(failure)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section v-if="found.length > 0" class="definers">
    <h4>Definer values <span class="muted">(§26)</span></h4>
    <div v-for="one in found" :key="one.path.join('.')" class="one">
      <p class="small">
        <span class="mono">{{ one.path.join('.') }}</span> keeps <span class="mono">{{ one.definer }}</span>: it follows the definer when it changes.
      </p>
      <p v-if="one.space" class="small muted">It reads the space where it stands, so it has an output only where it is shown, and is never copied (DS-26.11).</p>
      <ul v-else-if="one.refusals" class="refusals"><li v-for="(refusal, index) in one.refusals" :key="index">{{ describeRefusal(refusal) }}</li></ul>
      <template v-else>
        <pre>{{ JSON.stringify(one.output, null, 2) }}</pre>
        <button class="quiet" :disabled="busy" @click="copy(one.path)">Copy it: own this definition instead</button>
      </template>
    </div>
    <p v-if="error" class="error">{{ error }}</p>
  </section>
</template>

<style scoped>
.definers {
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 8px 10px;
  margin: 8px 0;
}
h4 {
  font-size: 13px;
  margin: 0 0 4px;
}
.one + .one {
  border-top: 1px solid var(--border);
  margin-top: 6px;
  padding-top: 6px;
}
.small {
  font-size: 12px;
  margin: 2px 0;
}
pre {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 6px 8px;
  font-size: 11px;
  overflow: auto;
  margin: 4px 0;
  max-height: 14rem;
}
.refusals,
.error {
  color: var(--danger);
  font-family: var(--mono);
  font-size: 12px;
}
</style>
