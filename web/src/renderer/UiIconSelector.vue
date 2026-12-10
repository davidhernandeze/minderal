<script setup lang="ts">
import type { Element } from '@minderal/core'
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { modalHostKey } from './context'
import Emoji from './Emoji.vue'
import { EMOJIS } from './emojis'
import { useRuns } from './runs'

/**
 * An icon selector (dataset.md DS-23.67): the emojis the core gives in `@icons`, over the whole panel of the workspace it
 * stands in, as a modal is (DS-23.63), under a header
 * of its title, a box to search them by name or category, and a close button. Each is its picture alone, with no
 * background; a click on one runs `@selected` with it as `icon`, and the close button, or Escape, runs `@close`. What
 * choosing does is the element's to say, so any UI may use it.
 */
const props = defineProps<{ element: Element }>()
// it stands over the whole panel of its workspace, not in a cell: the cell's attributes are not its own
defineOptions({ inheritAttrs: false })
const runs = useRuns()
const host = inject(modalHostKey, undefined)
const target = ref<HTMLElement>()
interface Icon {
  readonly name: string
  readonly category: string
}
const icons = computed<Icon[]>(() => {
  const value = props.element.attributes['@icons']
  if (!Array.isArray(value)) return []
  return value.flatMap((one) => (one !== null && typeof one === 'object' && !Array.isArray(one) && typeof one.name === 'string' && EMOJIS[one.name] !== undefined ? [{ name: one.name, category: typeof one.category === 'string' ? one.category : '' }] : []))
})
const title = computed(() => (typeof props.element.attributes['@title'] === 'string' ? props.element.attributes['@title'] : 'Icon'))
const search = ref('')
/** Those whose name or category holds what is written. */
const shown = computed(() => {
  const query = search.value.trim().toLocaleLowerCase()
  return icons.value.filter((icon) => query === '' || icon.name.includes(query) || icon.category.includes(query))
})
const box = ref<HTMLInputElement>()
const label = (name: string): string => name.charAt(0).toUpperCase() + name.slice(1).replace(/-/g, ' ')

function choose(icon: Icon): void {
  void runs?.run(props.element.attributes['@selected'] ?? null, { icon: icon.name })
}
function close(): void {
  const event = props.element.attributes['@close'] ?? null
  if (event !== null) void runs?.run(event)
}
function escape(event: KeyboardEvent): void {
  if (event.key === 'Escape') close()
}
/** Enter chooses the first one shown. */
function enter(): void {
  const first = shown.value[0]
  if (first !== undefined) choose(first)
}
onMounted(async () => {
  target.value = host?.()
  window.addEventListener('keydown', escape)
  await nextTick()
  box.value?.focus()
})
onBeforeUnmount(() => window.removeEventListener('keydown', escape))
</script>

<template>
  <Teleport :to="target ?? 'body'" :disabled="target === undefined" defer>
    <div class="icon-selector" role="dialog" aria-modal="true" :aria-label="title">
      <header class="head">
        <span class="title">{{ title }}</span>
        <button type="button" class="close" aria-label="Close" title="Close (Esc)" @click="close">×</button>
      </header>
      <input ref="box" v-model="search" class="search" type="search" placeholder="Search icons" aria-label="Search icons" @keydown.enter.prevent="enter" />
      <div class="icons" role="listbox" :aria-label="title">
        <button v-for="icon in shown" :key="icon.name" type="button" class="icon" role="option" :title="label(icon.name)" :aria-label="label(icon.name)" :data-icon="icon.name" @click="choose(icon)">
          <Emoji :name="icon.name" />
        </button>
        <p v-if="shown.length === 0" class="none">No icons.</p>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
/* over the whole panel of its workspace, as a modal */
.icon-selector {
  position: absolute;
  inset: 0;
  z-index: 20;
  display: flex;
  flex-direction: column;
  gap: 1rem;
  padding: 1rem 1.5rem;
  background: var(--bg);
  color: var(--text);
}
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.title {
  font-size: 1.25rem;
  font-weight: 700;
}
.close {
  font: inherit;
  font-size: 1.5rem;
  line-height: 1;
  color: var(--muted);
  background: none;
  border: none;
  cursor: pointer;
}
.close:hover {
  color: var(--text);
}
.search {
  width: 100%;
  max-width: 32rem;
  padding: 0.5rem 0.75rem;
  font: inherit;
  color: inherit;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 0.5rem;
}
/* as many across as fit, each the picture alone */
.icons {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(3.5rem, 1fr));
  gap: 0.5rem;
  align-content: start;
  overflow-y: auto;
}
.icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  aspect-ratio: 1;
  font-size: 2rem;
  background: none;
  border: none;
  border-radius: 0.5rem;
  cursor: pointer;
}
.icon:hover,
.icon:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}
.none {
  color: var(--muted);
}
</style>
