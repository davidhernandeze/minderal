import { ControlError, ToolError } from './errors.js'

/** A session of one cluster (CP-4.2): an hour long, kept in memory only. */
interface Session {
  readonly token: string
  readonly expiresAt: number
}

/** What logging in says about the user in one cluster (`POST /login`). */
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

/** Every route it calls takes a session of the cluster. */
type Auth = { readonly cluster: string }

const REPLACE_BEFORE_MS = 60_000

/**
 * The control API of one orchestrator (cli.md §3), only the routes the orchestrator has: `POST /login`,
 * `GET /clusters` and `POST /clusters/<id>/link`. Sessions are kept in memory per cluster; one about to end is replaced
 * by logging in again with the password the server holds in memory, or the caller is asked to log in. Nothing here is
 * written to disk.
 */
export class Control {
  private readonly sessions = new Map<string, Session>()
  private readonly members = new Map<string, LoginAnswer>()
  private username: string | null
  private password: string | null

  constructor(
    readonly url: string,
    credentials: { readonly username: string | null; readonly password: string | null },
  ) {
    this.username = credentials.username
    this.password = credentials.password
  }

  get user(): string | null {
    return this.username
  }

  /** Clusters it holds a session for. */
  knownClusters(): string[] {
    return [...this.sessions.keys()]
  }

  /** The user and roles the last login gave in a cluster, if it gave one. */
  membership(cluster: string): LoginAnswer | undefined {
    return this.members.get(cluster)
  }

  /** The cluster's endpoint, as joinDataset takes it (`<base>/<orchestrator id>/clusters/<id>`). */
  endpoint(cluster: string): string {
    return `${this.url}/clusters/${cluster}`
  }

  // ---- sessions

  /** POST /login: a session for each cluster where the username and password are valid. Keeps the password in memory. */
  async login(username: string, password: string): Promise<LoginAnswer[]> {
    const answer = (await this.raw('POST', '/login', { token: null, body: { username, password } })) as { sessions: (LoginAnswer & { token: string; renewal?: string })[] }
    this.username = username
    this.password = password
    const members = answer.sessions.map(({ token: _t, renewal: _r, ...rest }) => rest)
    for (const session of answer.sessions) this.sessions.set(session.cluster, { token: session.token, expiresAt: Date.parse(session.expires_at) || Date.now() + 3_600_000 })
    for (const member of members) this.members.set(member.cluster, member)
    return members
  }

  /** A session token of a cluster: the one held, or one from logging in again with the password held in memory. */
  async session(cluster: string): Promise<string> {
    const held = this.sessions.get(cluster)
    if (held !== undefined && held.expiresAt - REPLACE_BEFORE_MS > Date.now()) return held.token
    this.sessions.delete(cluster)
    if (this.username !== null && this.password !== null) {
      const sessions = await this.login(this.username, this.password)
      const made = this.sessions.get(cluster)
      if (made !== undefined) return made.token
      if (!sessions.some((one) => one.cluster === cluster)) throw new ToolError('no_session', `${this.username} has no account in cluster ${cluster} at ${this.url}.`)
    }
    throw new ToolError('login_needed', `No session for cluster ${cluster} at ${this.url}: call orchestrator_login, or set MINDERAL_USERNAME and MINDERAL_PASSWORD for the server.`)
  }

  // ---- routes (CLI-3.3)

  /** GET /clusters: the clusters open to the user, through each of its sessions; it logs in first when it holds none. */
  async clusters(): Promise<string[]> {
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

  /** POST /clusters/<id>/link: a device link, for a node of the logged-in user. */
  deviceLink(cluster: string): Promise<InvitationMade> {
    return this.call('POST', `/clusters/${cluster}/link`, { cluster }) as Promise<InvitationMade>
  }

  // ---- transport

  /** A call with an auth kind; a session refused with 401 is replaced (by logging in again) and the call tried once more. */
  async call(method: string, path: string, auth: Auth, body?: unknown): Promise<unknown> {
    const token = await this.tokenFor(auth)
    try {
      return await this.raw(method, path, { token, body })
    } catch (error) {
      if (error instanceof ControlError && error.status === 401) {
        this.sessions.delete(auth.cluster)
        return this.raw(method, path, { token: await this.session(auth.cluster), body })
      }
      throw error
    }
  }

  private tokenFor(auth: Auth): Promise<string> {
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
