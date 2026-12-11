import { createDataset, type Core } from '@minderal/core'
import { afterEach, describe, expect, it } from 'vitest'
import { createApp, type App } from 'vue'
import AppView from '../src/renderer/AppView.vue'

/** What a router shows in place of a neuron: what a query gives (dataset.md DS-26.23, DS-23.79, DS-29.10). */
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

describe('dataset.md DS-26.23: a kind as a table', () => {
  it('a click on a preset in the sidebar shows its widgets, "Table", its name and how many; a row opens one, and its crumb goes back', async () => {
    const core = await createDataset({ home: `minderal-app-test-${crypto.randomUUID()}` })
    cores.push(core)
    await core.dataset.create('core:widget-note', { '@name': 'Milk' })
    await core.dataset.create('core:widget-note', { '@name': 'Eggs' })
    await core.ui.app({ width: 80, height: 40 })
    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp(AppView, { core })
    app.mount(host)
    mounted.push({ app, host })
    await until(() => host.querySelector('button[aria-label="Menu"]') !== null)
    ;(host.querySelector('button[aria-label="Menu"]') as HTMLButtonElement).click()
    const sidebar = (): HTMLElement | null => host.querySelector('[data-fixed="sidebar"], [data-cell="sidebar"]')
    const preset = (name: string): HTMLElement | undefined => [...(sidebar()?.querySelectorAll<HTMLElement>('.items .row.clickable') ?? [])].find((row) => row.textContent?.trim().startsWith(name))
    await until(() => preset('Note') !== undefined)
    // a preset of the library's has no pencil, never written; its + is there
    expect(preset('Note')!.querySelector('button[aria-label="Edit the kind"]')).toBeNull()
    expect(preset('Note')!.querySelector('button[aria-label="New widget of it"]')).not.toBeNull()
    preset('Note')!.click()
    await until(() => host.textContent?.includes('Table · Note · 2 total') === true)
    // New Note and Create subpreset among its options
    const options = [...host.querySelectorAll('button')].map((button) => button.textContent?.trim())
    expect(options).toEqual(expect.arrayContaining(['New Note', 'Create subpreset']))
    const rows = (): HTMLElement[] => [...host.querySelectorAll<HTMLElement>('.row.clickable')].filter((row) => sidebar()?.contains(row) !== true)
    await until(() => rows().length === 2)
    expect(rows().map((row) => row.textContent?.trim())).toEqual(['Eggs', 'Milk'])
    const crumbs = (): string[] => [...host.querySelectorAll('.breadcrumb .crumb')].map((crumb) => crumb.textContent?.trim() ?? '')
    // the table the root of the breadcrumb, no home before it
    expect(crumbs()).toEqual(['Note Table'])
    rows()[1]!.click()
    await until(() => crumbs().join() === 'Note Table,Milk')
    ;[...host.querySelectorAll<HTMLButtonElement>('.breadcrumb button.crumb')].find((crumb) => crumb.textContent?.trim() === 'Note Table')!.click()
    await until(() => crumbs().join() === 'Note Table' && host.textContent?.includes('Table · Note · 2 total') === true)
  })
})
