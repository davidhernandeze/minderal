<script setup lang="ts">
import type { Element } from '@minderal/core'
import { computed, ref, watch } from 'vue'
import { useRenderer } from './context'
import Emoji from './Emoji.vue'
import ElementView from './ElementView.vue'
import { runsStep, useRuns } from './runs'
import UiGlyph from './UiGlyph.vue'

/**
 * A neuron picker (dataset.md DS-23.62): the neuron a field names, by its icon and name, which a click opens, × empties;
 * or its placeholder while it names none. Choose… shows the searchable list of the neurons it may name, as + New shows
 * the widget selector: a click on one sets the field at once, and the list closes; Dismiss closes it. Beside it, + and
 * the widget icon make a new empty widget, which the field then names, where the core says one fits (`@new`).
 */
const props = defineProps<{ element: Element }>()
const { core, openNeuron } = useRenderer()
interface Target {
  readonly id: string
  readonly name: string
  readonly icon: string | undefined
}
const target = computed<Target | undefined>(() => {
  const value = props.element.attributes['@target']
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const { id, name, icon } = value as Record<string, unknown>
  if (typeof id !== 'string') return undefined
  return { id, name: typeof name === 'string' ? name : id, icon: typeof icon === 'string' ? icon : undefined }
})
const placeholder = computed(() => (typeof props.element.attributes['@placeholder'] === 'string' ? props.element.attributes['@placeholder'] : ''))
const editable = computed(() => props.element.edits !== undefined)
const choices = computed(() => props.element.children[0])
const runs = useRuns()
const made = computed(() => props.element.attributes['@new'] ?? null)
const canMake = computed(() => editable.value && runs !== undefined && runsStep(made.value))
function make(): void {
  open.value = false
  void runs?.run(made.value)
}
const open = ref(false)
// a choice sets the field: the list closes when what it names changes
watch(
  () => target.value?.id,
  () => {
    open.value = false
  },
)

async function clear(): Promise<void> {
  const edits = props.element.edits
  if (edits === undefined) return
  await core.dataset.runStep(edits.neuron, { '@extends': '@set()', '@values': { [edits.field]: null } })
}
</script>

<template>
  <div class="picker">
    <div class="line">
      <button v-if="target" type="button" class="target" :title="target.name || target.icon" @click="openNeuron(target.id)">
        <Emoji :name="target.icon" /><span v-if="target.name !== ''" class="name">{{ target.name }}</span>
      </button>
      <span v-else class="empty">{{ placeholder }}</span>
      <button v-if="target && editable" type="button" class="quiet" :aria-label="`Empty ${placeholder}`" title="Empty" @click="clear">×</button>
      <button v-if="editable && choices" type="button" class="quiet choose" @click="open = !open">{{ open ? 'Dismiss' : 'Choose…' }}</button>
      <button v-if="canMake" type="button" class="icon-button new" aria-label="New widget" title="New widget" @click="make"><span class="text">+</span><UiGlyph name="widget" /></button>
    </div>
    <div v-if="open && choices" class="choices">
      <ElementView :element="choices" />
    </div>
  </div>
</template>

<style scoped>
.picker {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  min-width: 0;
}
.line {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  min-width: 0;
}
.target {
  display: inline-flex;
  align-items: center;
  gap: 0.35em;
  min-width: 0;
  font: inherit;
  color: inherit;
  background: none;
  border: none;
  padding: 0;
  cursor: pointer;
}
.name {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.target:hover .name {
  text-decoration: underline;
}
.empty {
  color: var(--muted);
}
.quiet {
  font: inherit;
  color: var(--muted);
  background: none;
  border: none;
  padding: 0;
  cursor: pointer;
}
.quiet:hover {
  color: var(--text, inherit);
}
.choose {
  margin-left: auto;
}
</style>
