import { generateId, openDataset, type Core, type JsonObject } from '@minderal/core'
import { describe, expect, inject, it } from 'vitest'
import { createTracked, freshHome, joinTracked, track } from '../support/datasets.js'
import { HarnessCluster } from '../support/harness.js'

/**
 * Asynchronous steps (dataset.md DS-24.24 to DS-24.28) and asking a capability (capabilities.md §1, §2, CP-5.2): a
 * function that asks a node to fetch, its parts, its time, and the runs a stop interrupts.
 */

const runtime = inject('runtime')
const server = inject('httpServerUrl')
const closed = inject('closedServerUrl')

const ask = (args: JsonObject, extra: JsonObject = {}): JsonObject => ({ '@extends': 'core:function-ask()', '@capability': 'fetch@1', '@args': args, '@result': 'answer', ...extra })

/** A desk that counts its runs, asks for a page, and keeps what it got: three parts around one asynchronous step. */
async function desk(core: Core, url: string, step: JsonObject = ask({ url: '${url}' })) {
  return core.dataset.create('core:neuron', {
    '@fields': { url: 'core:string', n: 'core:integer', text: 'core:string' },
    '@functions': {
      hello: {
        '@extends': 'core:async-function',
        '@steps': ['n.@increment()', step, { '@extends': '@set()', '@values': { text: 'got ${answer["body"]}' } }, { '@extends': '@return()', '@value': '${answer["status"]}' }],
      },
    },
    url,
    n: 0,
    text: 'nothing yet',
  })
}

/** A core that asks: on Node.js it fetches itself; in a browser it joins a cluster whose orchestrator does. */
async function asker(): Promise<Core> {
  if (runtime === 'nodejs') return createTracked()
  return joinTracked((await HarnessCluster.start()).endpoint)
}

describe('DS-24.24, DS-24.25, CP-2.1, CP-2.2, CP-1.5: an asynchronous step asks a capability', () => {
  it('the parts before and after it are written each as a whole; its result is the capability’s, as a value', async () => {
    const core = await asker()
    const one = await desk(core, `${server}/hello`)
    const run = await core.dataset.run(one.id, 'hello')
    expect(run.ok, JSON.stringify(run.failed)).toBe(true)
    expect(run.result).toBe(200)
    expect(run.parts).toEqual([[one.id], [one.id]])
    expect((await core.dataset.read(one.id))?.stored).toMatchObject({ n: 1, text: 'got hello' })
  })

  it('CP-1.5: arguments that break the contract fail the step with not_valid, and the part before stays written (DS-24.26)', async () => {
    const core = await asker()
    const one = await desk(core, 'not a url')
    const run = await core.dataset.run(one.id, 'hello')
    expect(run.ok).toBe(false)
    expect(run.failed?.refusals.map((one) => [one.code, one.rule])).toEqual([['not_valid', 'CP-1.5']])
    expect(run.written).toEqual([one.id])
    expect((await core.dataset.read(one.id))?.stored).toMatchObject({ n: 1, text: 'nothing yet' })
  })

  it('CP-1.4: an error of the contract fails the step with its name', async () => {
    const core = await asker()
    const one = await desk(core, `${closed}/nothing`)
    const run = await core.dataset.run(one.id, 'hello')
    expect(run.failed?.refusals[0]).toMatchObject({ code: 'not_valid', rule: 'CP-1.4', values: { error: 'NetworkError' } })
  })

  it('CP-1.2: a capability named by a neuron of the dataset is not one any node performs', async () => {
    const core = await createTracked()
    core.actAs('system')
    await core.dataset.create('core:capability', { id: 'storage@1', enabled: true })
    core.actAs(null)
    expect(core.cluster.self?.capabilities).not.toContain('storage@1')
    const one = await desk(core, `${server}/hello`, ask({ url: '${url}' }, { '@capability': 'storage@1' }))
    expect((await core.dataset.run(one.id, 'hello')).failed?.refusals[0]).toMatchObject({ code: 'unavailable' })
  })

  it('CP-1.4, CP-2.2: with no node that offers it, or with @on a node that is not there, the step fails as unavailable', async () => {
    const core = await createTracked()
    const one = await desk(core, `${server}/hello`, ask({ url: '${url}' }, { '@capability': 'storage@1' }))
    expect((await core.dataset.run(one.id, 'hello')).failed?.refusals[0]).toMatchObject({ code: 'unavailable', rule: 'CP-1.4' })
    core.actAs('system')
    const node = await core.dataset.create('core:node', { node_id: 'gone', name: 'Gone', runtime: 'nodejs' })
    core.actAs(null)
    const away = await desk(core, `${server}/hello`, ask({ url: '${url}' }, { '@on': node.id }))
    expect((await core.dataset.run(away.id, 'hello')).failed?.refusals[0]).toMatchObject({ code: 'unavailable' })
  })

  it.runIf(runtime === 'nodejs')('CP-2.2: with @on, the call goes to that node, through the orchestrator', async () => {
    // the orchestrator records itself while it is the only node, and so trusted (CL-1.6)
    const cluster = await HarnessCluster.start()
    const [orchestrator] = (await cluster.nodes()).filter((node) => node.role === 'orchestrator')
    const there = generateId('data').id
    await cluster.put(there, { '@extends': 'core:node', node_id: orchestrator!.id, name: 'Desk', runtime: 'nodejs' }, 'system')
    const phone = await joinTracked(cluster.endpoint)
    const one = await desk(phone, `${server}/hello`, ask({ url: '${url}' }, { '@on': there }))
    expect((await phone.dataset.run(one.id, 'hello')).result).toBe(200)
    expect(phone.cluster.qualityOf(orchestrator!.id)?.successes ?? 0).toBeGreaterThan(0)
  })
})

describe('DS-24.27: an asynchronous step’s time', () => {
  it('a step that takes longer than @timeout fails with timed_out; a run a person cancels fails with cancelled', async () => {
    const core = await asker()
    const slow = await desk(core, `${server}/slow?ms=3000`, ask({ url: '${url}' }, { '@timeout': 1 }))
    const timed = await core.dataset.run(slow.id, 'hello')
    expect(timed.failed?.refusals[0]).toMatchObject({ code: 'timed_out', rule: 'DS-24.27' })
    expect((await core.dataset.read(slow.id))?.stored['n']).toBe(1)
    const cancel = new AbortController()
    const waiting = core.dataset.run(slow.id, 'hello', {}, { signal: cancel.signal })
    setTimeout(() => cancel.abort(), 100)
    expect((await waiting).failed?.refusals[0]).toMatchObject({ code: 'cancelled', rule: 'DS-24.27' })
  })
})

describe.runIf(runtime === 'nodejs')('DS-24.28: a run that waits lives on its device', () => {
  it('when its core stops, the run is over; started again, the core reports it as interrupted at its step, once', async () => {
    const home = freshHome()
    const core = await createTracked({ home })
    const one = await desk(core, `${server}/slow?ms=2000`)
    const waiting = core.dataset.run(one.id, 'hello').catch(() => undefined)
    await new Promise((resolve) => setTimeout(resolve, 300))
    await core.close()
    await waiting
    const again = track(await openDataset(core.datasetId, { home }))
    const interrupted = await again.interruptedRuns()
    expect(interrupted).toHaveLength(1)
    expect(interrupted[0]).toMatchObject({ neuron: one.id, step: expect.stringContaining('hello') })
    expect(await again.interruptedRuns()).toEqual([])
    // nothing went on by itself: the part before the step is written, the one after is not
    expect((await again.dataset.read(one.id))?.stored).toMatchObject({ n: 1, text: 'nothing yet' })
  })
})

describe.runIf(runtime === 'nodejs')('capabilities.md CP-5.2, CP-2.4: a secret’s value', () => {
  it('is given nowhere but in a capability’s arguments, and only a node offering secrets@1 puts it in', async () => {
    const core = await createTracked()
    core.actAs('system')
    const key = await core.dataset.create('core:secret', { name: 'example_key' })
    core.actAs(null)
    const keeper = await core.dataset.create('core:neuron', {
      '@fields': { key: 'core:secret', text: 'core:string', url: 'core:string' },
      '@functions': {
        reveal: [{ '@extends': '@set()', '@values': { text: '${key.core:secret-value()}' } }],
        send: { '@extends': 'core:async-function', '@steps': [ask({ url: '${url}', headers: { authorization: 'Bearer ${key.core:secret-value()}' } })] },
      },
      key: key.id,
      text: '',
      url: `${server}/echo`,
    })
    const reveal = await core.dataset.run(keeper.id, 'reveal')
    expect(reveal.failed?.refusals[0]).toMatchObject({ code: 'not_permitted', rule: 'CP-5.2' })
    // this node offers no secrets@1: it refuses a call that needs a value
    const send = await core.dataset.run(keeper.id, 'send')
    expect(send.failed?.refusals[0]).toMatchObject({ code: 'not_permitted' })
  })
})
