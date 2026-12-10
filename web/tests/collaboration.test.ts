import { joinDataset, type Core } from '@minderal/core'
import { afterEach, describe, expect, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { createApp, type App } from 'vue'
import { HarnessCluster } from '../../core/tests/support/harness.js'
import AppView from '../src/renderer/AppView.vue'

/**
 * Two people on the same widget (dataset.md DS-23.61, core-ui.md UI-4.4): what one saves shows to the other, also once
 * the other has written there and is still in the field, as soon as nothing they wrote waits to be saved.
 */
const mounted: { app: App; host: HTMLElement }[] = []
const cores: Core[] = []
afterEach(async () => {
  for (const { app, host } of mounted.splice(0)) {
    app.unmount()
    host.remove()
  }
  await Promise.all(cores.splice(0).map(async (core) => (core.isClosed ? undefined : core.close())))
})

async function until(check: () => boolean, timeout = 20_000): Promise<void> {
  const started = performance.now()
  while (!check()) {
    if (performance.now() - started > timeout) throw new Error('timed out')
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

/** A, a member that writes by its core, and B, a member drawn on the page, on the same neuron. */
async function twoOn(definition: string, values: Record<string, unknown>): Promise<{ a: Core; b: Core; id: string; host: HTMLElement }> {
  const cluster = await HarnessCluster.start()
  const join = async () => {
    const core = await joinDataset(cluster.endpoint, { home: `minderal-app-test-${crypto.randomUUID()}`, storage: { engine: 'local' } })
    cores.push(core)
    return core
  }
  const a = await join()
  const b = await join()
  const made = await a.dataset.create(definition, values)
  const deadline = Date.now() + 20_000
  while ((await b.dataset.read(made.id)) === undefined && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 50))
  await b.ui.app({ width: 80, height: 40 })
  const workspace = (await b.ui.panes()).workspace!
  await b.dataset.runStep(workspace, { '@extends': '@navigate()', '@router': workspace, '@neuron': made.id })
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(AppView, { core: b })
  app.mount(host)
  mounted.push({ app, host })
  return { a, b, id: made.id, host }
}

async function write(core: Core, id: string, values: Record<string, unknown>): Promise<void> {
  await core.dataset.update(id, (await core.dataset.read(id))!.rev, values)
}

describe('dataset.md DS-23.61, core-ui.md UI-4.4: two people on one widget', () => {
  it('UI-8.6: a note: B sees what A saves, before and after B writes there, while B is still in its text', { timeout: 120_000 }, async () => {
    const { a, id, host } = await twoOn('core:widget-note', { text: 'first' })
    const area = (): HTMLTextAreaElement => host.querySelector('.markdown textarea') as HTMLTextAreaElement
    await until(() => area()?.value === 'first')
    await write(a, id, { text: 'from A' })
    await until(() => area().value === 'from A')
    // B writes, and stays in the text once it is saved
    await userEvent.click(area())
    await userEvent.keyboard('{End} and B')
    await expect.poll(async () => (await a.dataset.read(id))?.stored.text, { timeout: 20_000 }).toBe('from A and B')
    expect(document.activeElement).toBe(area())
    // A writes again: B sees it, still in the text, without opening the note again
    await write(a, id, { text: 'from A, again' })
    await until(() => area().value === 'from A, again')
    expect(document.activeElement).toBe(area())
    // and B writes on from there
    await userEvent.keyboard('!')
    await expect.poll(async () => (await a.dataset.read(id))?.stored.text, { timeout: 20_000 }).toMatch(/!$/)
  })

  it('a text input: the same, a task\'s title', { timeout: 120_000 }, async () => {
    const { a, id, host } = await twoOn('core:widget-task', { title: 'Call' })
    const input = (): HTMLInputElement => [...host.querySelectorAll<HTMLInputElement>('input.box')].find((one) => one.type === 'text')!
    await until(() => input()?.value === 'Call')
    await userEvent.click(input())
    await userEvent.keyboard('{End} mom')
    await expect.poll(async () => (await a.dataset.read(id))?.stored.title, { timeout: 20_000 }).toBe('Call mom')
    expect(document.activeElement).toBe(input())
    await write(a, id, { title: 'Call dad' })
    await until(() => input().value === 'Call dad')
    expect(document.activeElement).toBe(input())
  })
})
