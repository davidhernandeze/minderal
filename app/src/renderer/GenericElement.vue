<script setup lang="ts">
import type { Element } from '@minderal/core'
import { ref } from 'vue'
import { describeMissing, describeRefusal } from '../inspect/classify'
import { useRenderer } from './context'

/**
 * The generic element (dataset.md DS-3.16, DS-13.9, DS-23.12): in place of an element that cannot be
 * shown, it says why. An unresolved neuron says what it misses, and a deleted definition can be restored.
 */
const props = defineProps<{ element: Element; unsupported?: boolean }>()
const { core } = useRenderer()
const failure = ref<string>()

async function restore(id: string): Promise<void> {
  failure.value = undefined
  try {
    const read = await core.dataset.read(id)
    if (read !== undefined) await core.dataset.restore(id, read.rev)
  } catch (error) {
    failure.value = error instanceof Error ? error.message : String(error)
  }
}
const thingName = props.element.thing?.kind === 'neuron' ? props.element.thing.id : undefined
</script>

<template>
  <span class="generic" role="note">
    <template v-if="unsupported">This core UI cannot display {{ element.ui }}.</template>
    <template v-else-if="element.missing">
      <span v-if="thingName" class="mono">{{ thingName }}</span>
      <span v-for="one in element.missing" :key="one.id" class="line">
        {{ describeMissing(one) }}
        <button v-if="one.reason === 'deleted'" class="quiet" @click="restore(one.id)">Restore it</button>
      </span>
    </template>
    <template v-else>
      <span v-for="(one, index) in element.error ?? []" :key="index" class="line mono">{{ describeRefusal(one) }}</span>
      <span v-if="(element.error ?? []).length === 0" class="line muted">Nothing to show.</span>
    </template>
    <span v-if="failure" class="line">{{ failure }}</span>
  </span>
</template>

<style scoped>
.generic {
  display: inline-flex;
  flex-direction: column;
  gap: 0.125rem;
  border: 1px dashed var(--danger);
  border-radius: 0.375rem;
  color: var(--danger);
  font-size: 0.75rem;
  padding: 0.25rem 0.5rem;
}
.line {
  display: block;
}
.mono {
  font-family: var(--mono);
}
</style>
