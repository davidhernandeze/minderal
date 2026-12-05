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
const { editable, refused, focused, pending, later, flush } = useFieldSave(toRef(props, 'element'))
const typed = ref(stored.value)
// what is stored comes in whenever nothing written here waits to be saved, in focus too, so another's save shows
watch([stored, pending], ([next, waits]) => {
  if (!waits && typed.value !== next) typed.value = next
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
  flex: 1;
  min-height: 0;
  width: 100%;
  margin: 0;
  padding: 0;
  border: none;
  outline: none;
  box-shadow: none;
  background: transparent;
  color: inherit;
  font: inherit;
  line-height: 1.5;
  resize: none;
  overflow-y: auto;
}
.area::placeholder {
  color: var(--muted);
}
.refused {
  color: var(--danger);
  font-size: 0.6875rem;
}
</style>
