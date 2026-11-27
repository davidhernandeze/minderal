<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import ActionsPanel from './components/ActionsPanel.vue'
import ClusterDiagram from './components/ClusterDiagram.vue'
import DocumentsPanel from './components/DocumentsPanel.vue'
import { useCore } from './composables/useCore'
import InspectView from './inspect/InspectView.vue'
import AppView from './renderer/AppView.vue'

const { core, phase, error, devCluster, nodes, quality, isOnline, onlineSince, seqOf, join, leave } = useCore()
const endpoint = ref('')
const name = ref('')
const keepCopy = ref(true)

/** Which view is open: UI state (dataset.md DS-4.6), kept in the address so a reload keeps it. */
type View = 'cluster' | 'inspect' | 'app'
const readView = (): View => (location.hash === '#inspect' ? 'inspect' : location.hash === '#app' ? 'app' : 'cluster')
const view = ref<View>(readView())
const onHash = (): void => {
  view.value = readView()
}
window.addEventListener('hashchange', onHash)
onBeforeUnmount(() => window.removeEventListener('hashchange', onHash))
function open(next: View): void {
  location.hash = next === 'cluster' ? '' : next
  view.value = next
}

watch(devCluster, (cluster) => {
  if (cluster !== undefined && endpoint.value === '') endpoint.value = cluster.endpoint
})
</script>

<template>
  <header class="top">
    <h1>Minderal <span>dev</span></h1>
    <nav v-if="core" class="views" aria-label="Views">
      <button class="tab" :class="{ on: view === 'cluster' }" @click="open('cluster')">Cluster</button>
      <button class="tab" :class="{ on: view === 'inspect' }" @click="open('inspect')">Inspect</button>
      <button class="tab" :class="{ on: view === 'app' }" @click="open('app')">App</button>
    </nav>
    <template v-if="core">
      <span class="dataset mono" :title="core.datasetId">
        dataset {{ core.datasetId.slice(0, 8) }} · {{ core.holdsData ? 'local copy' : 'client mode' }}
      </span>
      <button class="quiet" @click="leave">Forget this dataset</button>
    </template>
  </header>

  <main v-if="phase === 'starting'" class="center muted">Opening…</main>

  <main v-else-if="!core" class="center">
    <form class="join" @submit.prevent="join(endpoint, name, keepCopy)">
      <h2>Join a cluster</h2>
      <p class="muted">
        This browser becomes a member node: it copies the dataset into IndexedDB, keeps it in sync, and delegates what it
        cannot do itself.
      </p>
      <label>
        Endpoint
        <input v-model="endpoint" placeholder="http://127.0.0.1:5985/minderal-…" required />
      </label>
      <p v-if="devCluster" class="muted small">The dev cluster is running; its endpoint is filled in.</p>
      <p v-else class="muted small">No dev cluster found: run <code>npm run cluster</code> in app/.</p>
      <label>
        Node name
        <input v-model="name" placeholder="defaults to browser and OS" />
      </label>
      <label class="check">
        <input v-model="keepCopy" type="checkbox" />
        Keep a copy of the data in this browser
      </label>
      <p class="muted small">
        {{
          keepCopy
            ? 'Works offline; syncs both ways.'
            : 'Client mode: nothing stored here, every read and write goes to a node holding the data.'
        }}
      </p>
      <button type="submit" :disabled="phase === 'joining'">{{ phase === 'joining' ? 'Joining…' : 'Join' }}</button>
      <p v-if="error" class="error">{{ error }}</p>
    </form>
  </main>

  <InspectView v-else-if="view === 'inspect'" :core="core" />

  <AppView v-else-if="view === 'app'" :key="core.datasetId" :core="core" />

  <main v-else class="layout">
    <ClusterDiagram
      :nodes="nodes"
      :self-id="core.nodeId"
      :quality="quality"
      :is-online="isOnline"
      :online-since="onlineSince"
      :seq-of="seqOf"
    />
    <aside>
      <ActionsPanel :core="core" />
      <DocumentsPanel :core="core" />
    </aside>
  </main>
</template>

<style scoped>
.top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 14px;
  padding: 14px 20px;
  border-bottom: 1px solid var(--border);
}
h1 {
  font-size: 17px;
  margin: 0;
  white-space: nowrap;
}
h1 span {
  color: var(--muted);
  font-weight: normal;
}
.views {
  display: flex;
  gap: 4px;
}
.tab {
  background: none;
  color: var(--muted);
  padding: 4px 10px;
}
.tab.on {
  background: var(--chip);
  color: var(--text);
}
.dataset {
  margin-left: auto;
  color: var(--muted);
  font-size: 12px;
}
.center {
  display: grid;
  place-items: center;
  min-height: 70vh;
  padding: 16px;
}
.join {
  display: flex;
  flex-direction: column;
  gap: 10px;
  width: min(460px, 100%);
}
.join h2 {
  margin: 0;
}
label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 13px;
}
label.check {
  flex-direction: row;
  align-items: center;
  gap: 8px;
}
.layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 340px;
  gap: 16px;
  padding: 16px 20px;
}
aside {
  display: flex;
  flex-direction: column;
  gap: 20px;
}
.error {
  color: var(--danger);
  font-size: 13px;
}
.small {
  font-size: 12px;
  margin: 0;
}
@media (max-width: 1080px) {
  label.check {
  flex-direction: row;
  align-items: center;
  gap: 8px;
}
.layout {
    grid-template-columns: minmax(0, 1fr);
    padding: 16px;
  }
}
</style>
