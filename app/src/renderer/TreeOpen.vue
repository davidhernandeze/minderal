<script setup lang="ts">
import type { Address, UiPart } from '@minderal/core'
import { ref, watch } from 'vue'
import { useRenderer, useWatchedReads } from './context'
import { useEditors } from './editing'
import ElementView from './ElementView.vue'

/** What an open node shows, `core:ui-expanded`, a part of its own (dataset.md DS-23.23, DS-23.30). */
const props = defineProps<{ address: Address }>()
const { core } = useRenderer()
const part = ref<UiPart>()
const failure = ref<string>()
const follow = useWatchedReads(core, () => void load())
const editors = useEditors()

async function load(): Promise<void> {
  try {
    const next = await core.ui.element(props.address, 'core:ui', undefined, { overlay: editors?.overlay.value ?? [] })
    part.value = next
    failure.value = undefined
    follow(next.reads)
  } catch (error) {
    failure.value = error instanceof Error ? error.message : String(error)
  }
}

if (editors !== undefined) watch(editors.version, () => void load())
watch(() => JSON.stringify(props.address), () => void load(), { immediate: true })
</script>

<template>
  <ElementView v-if="part" :element="part.element" />
  <p v-if="failure" class="failure">{{ failure }}</p>
</template>

<style scoped>
.failure {
  color: var(--danger);
  font-size: 0.75rem;
}
</style>
