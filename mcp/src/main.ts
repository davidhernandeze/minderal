#!/usr/bin/env node
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { createMcpHandler } from '@modelcontextprotocol/server'
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio'
import { configFrom } from './config.js'
import { Context } from './context.js'
import { buildServer, VERSION } from './server.js'
import { Store } from './state.js'

const HELP = `minderal-mcp ${VERSION}: an MCP server for Minderal datasets on an orchestrator.

  minderal-mcp [--read-only] [--http <port>] [--home <dir>] [--orchestrator <url>]

Environment:
  MINDERAL_ORCHESTRATOR     the orchestrator URL (<base>/<orchestrator id>)
  MINDERAL_USERNAME         the user to log in as
  MINDERAL_PASSWORD         their password (kept in memory only)
  MINDERAL_OPERATOR_TOKEN   the operator token, for dataset invitations and orchestrator rules
  MINDERAL_MCP_HOME         where connections and renewal tokens are kept (default ~/.minderal-mcp)
  MINDERAL_MCP_READ_ONLY=1  only the tools that write nothing
`

/** Starts the server over stdio, or over Streamable HTTP on 127.0.0.1 so several sessions share one home. */
export async function main(argv: readonly string[], env: NodeJS.ProcessEnv): Promise<void> {
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(HELP)
    return
  }
  if (argv.includes('--version')) {
    process.stdout.write(`${VERSION}\n`)
    return
  }
  const config = configFrom(argv, env)
  const store = await Store.open(config.home)
  const ctx = new Context(config, store)
  const stop = async () => {
    await ctx.connections.closeAll()
    process.exit(0)
  }
  process.once('SIGINT', () => void stop())
  process.once('SIGTERM', () => void stop())

  if (config.http !== null) {
    const served = await serveHttp(ctx, config.http)
    log(`minderal-mcp ${VERSION} on ${served.url}, home ${config.home}${config.readOnly ? ', read-only' : ''}`)
    return
  }
  const server = buildServer(ctx)
  const transport = new StdioServerTransport()
  transport.onclose = () => void stop()
  await server.connect(transport)
  process.stdin.once('end', () => void stop())
  log(`minderal-mcp ${VERSION} on stdio, home ${config.home}${config.readOnly ? ', read-only' : ''}`)
}

/** Serves Streamable HTTP on 127.0.0.1 (port 0: any free one), every session sharing the context. */
export async function serveHttp(ctx: Context, port: number): Promise<{ url: string; close(): Promise<void> }> {
  const handler = createMcpHandler(() => buildServer(ctx))
  const http = createServer((request, response) => void bridge(handler.fetch, request, response))
  await new Promise<void>((resolve) => http.listen(port, '127.0.0.1', resolve))
  const address = http.address()
  const bound = typeof address === 'object' && address !== null ? address.port : port
  return {
    url: `http://127.0.0.1:${bound}/mcp`,
    async close() {
      await handler.close()
      http.closeAllConnections()
      await new Promise<void>((resolve) => http.close(() => resolve()))
    },
  }
}

/** node:http to a fetch handler and back; only /mcp is served, and only to this machine. */
async function bridge(fetchHandler: (request: Request) => Promise<Response>, request: IncomingMessage, response: ServerResponse): Promise<void> {
  try {
    const url = new URL(request.url ?? '/', `http://${request.headers.host ?? '127.0.0.1'}`)
    if (url.pathname !== '/mcp') {
      response.writeHead(404).end()
      return
    }
    const origin = request.headers.origin
    if (origin !== undefined && !/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(origin)) {
      response.writeHead(403).end('Only this machine may use this server')
      return
    }
    const chunks: Uint8Array[] = []
    for await (const chunk of request) chunks.push(new Uint8Array(chunk as Buffer))
    const headers = new Headers()
    for (const [key, value] of Object.entries(request.headers)) if (typeof value === 'string') headers.set(key, value)
    const body = chunks.length === 0 || request.method === 'GET' || request.method === 'HEAD' ? null : new Blob(chunks as BlobPart[])
    const answer = await fetchHandler(new Request(url, { method: request.method ?? 'GET', headers, body }))
    response.writeHead(answer.status, Object.fromEntries(answer.headers.entries()))
    if (answer.body === null) {
      response.end()
      return
    }
    const reader = answer.body.getReader()
    request.on('close', () => void reader.cancel().catch(() => undefined))
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      response.write(value)
    }
    response.end()
  } catch (error) {
    if (!response.headersSent) response.writeHead(500)
    response.end(String((error as Error).message))
  }
}

/** stdout carries the protocol: everything else goes to stderr. */
function log(message: string): void {
  process.stderr.write(`${message}\n`)
}

const invoked = process.argv[1] !== undefined && /(?:^|[\\/])(?:main\.(?:ts|js|mjs)|minderal-mcp(?:\.mjs)?)$/.test(process.argv[1])
if (invoked) {
  main(process.argv.slice(2), process.env).catch((error: unknown) => {
    log(`minderal-mcp: ${(error as Error).message}`)
    process.exit(1)
  })
}
