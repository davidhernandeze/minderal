import { createDataset, DatasetManager, joinLink, parseInvitation } from '@minderal/core'
import { afterEach, describe, expect, it } from 'vitest'
import { freshHome } from '../support/datasets.js'

/**
 * The datasets of a device (app.md §3): a manager opens each one that was open, in order, as its own core, keeps which
 * is in front, and makes one from the template on the device's first start.
 */
const managers: DatasetManager[] = []
afterEach(async () => {
  await Promise.all(managers.splice(0).map(async (manager) => manager.close()))
})

async function managerOf(home: string): Promise<DatasetManager> {
  const manager = await DatasetManager.open({ home })
  managers.push(manager)
  return manager
}

describe('app.md APP-3.1, APP-3.2: the datasets of a device', () => {
  it('on a first start makes one dataset from the template, open and in front', async () => {
    const manager = await managerOf(freshHome())
    expect(await manager.datasets()).toEqual([])
    await manager.start()
    expect(manager.cores).toHaveLength(1)
    const [only] = manager.cores
    expect(manager.current).toBe(only)
    expect(await manager.datasets()).toEqual([only!.datasetId])
    // the template's app and its favorites (DS-28.6)
    expect((await only!.dataset.read(only!.ui.appId))?.stored['core:widget-favorites']).toBeDefined()
  })

  it('keeps several open at once, each its own core, and which is in front, across starts', async () => {
    const home = freshHome()
    const manager = await managerOf(home)
    await manager.start()
    const first = manager.current!
    const second = await manager.create()
    expect(manager.cores.map((core) => core.datasetId)).toEqual([first.datasetId, second.datasetId])
    expect(manager.current).toBe(second)
    // both run: each writes its own dataset
    await first.dataset.create('core:widget-note', { text: 'in the first' })
    await second.dataset.create('core:widget-note', { text: 'in the second' })
    let changes = 0
    const stop = manager.onChange(() => (changes += 1))
    await manager.activate(first.datasetId)
    stop()
    expect([manager.current, changes]).toEqual([first, 1])
    await manager.close()
    // the next start opens the same, in the same order, the same one in front, and makes nothing
    const again = await managerOf(home)
    await again.start()
    expect(again.state).toEqual({ open: [first.datasetId, second.datasetId], active: first.datasetId })
    expect((await again.datasets()).sort()).toEqual([first.datasetId, second.datasetId].sort())
  })

  it('opens a dataset kept elsewhere when nothing was open, and one the device holds when asked', async () => {
    const home = freshHome()
    const kept = await createDataset({ home })
    const other = await createDataset({ home })
    await Promise.all([kept.close(), other.close()])
    const manager = await managerOf(home)
    // what a renderer kept before the manager was: it opens, and no new dataset is made
    await manager.start(kept.datasetId)
    expect(manager.state).toEqual({ open: [kept.datasetId], active: kept.datasetId })
    const added = await manager.add(other.datasetId)
    expect(manager.state).toEqual({ open: [kept.datasetId, other.datasetId], active: other.datasetId })
    expect(added.datasetId).toBe(other.datasetId)
    // closed and taken out of those open, the device still holding it; the one before is in front
    await manager.remove(other.datasetId)
    expect([manager.state, added.isClosed, (await manager.datasets()).includes(other.datasetId)]).toEqual([{ open: [kept.datasetId], active: kept.datasetId }, true, true])
  })
})

describe('app.md APP-7.1, cli.md CLI-5.1: invitations as URLs and join links', () => {
  it('reads an orchestrator URL and an app join link alike, and writes the join link an app reads back', () => {
    const orchestrator = 'https://orch.example.org/abc123'
    expect(parseInvitation(`${orchestrator}?invite=tok-1`)).toEqual({ orchestrator, kind: 'invite', token: 'tok-1' })
    const link = joinLink('https://app.example.org/', { orchestrator, kind: 'link', token: 'tok 2' })
    expect(link).toBe(`https://app.example.org/#/join?orchestrator=${encodeURIComponent(orchestrator)}&link=tok%202`)
    expect(parseInvitation(link)).toEqual({ orchestrator, kind: 'link', token: 'tok 2' })
    // any other text, or a URL that holds none
    for (const text of ['not a url', 'https://orch.example.org/abc123', 'https://app.example.org/#/join?link=x']) expect(parseInvitation(text), text).toBeUndefined()
  })
})

