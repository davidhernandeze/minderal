<script setup lang="ts">
import type { Element } from '@minderal/core'
import { computed, ref, toRef, watch } from 'vue'
import { useFieldSave } from './useFieldSave'

/**
 * Text of many lines (dataset.md DS-23.60): no box around it, filling where it stands, scrolling inside itself, with its
 * placeholder while it is empty. It saves the field it edits as a person writes (DS-23.61).
 */
const props = defineProps<{ element: Element }>()
const stored = computed(() => (typeof props.element.attributes['@value'] === 'string' ? props.element.attributes['@value'] : ''))
const placeholder = computed(() => (typeof props.element.attributes['@placeholder'] === 'string' ? props.element.attributes['@placeholder'] : undefined))
/** Its text alone, no box around it, still edited in place (dataset.md DS-23.61). */
const bare = computed(() => props.element.attributes['@bare'] === true)
const { editable, refused, focused, pending, later, flush } = useFieldSave(toRef(props, 'element'))
const typed = ref(stored.value)
// what is stored comes in as it changes, whenever nothing written here waits to be saved, in focus too, so another's
// save shows; never when a save ends, when what is stored is still what was before it, which would flash; a refused
// save leaves the field as it was, its stored value back
watch(stored, (next) => {
  if (!pending.value && typed.value !== next) typed.value = next
})
watch(pending, (waits) => {
  if (!waits && refused.value !== undefined) typed.value = stored.value
})
function leave(): void {
  focused.value = false
  void flush()
}
</script>

<template>
  <div class="text-area">
    <textarea
      v-model="typed"
      class="area"
      :class="{ bare }"
      :placeholder="placeholder"
      :readonly="!editable"
      :aria-label="element.label ?? placeholder"
      :aria-invalid="refused !== undefined"
      @focus="focused = true"
      @input="later(typed)"
      @blur="leave"
    />
    <span v-if="refused" class="refused">{{ refused }}</span>
  </div>
</template>

<style scoped>
/* it fills where it stands: as wide and as tall as its cell */
.text-area {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
}
/* no box around it: no border, outline, background or handle; it scrolls inside itself */
.area {
  box-sizing: border-box;
  flex: 1;
  min-height: 4.5rem;
  width: 100%;
  margin: 0;
  padding: 0.375rem 0.5rem;
  border: 1px solid var(--border);
  border-radius: 0.375rem;
  outline: none;
  box-shadow: none;
  background: var(--surface);
  color: inherit;
  font: inherit;
  line-height: 1.5;
  resize: none;
  overflow-y: auto;
}
.area:focus {
  border-color: var(--accent);
}
.area::placeholder {
  color: var(--muted);
}
/* bare: its text alone; a shade under the pointer and a line under it while written in tell it is edited */
.area.bare {
  min-height: 2.25rem;
  padding-inline: 0.25rem;
  border-color: transparent;
  background: transparent;
}
.area.bare:hover:not(:read-only) {
  background: color-mix(in srgb, var(--text) 5%, transparent);
}
.area.bare:focus {
  border-color: transparent;
  border-radius: 0.375rem 0.375rem 0 0;
  background: color-mix(in srgb, var(--text) 5%, transparent);
  box-shadow: inset 0 -2px 0 var(--accent);
}
.area.bare::placeholder {
  font-style: italic;
}
.refused {
  color: var(--danger);
  font-size: 0.6875rem;
}
</style>
