<script setup lang="ts">
import type { Element } from '@minderal/core'
import ElementView from './ElementView.vue'

/** The fields of a neuron, each with its label (dataset.md DS-23.28). */
defineProps<{ element: Element }>()
</script>

<template>
  <div class="form">
    <label v-for="child in element.children" :key="child.key ?? ''" class="field">
      <span v-if="child.label !== undefined" class="label">{{ child.label }}</span>
      <ElementView :element="child" />
    </label>
  </div>
</template>

<style scoped>
.form {
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-width: 520px;
}
.field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.label {
  color: var(--muted);
  font-size: 12px;
}
</style>
