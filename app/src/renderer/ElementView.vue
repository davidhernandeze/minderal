<script setup lang="ts">
import type { Element } from '@minderal/core'
import { computed, ref } from 'vue'
import { describeRefusal } from '../inspect/classify'
import GenericElement from './GenericElement.vue'
import { drawnAs } from './registry'
import { elementLook, useTheme } from './theme'
import './renderer.css'
import UiApp from './UiApp.vue'
import UiButton from './UiButton.vue'
import UiContent from './UiContent.vue'
import UiFlag from './UiFlag.vue'
import UiForm from './UiForm.vue'
import UiGrid from './UiGrid.vue'
import UiIcon from './UiIcon.vue'
import UiInput from './UiInput.vue'
import UiList from './UiList.vue'
import UiRow from './UiRow.vue'
import UiTable from './UiTable.vue'
import UiText from './UiText.vue'
import UiTree from './UiTree.vue'
import UiExpanded from './UiExpanded.vue'

/** One element, drawn by the component of the nearest UI definition this core UI supports (core-ui.md UI-1.3, UI-4.2). */
const props = defineProps<{ element: Element }>()

const drawn = computed(() => (props.element.ui === null ? undefined : drawnAs(props.element)))
const component = computed(() => {
  switch (drawn.value) {
    case 'core:ui-app':
      return UiApp
    case 'core:ui-grid':
      return UiGrid
    case 'core:ui-content':
      return UiContent
    case 'core:ui-form':
      return UiForm
    case 'core:ui-list':
      return UiList
    case 'core:ui-table':
      return UiTable
    case 'core:ui-tree':
      return UiTree
    case 'core:ui-expanded':
      return UiExpanded
    case 'core:ui-tree-row':
    case 'core:ui-table-row':
    case 'core:ui-row-options':
    case 'core:ui-row-fluid':
    case 'core:ui-row':
      return UiRow
    case 'core:ui-text-input':
    case 'core:ui-checkbox':
    case 'core:ui-input':
      return UiInput
    case 'core:ui-danger-button':
    case 'core:ui-button':
      return UiButton
    case 'core:ui-flag':
      return UiFlag
    case 'core:ui-icon':
      return UiIcon
    case 'core:ui-text':
      return UiText
    default:
      return undefined
  }
})
const showLeftOut = ref(false)
/** The colors it sets, by the name of a theme variable (core-ui.md UI-2.3, UI-2.5). */
const theme = useTheme()
const look = computed(() => elementLook(props.element.attributes, theme.value))
</script>

<template>
  <GenericElement v-if="element.ui === null" :element="element" />
  <GenericElement v-else-if="component === undefined" :element="element" unsupported />
  <span v-else class="element" :data-ui="element.ui" :data-key="element.key ?? undefined">
    <component :is="component" :element="element" :as="drawn" :style="look" />
    <!-- what was left out MAY be shown, and never stops the rest (core-ui.md UI-4.8) -->
    <button v-if="element.left_out.length > 0" class="left-out" :title="`${element.left_out.length} left out`" @click.stop="showLeftOut = !showLeftOut">
      {{ element.left_out.length }}
    </button>
    <ul v-if="showLeftOut" class="left-out-list">
      <li v-for="(one, index) in element.left_out" :key="index">{{ describeRefusal(one) }}</li>
    </ul>
  </span>
</template>

<style scoped>
.element {
  display: contents;
}
.left-out {
  align-self: center;
  background: none;
  border: 1px dashed var(--warn);
  border-radius: 0.5625rem;
  color: var(--warn);
  font-size: 0.625rem;
  line-height: 1;
  padding: 0.125rem 0.3125rem;
}
.left-out-list {
  color: var(--warn);
  font-family: var(--mono);
  font-size: 0.6875rem;
  margin: 0.125rem 0;
  padding-left: 1rem;
}
</style>
