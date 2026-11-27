<script setup lang="ts">
import type { Element, UiPart } from '@minderal/core'
import { ref, watch } from 'vue'
import { useRenderer, useWatchedReads } from './context'
import ElementView from './ElementView.vue'

/** What is open on this device, or the thing of `@of` when nothing is (dataset.md DS-23.32), a part of its own (DS-23.30). */
const props = defineProps<{ element: Element }>()
const { core, open } = useRenderer()
const part = ref<UiPart>()
const failure = ref<string>()
const follow = useWatchedReads(core, () => void load())

async function load(): Promise<void> {
  const address = props.element.content
  if (address === undefined) return
  try {
    const next = await core.ui.content(address, open.value)
    part.value = next
    failure.value = undefined
    follow(next.reads)
  } catch (error) {
    failure.value = error instanceof Error ? error.message : String(error)
  }
}

watch([() => JSON.stringify(props.element.content), open], () => void load(), { immediate: true })
</script>

<template>
  <div class="content">
    <ElementView v-if="part" :key="JSON.stringify(part.address)" :element="part.element" />
    <p v-if="failure" class="failure">{{ failure }}</p>
  </div>
</template>

<style scoped>
.content {
  min-width: 0;
}
.failure {
  color: var(--danger);
  font-size: 12px;
}
</style>
