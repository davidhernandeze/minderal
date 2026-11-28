<script setup lang="ts">
import type { Core, Json, NeuronInstance, ParseReport, Refusal } from '@minderal/core'
import { computed, ref, watch } from 'vue'
import { describe } from '../composables/useCore'
import { describeRefusal } from './classify'

/**
 * Parses any input into any definition of the copy (dataset.md §19): the result, a value or a draft, and the keys of
 * `@from` it went through (DS-19.33). Nothing is written (DS-19.2).
 */
const props = defineProps<{ core: Core }>()

const definitions = ref<NeuronInstance[]>([])
const into = ref('')
const kind = ref('')
const input = ref('"Ana"')
const report = ref<ParseReport>()
const error = ref<string>()

async function load(): Promise<void> {
  try {
    const all = await props.core.dataset.readAll()
    definitions.value = all.filter((one) => one.role === 'definition' && one.state === 'valid' && !one.deleted)
    if (into.value === '' && definitions.value[0] !== undefined) into.value = definitions.value[0].id
  } catch (failure) {
    error.value = describe(failure)
  }
}
watch(() => props.core, () => void load(), { immediate: true })

const choices = computed(() => [
  ...definitions.value.map((one) => ({ id: one.id, label: `${one.text ?? (one.stored['@name'] as string | undefined) ?? one.id}` })),
  ...props.core.library
    .ids()
    .filter((id) => props.core.library.chain(id).includes('core:primitive'))
    .map((id) => ({ id, label: id })),
])

/** JSON typed by a person; anything that does not parse is shown as such, never evaluated. */
function readJson(text: string): { ok: true; value: Json } | { ok: false; error: string } {
  try {
    return { ok: true, value: JSON.parse(text) as Json }
  } catch (failure) {
    return { ok: false, error: failure instanceof Error ? failure.message : String(failure) }
  }
}
const parsedInput = computed(() => readJson(input.value))

let asked = 0
watch(
  [into, kind, input],
  async () => {
    const given = parsedInput.value
    if (into.value === '' || !given.ok) {
      report.value = undefined
      return
    }
    const ticket = ++asked
    try {
      const next = await props.core.dataset.parseReport(given.value, into.value, kind.value === '' ? {} : { kind: kind.value })
      if (ticket === asked) {
        report.value = next
        error.value = undefined
      }
    } catch (failure) {
      if (ticket === asked) error.value = describe(failure)
    }
  },
  { immediate: true },
)

const nameOf = (id: string): string => choices.value.find((one) => one.id === id)?.label ?? id
const lines = (refusals: readonly Refusal[]): string[] => refusals.map(describeRefusal)
</script>

<template>
  <section class="parse">
    <header>
      <h3>Parse into a definition</h3>
      <p class="muted small">Any input into any definition of the copy, through the keys of its <span class="mono">@from</span> (§19). Nothing is written.</p>
    </header>
    <label>
      Definition
      <select v-model="into">
        <option v-for="one in choices" :key="one.id" :value="one.id">{{ one.label }}</option>
      </select>
    </label>
    <label>
      Kind of the input, optional (DS-19.9)
      <select v-model="kind">
        <option value="">— by its form</option>
        <option v-for="one in choices" :key="one.id" :value="one.id">{{ one.label }}</option>
      </select>
    </label>
    <label>
      Input, as JSON
      <textarea v-model="input" rows="4" spellcheck="false" />
      <span v-if="!parsedInput.ok" class="error">{{ parsedInput.error }}</span>
    </label>
    <p v-if="error" class="error">{{ error }}</p>
    <template v-if="report">
      <h4>Keys it went through</h4>
      <ol v-if="report.passed.length > 0" class="keys">
        <li v-for="(key, index) in report.passed" :key="index" class="mono">{{ nameOf(key) }}</li>
      </ol>
      <p v-else class="small muted">None: the input had the definition's own form.</p>
      <template v-if="report.ok">
        <h4>{{ report.draft ? 'A draft' : 'A value' }}<span v-if="report.holdsDrafts" class="muted"> · holding drafts, which only saving creates (DS-19.20)</span></h4>
        <pre class="ok">{{ JSON.stringify(report.value, null, 2) }}</pre>
      </template>
      <template v-else>
        <h4>Refused</h4>
        <ul class="refusals"><li v-for="line in lines(report.refusals)" :key="line">{{ line }}</li></ul>
      </template>
    </template>
  </section>
</template>

<style scoped>
.parse {
  display: flex;
  flex-direction: column;
  gap: 8px;
  border-top: 1px solid var(--border);
  padding-top: 12px;
  margin-top: 12px;
}
h3 {
  font-size: 14px;
  margin: 0;
}
h4 {
  font-size: 13px;
  margin: 6px 0 2px;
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
.keys {
  margin: 0;
  padding-left: 18px;
  font-size: 12px;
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
</style>
