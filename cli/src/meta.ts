import type { ClusterNode, Core } from '@minderal/core'
import type { Acl } from './acl.js'

/**
 * CL-1.8: the main node keeps a `core:node` neuron for each node of the cluster document, written by `system`: its
 * name, runtime, owner and whether it is trusted. Only once the cluster is set up, so the dataset it was made from is
 * copied before any node is judged by its neuron (CL-6.8, cli.md CLI-6.3).
 */
export function mirrorNodes(core: Core, acl: Acl, log: (line: string) => void): () => void {
  let running: Promise<void> = Promise.resolve()
  let again = false
  let busy = false
  const reconcile = (): void => {
    if (busy) {
      again = true
      return
    }
    busy = true
    running = (async () => {
      do {
        again = false
        if (core.isClosed || !(await acl.isSetUp())) break
        for (const node of core.cluster.nodes) await mirror(core, acl, node).catch((error: unknown) => log(`could not record node ${node.id}: ${String(error)}`))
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
    void running
  }
}

async function mirror(core: Core, acl: Acl, node: ClusterNode): Promise<void> {
  const values = { node_id: node.id, name: node.name.slice(0, 200), runtime: node.runtime, owner: node.owner ?? null, trusted: node.trusted === true }
  const [id] = await core.dataset.lookup('core:node', 'node_id', node.id)
  const current = id === undefined ? undefined : await core.dataset.read(id)
  if (current !== undefined && !current.deleted && Object.entries(values).every(([key, value]) => (current.stored[key] ?? null) === value || (key === 'trusted' && (current.stored[key] ?? false) === value))) return
  await acl.asSystem(core, async () => {
    if (current === undefined || current.deleted) await core.dataset.create('core:node', values)
    else await core.dataset.update(current.id, current.rev, values)
  })
}
