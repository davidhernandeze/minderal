import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { ApiError, type ClusterHost } from './host.js'
import { changedRules } from './rules.js'
import type { OrchestratorState } from './state.js'
import { bearer } from './tokens.js'

/** Where an orchestrator listens, and where it says it is reached (CLI-3.1). */
export interface Listen {
  readonly host?: string
  readonly port?: number
  readonly publicUrl?: string
}

const LOOPBACK = new Set(['localhost', '127.0.0.1', '::1', '[::1]'])

/**
 * CLI-3.1: the base an orchestrator is reached at: its `--public-url`, or the address it binds. Beyond `localhost` it
 * MUST be `https`; an orchestrator that would be reached otherwise does not start.
 */
export function baseOf(listen: Listen, port: number): string {
  const host = listen.host ?? '127.0.0.1'
  if (listen.publicUrl !== undefined) {
    const url = new URL(listen.publicUrl)
    if (url.protocol !== 'https:' && !LOOPBACK.has(url.hostname)) throw new Error(`${listen.publicUrl} is not https: beyond localhost an orchestrator is reached over https`)
    return url.href.replace(/\/+$/, '')
  }
  if (!LOOPBACK.has(host)) throw new Error(`Binding ${host} needs an https --public-url to be reached at`)
  return `http://${host.includes(':') ? `[${host}]` : host}:${port}`
}

/**
 * The control API (CLI-3.2, CLI-3.3): JSON over HTTP under `<base>/<orchestrator id>/`, for every origin, with tokens
 * in the `Authorization` header. The routes of later phases join these.
 */
export class ControlApi {
  private server: Server | undefined
  base = ''
  /** Errors no route expected, for the log. */
  onError: ((error: unknown) => void) | undefined

  constructor(
    private readonly state: OrchestratorState,
    private readonly host?: ClusterHost,
  ) {}

  async start(listen: Listen): Promise<string> {
    const server = createServer((request, response) => void this.handle(request, response))
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(listen.port ?? 0, listen.host ?? '127.0.0.1', () => {
        server.off('error', reject)
        resolve()
      })
    })
    const address = server.address()
    if (address === null || typeof address === 'string') throw new Error('The orchestrator has no port')
    try {
      this.base = baseOf(listen, address.port)
    } catch (error) {
      server.close()
      throw error
    }
    this.server = server
    if (this.host !== undefined) this.host.base = this.base
    await this.state.setBase(this.base)
    return `${this.base}/${this.state.id}`
  }

  async stop(): Promise<void> {
    const server = this.server
    if (server === undefined) return
    this.server = undefined
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }

  private async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    // CLI-3.2: every origin, its own echoed back with credentials allowed, as a browser's database requests come with
    // them; tokens travel in a header, never in cookies, so allowing them gives nothing away
    const origin = request.headers.origin
    response.setHeader('access-control-allow-origin', typeof origin === 'string' ? origin : '*')
    if (typeof origin === 'string') response.setHeader('access-control-allow-credentials', 'true')
    response.setHeader('vary', 'origin')
    response.setHeader('access-control-allow-headers', 'authorization, content-type, x-minderal-node')
    response.setHeader('access-control-allow-methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS')
    if (request.method === 'OPTIONS') {
      response.writeHead(204, { 'access-control-max-age': '600' }).end()
      return
    }
    try {
      const url = new URL(request.url ?? '/', 'http://localhost')
      const [id, ...path] = url.pathname.split('/').filter((segment) => segment !== '').map(decodeURIComponent)
      // a wrong id is as unknown as no orchestrator at all
      if (id !== this.state.id) throw new ApiError(404, 'not_found', 'No orchestrator here')
      const token = bearer(request.headers.authorization)
      const [first, cluster, ...rest] = path
      if (first === 'clusters' && cluster !== undefined && this.host !== undefined && isProtocol(rest) && !(await this.isClusterInfo(cluster, rest, token, request))) {
        await this.protocol(cluster, rest, token, url.searchParams, request, response)
        return
      }
      await this.route(request.method ?? 'GET', path, token, request, response)
    } catch (error) {
      // the cluster's own refusals keep their status (cluster.md); anything else is unexpected, and logged
      const status = (error as { status?: unknown }).status
      const known = error instanceof ApiError ? error : typeof status === 'number' && status < 500 ? new ApiError(status, String((error as { code?: unknown }).code ?? 'error'), (error as Error).message) : new ApiError(500, 'error', 'Something went wrong')
      if (known.status >= 500) this.onError?.(new Error(`${request.method ?? 'GET'} ${request.url ?? ''}: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`))
      if (response.headersSent) response.end()
      else send(response, known.status, { error: known.code, reason: known.message })
    }
  }

  private async route(method: string, path: readonly string[], token: string | undefined, request: IncomingMessage, response: ServerResponse): Promise<void> {
    const [first, second, ...rest] = path
    // GET /: that the orchestrator exists, and nothing about its clusters
    if (first === undefined && method === 'GET') return send(response, 200, { orchestrator: this.state.id })
    // POST /invitations/<token>: what an invitation is for, without using it
    if (first === 'invitations' && second !== undefined && rest.length === 0 && method === 'POST') {
      const invitation = await this.state.invitation(second)
      if (invitation === undefined) throw new ApiError(404, 'not_found', 'No such invitation, or it was used or expired')
      return send(response, 200, invitation)
    }
    // POST /invitations: a dataset invitation, made by the operator (CLI-2.2, CLI-3.3)
    if (first === 'invitations' && second === undefined && method === 'POST') {
      this.operator(token)
      const invitation = await this.state.invite('add', null, { maker: 'operator' })
      return send(response, 201, { url: `${this.base}/${this.state.id}?add=${invitation}`, token: invitation })
    }
    const host = this.host
    if (first === 'clusters' && second === undefined && method === 'GET') {
      // the operator sees every cluster; a session, the clusters where it is valid (CLI-3.3)
      if (this.state.isOperator(token)) return send(response, 200, { clusters: host?.ids() ?? [] })
      if (token === undefined || host === undefined) this.operator(token)
      const seen: string[] = []
      for (const id of host!.ids()) if (await host!.session(id, token).then(() => true, () => false)) seen.push(id)
      if (seen.length === 0) throw new ApiError(403, 'not_permitted', 'That token is valid for no cluster here')
      return send(response, 200, { clusters: seen })
    }
    if (host !== undefined) {
      // POST /datasets: attaches a dataset with a dataset invitation (CLI-6.1)
      if (first === 'datasets' && second === undefined && method === 'POST') {
        if (token === undefined) throw new ApiError(401, 'unauthorized', 'A dataset invitation is needed')
        return send(response, 201, await host.attach(token, record(await readJson(request))))
      }
      // POST /login: sessions for the clusters where the username and password are valid (CLI-4.3, CP-4.2)
      if (first === 'login' && second === undefined && method === 'POST') {
        const body = record(await readJson(request))
        if (typeof body['username'] !== 'string' || typeof body['password'] !== 'string') throw new ApiError(400, 'bad_request', 'Logging in needs a username and a password')
        const request_ = { op: 'login' as const, username: body['username'], password: body['password'] }
        const sessions = (await Promise.all(host.ids().map(async (cluster) => host.acl(cluster, request_).then((answer) => ({ cluster, ...answer }), () => undefined)))).filter((one) => one !== undefined)
        if (sessions.length === 0) throw new ApiError(403, 'not_permitted', 'Wrong username or password')
        return send(response, 200, { sessions })
      }
      // POST /sessions/renew: a renewal token gives a new session and renewal token for its cluster (CP-4.2)
      if (first === 'sessions' && second === 'renew' && rest.length === 0 && method === 'POST') {
        if (token === undefined) throw new ApiError(401, 'unauthorized', 'A renewal token is needed')
        const request_ = { op: 'renew' as const, renewal: token }
        for (const cluster of host.ids()) {
          const answer = await host.acl(cluster, request_).catch(() => undefined)
          if (answer !== undefined) return send(response, 200, { cluster, ...answer })
        }
        throw new ApiError(403, 'not_permitted', 'That renewal token is not valid')
      }
      if (first === 'clusters' && second !== undefined && host.has(second)) return this.clusterRoute(host, second, method, rest, token, request, response)
    }
    if (first === 'rules' && second === undefined) {
      this.operator(token)
      if (method === 'GET') return send(response, 200, this.state.rules)
      if (method === 'PUT') {
        const rules = changedRules(this.state.rules, await readJson(request))
        if (typeof rules === 'string') throw new ApiError(400, 'not_valid', rules)
        await this.state.setRules(rules)
        return send(response, 200, rules)
      }
    }
    throw new ApiError(404, 'not_found', 'No such route')
  }

  /** The routes of one cluster (CLI-3.3). */
  private async clusterRoute(host: ClusterHost, cluster: string, method: string, path: readonly string[], token: string | undefined, request: IncomingMessage, response: ServerResponse): Promise<void> {
    const [what, which, more] = path
    const invitationUrl = (kind: string, invitation: string) => `${this.base}/${this.state.id}?${kind}=${invitation}`
    // GET /clusters/<id>: the cluster, for the operator or a session of it (CLI-3.3)
    if (what === undefined && method === 'GET') {
      const caller = this.state.isOperator(token) ? { operator: true } : await host.session(cluster, token)
      const record = host.record(cluster)
      return send(response, 200, {
        cluster,
        endpoint: host.endpointUrl(cluster),
        created_at: record.created_at,
        main_node_copy: record.main_node_copy,
        rules: { max_nodes_per_user: record.max_nodes_per_user },
        caller,
      })
    }
    // GET /clusters/<id>/invitations: what an admin sees of the live invitations, or the caller's own device links
    if (what === 'invitations' && which === undefined && method === 'GET') {
      const caller = await host.session(cluster, token)
      const live = await this.state.invitations(cluster)
      const seen = caller.roles.includes('admin') ? live : live.filter((one) => one.kind === 'link' && (one.maker ?? one.owner) === caller.user)
      return send(response, 200, { invitations: seen })
    }
    // DELETE /clusters/<id>/invitations/<invitation>: an admin, or the user who made it, ends it before it is used
    if (what === 'invitations' && which !== undefined && more === undefined && method === 'DELETE') {
      const caller = await host.session(cluster, token)
      const live = (await this.state.invitations(cluster)).find((one) => one.id === which)
      if (live === undefined) throw new ApiError(404, 'not_found', 'No live invitation with that id')
      if (!caller.roles.includes('admin') && (live.maker ?? live.owner) !== caller.user) throw new ApiError(403, 'not_permitted', 'Only an admin or its maker ends an invitation')
      const ended = await this.state.endInvitation(cluster, which)
      if (ended === undefined) throw new ApiError(404, 'not_found', 'No live invitation with that id')
      return send(response, 200, { invitation: ended })
    }
    // a user invitation, made by an admin, who chooses the roles it gives (CLI-5.2)
    if (what === 'users' && which === 'invite' && more === undefined && method === 'POST') {
      const admin = await host.admin(cluster, token)
      const body = record(await readJson(request).catch(() => ({})))
      const roles = Array.isArray(body['roles']) ? body['roles'].filter((role): role is string => typeof role === 'string') : []
      const invitation = await this.state.invite('invite', cluster, { maker: admin.user })
      await host.acl(cluster, { op: 'invite', as: token!, invitation, roles })
      return send(response, 201, { url: invitationUrl('invite', invitation), token: invitation })
    }
    // creating the user of a user invitation, with the username and password the invited person chose
    if (what === 'users' && which === undefined && method === 'POST') {
      const found = await host.invitationFor(cluster, token)
      if (found?.kind !== 'invite') throw new ApiError(403, 'not_permitted', 'That is no user invitation of this cluster')
      const body = record(await readJson(request))
      if (typeof body['username'] !== 'string' || typeof body['password'] !== 'string') throw new ApiError(400, 'bad_request', 'A user needs a username and a password')
      const answer = await host.acl(cluster, { op: 'create_user', invitation: token!, username: body['username'], password: body['password'] })
      await this.state.useInvitation(token!, 'invite')
      return send(response, 201, answer)
    }
    // changing or removing a user: an admin, or the user for their own password (CP-4.3)
    if (what === 'users' && which !== undefined && more === undefined && (method === 'PATCH' || method === 'DELETE')) {
      if (token === undefined) throw new ApiError(401, 'unauthorized', 'A session is needed')
      if (method === 'DELETE') return send(response, 200, await host.removeUser(cluster, token, which))
      const body = record(await readJson(request))
      if (typeof body['password'] === 'string') await host.acl(cluster, { op: 'set_password', as: token, username: which, password: body['password'] })
      if (Array.isArray(body['roles'])) await host.acl(cluster, { op: 'set_roles', as: token, username: which, roles: body['roles'].filter((role): role is string => typeof role === 'string') })
      return send(response, 200, {})
    }
    // a device link, for a node of the user whose session asks (CLI-5.2, CLI-5.3)
    if (what === 'link' && which === undefined && method === 'POST') {
      const caller = await host.session(cluster, token)
      if (host.ownedBy(cluster, caller.user) >= host.record(cluster).max_nodes_per_user) throw new ApiError(403, 'not_permitted', 'You own as many nodes as you may')
      const invitation = await this.state.invite('link', cluster, { owner: caller.user, maker: caller.user })
      return send(response, 201, { url: invitationUrl('link', invitation), token: invitation })
    }
    // a dataset invitation, made by an admin of a cluster where the operator lets admins make them (CLI-2.5, CLI-5.2)
    if (what === 'datasets' && which === 'invite' && more === undefined && method === 'POST') {
      await host.admin(cluster, token)
      if (this.state.rules.admins_invite_datasets !== true) throw new ApiError(403, 'not_permitted', 'Only the operator makes dataset invitations here')
      const invitation = await this.state.invite('add', null)
      return send(response, 201, { url: invitationUrl('add', invitation), token: invitation })
    }
    // a trusted-node invitation, made by an admin (CLI-5.2, CLI-5.4)
    if (what === 'trusted-nodes' && which === 'invite' && more === undefined && method === 'POST') {
      const admin = await host.admin(cluster, token)
      const invitation = await this.state.invite('trust', cluster, { maker: admin.user })
      return send(response, 201, { url: invitationUrl('trust', invitation), token: invitation })
    }
    // spawning a local node, by an admin (`spawn@1`)
    if (what === 'nodes' && which === undefined && method === 'POST') {
      await host.admin(cluster, token)
      const body = record(await readJson(request))
      const capabilities = Array.isArray(body['capabilities']) ? body['capabilities'].filter((id): id is string => typeof id === 'string') : ['database@1', 'fetch@1']
      const name = typeof body['name'] === 'string' ? body['name'] : 'node'
      return send(response, 201, { node: await host.spawnFor(cluster, name, capabilities) })
    }
    // an admin's choices for a node's capabilities, and approving a secrets@1 node (CL-1.9, CP-2.3, CP-5.4)
    if (what === 'nodes' && which !== undefined && more === undefined && method === 'PATCH') {
      if (token === undefined) throw new ApiError(401, 'unauthorized', 'A session is needed')
      return send(response, 200, await host.changeNode(cluster, token, which, record(await readJson(request))))
    }
    // setting or removing a secret, by an admin (CP-5.3): the value is never given back
    if (what === 'secrets' && which !== undefined && more === undefined && (method === 'PUT' || method === 'DELETE')) {
      if (token === undefined) throw new ApiError(401, 'unauthorized', 'A session is needed')
      if (method === 'DELETE') return send(response, 200, await host.setSecret(cluster, token, which, null, undefined))
      const body = record(await readJson(request))
      if (typeof body['value'] !== 'string') throw new ApiError(400, 'bad_request', 'A secret needs a value')
      return send(response, 200, await host.setSecret(cluster, token, which, body['value'], typeof body['description'] === 'string' ? body['description'] : undefined))
    }
    // removing a node: an admin, or its owner (CL-12.1)
    if (what === 'nodes' && which !== undefined && more === undefined && method === 'DELETE') {
      await host.removeNodeFor(cluster, token, which)
      return send(response, 200, {})
    }
    // why each node was revoked, for admins (CL-12.3)
    if (what === 'revoked' && which === undefined && method === 'GET') return send(response, 200, { revoked: await host.revoked(cluster, token) })
    // another publisher, once the one before is gone (CL-12.5)
    if (what === 'publisher' && which === undefined && method === 'PUT') {
      const body = record(await readJson(request))
      if (typeof body['node'] !== 'string') throw new ApiError(400, 'bad_request', 'Naming a publisher needs the node')
      await host.namePublisher(cluster, token, body['node'])
      return send(response, 200, { publisher: body['node'] })
    }
    // the cluster's rules (CL-1.8), by an admin
    if (what === 'rules' && which === undefined && method === 'PUT') {
      await host.admin(cluster, token)
      const body = record(await readJson(request))
      const max = body['max_nodes_per_user']
      if (typeof max !== 'number' || !Number.isInteger(max) || max < 0) throw new ApiError(400, 'not_valid', 'max_nodes_per_user is a count')
      await host.saveRecord({ ...host.record(cluster), max_nodes_per_user: max })
      return send(response, 200, { max_nodes_per_user: max })
    }
    throw new ApiError(404, 'not_found', 'No such route')
  }

  /**
   * The cluster protocol under `/clusters/<id>/` (cluster.md), with a node's token (CLI-4.2): joining takes an
   * invitation instead, and the status of the cluster either. A request that names a node names the token's own.
   */
  private async protocol(cluster: string, path: readonly string[], token: string | undefined, query: URLSearchParams, request: IncomingMessage, response: ServerResponse): Promise<void> {
    const host = this.host!
    if (!host.has(cluster)) throw new ApiError(404, 'not_found', 'No such cluster here')
    if (path[0] === '_minderal' && path[1] === 'join' && path.length === 2 && request.method === 'POST') {
      return send(response, 200, await host.join(cluster, token, record(await readJson(request))))
    }
    const node = await host.nodeOf(cluster, token)
    // CL-12.1: a node leaves by telling the orchestrator, which ends its token
    if (path[0] === '_minderal' && path[1] === 'leave' && path.length === 2 && request.method === 'POST') {
      if (node === undefined) throw new ApiError(token === undefined ? 401 : 403, 'not_permitted', 'A node token of this cluster is needed')
      await host.removeNode(cluster, node)
      return send(response, 200, { ok: true })
    }
    if (node === undefined) {
      const statusWithInvitation = path[0] === '_minderal' && path[1] === 'status' && path.length === 2 && (await host.invitationFor(cluster, token)) !== undefined
      if (!statusWithInvitation) throw new ApiError(token === undefined ? 401 : 403, token === undefined ? 'unauthorized' : 'not_permitted', 'A node token of this cluster is needed')
    } else {
      const named = request.headers['x-minderal-node'] ?? query.get('node') ?? undefined
      if (named !== undefined && named !== node) throw new ApiError(403, 'not_permitted', 'A node speaks for itself alone')
    }
    await host.forward(cluster, request, response, path, query)
  }

  /**
   * `GET /clusters/<id>` is both the CouchDB root of the cluster protocol and the control route of the cluster
   * (CLI-3.3). A node's token asks the first; any other token the second.
   */
  private async isClusterInfo(cluster: string, rest: readonly string[], token: string | undefined, request: IncomingMessage): Promise<boolean> {
    if (rest.length !== 0 || request.method !== 'GET' || token === undefined || !this.host!.has(cluster)) return false
    return (await this.host!.nodeOf(cluster, token)) === undefined
  }

  /** Only the operator calls this route (CLI-2.5). */
  private operator(token: string | undefined): void {
    if (token === undefined) throw new ApiError(401, 'unauthorized', 'A token is needed')
    if (!this.state.isOperator(token)) throw new ApiError(403, 'not_permitted', 'Only the operator may do this')
  }
}

/** Paths of the cluster protocol (cluster.md): the CouchDB API and `_minderal/…`, never a route of the control API. */
function isProtocol(path: readonly string[]): boolean {
  const [first] = path
  return first === undefined || first.startsWith('_') || first.includes(':')
}

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new ApiError(400, 'bad_request', 'The body is a JSON object')
  return value as Record<string, unknown>
}

function send(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of request as AsyncIterable<Uint8Array>) {
    size += chunk.length
    if (size > 1_000_000) throw new ApiError(413, 'too_large', 'A request is 1 MB at most')
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new ApiError(400, 'bad_request', 'The body is no JSON')
  }
}
