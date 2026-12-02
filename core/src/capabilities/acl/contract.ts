import { defineCapability, type Implementation } from '../Capability.js'
import { jsonWire, text, texts } from '../json.js'

/**
 * `acl@1` (capabilities.md §4): users, passwords and sessions, on trusted nodes alone. Every request that changes a
 * user names who makes it, `as`, by a session token, and the node checks it itself: a request reaches it from any node.
 */
export type AclRequest =
  /** The first call, when the cluster is made (cli.md CLI-6.2): the key (CP-4.1) and the first admin. */
  | { readonly op: 'setup'; readonly admin: Credentials; readonly founder?: string; readonly orchestrator?: string }
  | { readonly op: 'login'; readonly username: string; readonly password: string }
  | { readonly op: 'renew'; readonly renewal: string }
  | { readonly op: 'check'; readonly token: string }
  /** An admin allows the holder of an invitation, by its hash, to make one user (cli.md CLI-5.2). */
  | { readonly op: 'invite'; readonly as: string; readonly invitation: string; readonly roles?: readonly string[] }
  | { readonly op: 'create_user'; readonly as?: string; readonly invitation?: string; readonly username: string; readonly password: string; readonly roles?: readonly string[] }
  | { readonly op: 'set_password'; readonly as: string; readonly username: string; readonly password: string }
  | { readonly op: 'set_roles'; readonly as: string; readonly username: string; readonly roles: readonly string[] }
  | { readonly op: 'remove_user'; readonly as: string; readonly username: string }

export interface Credentials {
  readonly username: string
  readonly password: string
}

/** What a request gives back: a session, a user, or nothing but that it was done. */
export interface AclAnswer {
  readonly user?: string
  readonly username?: string
  readonly roles?: readonly string[]
  readonly token?: string
  readonly renewal?: string
  readonly expires_at?: string
}

export type AclArgs = readonly [request: AclRequest]

export type AclImplementation = Implementation<AclArgs, AclAnswer>

function checked(value: Record<string, unknown>): AclRequest {
  const op = text(value, 'op')
  switch (op) {
    case 'setup': {
      const admin = value['admin']
      if (typeof admin !== 'object' || admin === null) throw new TypeError('setup needs an admin')
      const credentials = admin as Record<string, unknown>
      return { op, admin: { username: text(credentials, 'username')!, password: text(credentials, 'password')! }, ...optional(value, 'founder'), ...optional(value, 'orchestrator') }
    }
    case 'login':
      return { op, username: text(value, 'username')!, password: text(value, 'password')! }
    case 'renew':
      return { op, renewal: text(value, 'renewal')! }
    case 'check':
      return { op, token: text(value, 'token')! }
    case 'invite':
      return { op, as: text(value, 'as')!, invitation: text(value, 'invitation')!, ...rolesOf(value) }
    case 'create_user':
      return { op, ...optional(value, 'as'), ...optional(value, 'invitation'), username: text(value, 'username')!, password: text(value, 'password')!, ...rolesOf(value) }
    case 'set_password':
      return { op, as: text(value, 'as')!, username: text(value, 'username')!, password: text(value, 'password')! }
    case 'set_roles':
      return { op, as: text(value, 'as')!, username: text(value, 'username')!, roles: texts(value, 'roles')! }
    case 'remove_user':
      return { op, as: text(value, 'as')!, username: text(value, 'username')! }
    default:
      throw new TypeError(`acl@1 does not know ${op}`)
  }
}

function optional(value: Record<string, unknown>, key: string): Record<string, string> {
  const one = text(value, key, true)
  return one === undefined ? {} : { [key]: one }
}

function rolesOf(value: Record<string, unknown>): { roles?: string[] } {
  const roles = texts(value, 'roles', true)
  return roles === undefined ? {} : { roles }
}

export const aclCapability = defineCapability<AclArgs, AclAnswer>({
  name: 'acl',
  version: 1,
  contract: {
    args: ['request: { op: "setup" | "login" | "renew" | "check" | "invite" | "create_user" | "set_password" | "set_roles" | "remove_user", as?: session token, … }'],
    result: '{ user?, username?, roles?, token?, renewal?, expires_at? }, or NotPermittedError',
  },
  wire: jsonWire<AclRequest, AclAnswer>(checked),
})
