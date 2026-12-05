<script setup lang="ts">
import type { Element } from '@minderal/core'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRenderer } from './context'
import Emoji from './Emoji.vue'

/**
 * The tabs of a pane (dataset.md DS-29.15, DS-29.16): each the name of what its workspace shows, cut to the width of a
 * tab, the one shown marked. A click shows its workspace, × closes it, and + opens a new one on the home; each puts the
 * pane in focus. The bar shows with one tab only while the app has more than one pane: closing that tab closes the pane. One line, never squeezed: on a narrow window it scrolls across, with no scrollbar, the
 * one shown kept in view.
 */
const props = defineProps<{ element: Element }>()
const { core } = useRenderer()
interface Tab {
  readonly id: string
  readonly workspace: string
  readonly name: string
  readonly icon: string | undefined
  readonly selected: boolean
}
const tabs = computed<Tab[]>(() => {
  const value = props.element.attributes['@tabs']
  if (!Array.isArray(value)) return []
  return value.flatMap((one) => {
    if (one === null || typeof one !== 'object' || Array.isArray(one) || typeof one.id !== 'string' || typeof one.workspace !== 'string') return []
    return [{ id: one.id, workspace: one.workspace, name: typeof one.name === 'string' ? one.name : '', icon: typeof one.icon === 'string' ? one.icon : undefined, selected: one.selected === true }]
  })
})
const sizes = computed(() => {
  const value = props.element.attributes['@tab_max_width']
  return { '--tab-max': `${typeof value === 'number' && Number.isFinite(value) ? value : 10}rem` }
})

/** The pane whose tabs these are. */
const pane = computed(() => (typeof props.element.attributes['@pane'] === 'string' ? props.element.attributes['@pane'] : undefined))
/** Each change is a step the pane's own functions take, or a local value of the pane; then the pane is in focus (DS-29.16). */
async function run(step: Record<string, unknown>): Promise<void> {
  if (pane.value === undefined) return
  await core.dataset.runStep(pane.value, step as never)
  await core.dataset.runStep(core.ui.appId, { '@extends': '@set_local()', '@neuron': core.ui.appId, '@values': { 'core:pane-id': pane.value } })
}
const choose = (tab: Tab): Promise<void> => run({ '@extends': '@set_local()', '@neuron': pane.value, '@values': { 'core:workspace-id': tab.workspace } })
/** The last tab closes the pane, which the app does; the focus then goes to a pane still there (DS-29.16). */
async function close(tab: Tab): Promise<void> {
  if (tabs.value.length > 1) return run({ '@extends': 'close_tab()', tab: tab.id })
  if (pane.value !== undefined) await core.dataset.runStep(core.ui.appId, { '@extends': 'close_pane()', pane: pane.value } as never)
}
const open = (): Promise<void> => run({ '@extends': 'add_tab()' })

/** The tab shown is kept in view when the bar scrolls, and when it changes width. */
const strip = ref<HTMLElement>()
let watching: ResizeObserver | undefined
function showSelected(): void {
  const selected = strip.value?.querySelector<HTMLElement>('.tab.selected')
  selected?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}
onMounted(() => {
  if (strip.value === undefined || typeof ResizeObserver === 'undefined') return
  watching = new ResizeObserver(showSelected)
  watching.observe(strip.value)
})
onBeforeUnmount(() => watching?.disconnect())
watch(tabs, () => nextTick(showSelected), { immediate: true, flush: 'post' })
</script>

<template>
  <div class="tabs" :style="sizes">
    <div ref="strip" class="strip" role="tablist" aria-label="Tabs">
      <div v-for="tab in tabs" :key="tab.id" class="tab" :class="{ selected: tab.selected }">
        <!-- its icon (DS-23.58), and its name when it has one -->
        <button type="button" class="name" role="tab" :aria-selected="tab.selected" :title="tab.name || tab.icon" :aria-label="tab.name || tab.icon" @click="choose(tab)">
          <Emoji :name="tab.icon" /><span v-if="tab.name !== ''" class="text">{{ tab.name }}</span>
        </button>
        <button type="button" class="close" :aria-label="`Close ${tab.name || tab.icon}`" title="Close" @click.stop="close(tab)">×</button>
      </div>
    </div>
    <button type="button" class="add" aria-label="New tab" title="New tab, on the home" @click="open">+</button>
  </div>
</template>

<style scoped>
.tabs {
  display: flex;
  align-items: stretch;
  width: 100%;
  height: 100%;
  border-bottom: 1px solid var(--border);
  font-size: 0.6875rem;
}
/* one line, never squeezed: it scrolls across, with no scrollbar */
.strip {
  display: flex;
  align-items: stretch;
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: none;
}
.strip::-webkit-scrollbar {
  display: none;
}
.tab {
  display: flex;
  align-items: center;
  flex-shrink: 0;
  border-right: 1px solid var(--border);
  color: var(--muted);
}
/* the one shown: the text color, a line of the accent under it */
.tab.selected {
  color: var(--text, inherit);
  background: var(--surface, transparent);
  box-shadow: inset 0 -2px 0 var(--accent, currentColor);
}
.name {
  display: inline-flex;
  align-items: center;
  gap: 0.35em;
  max-width: var(--tab-max);
  overflow: hidden;
  white-space: nowrap;
  padding: 0 0.625rem;
  height: 100%;
  font: inherit;
  color: inherit;
  background: none;
  border: none;
  cursor: pointer;
}
.text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}
.close {
  font: inherit;
  color: inherit;
  background: none;
  border: none;
  padding: 0 0.5rem 0 0;
  cursor: pointer;
  opacity: 0.6;
}
.close:hover,
.name:hover {
  color: var(--text, inherit);
  opacity: 1;
}
.add {
  flex-shrink: 0;
  font: inherit;
  font-size: 0.875rem;
  color: var(--muted);
  background: none;
  border: none;
  padding: 0 0.75rem;
  cursor: pointer;
}
.add:hover {
  color: var(--text, inherit);
}
</style>
