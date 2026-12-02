import type { AnyCapability } from './Capability.js'
import { aclCapability } from './acl/contract.js'
import { databaseCapability } from './database/contract.js'
import { fetchCapability } from './fetch/contract.js'
import { secretsCapability } from './secrets/contract.js'
import { serveCapability } from './serve/contract.js'
import { spawnCapability } from './spawn/contract.js'

/**
 * Every capability the library defines, the public way to name one: `core.cluster.nodesWith(capabilities.fetch)`.
 * Ids are derived from these objects and only ever appear on the wire and in the cluster document.
 */
export const capabilities = Object.freeze({
  database: databaseCapability,
  fetch: fetchCapability,
  serve: serveCapability,
  spawn: spawnCapability,
  acl: aclCapability,
  secrets: secretsCapability,
})

export const allCapabilities: readonly AnyCapability[] = Object.values(capabilities)
