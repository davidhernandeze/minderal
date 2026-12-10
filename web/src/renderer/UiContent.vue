<script setup lang="ts">
import type { Element, HoldsFor, Size, UiPart } from '@minderal/core'
import { onBeforeUnmount, onMounted, provide, ref, watch } from 'vue'
import { spaceKey, useRenderer, useWatchedReads } from './context'
import ElementView from './ElementView.vue'
import { baseSize, doesNotFit, isGone, measure, sameSize, within } from './sizes'

/**
 * What a router shows (dataset.md DS-23.32): its neuron on this device, or its default, a part of its
 * own (DS-23.30). It is asked for at the size of its area, and again when that changes (core-ui.md UI-5.7).
 */
const props = defineProps<{ element: Element }>()
const { core } = useRenderer()
const part = ref<UiPart>()
const failure = ref<string>()
const box = ref<HTMLElement>()
const size = ref<Size>()
/** The sizes the content holds for, even when it is drawn as its button (core-ui.md UI-4.1, UI-4.10). */
const holds = ref<HoldsFor>()
provide(spaceKey, size)
const follow = useWatchedReads(core, () => void load())

// only the latest ask is shown: an older one that answers after it would show what was before (core-ui.md UI-4.4)
let asked = 0
async function load(): Promise<void> {
  const address = props.element.content
  if (address === undefined) return
  const ask = ++asked
  try {
    let next = await core.ui.content(address, null, size.value)
    if (ask !== asked) return
    // what held it changed under it: it keeps what it shows until it is drawn again, or no more
    if (isGone(next.element)) return
    holds.value = next.holds_for
    if (doesNotFit(next.element) && next.element.thing !== null) next = await core.ui.element(next.element.thing, 'core:ui-button', size.value)
    if (ask !== asked) return
    part.value = next
    failure.value = undefined
    follow(next.reads)
  } catch (error) {
    if (ask === asked) failure.value = error instanceof Error ? error.message : String(error)
  }
}

/** What is open keys the drawn part, so a new size keeps the UI state inside it (core-ui.md UI-4.4). */
function openKey(one: UiPart): string {
  const step = one.address.steps.at(-1)
  return step !== undefined && 'content' in step ? String(step.content) : ''
}

function resized(): void {
  if (box.value === undefined) return
  const next = measure(box.value, baseSize())
  if (size.value !== undefined && sameSize(size.value, next)) return
  const first = size.value === undefined
  size.value = next
  // within the range the content holds for, the same part would come again (UI-5.7)
  if (!first && !within(next, holds.value)) void load()
}
let observer: ResizeObserver | undefined
onMounted(() => {
  observer = new ResizeObserver(() => resized())
  if (box.value !== undefined) observer.observe(box.value)
})
onBeforeUnmount(() => observer?.disconnect())

watch(
  // the frame is drawn again when what its router shows changes (dataset.md §29), with the same address
  () => props.element,
  () => {
    resized()
    void load()
  },
  { immediate: true, flush: 'post' },
)
</script>

<template>
  <div ref="box" class="content">
    <ElementView v-if="part" :key="openKey(part)" :element="part.element" />
    <p v-if="failure" class="failure">{{ failure }}</p>
  </div>
</template>

<style scoped>
.content {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
  min-height: 0;
  height: 100%;
}
.failure {
  color: var(--danger);
  font-size: 0.75rem;
}
</style>
