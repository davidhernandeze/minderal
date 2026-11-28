<script setup lang="ts">
import type { Element, HoldsFor, Size, UiPart } from '@minderal/core'
import { onBeforeUnmount, onMounted, provide, ref, watch } from 'vue'
import { spaceKey, useRenderer, useWatchedReads } from './context'
import { useEditors } from './editing'
import ElementView from './ElementView.vue'
import { baseSize, doesNotFit, measure, sameSize, within } from './sizes'

/**
 * What is open on this device, or the thing of `@of` when nothing is (dataset.md DS-23.32), a part of its
 * own (DS-23.30). It is asked for at the size of its area, and again when that changes (core-ui.md UI-5.7).
 */
const props = defineProps<{ element: Element }>()
const { core, open } = useRenderer()
const part = ref<UiPart>()
const failure = ref<string>()
const box = ref<HTMLElement>()
const size = ref<Size>()
/** The sizes the content holds for, even when it is drawn as its button (core-ui.md UI-4.1, UI-4.10). */
const holds = ref<HoldsFor>()
provide(spaceKey, size)
const follow = useWatchedReads(core, () => void load())
const editors = useEditors()

async function load(): Promise<void> {
  const address = props.element.content
  if (address === undefined) return
  try {
    const overlay = editors?.overlay.value ?? []
    let next = await core.ui.content(address, open.value, size.value, { overlay })
    holds.value = next.holds_for
    if (doesNotFit(next.element) && next.element.thing !== null) next = await core.ui.element(next.element.thing, 'core:ui-button', size.value, { overlay })
    part.value = next
    failure.value = undefined
    follow(next.reads)
  } catch (error) {
    failure.value = error instanceof Error ? error.message : String(error)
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

// an edit, a saving or a discard changes what the content reads (DS-18.7)
if (editors !== undefined) watch(editors.version, () => void load())

watch(
  [() => JSON.stringify(props.element.content), open],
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
