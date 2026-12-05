<script setup lang="ts">
import { joinLink, makeInvitation, nodeUser, type Element, type InvitationTarget } from '@minderal/core'
import { computed, inject, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { modalHostKey, useRenderer } from './context'

/**
 * An invitation an admin makes (core-ui.md UI-7.3, app.md APP-8.2): a click opens a modal over the whole panel of the
 * workspace it stands in, as a modal is (dataset.md DS-23.63), which asks for the password of the user who owns this
 * node, each time; the orchestrator's API makes the invitation with it, keeping no session. What it gives is this app's
 * join link, to copy, shown there alone: never written to the dataset, where it would replicate. Escape closes it.
 */
const props = defineProps<{ element: Element }>()
const { core } = useRenderer()
const host = inject(modalHostKey, undefined)
const target_ = ref<HTMLElement>()
const target = computed<InvitationTarget>(() => (['user', 'admin', 'dataset'].includes(String(props.element.attributes['@target'])) ? (props.element.attributes['@target'] as InvitationTarget) : 'user'))
const text = computed(() => (typeof props.element.attributes['@text'] === 'string' ? props.element.attributes['@text'] : { user: 'Invite a user', admin: 'Invite an admin', dataset: 'Invite a dataset' }[target.value]))
const open = ref(false)
const password = ref('')
const busy = ref(false)
const failure = ref<string>()
const link = ref<string>()
const copied = ref(false)
const username = ref<string>()
const box = ref<HTMLInputElement>()
watch(box, (one) => one?.focus())
onMounted(async () => {
  username.value = await nodeUser(core).catch(() => undefined)
})
function escape(event: KeyboardEvent): void {
  if (event.key === 'Escape' && open.value && !busy.value) open.value = false
}
window.addEventListener('keydown', escape)
onBeforeUnmount(() => window.removeEventListener('keydown', escape))

function start(): void {
  // over the panel of the workspace it stands in, where modals are drawn (DS-23.63)
  target_.value = host?.()
  open.value = true
  password.value = ''
  failure.value = undefined
  link.value = undefined
  copied.value = false
}
async function make(): Promise<void> {
  if (busy.value) return
  busy.value = true
  failure.value = undefined
  try {
    const invitation = await makeInvitation(core, target.value, password.value)
    link.value = joinLink(`${location.origin}${location.pathname}`, invitation)
  } catch (error) {
    failure.value = error instanceof Error ? error.message : String(error)
  } finally {
    password.value = ''
    busy.value = false
  }
}
async function copy(): Promise<void> {
  if (link.value === undefined) return
  await navigator.clipboard?.writeText(link.value).then(() => (copied.value = true), () => undefined)
}
</script>

<template>
  <span class="invite">
    <button type="button" class="ui-button start" @click.stop="start">{{ text }}</button>
    <Teleport v-if="open" :to="target_ ?? 'body'" :disabled="target_ === undefined">
      <div class="invite-modal" role="dialog" aria-modal="true" :aria-label="text" @click.stop>
        <header class="head">
          <span class="title">{{ text }}</span>
          <button type="button" class="close" aria-label="Close" title="Close (Esc)" :disabled="busy" @click="open = false">×</button>
        </header>
        <form class="body" @submit.prevent="make">
          <template v-if="link === undefined">
            <p class="muted">The orchestrator makes it as {{ username ?? 'the user of this node' }}. Your password is asked each time, and not kept.</p>
            <label>
              <span>Password of {{ username ?? 'this node\'s user' }}</span>
              <input ref="box" v-model="password" name="password" type="password" required autocomplete="current-password" :disabled="busy" />
            </label>
            <p v-if="failure" class="failure" role="alert">{{ failure }}</p>
            <span class="actions">
              <button type="button" class="ui-button" :disabled="busy" @click="open = false">Cancel</button>
              <button type="submit" class="ui-button make" :disabled="busy">{{ busy ? 'Making…' : 'Make the invitation' }}</button>
            </span>
          </template>
          <template v-else>
            <p class="muted">Send this link. It works once, for 24 hours.</p>
            <input class="link" :value="link" readonly aria-label="Invitation link" @focus="($event.target as HTMLInputElement).select()" />
            <span class="actions">
              <button type="button" class="ui-button" @click="copy">{{ copied ? 'Copied' : 'Copy the link' }}</button>
              <button type="button" class="ui-button make" @click="open = false">Done</button>
            </span>
          </template>
        </form>
      </div>
    </Teleport>
  </span>
</template>

<style scoped>
.invite {
  display: inline-flex;
}
.ui-button {
  background: var(--surface);
  color: inherit;
  border: 1px solid currentColor;
  border-radius: 0.4375rem;
  font: inherit;
  font-size: 0.8125rem;
  padding: 0.1875rem 0.625rem;
  white-space: nowrap;
  cursor: pointer;
}
.ui-button.make {
  background: var(--accent);
  color: var(--on-accent);
  border-color: var(--accent);
}
.ui-button:disabled {
  opacity: 0.6;
  cursor: default;
}
/* over the whole panel of its workspace, as a modal */
.invite-modal {
  position: absolute;
  inset: 0;
  z-index: 20;
  display: flex;
  flex-direction: column;
  background: var(--bg);
  color: var(--text);
}
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 3.5rem;
  padding: 0 1rem;
  border-bottom: 1px solid var(--border);
}
.title {
  font-size: 1.25rem;
  font-weight: 700;
}
.close {
  font: inherit;
  font-size: 1.5rem;
  line-height: 1;
  color: var(--muted);
  background: none;
  border: none;
  cursor: pointer;
}
.body {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  width: 100%;
  max-width: 32rem;
  padding: 1rem;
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
  font-size: 0.8125rem;
  color: var(--muted);
}
input {
  padding: 0.5rem 0.75rem;
  font: inherit;
  color: inherit;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 0.5rem;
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
</style>
