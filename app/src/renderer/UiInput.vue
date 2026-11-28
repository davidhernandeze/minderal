<script setup lang="ts">
import type { Element, Refusal } from '@minderal/core'
import { computed, ref, watch } from 'vue'
import { useEditors } from './editing'

/**
 * The context for editing (dataset.md DS-23.26): a box to write in or to check. An input that edits a field
 * (DS-23.19) sets it in the instance of its neuron when a person changes it (DS-18.9): what is typed is UI state
 * until then (core-ui.md UI-4.5), and a value that is refused leaves the content as it was, and says why.
 */
const props = defineProps<{ element: Element; as?: string }>()
const editors = useEditors()
const value = computed(() => props.element.attributes['@value'])
const text = computed(() => (value.value === null || value.value === undefined ? '' : typeof value.value === 'string' ? value.value : JSON.stringify(value.value)))
const editable = computed(() => editors !== undefined && props.element.edits !== undefined && props.element.attributes['@disabled'] !== true)
const edited = computed(() => props.element.edits !== undefined && editors?.edited(props.element.edits.neuron, props.element.edits.field) === true)
const typed = ref(text.value)
const refused = ref<readonly Refusal[]>()
watch(text, (next) => {
  typed.value = next
})

async function change(next: unknown): Promise<void> {
  const edits = props.element.edits
  if (editors === undefined || edits === undefined) return
  const result = await editors.set(edits.neuron, edits.field, next)
  refused.value = result.ok ? undefined : result.refusals
}
</script>

<template>
  <span class="input" :class="{ edited }">
    <input
      v-if="as === 'core:ui-checkbox'"
      type="checkbox"
      :checked="value === true"
      :disabled="!editable"
      :aria-label="element.label"
      @change="change(($event.target as HTMLInputElement).checked)"
    />
    <input
      v-else
      v-model="typed"
      class="ui-input"
      type="text"
      :readonly="!editable"
      :aria-label="element.label"
      :aria-invalid="refused !== undefined"
      :disabled="element.attributes['@disabled'] === true"
      @change="change(typed)"
    />
    <span v-if="refused" class="refused">{{ refused.map((one) => `${one.code} (${one.rule})`).join(', ') }}</span>
  </span>
</template>

<style scoped>
.input {
  display: inline-flex;
  flex-direction: column;
  gap: 0.125rem;
  min-width: 0;
  width: 100%;
}
.ui-input {
  min-width: 0;
  width: 100%;
}
/* an unsaved edit (DS-18.9) */
.edited .ui-input,
.edited input[type='checkbox'] {
  outline: 2px solid var(--warn);
  outline-offset: 1px;
}
.refused {
  color: var(--danger);
  font-size: 0.6875rem;
}
</style>
