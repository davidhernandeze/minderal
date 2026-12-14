<script setup lang="ts">
import type { Element, Json, JsonObject } from '@minderal/core'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRenderer } from './context'
import Emoji from './Emoji.vue'

const isObject = (value: unknown): value is JsonObject => value !== null && typeof value === 'object' && !Array.isArray(value)

/**
 * Where a router has been (dataset.md DS-29.10): its default first, then each neuron this device went through, the
 * one shown last. Each but the last goes back to its neuron, or its query, which cuts the breadcrumb there. A long name is cut
 * to the width of a crumb. The whole is one line never narrower than its crumbs: on a narrow window the grid
 * that holds it scrolls across (DS-23.46), and the crumb shown is kept in view.
 */
const props = defineProps<{ element: Element }>()
const { core, openNeuron } = useRenderer()
/** The router whose breadcrumb it is: a crumb goes back in that router (dataset.md DS-29.10). */
const router = computed(() => (typeof props.element.attributes['@router'] === 'string' ? props.element.attributes['@router'] : undefined))
/** The largest width of a crumb in rem (dataset.md DS-29.10), only as a number the core allows. */
const sizes = computed(() => {
  const value = props.element.attributes['@crumb_max_width']
  return { '--crumb-max': `${typeof value === 'number' && Number.isFinite(value) ? value : 10}rem` }
})
const crumbs = computed(() => {
  const value = props.element.attributes['@crumbs']
  return Array.isArray(value)
    ? value.flatMap((one) => {
        if (!isObject(one)) return []
        const name = typeof one.name === 'string' ? one.name : ''
        // a query's crumb goes back to the query (dataset.md DS-29.10)
        if (isObject(one.query)) return [{ id: `query:${JSON.stringify(one.query)}`, name, icon: undefined as string | undefined, query: one.query as Json | undefined }]
        return typeof one.id === 'string' ? [{ id: one.id, name: name === '' ? one.id : name, icon: typeof one.icon === 'string' ? one.icon : undefined, query: undefined }] : []
      })
    : []
})
/** Goes back to a crumb, in this breadcrumb's router: its neuron, or its query. */
function open(crumb: { id: string; query: Json | undefined }): void {
  if (crumb.query === undefined) openNeuron(crumb.id, router.value)
  else if (router.value !== undefined) void core.dataset.runStep(router.value, { '@extends': '@navigate()', '@router': router.value, '@query': crumb.query })
}

/** The crumb shown is kept in view when the breadcrumb scrolls, and when the box that scrolls it changes width. */
const nav = ref<HTMLElement>()
let watching: ResizeObserver | undefined
function scroller(): HTMLElement | undefined {
  let at = nav.value?.parentElement
  for (let steps = 0; at && steps < 4; steps += 1, at = at.parentElement) if (getComputedStyle(at).overflowX === 'auto') return at
  return undefined
}
function showLast(): void {
  const box = scroller()
  if (box !== undefined) box.scrollLeft = box.scrollWidth
}
onMounted(() => {
  const box = scroller()
  if (box === undefined || typeof ResizeObserver === 'undefined') return
  watching = new ResizeObserver(showLast)
  watching.observe(box)
})
onBeforeUnmount(() => watching?.disconnect())
watch(crumbs, () => nextTick(showLast), { immediate: true, flush: 'post' })
</script>

<template>
  <nav ref="nav" class="breadcrumb" aria-label="Breadcrumb" :style="sizes">
    <ol>
      <li v-for="(crumb, index) in crumbs" :key="`${index}:${crumb.id}`">
        <span v-if="index > 0" class="separator" aria-hidden="true">›</span>
        <!-- each with its icon (DS-23.58), and its name when it has one -->
        <span v-if="index === crumbs.length - 1" class="crumb current" aria-current="page" :title="crumb.name || crumb.icon">
          <Emoji :name="crumb.icon" :label="crumb.name === '' ? crumb.icon : undefined" /><span v-if="crumb.name !== ''" class="text">{{ crumb.name }}</span>
        </span>
        <button v-else type="button" class="crumb" :title="crumb.name || crumb.icon" :aria-label="crumb.name || crumb.icon" @click="open(crumb)">
          <Emoji :name="crumb.icon" /><span v-if="crumb.name !== ''" class="text">{{ crumb.name }}</span>
        </button>
      </li>
    </ol>
  </nav>
</template>

<style scoped>
/* never narrower than its crumbs: past the width of what holds it, it overflows and that grid scrolls across */
.breadcrumb {
  width: max-content;
  min-width: 100%;
  font-size: 0.75rem;
  color: var(--muted);
}
ol {
  display: flex;
  align-items: center;
  list-style: none;
  margin: 0;
  padding: 0;
}
li {
  display: flex;
  align-items: center;
  flex-shrink: 0;
}
.separator {
  padding: 0 0.375rem;
}
.crumb {
  display: inline-flex;
  align-items: center;
  gap: 0.3em;
  max-width: var(--crumb-max);
  overflow: hidden;
  white-space: nowrap;
  font: inherit;
  color: inherit;
  background: none;
  border: none;
  padding: 0;
  margin: 0;
}
.text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}
button.crumb {
  cursor: pointer;
}
button.crumb:hover {
  color: var(--text, inherit);
  text-decoration: underline;
}
.current {
  color: var(--text, inherit);
}
</style>
