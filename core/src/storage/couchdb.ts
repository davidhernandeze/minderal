import type { Credentials } from './DatabaseLocation.js'

export function openCouchDb(pouchdb: PouchDB.Static, url: string, credentials: Credentials | undefined): PouchDB.Database {
  const options: PouchDB.HttpAdapter.HttpAdapterConfiguration = { adapter: 'http' }
  if (credentials !== undefined) options.auth = { username: credentials.username, password: credentials.password }
  return new pouchdb(url, options)
}

/** Another node's dataset endpoint, opened for replication: it exists already, so no setup request. */
export function openEndpoint(pouchdb: PouchDB.Static, url: string, nodeId?: string, token?: string): PouchDB.Database {
  const options: PouchDB.HttpAdapter.HttpAdapterConfiguration & { headers?: Record<string, string> } = { adapter: 'http', skip_setup: true }
  // an orchestrator without data relays this node's requests to another holder, never back to itself; a node's token
  // says it is one of the cluster (cli.md CLI-4.2)
  const headers: Record<string, string> = {}
  if (nodeId !== undefined) headers['x-minderal-node'] = nodeId
  if (token !== undefined) headers['authorization'] = `Bearer ${token}`
  if (Object.keys(headers).length > 0) options.headers = headers
  return new pouchdb(url, options)
}
