<script setup lang="ts">
import type { Element } from '@minderal/core'
import { computed, inject } from 'vue'
import { settingsKey } from './context'
import UiGlyph from './UiGlyph.vue'

/**
 * A button that switches this device between light and dark (core-ui.md UI-2.2): the sun in light, the moon in dark,
 * on, as an icon button is (dataset.md DS-23.66).
 * It writes no neuron: the theme is UI state of this device (dataset.md DS-7.5).
 */
defineProps<{ element: Element }>()
const settings = inject(settingsKey, undefined)
const dark = computed(() => settings?.mode.value === 'dark')
</script>

<template>
  <button
    type="button"
    class="icon-button theme"
    :class="{ on: dark }"
    :title="dark ? 'Dark: switch to light' : 'Light: switch to dark'"
    :aria-label="dark ? 'Switch to light' : 'Switch to dark'"
    :aria-pressed="dark"
    @click.stop="settings?.switchTheme()"
  >
    <UiGlyph :name="dark ? 'moon' : 'sun'" />
  </button>
</template>
