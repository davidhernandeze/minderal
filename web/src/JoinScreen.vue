<script setup lang="ts">
import { inspectInvitation, parseInvitation } from '@minderal/core'
import { computed, onMounted, ref, watch } from 'vue'
import type { Datasets } from './useDatasets'

/**
 * Joining from a join link (app.md §7), this app's own screen over the page, no part of any dataset. It reads what the
 * invitation is for first: one of a cluster this device already has a node of goes back to the app, and does nothing
 * else (APP-7.1). Otherwise it asks what that kind needs: a user invitation the new username and password, typed twice
 * (APP-7.2); a device link nothing (APP-7.3); a dataset invitation its first admin (APP-7.5). A trusted-node invitation
 * is refused (APP-7.4). Once joined, the dataset opens in front, beside the others.
 */
const props = defineProps<{ link: string; datasets: Datasets }>()
const emit = defineEmits<{ done: [] }>()
const invitation = parseInvitation(props.link)
const stage = ref<'reading' | 'form' | 'gone' | 'refused' | 'busy'>('reading')
const failure = ref<string>()
const username = ref('')
const password = ref('')
const again = ref('')
const first = ref<HTMLInputElement>()
// the first box to write in, in focus as soon as it shows
watch(first, (box) => box?.focus())

const title = computed(() => (invitation?.kind === 'add' ? 'Add a dataset' : invitation?.kind === 'link' ? 'Join this device' : 'Join a dataset'))
const asks = computed(() => invitation?.kind === 'invite' || invitation?.kind === 'add')

onMounted(async () => {
  if (invitation === undefined || invitation.kind === 'trust') {
    stage.value = 'refused'
    failure.value = invitation === undefined ? 'This link holds no invitation.' : 'A trusted-node invitation is for a node of the CLI, never a browser.'
    return
  }
  try {
    if (invitation.kind !== 'add') {
      const about = await inspectInvitation(invitation)
      if (about === undefined) {
        stage.value = 'gone'
        return
      }
      // a node of that cluster here already: back to the app, nothing else (APP-7.1)
      if (about.cluster !== null && (await props.datasets.holds(about.cluster))) {
        emit('done')
        return
      }
    }
    stage.value = 'form'
  } catch (error) {
    stage.value = 'refused'
    failure.value = error instanceof Error ? error.message : String(error)
  }
})

async function submit(): Promise<void> {
  if (stage.value !== 'form' || invitation === undefined) return
  failure.value = undefined
  if (invitation.kind === 'invite' && password.value !== again.value) {
    failure.value = 'The two passwords differ.'
    return
  }
  stage.value = 'busy'
  try {
    await props.datasets.join(props.link, asks.value ? { username: username.value.trim(), password: password.value } : undefined)
    emit('done')
  } catch (error) {
    failure.value = error instanceof Error ? error.message : String(error)
    stage.value = 'form'
  }
}
</script>

<template>
  <div class="overlay">
    <form class="join" role="dialog" aria-modal="true" :aria-label="title" @submit.prevent="submit">
      <h2>{{ title }}</h2>
      <p v-if="stage === 'reading'" class="muted">Reading the invitation…</p>
      <template v-else-if="stage === 'gone'">
        <p class="muted">This invitation was used, or it expired. Ask for another.</p>
        <div class="actions"><button type="button" class="start" @click="emit('done')">Go to my datasets</button></div>
      </template>
      <template v-else-if="stage === 'refused'">
        <p class="failure" role="alert">{{ failure }}</p>
        <div class="actions"><button type="button" class="start" @click="emit('done')">Go to my datasets</button></div>
      </template>
      <template v-else>
        <p class="muted">
          <template v-if="invitation?.kind === 'invite'">Choose the username and password you will use in this dataset. This device joins it as yours.</template>
          <template v-else-if="invitation?.kind === 'link'">This device joins the dataset as a node of the person who sent the link.</template>
          <template v-else>A new dataset is made here and moved to the orchestrator. You are its first admin.</template>
        </p>
        <template v-if="asks">
          <label>
            <span>{{ invitation?.kind === 'add' ? 'Admin username' : 'Username' }}</span>
            <input ref="first" v-model="username" name="username" type="text" required autocomplete="username" :disabled="stage === 'busy'" />
          </label>
          <label>
            <span>{{ invitation?.kind === 'add' ? 'Admin password' : 'Password' }}</span>
            <input v-model="password" name="password" type="password" required autocomplete="new-password" :disabled="stage === 'busy'" />
          </label>
          <label v-if="invitation?.kind === 'invite'">
            <span>Password, again</span>
            <input v-model="again" name="again" type="password" required autocomplete="new-password" :disabled="stage === 'busy'" />
          </label>
        </template>
        <p v-if="failure" class="failure" role="alert">{{ failure }}</p>
        <div class="actions">
          <button type="button" class="cancel" :disabled="stage === 'busy'" @click="emit('done')">Cancel</button>
          <button type="submit" class="start" :disabled="stage === 'busy'">{{ stage === 'busy' ? 'Joining…' : 'Join' }}</button>
        </div>
      </template>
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
.join {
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
