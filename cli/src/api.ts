import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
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

class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message)
  }
}

/**
 * The control API (CLI-3.2, CLI-3.3): JSON over HTTP under `<base>/<orchestrator id>/`, for every origin, with tokens
 * in the `Authorization` header. The routes of later phases join these.
 */
export class ControlApi {
  private server: Server | undefined
  base = ''

  constructor(private readonly state: OrchestratorState) {}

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
    // CLI-3.2: every origin; tokens travel in a header, never in cookies
    response.setHeader('access-control-allow-origin', '*')
    response.setHeader('access-control-allow-headers', 'authorization, content-type')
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
      await this.route(request.method ?? 'GET', path, token, request, response)
    } catch (error) {
      const known = error instanceof ApiError ? error : new ApiError(500, 'error', 'Something went wrong')
      send(response, known.status, { error: known.code, reason: known.message })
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
    if (first === 'clusters' && second === undefined && method === 'GET') {
      this.operator(token)
      return send(response, 200, { clusters: [] })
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

  /** Only the operator calls this route (CLI-2.5). */
  private operator(token: string | undefined): void {
    if (token === undefined) throw new ApiError(401, 'unauthorized', 'A token is needed')
    if (!this.state.isOperator(token)) throw new ApiError(403, 'not_permitted', 'Only the operator may do this')
  }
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
