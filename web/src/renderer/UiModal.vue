<script lang="ts">
/** How many modals have opened on this page: each one later stands higher. */
let opened = 0
function nextLayer(): number {
  opened += 1
  return opened
}
</script>

<script setup lang="ts">
import type { Element } from '@minderal/core'
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { modalHostKey } from './context'
import ElementView from './ElementView.vue'
import { useRuns } from './runs'

/**
 * A modal (dataset.md DS-23.63): what it holds, over the whole panel of the workspace it stands in, under a header of its
 * title and a close button. A title input it holds is its title, in the header, open to write in when it opens. Closing
 * it, by that button or Escape, runs its `@close`, which hides it. What it holds scrolls inside it.
 */
const props = defineProps<{ element: Element }>()
// it stands over the whole panel of its workspace, not in a cell: the cell's attributes are not its own
defineOptions({ inheritAttrs: false })
const runs = useRuns()
const host = inject(modalHostKey, undefined)
const target = ref<HTMLElement>()
const panel = ref<HTMLElement>()
const title = computed(() => (typeof props.element.attributes['@title'] === 'string' ? props.element.attributes['@title'] : ''))
/** A title input it holds is its title (DS-23.63); the rest is what it holds. */
const heading = computed(() => props.element.children.find((child) => child.ui === 'core:ui-title-input'))
const rest = computed(() => props.element.children.filter((child) => child !== heading.value))
const closable = computed(() => props.element.attributes['@close'] !== null && props.element.attributes['@close'] !== undefined)
/** The one opened last stands over the others in its panel, wherever it is written (core-ui.md UI-4.13). */
const layer = 20 + nextLayer()

function close(): void {
  if (closable.value) void runs?.run(props.element.attributes['@close'] ?? null)
}
function escape(event: KeyboardEvent): void {
  if (event.key === 'Escape') close()
}
onMounted(async () => {
  target.value = host?.()
  window.addEventListener('keydown', escape)
  await nextTick()
  // its title open to write in, else its first box to write in
  const title = panel.value?.querySelector<HTMLElement>('.head .title-input .shown')
  if (title !== null && title !== undefined) title.click()
  else panel.value?.querySelector<HTMLInputElement>('input, textarea')?.focus()
})
onBeforeUnmount(() => window.removeEventListener('keydown', escape))
</script>

<template>
  <Teleport :to="target ?? 'body'" :disabled="target === undefined" defer>
    <div ref="panel" class="modal" role="dialog" aria-modal="true" :aria-label="title" :style="{ zIndex: layer }">
      <header class="head">
        <span class="title"><ElementView v-if="heading" :element="heading" /><template v-else>{{ title }}</template></span>
        <button v-if="closable" type="button" class="close" aria-label="Close" title="Close (Esc)" @click="close">×</button>
      </header>
      <div class="body">
        <ElementView v-for="child in rest" :key="child.key ?? ''" :element="child" />
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
/* over the whole panel of its workspace */
.modal {
  position: absolute;
  inset: 0;
  z-index: 20;
  display: flex;
  flex-direction: column;
  background: var(--bg);
  color: var(--text, inherit);
}
.head {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  min-height: 3.5rem;
  padding: 0 1rem;
  border-bottom: 1px solid var(--border);
}
.title {
  flex: 1;
  min-width: 0;
  font-size: 1.25rem;
  font-weight: 700;
}
.close {
  font: inherit;
  font-size: 1.25rem;
  color: var(--muted);
  background: none;
  border: none;
  cursor: pointer;
  padding: 0 0.25rem;
}
.close:hover {
  color: var(--text, inherit);
}
.body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 0.75rem 1rem;
}
/* what it holds is as tall as it takes, never pressed into the panel: the body scrolls it */
.body > :deep(.element > .grid-frame),
.body > :deep(.element > .grid-frame > .grid) {
  height: auto;
}
</style>
