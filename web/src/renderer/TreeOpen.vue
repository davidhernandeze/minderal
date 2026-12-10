<script setup lang="ts">
import type { Address, UiPart } from '@minderal/core'
import { ref, watch } from 'vue'
import { useRenderer, useWatchedReads } from './context'
import ElementView from './ElementView.vue'
import { isGone } from './sizes'

/** What an open node shows, `core:ui-expanded`, a part of its own (dataset.md DS-23.23, DS-23.30). */
const props = defineProps<{ address: Address }>()
const { core } = useRenderer()
const part = ref<UiPart>()
const failure = ref<string>()
const follow = useWatchedReads(core, () => void load())

async function load(): Promise<void> {
  try {
    const next = await core.ui.element(props.address, 'core:ui')
    // what held it changed under it: it keeps what it shows until it is drawn again, or no more
    if (isGone(next.element)) return
    part.value = next
    failure.value = undefined
    follow(next.reads)
  } catch (error) {
    failure.value = error instanceof Error ? error.message : String(error)
  }
}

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
