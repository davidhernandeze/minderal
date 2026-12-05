import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

/** How the server runs: from its arguments and environment. Passwords and the operator token stay in memory only. */
export interface Config {
  /** Where it keeps its core home, connections and renewal tokens (MINDERAL_MCP_HOME). */
  readonly home: string
  /** The default orchestrator, `<base>/<orchestrator id>` (MINDERAL_ORCHESTRATOR). */
  readonly orchestrator: string | null
  readonly username: string | null
  readonly password: string | null
  readonly operatorToken: string | null
  /** Only the tools that read (--read-only, MINDERAL_MCP_READ_ONLY=1). */
  readonly readOnly: boolean
  /** Serve Streamable HTTP on this port of 127.0.0.1 instead of stdio (--http <port>). */
  readonly http: number | null
  /** How long to wait for the publisher of a dataset to be online after opening it, in ms. */
  readonly readyTimeoutMs: number
}

const truthy = (value: string | undefined) => value !== undefined && ['1', 'true', 'yes', 'on'].includes(value.trim().toLowerCase())
const given = (value: string | undefined) => (value === undefined || value.trim() === '' ? null : value.trim())

export function configFrom(argv: readonly string[], env: NodeJS.ProcessEnv): Config {
  const flag = (name: string) => argv.includes(name)
  const option = (name: string) => {
    const at = argv.indexOf(name)
    if (at !== -1) return argv[at + 1]
    const inline = argv.find((arg) => arg.startsWith(`${name}=`))
    return inline?.slice(name.length + 1)
  }
  const httpText = option('--http')
  const http = httpText === undefined ? null : Number(httpText)
  if (http !== null && (!Number.isInteger(http) || http <= 0 || http > 65535)) throw new TypeError(`--http takes a port, not ${httpText}`)
  const home = given(option('--home')) ?? given(env['MINDERAL_MCP_HOME']) ?? join(homedir(), '.minderal-mcp')
  return {
    home: resolve(home),
    orchestrator: given(option('--orchestrator')) ?? given(env['MINDERAL_ORCHESTRATOR']),
    username: given(env['MINDERAL_USERNAME']),
    // a password is taken as given: spaces at either end may be part of it
    password: env['MINDERAL_PASSWORD'] === undefined || env['MINDERAL_PASSWORD'] === '' ? null : env['MINDERAL_PASSWORD'],
    operatorToken: given(env['MINDERAL_OPERATOR_TOKEN']),
    readOnly: flag('--read-only') || truthy(env['MINDERAL_MCP_READ_ONLY']),
    http,
    readyTimeoutMs: Number(given(env['MINDERAL_MCP_READY_TIMEOUT_MS']) ?? 30_000),
  }
}

/** An orchestrator's URL as the CLI prints it, `<base>/<orchestrator id>`: no query, hash or trailing slash. */
export function orchestratorUrl(text: string): string {
  const url = new URL(text.trim())
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new TypeError(`An orchestrator URL is http or https, got ${text}`)
  return `${url.origin}${url.pathname}`.replace(/\/+$/, '')
}
