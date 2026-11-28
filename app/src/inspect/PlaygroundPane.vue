<script setup lang="ts">
import type { Core, Json, JsonObject, Refusal } from '@minderal/core'
import { computed, ref } from 'vue'
import { describeRefusal } from './classify'
import ParsePane from './ParsePane.vue'

const props = defineProps<{ core: Core }>()

const primitives = computed(() => props.core.library.ids().filter((id) => props.core.library.chain(id).includes('core:primitive')))
const type = ref('core:string')
const settings = ref('{ "@trim": true, "@max": 10 }')
const input = ref('"  Ana María  "')

/** JSON typed by a person; anything that does not parse is shown as such, never evaluated. */
function readJson(text: string): { ok: true; value: Json } | { ok: false; error: string } {
  try {
    return { ok: true, value: JSON.parse(text) as Json }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

const parsedSettings = computed(() => (settings.value.trim() === '' ? ({ ok: true, value: {} } as const) : readJson(settings.value)))
const parsedInput = computed(() => readJson(input.value))
const declaration = computed<JsonObject | undefined>(() => {
  const given = parsedSettings.value
  if (!given.ok || given.value === null || typeof given.value !== 'object' || Array.isArray(given.value)) return undefined
  return { ...(given.value as JsonObject), '@extends': type.value }
})

const configured = computed(() => (declaration.value === undefined ? undefined : props.core.library.configure(declaration.value)))
const result = computed(() => {
  if (declaration.value === undefined || !parsedInput.value.ok) return undefined
  return props.core.library.parse(parsedInput.value.value, declaration.value)
})
const asStored = computed(() => {
  if (declaration.value === undefined || !parsedInput.value.ok) return undefined
  return props.core.library.check(parsedInput.value.value, declaration.value)
})

/** The pipeline: each primitive of the chain from core:primitive to the type, with its parsers (DS-19.22). */
const pipeline = computed(() =>
  [...props.core.library.chain(type.value)]
    .reverse()
    .filter((id) => props.core.library.chain(id).includes('core:primitive'))
    .map((id) => {
      const from = props.core.library.storedForm(id)?.['@from'] as JsonObject | undefined
      const parsers = ((from?.['@self'] ?? []) as JsonObject[]).map((entry) => String(entry['@parser']))
      const keys = Object.keys(from ?? {}).filter((key) => key !== '@self')
      return { id, parsers, keys }
    }),
)

const args = computed(() => (configured.value?.ok === true ? Object.fromEntries(configured.value.value.args) : undefined))
const fallback = computed(() => (configured.value?.ok === true ? configured.value.value.default : undefined))
const show = (value: Json | undefined): string => (value === undefined ? '— none: required' : JSON.stringify(value))
const lines = (refusals: readonly Refusal[]): string[] => refusals.map(describeRefusal)
</script>

<template>
  <section class="pane">
    <div class="form">
      <header>
        <h2>Playground</h2>
        <p class="muted small">Parses an input into a declaration of a core primitive (§19), and judges it as a stored value (DS-14.11). Nothing is written.</p>
      </header>
      <label>
        Type
        <select v-model="type">
          <option v-for="id in primitives" :key="id" :value="id">{{ id }}</option>
        </select>
      </label>
      <label>
        Parameters, as JSON
        <textarea v-model="settings" rows="3" spellcheck="false" />
        <span v-if="!parsedSettings.ok" class="error">{{ parsedSettings.error }}</span>
      </label>
      <label>
        Input, as JSON
        <textarea v-model="input" rows="3" spellcheck="false" />
        <span v-if="!parsedInput.ok" class="error">{{ parsedInput.error }}</span>
      </label>

      <h3>Pipeline</h3>
      <ol class="pipeline">
        <li v-for="step in pipeline" :key="step.id">
          <span class="mono">{{ step.id }}</span>
          <span v-if="step.parsers.length > 0" class="mono muted"> @self {{ step.parsers.join(' → ') }}</span>
          <span v-if="step.keys.length > 0" class="mono muted"> · reads {{ step.keys.join(', ') }}</span>
        </li>
      </ol>
      <ParsePane :core="core" />
    </div>

    <div class="detail">
      <template v-if="configured?.ok === false">
        <h3>The declaration is refused</h3>
        <ul class="refusals"><li v-for="line in lines(configured.refusals)" :key="line">{{ line }}</li></ul>
      </template>
      <template v-else-if="configured?.ok">
        <h3>Parameters as they read</h3>
        <pre>{{ JSON.stringify(args, null, 2) }}</pre>
        <p class="small">Default: <span class="mono">{{ show(fallback) }}</span> · nullable: {{ configured.value.nullable }}</p>
      </template>

      <template v-if="result && configured?.ok">
        <h3>Written as</h3>
        <pre v-if="result.ok" class="ok">{{ JSON.stringify(result.value) }}</pre>
        <ul v-else class="refusals"><li v-for="line in lines(result.refusals)" :key="line">{{ line }}</li></ul>
      </template>
      <template v-if="asStored && configured?.ok">
        <h3>Read as a stored value</h3>
        <p v-if="asStored.ok" class="small ok">valid: the pipeline returns it unchanged</p>
        <ul v-else class="refusals"><li v-for="line in lines(asStored.refusals)" :key="line">{{ line }}</li></ul>
      </template>
    </div>
  </section>
</template>

<style scoped>
.pane {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 16px;
}
.form {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
h2 {
  font-size: 15px;
  margin: 0;
}
h3 {
  font-size: 13px;
  margin: 10px 0 4px;
}
label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 13px;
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
.small {
  font-size: 12px;
  margin: 4px 0;
}
.pipeline {
  margin: 0;
  padding-left: 18px;
  font-size: 12px;
}
.pipeline li {
  margin: 2px 0;
}
pre {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 8px 10px;
  font-size: 12px;
  overflow: auto;
  margin: 0;
}
.ok {
  color: var(--ok);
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
@media (max-width: 900px) {
  .pane {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
