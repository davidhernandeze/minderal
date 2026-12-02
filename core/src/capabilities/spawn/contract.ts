import { defineCapability, type Implementation } from '../Capability.js'
import { jsonWire, text, texts } from '../json.js'

/**
 * `spawn@1` (capabilities.md CP-3.1): a CLI orchestrator starts a node process of its own for the cluster, which joins
 * it as trusted (cli.md CLI-7.2). Only an admin asks, by a session token.
 */
export interface SpawnRequest {
  readonly as: string
  /** The capabilities the node offers, which its runtime implements (CP-1.3). */
  readonly capabilities: readonly string[]
  /** The node's name in the cluster. */
  readonly name?: string
}

export interface SpawnAnswer {
  readonly node: string
}

export type SpawnArgs = readonly [request: SpawnRequest]

export type SpawnImplementation = Implementation<SpawnArgs, SpawnAnswer>

export const spawnCapability = defineCapability<SpawnArgs, SpawnAnswer>({
  name: 'spawn',
  version: 1,
  contract: {
    args: ['request: { as: session token of an admin, capabilities: string[], name?: string }'],
    result: '{ node: the id of the node, once it joined }, or NotPermittedError',
  },
  wire: jsonWire<SpawnRequest, SpawnAnswer>((value) => {
    const name = text(value, 'name', true)
    return { as: text(value, 'as')!, capabilities: texts(value, 'capabilities')!, ...(name === undefined ? {} : { name }) }
  }),
})
