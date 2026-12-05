import { DatasetNotFoundError, joinDataset, openDataset, type Core, type RuntimeCapability } from '@minderal/core'
import { aclCapability, secretsCapability } from '@minderal/core/server'
import { Acl } from './acl.js'
import { mirrorNodes } from './meta.js'
import { Secrets } from './secrets.js'

export interface NodeOptions {
  /** `<base>/<orchestrator id>` */
  readonly orchestrator: string
  readonly cluster: string
  /** An invitation for the first start; afterwards the node's own token is kept (CLI-7.1). */
  readonly token: string | undefined
  /** What its operator enabled (CP-1.3); undefined for everything its runtime implements but `acl@1`. */
  readonly capabilities: readonly string[] | undefined
  /** `--no-copy`: a node without a copy (DS-3.1). */
  readonly copy: boolean
  readonly data: string
  readonly name: string | undefined
}

/** CLI-7.1: the orchestrator, the cluster and the token of a node's URL; the token may be left out once it joined. */
export function nodeLink(given: string): { orchestrator: string; cluster: string; token: string | undefined } {
  let url: URL
  try {
    url = new URL(given)
  } catch {
    throw new Error(`Not a URL: ${given}`)
  }
  const cluster = url.searchParams.get('cluster')
  if (cluster === null || cluster === '') throw new Error('The URL names no cluster')
  const token = url.searchParams.get('token')
  return { orchestrator: `${url.origin}${url.pathname.replace(/\/+$/, '')}`, cluster, token: token === null || token === '' ? undefined : token }
}

/** CLI-7.2: what an orchestrator gives a node it spawns, in `MINDERAL_NODE`. */
export interface SpawnedNode {
  readonly name: string
  readonly capabilities: readonly string[]
  readonly copy: boolean
}

export function spawnedNode(value: string | undefined): SpawnedNode | undefined {
  if (value === undefined || value === '') return undefined
  const parsed = JSON.parse(value) as Partial<SpawnedNode>
  if (typeof parsed.name !== 'string' || !Array.isArray(parsed.capabilities) || typeof parsed.copy !== 'boolean') throw new Error('MINDERAL_NODE is not what an orchestrator gives')
  return parsed as SpawnedNode
}

export interface RunningNode {
  readonly core: Core
  stop(): Promise<void>
}

/**
 * `minderal node` (CLI-7.1): one node of one cluster. On its first start it joins with an invitation and keeps the
 * node token it gets; afterwards it opens what it holds and rejoins with that token.
 */
export async function runNode(options: NodeOptions, log: (line: string) => void): Promise<RunningNode> {
  const wantsAcl = options.capabilities?.includes(aclCapability.id) === true
  const acl = wantsAcl ? Acl.open(options.data) : undefined
  const secrets = options.capabilities?.includes(secretsCapability.id) === true ? Secrets.open(options.data) : undefined
  const add: RuntimeCapability<Core>[] = [
    ...(acl === undefined ? [] : [{ capability: aclCapability, implementation: acl.implementation }]),
    ...(secrets === undefined ? [] : [{ capability: secretsCapability, implementation: secrets.implementation }]),
  ]
  const only = options.capabilities?.filter((id) => options.copy || id !== 'database@1')
  const capabilities = { ...(only === undefined ? {} : { only }), add }
  const common = { home: options.data, capabilities, ...(secrets === undefined ? {} : { secrets }), ...(options.name === undefined ? {} : { name: options.name }) }
  let core: Core
  try {
    core = await openDataset(options.cluster, common)
    log(`opened cluster ${options.cluster} as node ${core.nodeId}`)
  } catch (error) {
    if (!(error instanceof DatasetNotFoundError)) throw error
    if (options.token === undefined) throw new Error('A node joins with --token <invitation> the first time')
    core = await joinDataset(`${options.orchestrator.replace(/\/+$/, '')}/clusters/${encodeURIComponent(options.cluster)}`, {
      ...common,
      token: options.token,
      storage: { engine: options.copy ? 'local' : 'none' },
    })
    log(`joined cluster ${options.cluster} as node ${core.nodeId}`)
  }
  // the main node keeps the meta neurons (CL-1.8)
  const stopMirror = acl !== undefined && options.copy ? mirrorNodes(core, acl, log) : () => undefined
  return {
    core,
    async stop() {
      stopMirror()
      await core.close()
      await acl?.close()
      await secrets?.close()
    },
  }
}
