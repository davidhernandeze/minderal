import { createDataset, type Core } from '@minderal/core'
import { afterEach, describe, expect, it } from 'vitest'
import { createApp, type App } from 'vue'
import AppView from '../src/renderer/AppView.vue'
import { homeOf, opened } from './opened'

/** Deleting a widget from its view (dataset.md DS-28.19): it asks first, then the widget alone goes. */
const mounted: { app: App; host: HTMLElement }[] = []
const cores: Core[] = []
afterEach(async () => {
  for (const { app, host } of mounted.splice(0)) {
    app.unmount()
    host.remove()
  }
  await Promise.all(cores.splice(0).map(async (core) => core.close()))
})

async function until(check: () => boolean | Promise<boolean>, timeout = 15_000): Promise<void> {
  const started = performance.now()
  while (!(await check())) {
    if (performance.now() - started > timeout) throw new Error('timed out')
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

describe('dataset.md DS-28.19: deleting a widget', () => {
  it('its trash option asks first; Cancel keeps it; Delete takes it out of its folder and goes back to the folder', async () => {
    const core = await createDataset({ home: `minderal-app-test-${crypto.randomUUID()}` })
    cores.push(core)
    await core.ui.app({ width: 80, height: 40 })
    const home = await homeOf(core)
    const list = (await core.dataset.read(home))?.stored['core:list'] as string
    const note = await core.dataset.create('core:widget-note', { '@name': 'Milk', '@shaped': true })
    expect((await core.dataset.runStep(list, { '@extends': '@add()', '@item': note.id })).ok).toBe(true)
    await opened(core, home)
    await opened(core, note.id)
    const host = document.createElement('div')
    host.style.width = '1000px'
    host.style.height = '700px'
    document.body.append(host)
    const app = createApp(AppView, { core })
    app.mount(host)
    mounted.push({ app, host })
    const showing = async () => {
      const workspace = (await core.ui.panes()).workspace as string
      return (await core.dataset.read(workspace))?.values['core:data-neuron-id']?.value
    }
    const asking = () => host.textContent?.includes('Milk leaves its folders and the favorites.') === true
    const button = (text: string) => [...host.querySelectorAll<HTMLButtonElement>('button')].find((one) => one.textContent?.trim() === text)

    // the trash button, last among its options, opens the confirmation; Cancel closes it and keeps the widget
    await until(() => host.querySelector('button[aria-label="Delete"]') !== null)
    host.querySelector<HTMLButtonElement>('button[aria-label="Delete"]')!.click()
    await until(asking)
    button('Cancel')!.click()
    await until(() => !asking())
    expect((await core.dataset.read(note.id))?.deleted).not.toBe(true)

    // Delete in it deletes the widget alone, and the workspace goes back to Home, which no longer holds it
    host.querySelector<HTMLButtonElement>('button[aria-label="Delete"]')!.click()
    await until(asking)
    button('Delete')!.click()
    await until(async () => (await showing()) === home)
    expect((await core.dataset.items(list)).items.map((one) => one.id)).not.toContain(note.id)
    expect((await core.dataset.query({ '@extends': 'core:query-of-kind', '@from': 'core:widget-note' })).ids).not.toContain(note.id)
    await until(() => !asking() && host.textContent?.includes('Milk') !== true)
  })
})
