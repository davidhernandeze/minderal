import { defineCapability, type Implementation } from '../Capability.js'
import { jsonWire, text } from '../json.js'

/**
 * `secrets@1` (capabilities.md §5): secret values, on trusted nodes alone. No call gives a value back (CP-5.3): a value
 * leaves its node only encrypted for another `secrets@1` node an admin approved (CP-5.4).
 */
export type SecretsRequest =
  | { readonly op: 'set'; readonly as: string; readonly name: string; readonly value: string; readonly description?: string }
  | { readonly op: 'remove'; readonly as: string; readonly name: string }
  /** The public key a node receives values with (CP-5.4). */
  | { readonly op: 'key' }
  /** Every value, encrypted for the node whose public key is `to`. */
  | { readonly op: 'share'; readonly as: string; readonly to: string }
  /** Takes the values another node shared. */
  | { readonly op: 'receive'; readonly as: string; readonly bundle: string }

export interface SecretsAnswer {
  readonly secret?: string
  readonly public_key?: string
  readonly bundle?: string
  readonly count?: number
}

export type SecretsArgs = readonly [request: SecretsRequest]

export type SecretsImplementation = Implementation<SecretsArgs, SecretsAnswer>

function checked(value: Record<string, unknown>): SecretsRequest {
  const op = text(value, 'op')
  switch (op) {
    case 'set': {
      const description = text(value, 'description', true)
      return { op, as: text(value, 'as')!, name: text(value, 'name')!, value: text(value, 'value')!, ...(description === undefined ? {} : { description }) }
    }
    case 'remove':
      return { op, as: text(value, 'as')!, name: text(value, 'name')! }
    case 'key':
      return { op }
    case 'share':
      return { op, as: text(value, 'as')!, to: text(value, 'to')! }
    case 'receive':
      return { op, as: text(value, 'as')!, bundle: text(value, 'bundle')! }
    default:
      throw new TypeError(`secrets@1 does not know ${op}`)
  }
}

export const secretsCapability = defineCapability<SecretsArgs, SecretsAnswer>({
  name: 'secrets',
  version: 1,
  contract: {
    args: ['request: { op: "set" | "remove" | "key" | "share" | "receive", as?: session token of an admin, … }'],
    result: '{ secret?, public_key?, bundle?, count? }, never a value; or NotPermittedError',
  },
  wire: jsonWire<SecretsRequest, SecretsAnswer>(checked),
})
