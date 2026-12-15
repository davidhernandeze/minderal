<script setup lang="ts">
import type { Element } from '@minderal/core'
import { computed, inject, provide, ref, watchEffect } from 'vue'
import { modalHostKey, panelKey, rendererKey, useRenderer } from './context'
import { useElementMap } from './inspector'
import { describeRefusal } from './describe'
import GenericElement from './GenericElement.vue'
import { drawnAs } from './registry'
import { elementLook, useTheme } from './theme'
import './renderer.css'
import UiButton from './UiButton.vue'
import UiIconButton from './UiIconButton.vue'
import UiFlex from './UiFlex.vue'
import UiValueInput from './UiValueInput.vue'
import UiChips from './UiChips.vue'
import UiConsolidation from './UiConsolidation.vue'
import UiIconSelector from './UiIconSelector.vue'
import UiContent from './UiContent.vue'
import UiFlag from './UiFlag.vue'
import UiForm from './UiForm.vue'
import UiGrid from './UiGrid.vue'
import UiIcon from './UiIcon.vue'
import UiInput from './UiInput.vue'
import UiGridList from './UiGridList.vue'
import UiGridRow from './UiGridRow.vue'
import UiTable from './UiTable.vue'
import UiText from './UiText.vue'
import UiTitleInput from './UiTitleInput.vue'
import UiTextArea from './UiTextArea.vue'
import UiNeuronText from './UiNeuronText.vue'
import UiMarkdown from './UiMarkdown.vue'
import UiTabs from './UiTabs.vue'
import UiNeuronPicker from './UiNeuronPicker.vue'
import UiModal from './UiModal.vue'
import UiThemeSwitch from './UiThemeSwitch.vue'
import UiZoom from './UiZoom.vue'
import UiClusterSwitch from './UiClusterSwitch.vue'
import UiStorage from './UiStorage.vue'
import UiInstall from './UiInstall.vue'
import UiInvite from './UiInvite.vue'
import UiGraph from './UiGraph.vue'
import UiReadonly from './UiReadonly.vue'
import UiNodeStatus from './UiNodeStatus.vue'
import UiBreadcrumb from './UiBreadcrumb.vue'
import UiTree from './UiTree.vue'
import UiExpanded from './UiExpanded.vue'

/** One element, drawn by the component of the nearest UI definition this core UI supports (core-ui.md UI-1.3, UI-4.2). */
const props = defineProps<{ element: Element }>()

const drawn = computed(() => (props.element.ui === null ? undefined : drawnAs(props.element)))
const component = computed(() => {
  switch (drawn.value) {
    case 'core:ui-grid':
      return UiGrid
    case 'core:ui-router':
      return UiContent
    case 'core:ui-form':
      return UiForm
    case 'core:ui-grid-list':
      return UiGridList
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
    case 'core:ui-grid-row':
      return UiGridRow
    case 'core:ui-text-area':
      return UiTextArea
    case 'core:ui-neuron-text':
      return UiNeuronText
    case 'core:ui-markdown':
      return UiMarkdown
    case 'core:ui-modal':
      return UiModal
    case 'core:ui-zoom':
      return UiZoom
    case 'core:ui-theme-switch':
      return UiThemeSwitch
    case 'core:ui-cluster-switch':
      return UiClusterSwitch
    case 'core:ui-storage':
      return UiStorage
    case 'core:ui-install':
      return UiInstall
    case 'core:ui-node-status':
      return UiNodeStatus
    case 'core:ui-invite':
      return UiInvite
    case 'core:ui-readonly':
      return UiReadonly
    case 'core:ui-graph':
      return UiGraph
    case 'core:ui-neuron-picker':
      return UiNeuronPicker
    case 'core:ui-value-input':
      return UiValueInput
    case 'core:ui-chips':
      return UiChips
    case 'core:ui-consolidation':
    case 'core:ui-definition-fields':
      return UiConsolidation
    case 'core:ui-number-input':
    case 'core:ui-date-input':
    case 'core:ui-year-date-input':
    case 'core:ui-location':
    case 'core:ui-choice':
    case 'core:ui-text-input':
    case 'core:ui-checkbox':
    case 'core:ui-input':
      return UiInput
    case 'core:ui-icon-button':
    case 'core:ui-favorite':
      return UiIconButton
    case 'core:ui-flex':
      return UiFlex
    case 'core:ui-text-button':
    case 'core:ui-danger-button':
    case 'core:ui-button':
      return UiButton
    case 'core:ui-flag':
      return UiFlag
    case 'core:ui-icon-selector':
      return UiIconSelector
    case 'core:ui-icon':
      return UiIcon
    case 'core:ui-title-input':
      return UiTitleInput
    case 'core:ui-tabs':
      return UiTabs
    case 'core:ui-breadcrumb':
      return UiBreadcrumb
    case 'core:ui-text':
      return UiText
    default:
      return undefined
  }
})
/**
 * Inside a workspace's panel, opening a neuron goes to its router (dataset.md DS-23.24): a panel is the element a
 * workspace shows itself as, and the workspace a local neuron (DS-29.12, DS-29.14).
 */
const parent = useRenderer()
// read when a neuron is opened: the same view may draw another workspace's panel later, as when the app shows another tab
const panelOf = (): string | undefined => (props.element.thing?.kind === 'neuron' && props.element.thing.id.startsWith('local:') ? props.element.thing.id : undefined)
provide(rendererKey, { ...parent, openNeuron: (id: string, router?: string) => parent.openNeuron(id, router ?? panelOf()) })
// a panel is where the modals inside it are drawn, over all of it: the element its own UI draws (DS-23.63); the elements
// inside that UI are of the same workspace, and draw them there too, never in themselves
const outerHost = inject(modalHostKey, undefined)
const outerPanel = inject(panelKey, () => undefined)
const newPanel = (): boolean => panelOf() !== undefined && panelOf() !== outerPanel()
provide(panelKey, () => panelOf() ?? outerPanel())
provide(modalHostKey, () => (newPanel() ? ((node.value?.firstElementChild as HTMLElement | null) ?? undefined) : outerHost?.()))
const showLeftOut = ref(false)
/** The colors it sets, by the name of a theme variable (core-ui.md UI-2.3, UI-2.5). */
const theme = useTheme()
const look = computed(() => elementLook(props.element.attributes, theme.value))
/** For an inspector: which element this node draws. */
const map = useElementMap()
const node = ref<HTMLElement>()
watchEffect(() => {
  if (map !== undefined && node.value !== undefined) map.set(node.value, props.element)
})
</script>

<template>
  <GenericElement v-if="element.ui === null" :element="element" />
  <GenericElement v-else-if="component === undefined" :element="element" unsupported />
  <span v-else ref="node" class="element" :data-ui="element.ui" :data-key="element.key ?? undefined">
    <component :is="component" :element="element" :as="drawn" :style="look" :class="{ grow: element.attributes['@grow'] === true }" />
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
/* in a row, it takes the width the others leave (dataset.md DS-23.26), its text cut past it */
.grow {
  flex: 1 1 0;
  min-width: 0;
}
</style>
