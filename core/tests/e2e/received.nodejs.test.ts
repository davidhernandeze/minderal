import { createServer, request as httpRequest, type Server } from 'node:http'
import { rawDocuments } from '@minderal/core/testing'
import { afterEach, describe, expect, it } from 'vitest'
import { joinTracked } from '../support/datasets.js'
import { HarnessCluster } from '../support/harness.js'

/**
 * DS-13.6, T3 on a write received from another copy (gap 20 of docs/implementation.md): a neuron that holds a key
 * DS-5.5 forbids is refused where it enters, before storage copies it, and recorded. The harness stores in PouchDB,
 * which cannot hold such a key, so a proxy rewrites its JSON as a peer that can (CouchDB) would send it. Node.js only:
 * it runs an HTTP server.
 */

const POISONED = 'data:0a0a0a0a-0a0a-4a0a-8a0a-0a0a0a0a0a01'
const CLEAN = 'data:0a0a0a0a-0a0a-4a0a-8a0a-0a0a0a0a0a02'
const servers: Server[] = []

afterEach(async () => {
  await Promise.all(servers.splice(0).map(async (server) => new Promise((resolve) => server.close(resolve))))
})

/** A proxy to an endpoint that turns every `"mark":1` it answers into `"__proto__":{"polluted":true}`. */
async function poisoningProxy(endpoint: string): Promise<string> {
  const target = new URL(endpoint)
  const server = createServer((incoming, outgoing) => {
    const body: Uint8Array[] = []
    incoming.on('data', (chunk: Uint8Array) => body.push(chunk))
    incoming.on('end', () => {
      const forwarded = httpRequest(
        { host: target.hostname, port: target.port, path: incoming.url, method: incoming.method, headers: { ...incoming.headers, host: target.host } },
        (answer) => {
          const parts: Uint8Array[] = []
          answer.on('data', (chunk: Uint8Array) => parts.push(chunk))
          answer.on('end', () => {
            const text = Buffer.concat(parts).toString('utf8').replaceAll('"mark":1', '"__proto__":{"polluted":true}')
            const headers = { ...answer.headers }
            delete headers['content-length']
            delete headers['transfer-encoding']
            outgoing.writeHead(answer.statusCode ?? 502, { ...headers, 'content-length': Buffer.byteLength(text) })
            outgoing.end(text)
          })
        },
      )
      forwarded.on('error', () => outgoing.destroy())
      forwarded.end(Buffer.concat(body))
    })
  })
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address() as { port: number }
  return `http://127.0.0.1:${address.port}${target.pathname === '/' ? '' : target.pathname}`
}

describe('DS-13.6, T3, cluster.md CL-10.1: a received neuron with a forbidden key', () => {
  it('is refused when pulled, recorded, and pollutes nothing; the rest of the copy arrives', async () => {
    const cluster = await HarnessCluster.start()
    await cluster.put(POISONED, { '@created_at': '2026-11-28T10:00:00.000Z', '@fields': { tags: { '@extends': 'core:inline-dictionary', '@max_items': 5 } }, tags: { mark: 1 } })
    await cluster.put(CLEAN, { '@created_at': '2026-11-28T10:00:00.000Z', '@fields': { a: 'core:string' }, a: 'fine' })
    const core = await joinTracked(await poisoningProxy(cluster.endpoint))
    expect(await rawDocuments(core).get(CLEAN)).toMatchObject({ a: 'fine' })
    expect(await rawDocuments(core).get(POISONED)).toBeUndefined()
    expect(await core.refusedReceived()).toEqual([{ id: POISONED, rev: expect.any(String), refusals: [expect.objectContaining({ code: 'not_allowed', rule: 'DS-5.5', at: ['tags', '__proto__'] })], at: expect.any(String) }])
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined()
  })

  it('is refused when a peer pushes it, and the rest of the request is written', async () => {
    const cluster = await HarnessCluster.start()
    const core = await joinTracked(cluster.endpoint)
    const body = `{ "docs": [ { "_id": "${POISONED}", "@created_at": "2026-11-28T10:00:00.000Z", "tags": { "__proto__": { "polluted": true } } }, { "_id": "${CLEAN}", "@created_at": "2026-11-28T10:00:00.000Z", "a": "fine" } ] }`
    const answer = await fetch(`${cluster.endpoint}/_bulk_docs`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-minderal-node': core.nodeId }, body })
    const results = (await answer.json()) as { id: string; error?: string }[]
    expect(results.find((one) => one.id === POISONED)).toMatchObject({ error: 'forbidden' })
    expect(await cluster.get(CLEAN)).toMatchObject({ a: 'fine' })
    expect(await cluster.get(POISONED)).toBeUndefined()
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined()
  })
})
