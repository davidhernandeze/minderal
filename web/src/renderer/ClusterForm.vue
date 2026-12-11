<script setup lang="ts">
import type { Core } from '@minderal/core'
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { startCluster, type Attach } from '../cluster'

/**
 * The form that starts a cluster (core-ui.md UI-7.1): this renderer's own, over the whole app, not part of the dataset.
 * It asks for the orchestrator's dataset invitation and the first admin's username and password, then does the
 * handshake and gives the member core it ends with. Escape, or Cancel, closes it while nothing is under way.
 */
const props = defineProps<{ attach: Attach }>()
const emit = defineEmits<{ close: []; started: [member: Core] }>()
const invitation = ref('')
const username = ref('')
const password = ref('')
const busy = ref(false)
const failure = ref<string>()
const first = ref<HTMLInputElement>()

async function submit(): Promise<void> {
  if (busy.value) return
  failure.value = undefined
  let url: URL
  try {
    url = new URL(invitation.value.trim())
  } catch {
    failure.value = 'The URL is not one: copy the whole dataset invitation, ending in ?add=…'
    return
  }
  if (url.searchParams.get('add') === null) {
    failure.value = 'A dataset invitation ends in ?add=…'
    return
  }
  busy.value = true
  try {
    const member = await startCluster(props.attach, { invitation: invitation.value, username: username.value, password: password.value })
    emit('started', member)
  } catch (error) {
    failure.value = error instanceof Error ? error.message : String(error)
  } finally {
    busy.value = false
  }
}

function cancel(): void {
  if (!busy.value) emit('close')
}
function escape(event: KeyboardEvent): void {
  if (event.key === 'Escape') cancel()
}
onMounted(() => {
  window.addEventListener('keydown', escape)
  first.value?.focus()
})
onBeforeUnmount(() => window.removeEventListener('keydown', escape))
</script>

<template>
  <div class="overlay" @click.self="cancel">
    <form class="cluster-form" role="dialog" aria-modal="true" aria-label="Start a cluster" @submit.prevent="submit">
      <h2>Start a cluster</h2>
      <p class="muted">This dataset moves to an orchestrator, which keeps a copy on its main node. You stay in as its first admin.</p>
      <label>
        <span>Orchestrator dataset invitation</span>
        <input ref="first" v-model="invitation" name="invitation" type="url" required placeholder="https://…/<orchestrator id>?add=…" :disabled="busy" />
      </label>
      <label>
        <span>Admin username</span>
        <input v-model="username" name="username" type="text" required autocomplete="username" :disabled="busy" />
      </label>
      <label>
        <span>Admin password</span>
        <input v-model="password" name="password" type="password" required autocomplete="new-password" :disabled="busy" />
      </label>
      <p v-if="failure" class="failure" role="alert">{{ failure }}</p>
      <div class="actions">
        <button type="button" class="cancel" :disabled="busy" @click="cancel">Cancel</button>
        <button type="submit" class="start" :disabled="busy">{{ busy ? 'Starting…' : 'Start' }}</button>
      </div>
    </form>
  </div>
</template>

<style scoped>
.overlay {
  position: fixed;
  inset: 0;
  z-index: 3000;
  display: flex;
  align-items: center;
  justify-content: center;
  /* clear of a notch and the home bar (app.md APP-12.2) */
  padding: max(1rem, env(safe-area-inset-top)) max(1rem, env(safe-area-inset-right)) max(1rem, env(safe-area-inset-bottom)) max(1rem, env(safe-area-inset-left));
  background: rgb(0 0 0 / 0.35);
}
.cluster-form {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  width: min(26rem, 100%);
  padding: 1.25rem;
  font-size: 0.875rem;
  background: var(--bg);
  color: var(--text);
  border: 1px solid var(--border);
  border-radius: 0.75rem;
  box-shadow: 0 0.5rem 2rem rgb(0 0 0 / 0.2);
}
h2 {
  margin: 0;
  font-size: 1.125rem;
}
.muted {
  margin: 0;
  color: var(--muted);
}
label {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}
label span {
  font-size: 0.75rem;
  color: var(--muted);
}
input {
  padding: 0.4rem 0.6rem;
  font: inherit;
  color: inherit;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 0.375rem;
}
.failure {
  margin: 0;
  color: var(--danger);
}
.actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
}
.actions button {
  padding: 0.35rem 0.9rem;
  font: inherit;
  border-radius: 0.375rem;
  cursor: pointer;
}
.cancel {
  background: none;
  color: inherit;
  border: 1px solid var(--border);
}
.start {
  background: var(--accent);
  color: var(--on-accent);
  border: 1px solid var(--accent);
}
.actions button:disabled {
  opacity: 0.6;
  cursor: default;
}
</style>
