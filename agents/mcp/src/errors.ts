import { CapabilityUnavailableError, ClusterError, CoreClosedError, DatasetNotFoundError, DocumentConflictError, NetworkError, NeuronRefusedError, NotPermittedError, StorageError } from '@minderal/core'
import { explainRefusal, FIXES } from '@minderal/kit'

/** A mistake in how a tool was called, or a state the agent can fix: shown as is. */
export class ToolError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message)
    this.name = 'ToolError'
  }
}

/** The control API refused a call (cli.md §3): its status, code and reason. */
export class ControlError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly reason: string,
    readonly route: string,
  ) {
    super(`${route}: ${status} ${code}: ${reason}`)
    this.name = 'ControlError'
  }
}

/** What an agent is told about an error: a code, a message, and what to do. Never a stack, never a token. */
export function describeError(error: unknown, home: string): Record<string, unknown> {
  return JSON.parse(withoutTokens(JSON.stringify(described(error, home)))) as Record<string, unknown>
}

/** Text with the invitation tokens of any URL in it replaced, as the core's errors name the URLs they called. */
export function withoutTokens(text: string): string {
  return text.replace(/\/invitations\/[A-Za-z0-9._~%-]+/g, '/invitations/<token>').replace(/([?&#](?:add|invite|link|trust)=)[A-Za-z0-9._~%-]+/g, '$1<token>')
}

function described(error: unknown, home: string): Record<string, unknown> {
  if (error instanceof ToolError) return { error: error.code, message: error.message, ...error.details }
  if (error instanceof NeuronRefusedError) {
    const refusals = error.refusals.map((refusal) => explainRefusal(refusal))
    const fixes = [...new Set(refusals.map((refusal) => refusal.code))].filter((code) => FIXES[code] !== undefined).map((code) => ({ code, fix: FIXES[code] }))
    return { error: 'refused', message: error.message, refusals, fixes }
  }
  if (error instanceof DocumentConflictError) return { error: 'conflict', message: 'The neuron changed while writing: read it again and retry from its current rev.' }
  if (error instanceof CapabilityUnavailableError) return { error: 'unavailable', message: `${error.message}. The publisher, or every node holding the data, is offline: retry later, or connect with copy: true to keep a copy of your own.` }
  if (error instanceof NotPermittedError) return { error: 'not_permitted', message: error.message }
  if (error instanceof ControlError) {
    const hint =
      error.status === 401 ? 'Log in again (orchestrator_login), or set MINDERAL_USERNAME and MINDERAL_PASSWORD.' : error.status === 403 ? 'The user lacks the role for this, or the token is for another cluster.' : error.status === 404 ? 'No such thing on that orchestrator: check the ids.' : undefined
    return { error: error.code, status: error.status, message: error.reason, route: error.route, ...(hint === undefined ? {} : { hint }) }
  }
  if (error instanceof StorageError && /lock/i.test(error.message)) {
    return { error: 'home_locked', message: `Another process holds ${home} open (LevelDB opens a home once). Close the other minderal-mcp, give this one another MINDERAL_MCP_HOME, or share one server between sessions with --http <port>.` }
  }
  if (error instanceof DatasetNotFoundError) return { error: 'not_found', message: `${error.message}: it is not in this server's home (${home}). Connect to it again with dataset_connect.` }
  if (error instanceof CoreClosedError) return { error: 'closed', message: 'That dataset was closed. Connect again with dataset_connect.' }
  if (error instanceof NetworkError || error instanceof ClusterError) return { error: 'network', message: error.message }
  if (error instanceof Error && /LOCK|lock hold|Resource temporarily unavailable/.test(error.message)) {
    return { error: 'home_locked', message: `Another process holds ${home} open. Close it, use another MINDERAL_MCP_HOME, or run one server with --http.` }
  }
  return { error: 'failed', message: error instanceof Error ? error.message : String(error) }
}
