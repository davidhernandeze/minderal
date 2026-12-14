<script setup lang="ts">
import { joinLink, makeInvitation, nodeCommand, nodeUser, type Element, type InvitationTarget } from '@minderal/core'
import { computed, inject, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { modalHostKey, useRenderer } from './context'
import QrCode from './QrCode.vue'

/**
 * An invitation made as the user who owns this node (core-ui.md UI-7.3, app.md APP-8.2): a device link, shown to any
 * such user, or another invitation, shown to an admin alone: a click opens a modal over the whole panel of the
 * workspace it stands in, as a modal is (dataset.md DS-23.63), which asks for the password of the user who owns this
 * node, each time; the orchestrator's API makes the invitation with it, keeping no session. What it gives is this app's
 * join link, to copy or, for a device, a user or an admin, to scan as a QR code, shown there alone: never written to the dataset,
 * where it would replicate; for a trusted node, the
 * command that starts the node of the CLI with it (cli.md CLI-7.1), to run where the node lives. Escape closes it.
 */
const props = defineProps<{ element: Element }>()
const { core } = useRenderer()
const host = inject(modalHostKey, undefined)
const target_ = ref<HTMLElement>()
const target = computed<InvitationTarget>(() => (['device', 'user', 'admin', 'dataset', 'node'].includes(String(props.element.attributes['@target'])) ? (props.element.attributes['@target'] as InvitationTarget) : 'user'))
const text = computed(() => (typeof props.element.attributes['@text'] === 'string' ? props.element.attributes['@text'] : { device: 'Add a device', user: 'Invite a user', admin: 'Invite an admin', dataset: 'Invite a dataset', node: 'Connect a trusted node' }[target.value]))
const open = ref(false)
const password = ref('')
const busy = ref(false)
const failure = ref<string>()
const link = ref<string>()
const copied = ref(false)
const username = ref<string>()
/** Whether it shows: a device link to any user who owns this node, every other invitation to an admin alone, who alone may make it. */
const shown = ref(false)
const box = ref<HTMLInputElement>()
watch(box, (one) => one?.focus())
async function who(): Promise<void> {
  const user = await nodeUser(core).catch(() => undefined)
  username.value = user?.username
  shown.value = user !== undefined && (target.value === 'device' || user.roles.includes('admin'))
}
onMounted(who)
// the owner's roles, or the node's owner, may change while it shows
const stops = [core.dataset.watch((change) => (change.id === core.cluster.self?.owner ? void who() : undefined)), core.cluster.subscribe(() => void who())]
function escape(event: KeyboardEvent): void {
  if (event.key === 'Escape' && open.value && !busy.value) open.value = false
}
window.addEventListener('keydown', escape)
onBeforeUnmount(() => {
  window.removeEventListener('keydown', escape)
  for (const stop of stops) stop()
})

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
    // a trusted node is one of the CLI: what it gives is the command that starts it, else this app's join link
    link.value = target.value === 'node' ? nodeCommand(invitation, core.datasetId) : joinLink(`${location.origin}${location.pathname}`, invitation)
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
  <span v-if="shown" class="invite">
    <!-- a widget's option: a text button (DS-23.71) -->
    <button type="button" class="ui-button text-button start" @click.stop="start">{{ text }}</button>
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
            <template v-if="target === 'node'">
              <p class="muted">Run this command where the node will live, with the Minderal CLI. It joins as a trusted node, once, within 24 hours, and keeps its own token to rejoin.</p>
              <textarea class="link command" :value="link" readonly rows="3" aria-label="Command to start the node" @focus="($event.target as HTMLTextAreaElement).select()" />
            </template>
            <template v-else>
              <p class="muted">{{ target === 'dataset' ? 'Send this link.' : target === 'device' ? 'Open this link on your other device, or scan the code with it. It opens this dataset there as yours.' : 'Send this link, or scan the code on the new device.' }} It works once, for 24 hours.</p>
              <QrCode v-if="target !== 'dataset'" :text="link" label="Invitation link as a QR code" />
              <input class="link" :value="link" readonly aria-label="Invitation link" @focus="($event.target as HTMLInputElement).select()" />
            </template>
            <span class="actions">
              <button type="button" class="ui-button" @click="copy">{{ copied ? 'Copied' : target === 'node' ? 'Copy the command' : 'Copy the link' }}</button>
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
  max-width: 100%;
}
.ui-button {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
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
.ui-button.text-button {
  background: none;
  border-color: transparent;
  color: var(--accent);
  font-weight: 600;
}
.ui-button.text-button:hover {
  background: color-mix(in srgb, var(--accent) 10%, transparent);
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
input,
textarea {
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
.command {
  font-family: var(--mono, ui-monospace, monospace);
  font-size: 0.8125rem;
  resize: none;
  word-break: break-all;
}
.actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
}
</style>
