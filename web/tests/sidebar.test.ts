import { createDataset, type Core } from '@minderal/core'
import { afterEach, describe, expect, it } from 'vitest'
import { createApp, type App } from 'vue'
import AppView from '../src/renderer/AppView.vue'

/**
 * Opening a favorite from the sidebar (core-ui.md UI-4.11): where the sidebar lies over the whole frame, as on a phone,
 * it closes once the favorite is open; beside the main column, on a wide window, it stays open.
 */
const mounted: { app: App; host: HTMLElement }[] = []
const cores: Core[] = []
afterEach(async () => {
  for (const { app, host } of mounted.splice(0)) {
    app.unmount()
    host.remove()
  }
  await Promise.all(cores.splice(0).map(async (core) => core.close()))
})

async function until(check: () => boolean, timeout = 15_000): Promise<void> {
  const started = performance.now()
  while (!check()) {
    if (performance.now() - started > timeout) throw new Error('timed out')
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

async function openAt(width: number): Promise<{ core: Core; host: HTMLElement; note: string }> {
  const core = await createDataset({ home: `minderal-app-test-${crypto.randomUUID()}` })
  cores.push(core)
  const note = (await core.dataset.create('core:widget-note', { '@name': 'Kept' })).id
  const favorites = (await core.dataset.read(core.ui.appId))?.stored['core:widget-favorites'] as string
  const kept = (await core.dataset.read(favorites))?.stored['core:list'] as string
  await core.dataset.runStep(kept, { '@extends': '@add()', '@item': note })
  await core.dataset.runStep(core.ui.appId, { '@extends': '@set_local()', '@neuron': core.ui.appId, '@values': { '@sidebar_hidden': false } })
  const host = document.createElement('div')
  host.style.width = `${width}px`
  host.style.height = '700px'
  document.body.append(host)
  const app = createApp(AppView, { core })
  app.mount(host)
  mounted.push({ app, host })
  // the sidebar's, not the start page's behind it
  await until(() => sidebar(host)?.querySelector('[data-cell="favorites"]')?.textContent?.includes('Kept') === true)
  return { core, host, note }
}

const sidebar = (host: HTMLElement): Element | null => host.querySelector('[data-cell="sidebar"], [data-fixed="sidebar"]')
const shows = async (core: Core) => (await core.dataset.read((await core.ui.panes()).workspace!))?.values['core:data-neuron-id']?.value

describe('core-ui.md UI-4.11: opening a favorite from the sidebar', () => {
  it('on a wide window the sidebar stands beside the main column and stays open', async () => {
    const { core, host, note } = await openAt(1300)
    expect(host.querySelector('[data-cell="sidebar"]')).not.toBeNull()
    // dataset.md DS-23.31, DS-23.66: its close button is an icon button, the times drawn as lines, read as Close
    const close = host.querySelector<HTMLButtonElement>('[data-cell="sidebar"] .icon-button[aria-label="Close"]')!
    expect(close.querySelector('svg.icon-line')).not.toBeNull()
    const row = [...sidebar(host)!.querySelectorAll<HTMLElement>('[data-cell="favorites"] .title-input')].find((one) => one.textContent?.includes('Kept'))!
    row.click()
    await expect.poll(async () => shows(core), { timeout: 10_000 }).toBe(note)
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(sidebar(host)).not.toBeNull()
  })

  it('on a phone it lies over the whole frame, and closes once the favorite is open', async () => {
    const { core, host, note } = await openAt(390)
    expect(host.querySelector('[data-fixed="sidebar"]')).not.toBeNull()
    const row = [...sidebar(host)!.querySelectorAll<HTMLElement>('[data-cell="favorites"] .title-input')].find((one) => one.textContent?.includes('Kept'))!
    row.click()
    await expect.poll(async () => shows(core), { timeout: 10_000 }).toBe(note)
    await until(() => sidebar(host) === null)
  })
})
