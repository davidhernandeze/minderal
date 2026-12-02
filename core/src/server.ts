/**
 * For runtimes that host orchestrators (`cli.md`): the orchestrator's side of a core on Node.js, beyond what every core
 * offers. Not for applications.
 */
import { CoreError } from './errors.js'
import { ServerCore } from './ServerCore.js'
import type { Core } from './Core.js'

export type { Admission, EmbeddedEndpoint } from './ServerCore.js'
export type { ServerCore } from './ServerCore.js'
export type { AclAnswer, AclRequest } from './capabilities/acl/contract.js'
export type { SpawnAnswer, SpawnRequest } from './capabilities/spawn/contract.js'
export { aclCapability } from './capabilities/acl/contract.js'
export { spawnCapability } from './capabilities/spawn/contract.js'
export { secretsCapability } from './capabilities/secrets/contract.js'
export type { SecretsAnswer, SecretsRequest } from './capabilities/secrets/contract.js'
export type { SecretValues } from './Core.js'

/** The core as an orchestrator on Node.js can be one. */
export function asServerCore(core: Core): ServerCore {
  if (!(core instanceof ServerCore)) throw new CoreError('Only a core on Node.js hosts an orchestrator')
  return core
}
