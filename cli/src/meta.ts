import type { ClusterNode, Core } from '@minderal/core'
import type { Acl } from './acl.js'

/**
 * CL-1.8: the main node keeps a `core:node` neuron for each node of the cluster document, written by `system`: its
 * name, runtime, owner, whether it is trusted, and a `core:capability` neuron for each capability it offers, enabled
 * and used by the roles an admin chose (CL-1.9, capabilities.md CP-2.3). Until an admin chooses, each is enabled, and
 * every one but `database@1` is for admins alone. The `core:cluster` neuron names the main node. Only once the cluster
 * is set up, so the dataset it was made from is copied before any node is judged by its neuron (CL-6.8, CLI-6.3).
 */
export function mirrorNodes(core: Core, acl: Acl, log: (line: string) => void): () => void {
  let again = false
  let busy = false
  const reconcile = (): void => {
    if (busy) {
      again = true
      return
    }
    busy = true
    void (async () => {
      do {
        again = false
        if (core.isClosed || !(await acl.isSetUp())) break
        for (const node of core.cluster.nodes) await mirror(core, acl, node).catch((error: unknown) => log(`could not record node ${node.id}: ${String(error)}`))
        await gone(core, acl).catch((error: unknown) => log(`could not delete the nodes that left: ${String(error)}`))
        await mainNode(core, acl).catch((error: unknown) => log(`could not record the main node: ${String(error)}`))
      } while (again && !core.isClosed)
    })().finally(() => {
      busy = false
    })
  }
  const unsubscribe = core.cluster.subscribe(reconcile)
  const timer = setInterval(reconcile, 5_000)
  reconcile()
  return () => {
    unsubscribe()
    clearInterval(timer)
  }
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

async function mirror(core: Core, acl: Acl, node: ClusterNode): Promise<void> {
  // its picture by what the device is: a phone for Android and iOS, a laptop for any other (dataset.md DS-27.10)
  const values = { node_id: node.id, name: node.name.slice(0, 200), runtime: node.runtime, owner: node.owner ?? null, trusted: node.trusted === true, '@icon': /android|ios|iphone|ipad/i.test(node.os ?? '') ? 'phone' : 'laptop' }
  const [id] = await core.dataset.lookup('core:node', 'node_id', node.id)
  let current = id === undefined ? undefined : await core.dataset.read(id)
  if (current === undefined || current.deleted || Object.entries(values).some(([key, value]) => !same(current!.stored[key] ?? (key === 'trusted' ? false : key === '@icon' ? 'laptop' : null), value))) {
    current = await acl.asSystem(core, async () => (current === undefined || current.deleted ? core.dataset.create('core:node', values) : core.dataset.update(current.id, current.rev, values)))
  }
  await acl.record(node.id, current.id)
  // its capabilities, in a list of its own
  let list = current.stored['capabilities']
  if (typeof list !== 'string') {
    const node = current
    list = await acl.asSystem(core, async () => {
      const made = await core.dataset.create('core:list', { '@items_extend': 'core:capability', '@parent': node.id })
      await core.dataset.update(node.id, (await core.dataset.read(node.id))!.rev, { capabilities: made.id })
      return made.id
    })
  }
  const items = new Map<string, { id: string; rev: string; stored: Record<string, unknown> }>()
  for (const item of (await core.dataset.children(list as string)).items) {
    const one = await core.dataset.read(item.id)
    if (one !== undefined && !one.deleted && typeof one.stored['id'] === 'string') items.set(one.stored['id'], { id: one.id, rev: one.rev, stored: one.stored })
  }
  for (const capability of node.capabilities) {
    const grant = node.grants?.[capability]
    const wanted = {
      id: capability,
      enabled: grant?.enabled ?? true,
      '@used_by_roles': grant === undefined ? (capability === 'database@1' ? null : ['admin']) : grant.used_by_roles === null ? null : [...grant.used_by_roles],
    }
    const have = items.get(capability)
    if (have !== undefined && same(have.stored['enabled'] ?? false, wanted.enabled) && same(have.stored['@used_by_roles'], wanted['@used_by_roles'])) continue
    await acl.asSystem(core, async () => {
      if (have === undefined) await core.dataset.create('core:capability', { ...wanted, '@parent': list as string })
      else await core.dataset.update(have.id, have.rev, wanted)
    })
  }
}

/** CL-12.1: a node that left or was removed has its `core:node` neuron deleted, by `system`. */
async function gone(core: Core, acl: Acl): Promise<void> {
  const present = new Set(core.cluster.nodes.map((node) => node.id))
  for (const [nodeId, neuron] of await acl.recorded()) {
    if (present.has(nodeId)) continue
    const current = await core.dataset.read(neuron)
    if (current !== undefined && !current.deleted) await acl.asSystem(core, async () => core.dataset.delete(neuron, current.rev))
    await acl.record(nodeId, null)
  }
}

/** `core:cluster.main_node`: the main node, the trusted publisher (CL-1.7). */
async function mainNode(core: Core, acl: Acl): Promise<void> {
  const cluster = await acl.clusterNeuron()
  const main = core.cluster.publisher
  if (cluster === undefined || main === undefined || main.trusted !== true) return
  const [node] = await core.dataset.lookup('core:node', 'node_id', main.id)
  const current = await core.dataset.read(cluster)
  if (node === undefined || current === undefined || current.stored['main_node'] === node) return
  await acl.asSystem(core, async () => core.dataset.update(cluster, (await core.dataset.read(cluster))!.rev, { main_node: node }))
}
