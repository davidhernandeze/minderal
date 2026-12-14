import type { Core } from '../Core.js'
import { ClusterError, NetworkError } from '../errors.js'

/**
 * Invitations (cli.md §5, app.md §7): read from an orchestrator's URL, `<base>/<orchestrator id>?<kind>=<token>`, or from
 * an app's join link, `<app>#/join?orchestrator=<base>/<orchestrator id>&<kind>=<token>`; and asked about before they are
 * used.
 */
export type InvitationKind = 'add' | 'invite' | 'link' | 'trust'

export interface Invitation {
  /** The orchestrator, `<base>/<orchestrator id>`. */
  readonly orchestrator: string
  readonly kind: InvitationKind
  readonly token: string
}

const KINDS: readonly InvitationKind[] = ['add', 'invite', 'link', 'trust']

/** The invitation a URL or a join link holds, or undefined for any other text. */
export function parseInvitation(text: string): Invitation | undefined {
  let url: URL
  try {
    url = new URL(text.trim())
  } catch {
    return undefined
  }
  // a join link: its parameters are after `#/join?`
  const hash = url.hash.startsWith('#/join?') ? new URLSearchParams(url.hash.slice('#/join?'.length)) : undefined
  const params = hash ?? url.searchParams
  const kind = KINDS.find((one) => params.get(one) !== null)
  if (kind === undefined) return undefined
  const orchestrator = hash !== undefined ? hash.get('orchestrator') : `${url.origin}${url.pathname}`
  if (orchestrator === null || orchestrator === '') return undefined
  return { orchestrator: orchestrator.replace(/\/+$/, ''), kind, token: params.get(kind) as string }
}

/** The app's join link for an invitation (app.md APP-7.1): what an app gives out, and reads back when it is opened. */
export function joinLink(appUrl: string, invitation: Invitation): string {
  const base = appUrl.replace(/#.*$/, '')
  return `${base}#/join?orchestrator=${encodeURIComponent(invitation.orchestrator)}&${invitation.kind}=${encodeURIComponent(invitation.token)}`
}

/** An orchestrator's URL for an invitation, as it gives them out (cli.md CLI-5.1). */
export function invitationUrl(invitation: Invitation): string {
  return `${invitation.orchestrator}?${invitation.kind}=${invitation.token}`
}

/** What an invitation is for, and to which cluster, without using it (cli.md CLI-3.3); undefined once used or expired. */
export async function inspectInvitation(invitation: Invitation): Promise<{ readonly kind: InvitationKind; readonly cluster: string | null } | undefined> {
  const { status, json } = await callOrchestrator(`${invitation.orchestrator}/invitations/${encodeURIComponent(invitation.token)}`, 'POST')
  if (status === 404) return undefined
  if (status !== 200) throw new ClusterError(invitation.orchestrator, `could not read the invitation: ${reasonOf(json, status)}`)
  const kind = KINDS.find((one) => one === json['kind'])
  if (kind === undefined) throw new ClusterError(invitation.orchestrator, 'answered no kind of invitation')
  return { kind, cluster: typeof json['cluster'] === 'string' ? json['cluster'] : null }
}

/** A call of an orchestrator's control API (cli.md CLI-3.3), its token in the `Authorization` header. */
export async function callOrchestrator(url: string, method: string, token?: string, body?: unknown): Promise<{ readonly status: number; readonly json: Record<string, unknown> }> {
  let response: Response
  try {
    response = await fetch(url, {
      method,
      headers: { ...(token === undefined ? {} : { authorization: `Bearer ${token}` }), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  } catch (cause) {
    throw new NetworkError(url, cause)
  }
  const json = (await response.json().catch(() => ({}))) as unknown
  return { status: response.status, json: typeof json === 'object' && json !== null && !Array.isArray(json) ? (json as Record<string, unknown>) : {} }
}

export function reasonOf(json: Record<string, unknown>, status: number): string {
  return typeof json['reason'] === 'string' ? json['reason'] : `HTTP ${status}`
}

/** What an invitation is for (app.md §8): another device of this node's user, which any user makes; or, made by an admin, a user, an admin, a new dataset of the orchestrator, or a trusted node. */
export type InvitationTarget = 'device' | 'user' | 'admin' | 'dataset' | 'node'

/** The user who owns a core's node (cluster.md CL-1.8), their username and roles, or undefined while it has none. */
export async function nodeUser(core: Core): Promise<{ readonly username: string; readonly roles: readonly string[] } | undefined> {
  const owner = core.cluster.self?.owner
  if (typeof owner !== 'string') return undefined
  const stored = (await core.dataset.read(owner))?.stored
  const username = stored?.['username']
  const roles = stored?.['roles']
  return typeof username === 'string' ? { username, roles: Array.isArray(roles) ? roles.filter((role): role is string => typeof role === 'string') : [] } : undefined
}

/**
 * An invitation made through the orchestrator's API alone (cli.md CLI-3.3), as the user who owns this node, with their
 * password, asked each time: it logs in for this one call and keeps nothing. A device link of that user (CLI-5.3), a
 * user or an admin invitation of this cluster, a dataset invitation, which the orchestrator gives an admin only where its operator lets it (CLI-2.5), or a
 * trusted-node invitation, which `minderal node` uses (CLI-5.4, `nodeCommand`).
 */
export async function makeInvitation(core: Core, target: InvitationTarget, password: string): Promise<Invitation> {
  const endpoint = core.cluster.orchestrator?.endpoint?.replace(/\/+$/, '')
  if (endpoint === undefined || core.cluster.orchestrator?.id === core.cluster.self?.id) throw new ClusterError(core.datasetId, 'This dataset is in no cluster')
  const base = endpoint.replace(/\/clusters\/[^/]+$/, '')
  const username = (await nodeUser(core))?.username
  if (username === undefined) throw new ClusterError(endpoint, 'This node has no user yet')
  const login = await callOrchestrator(`${base}/login`, 'POST', undefined, { username, password })
  const sessions = Array.isArray(login.json['sessions']) ? (login.json['sessions'] as { cluster?: unknown; token?: unknown }[]) : []
  const session = sessions.find((one) => one.cluster === core.datasetId)?.token
  if (login.status !== 200 || typeof session !== 'string') throw new ClusterError(base, `could not log in as ${username}: ${reasonOf(login.json, login.status)}`)
  const made =
    target === 'device'
      ? await callOrchestrator(`${endpoint}/link`, 'POST', session)
      : target === 'dataset'
        ? await callOrchestrator(`${endpoint}/datasets/invite`, 'POST', session)
        : target === 'node'
          ? await callOrchestrator(`${endpoint}/trusted-nodes/invite`, 'POST', session)
          : await callOrchestrator(`${endpoint}/users/invite`, 'POST', session, { roles: target === 'admin' ? ['admin'] : [] })
  const invitation = made.status === 201 && typeof made.json['url'] === 'string' ? parseInvitation(made.json['url']) : undefined
  if (invitation === undefined) throw new ClusterError(endpoint, `could not make the invitation: ${reasonOf(made.json, made.status)}`)
  return invitation
}

/**
 * The command that starts a trusted node of a cluster with its invitation (cli.md CLI-7.1): run where the node lives, it
 * joins as trusted and keeps the node token it gets. Its one argument is the orchestrator's URL with the cluster and the
 * token as parameters, in single quotes, so a shell keeps the `&` and the token whole.
 */
export function nodeCommand(invitation: Invitation, cluster: string): string {
  const url = new URL(invitation.orchestrator)
  url.searchParams.set('cluster', cluster)
  url.searchParams.set('token', invitation.token)
  return `minderal node '${url.toString()}'`
}

