import type { Core } from '@minderal/core'

const queues = new WeakMap<Core, Promise<unknown>>()

/**
 * Writes as `system` (dataset.md DS-27.2), one work at a time per core: a core acts for one author at once, and
 * `acl@1`, `secrets@1` and the meta neurons share it.
 */
export async function asSystem<T>(core: Core, work: () => Promise<T>): Promise<T> {
  const run = (queues.get(core) ?? Promise.resolve()).then(async () => {
    const before = core.author
    core.actAs('system')
    try {
      return await work()
    } finally {
      core.actAs(before)
    }
  })
  queues.set(
    core,
    run.catch(() => undefined),
  )
  return run
}
