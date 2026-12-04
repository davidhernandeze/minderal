import { CapabilityUnavailableError } from '@minderal/core'
import { publishedRevision } from '@minderal/core/testing'
import { aclCapability, asServerCore } from '@minderal/core/server'
import { describe, expect, it } from 'vitest'
import { createTracked, joinTracked } from '../support/datasets.js'

/** The publisher, and what a cluster does with which nodes online (cluster.md CL-6.1, CL-11.4, CL-12.5), on Node.js. */

const quickly = { timeout: 8000 }
const trust = (node: { runtime: string }): boolean => node.runtime === 'nodejs'

describe('cluster.md CL-12.5, CL-6.1, CL-11.4: the publisher, and what needs whom online', () => {
  it('another trusted holder is named publisher only once the one before is gone; meanwhile writes wait, and copies read and write all the same', async () => {
    const orchestrator = await createTracked({ storage: { engine: 'none' }, presence: { heartbeatMs: 200, leaseMs: 1000 }, trust })
    const endpoint = await orchestrator.serve()
    const first = await joinTracked(endpoint)
    const second = await joinTracked(endpoint)
    await expect.poll(() => orchestrator.cluster.publisher?.id, quickly).toBe(first.nodeId)
    await expect.poll(() => orchestrator.cluster.isOnline(second.nodeId), quickly).toBe(true)
    const server = asServerCore(orchestrator)
    await expect(server.namePublisher(second.nodeId)).rejects.toMatchObject({ status: 409 })
    await first.close()
    await expect.poll(() => orchestrator.cluster.isOnline(first.nodeId), quickly).toBe(false)
    // CL-11.4: with the publisher away, a copy writes all the same; the write is not published
    const lamp = await second.dataset.create('core:neuron', { '@fields': { price: 'core:integer' }, price: 12 })
    expect((await second.dataset.read(lamp.id))?.stored['price']).toBe(12)
    expect(await publishedRevision(second, lamp.id)).toBeUndefined()
    // CL-12.5: an admin names the other trusted holder, which publishes from then on
    await server.namePublisher(second.nodeId)
    await expect.poll(() => second.isPublisher(), quickly).toBe(true)
    await second.sync().catch(() => undefined)
    await expect.poll(async () => publishedRevision(second, lamp.id), quickly).toBe(lamp.rev)
    // a node that is not trusted is never named
    const plain = await createTracked({ storage: { engine: 'none' } })
    const untrusted = await joinTracked(await plain.serve())
    await expect(asServerCore(plain).namePublisher(untrusted.nodeId)).rejects.toMatchObject({ status: 400 })
  }, 30_000)

  it('CL-11.4: logins and users need an online acl@1 node: with none, asking one is unavailable', async () => {
    const orchestrator = await createTracked()
    await expect(asServerCore(orchestrator).ask(aclCapability, [{ op: 'check', token: 'x' }])).rejects.toThrow(CapabilityUnavailableError)
  })
})
