<script setup lang="ts">
/** JSON drawn as it is written, where every neuron id is a link to that neuron. */
defineProps<{ value: unknown; indent?: number }>()
const emit = defineEmits<{ open: [id: string] }>()

const ID = /^(data|def|core):[A-Za-z0-9:._-]+$/
const isId = (value: unknown): value is string => typeof value === 'string' && ID.test(value)
const pad = (depth: number): string => '  '.repeat(depth)
const entries = (value: unknown): [string, unknown][] => Object.entries(value as Record<string, unknown>)
</script>

<template>
  <template v-if="Array.isArray(value)">
    <template v-if="value.length === 0">[]</template>
    <template v-else>[<br />
      <template v-for="(item, index) in value" :key="index">{{ pad((indent ?? 0) + 1) }}<NeuronJson :value="item" :indent="(indent ?? 0) + 1" @open="emit('open', $event)" /><template v-if="index < value.length - 1">,</template><br /></template>{{ pad(indent ?? 0) }}]</template>
  </template>
  <template v-else-if="value !== null && typeof value === 'object'">
    <template v-if="entries(value).length === 0">{}</template>
    <template v-else>{<br />
      <template v-for="([key, item], index) in entries(value)" :key="key">{{ pad((indent ?? 0) + 1) }}<span class="key">"{{ key }}"</span>: <NeuronJson :value="item" :indent="(indent ?? 0) + 1" @open="emit('open', $event)" /><template v-if="index < entries(value).length - 1">,</template><br /></template>{{ pad(indent ?? 0) }}}</template>
  </template>
  <a v-else-if="isId(value)" class="id" href="#" @click.prevent="emit('open', value)">"{{ value }}"</a>
  <span v-else :class="typeof value">{{ JSON.stringify(value) }}</span>
</template>

<style scoped>
.key {
  color: var(--muted);
}
.id {
  color: var(--accent, #7fa6ff);
  text-decoration: underline;
  cursor: pointer;
}
.string {
  color: var(--text);
}
</style>
