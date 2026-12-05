import { ControlError, ToolError } from './errors.js'
import type { Store } from './state.js'

/** A session of one cluster (CP-4.2): an hour long; its renewal token, 30 days, is kept by the Store. */
interface Session {
  readonly token: string
  readonly expiresAt: number
}

export interface LoginAnswer {
  readonly cluster: string
  readonly user: string
  readonly username: string
  readonly roles: readonly string[]
  readonly expires_at: string
}

export interface InvitationMade {
  readonly url: string
  readonly token: string
}

export interface InvitationSummary {
  readonly id: string
  readonly kind: string
  readonly cluster: string | null
  readonly maker: string | null
  readonly owner: string | null
  readonly made_at: string
  readonly expires_at: string
}

export interface ClusterInfo {
  readonly cluster: string
  readonly endpoint: string
  readonly created_at: string | null
  readonly main_node_copy: boolean
  readonly rules: { readonly max_nodes_per_user: number }
  readonly caller: { readonly operator: true } | { readonly user: string; readonly username: string; readonly roles: readonly string[] }
}

type Auth = 'none' | 'operator' | { readonly cluster: string } | { readonly token: string }

const RENEW_BEFORE_MS = 60_000

/**
 * The control API of one orchestrator (cli.md §3). Sessions are kept in memory per cluster; one about to expire is
 * renewed with the stored renewal token, and when that fails the user is logged in again with the password the server
 * holds in memory. Nothing here writes a password or a session token to disk.
 */
export class Control {
  private readonly sessions = new Map<string, Session>()
  private username: string | null
  private password: string | null

  constructor(
    readonly url: string,
    private readonly store: Store,
    credentials: { readonly username: string | null; readonly password: string | null; readonly operatorToken: string | null },
  ) {
    this.username = credentials.username
    this.password = credentials.password
    this.operatorToken = credentials.operatorToken
  }

  private readonly operatorToken: string | null

  get hasOperator(): boolean {
    return this.operatorToken !== null
  }

  get user(): string | null {
    return this.username
  }

  /** Clusters it holds a session or a renewal token for. */
  knownClusters(): string[] {
    return [...new Set([...this.sessions.keys(), ...this.store.renewable(this.url)])]
  }

  /** The cluster's endpoint, as joinDataset takes it (`<base>/<orchestrator id>/clusters/<id>`). */
  endpoint(cluster: string): string {
    return `${this.url}/clusters/${cluster}`
  }

  // ---- sessions

  /** POST /login: a session for each cluster where the username and password are valid. Keeps the password in memory. */
  async login(username: string, password: string): Promise<LoginAnswer[]> {
    const answer = (await this.raw('POST', '/login', { token: null, body: { username, password } })) as { sessions: (LoginAnswer & { token: string; renewal: string })[] }
    this.username = username
    this.password = password
    for (const session of answer.sessions) await this.keep(session.cluster, session.token, session.renewal, session.expires_at)
    return answer.sessions.map(({ token: _t, renewal: _r, ...rest }) => rest)
  }

  /** A session token of a cluster: cached, renewed, or from logging in again. */
  async session(cluster: string): Promise<string> {
    const cached = this.sessions.get(cluster)
    if (cached !== undefined && cached.expiresAt - RENEW_BEFORE_MS > Date.now()) return cached.token
    this.sessions.delete(cluster)
    const renewal = this.store.renewal(this.url, cluster)
    if (renewal !== undefined) {
      try {
        const renewed = (await this.raw('POST', '/sessions/renew', { token: renewal })) as { cluster: string; token: string; renewal: string; expires_at: string }
        await this.keep(renewed.cluster, renewed.token, renewed.renewal, renewed.expires_at)
        if (renewed.cluster === cluster) return renewed.token
      } catch (error) {
        if (!(error instanceof ControlError) || (error.status !== 401 && error.status !== 403)) throw error
        await this.store.saveRenewal(this.url, cluster, null, null)
      }
    }
    if (this.username !== null && this.password !== null) {
      const sessions = await this.login(this.username, this.password)
      const kept = this.sessions.get(cluster)
      if (kept !== undefined) return kept.token
      if (!sessions.some((one) => one.cluster === cluster)) throw new ToolError('no_session', `${this.username} has no account in cluster ${cluster} at ${this.url}.`)
    }
    throw new ToolError('login_needed', `No session for cluster ${cluster} at ${this.url}: call orchestrator_login, or set MINDERAL_USERNAME and MINDERAL_PASSWORD for the server.`)
  }

  private async keep(cluster: string, token: string, renewal: string, expiresAt: string): Promise<void> {
    this.sessions.set(cluster, { token, expiresAt: Date.parse(expiresAt) || Date.now() + 3_600_000 })
    await this.store.saveRenewal(this.url, cluster, renewal, new Date(Date.now() + 30 * 24 * 3_600_000).toISOString())
  }

  // ---- routes (CLI-3.3)

  info(): Promise<{ orchestrator: string }> {
    return this.call('GET', '/', 'none') as Promise<{ orchestrator: string }>
  }

  /** POST /invitations/<token>: what an invitation is for, without using it. */
  describeInvitation(token: string): Promise<{ kind: string; cluster: string | null }> {
    return this.call('POST', `/invitations/${encodeURIComponent(token)}`, 'none') as Promise<{ kind: string; cluster: string | null }>
  }

  datasetInvitation(): Promise<InvitationMade> {
    return this.call('POST', '/invitations', 'operator') as Promise<InvitationMade>
  }

  /** GET /clusters: every cluster for the operator; those of its sessions otherwise. */
  async clusters(): Promise<string[]> {
    if (this.operatorToken !== null) return ((await this.call('GET', '/clusters', 'operator')) as { clusters: string[] }).clusters
    if (this.knownClusters().length === 0) {
      if (this.username === null || this.password === null) throw new ToolError('login_needed', `Not logged in to ${this.url}: call orchestrator_login, or set MINDERAL_USERNAME and MINDERAL_PASSWORD for the server.`)
      await this.login(this.username, this.password)
    }
    const seen = new Set<string>()
    for (const cluster of this.knownClusters()) {
      try {
        for (const id of ((await this.call('GET', '/clusters', { cluster })) as { clusters: string[] }).clusters) seen.add(id)
      } catch (error) {
        if (!(error instanceof ToolError)) throw error
      }
    }
    return [...seen]
  }

  cluster(cluster: string): Promise<ClusterInfo> {
    return this.call('GET', `/clusters/${cluster}`, this.operatorToken !== null && !this.knownClusters().includes(cluster) ? 'operator' : { cluster }) as Promise<ClusterInfo>
  }

  orchestratorRules(): Promise<Record<string, unknown>> {
    return this.call('GET', '/rules', 'operator') as Promise<Record<string, unknown>>
  }

  setOrchestratorRules(rules: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.call('PUT', '/rules', 'operator', rules) as Promise<Record<string, unknown>>
  }

  inviteUser(cluster: string, roles: readonly string[]): Promise<InvitationMade> {
    return this.call('POST', `/clusters/${cluster}/users/invite`, { cluster }, { roles }) as Promise<InvitationMade>
  }

  changeUser(cluster: string, username: string, change: { roles?: readonly string[]; password?: string }): Promise<unknown> {
    return this.call('PATCH', `/clusters/${cluster}/users/${encodeURIComponent(username)}`, { cluster }, change)
  }

  removeUser(cluster: string, username: string): Promise<unknown> {
    return this.call('DELETE', `/clusters/${cluster}/users/${encodeURIComponent(username)}`, { cluster })
  }

  deviceLink(cluster: string): Promise<InvitationMade> {
    return this.call('POST', `/clusters/${cluster}/link`, { cluster }) as Promise<InvitationMade>
  }

  /** A dataset invitation made by an admin of a cluster, where the orchestrator's `admins_invite_datasets` allows it. */
  adminDatasetInvitation(cluster: string): Promise<InvitationMade> {
    return this.call('POST', `/clusters/${cluster}/datasets/invite`, { cluster }) as Promise<InvitationMade>
  }

  trustInvitation(cluster: string): Promise<InvitationMade> {
    return this.call('POST', `/clusters/${cluster}/trusted-nodes/invite`, { cluster }) as Promise<InvitationMade>
  }

  async invitations(cluster: string): Promise<InvitationSummary[]> {
    return ((await this.call('GET', `/clusters/${cluster}/invitations`, { cluster })) as { invitations: InvitationSummary[] }).invitations
  }

  endInvitation(cluster: string, id: string): Promise<{ invitation: InvitationSummary }> {
    return this.call('DELETE', `/clusters/${cluster}/invitations/${encodeURIComponent(id)}`, { cluster }) as Promise<{ invitation: InvitationSummary }>
  }

  spawnNode(cluster: string, name: string | undefined, capabilities: readonly string[] | undefined): Promise<{ node: unknown }> {
    return this.call('POST', `/clusters/${cluster}/nodes`, { cluster }, { ...(name === undefined ? {} : { name }), ...(capabilities === undefined ? {} : { capabilities }) }) as Promise<{ node: unknown }>
  }

  changeNode(cluster: string, node: string, change: Record<string, unknown>): Promise<unknown> {
    return this.call('PATCH', `/clusters/${cluster}/nodes/${encodeURIComponent(node)}`, { cluster }, change)
  }

  removeNode(cluster: string, node: string): Promise<unknown> {
    return this.call('DELETE', `/clusters/${cluster}/nodes/${encodeURIComponent(node)}`, { cluster })
  }

  setSecret(cluster: string, name: string, value: string, description: string | undefined): Promise<unknown> {
    return this.call('PUT', `/clusters/${cluster}/secrets/${encodeURIComponent(name)}`, { cluster }, { value, ...(description === undefined ? {} : { description }) })
  }

  removeSecret(cluster: string, name: string): Promise<unknown> {
    return this.call('DELETE', `/clusters/${cluster}/secrets/${encodeURIComponent(name)}`, { cluster })
  }

  setClusterRules(cluster: string, rules: Record<string, unknown>): Promise<unknown> {
    return this.call('PUT', `/clusters/${cluster}/rules`, { cluster }, rules)
  }

  async revoked(cluster: string): Promise<unknown[]> {
    return ((await this.call('GET', `/clusters/${cluster}/revoked`, { cluster })) as { revoked: unknown[] }).revoked
  }

  setPublisher(cluster: string, node: string): Promise<unknown> {
    return this.call('PUT', `/clusters/${cluster}/publisher`, { cluster }, { node })
  }

  // ---- transport

  /** A call with an auth kind; a session refused with 401 is renewed (or logged in again) and the call tried once more. */
  async call(method: string, path: string, auth: Auth, body?: unknown): Promise<unknown> {
    const token = await this.tokenFor(auth)
    try {
      return await this.raw(method, path, { token, body })
    } catch (error) {
      if (error instanceof ControlError && error.status === 401 && typeof auth === 'object' && 'cluster' in auth) {
        this.sessions.delete(auth.cluster)
        return this.raw(method, path, { token: await this.session(auth.cluster), body })
      }
      throw error
    }
  }

  private async tokenFor(auth: Auth): Promise<string | null> {
    if (auth === 'none') return null
    if (auth === 'operator') {
      if (this.operatorToken === null) throw new ToolError('operator_needed', `This needs the operator token of ${this.url}: set MINDERAL_OPERATOR_TOKEN for the server (it is shown once when the orchestrator first starts).`)
      return this.operatorToken
    }
    if ('token' in auth) return auth.token
    return this.session(auth.cluster)
  }

  private async raw(method: string, path: string, options: { token: string | null; body?: unknown }): Promise<unknown> {
    const headers: Record<string, string> = { accept: 'application/json' }
    if (options.token !== null) headers['authorization'] = `Bearer ${options.token}`
    if (options.body !== undefined) headers['content-type'] = 'application/json'
    let response: Response
    try {
      response = await fetch(`${this.url}${path === '/' ? '' : path}`, { method, headers, ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }), signal: AbortSignal.timeout(60_000) })
    } catch (cause) {
      throw new ToolError('network', `${this.url} did not answer ${method} ${routeOf(path)}: ${(cause as Error).message}`)
    }
    const text = await response.text()
    let value: unknown = undefined
    try {
      value = text === '' ? {} : JSON.parse(text)
    } catch {
      value = { reason: text.slice(0, 200) }
    }
    if (!response.ok) {
      const record = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
      throw new ControlError(response.status, typeof record['error'] === 'string' ? record['error'] : 'http_error', typeof record['reason'] === 'string' ? record['reason'] : `HTTP ${response.status}`, `${method} ${routeOf(path)}`)
    }
    return value
  }
}

/** A route without the tokens or ids an error message should not carry. */
function routeOf(path: string): string {
  return path.replace(/\/invitations\/[^/]+$/, '/invitations/<token>')
}
