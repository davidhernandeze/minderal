import { DatasetManager, joinLink, parseInvitation } from '@minderal/core'
import { afterEach, describe, expect, inject, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { createApp, type App as VueApp } from 'vue'
import App from '../src/App.vue'

/**
 * The datasets of this browser (app.md §3): the first visit makes one and shows its app, with no bar of tabs; with
 * several open, a small bar of their tabs switches between their apps, which all run at once.
 */
const mounted: { app: VueApp; host: HTMLElement }[] = []
afterEach(() => {
  for (const { app, host } of mounted.splice(0)) {
    app.unmount()
    host.remove()
  }
  history.replaceState(null, '', location.pathname + location.search)
})

async function until(check: () => boolean, timeout = 15_000): Promise<void> {
  const started = performance.now()
  while (!check()) {
    if (performance.now() - started > timeout) throw new Error('timed out')
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

function mount(home: string): HTMLElement {
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(App, { home })
  app.mount(host)
  mounted.push({ app, host })
  return host
}

const shown = (host: HTMLElement): HTMLElement[] => [...host.querySelectorAll<HTMLElement>('.app')].filter((one) => one.style.display !== 'none')

describe('app.md APP-3.1, APP-3.2: the datasets of this browser', () => {
  it('a first visit makes one dataset and shows its app, with no bar of tabs', async () => {
    const host = mount(`minderal-app-test-${crypto.randomUUID()}`)
    await until(() => host.querySelector('.app .stage .element') !== null)
    expect(host.querySelectorAll('.app')).toHaveLength(1)
    expect(host.querySelector('[role=tablist][aria-label=Datasets]')).toBeNull()
  })

  it('with two open, a bar of their tabs shows the one in front; a tab puts the other in front; both run', { timeout: 60_000 }, async () => {
    const home = `minderal-app-test-${crypto.randomUUID()}`
    const before = await DatasetManager.open({ home })
    await before.start()
    const first = before.current!.datasetId
    const second = (await before.create()).datasetId
    await before.close()

    const host = mount(home)
    const tabs = (): HTMLButtonElement[] => [...host.querySelectorAll<HTMLButtonElement>('[aria-label=Datasets] [role=tab]')]
    // each its own view; the one behind is drawn once it is first in front, having no size of its own before
    await until(() => tabs().length === 2 && host.querySelectorAll('.app').length === 2 && host.querySelector(`.app[data-dataset="${second}"] .stage .element`) !== null)
    // the one in front when the device last had them open: the second
    expect(tabs().map((one) => one.getAttribute('aria-selected'))).toEqual(['false', 'true'])
    expect(shown(host).map((one) => one.dataset['dataset'])).toEqual([second])
    // two read the same title: each with its id's start
    expect(tabs()[0]!.textContent?.trim()).toBe(`Minderal · ${first.slice(0, 4)}`)
    tabs()[0]!.click()
    await until(() => shown(host).map((one) => one.dataset['dataset']).join() === first && host.querySelector(`.app[data-dataset="${first}"] .stage .element`) !== null)
    expect(tabs()[0]!.getAttribute('aria-selected')).toBe('true')
    // the one behind still runs: its view stays, drawn
    expect(host.querySelector(`.app[data-dataset="${second}"] .stage .element`)).not.toBeNull()
    // kept on this device: a new manager reads the first in front
    await new Promise((resolve) => setTimeout(resolve, 200))
    const after = await DatasetManager.open({ home })
    await after.start()
    expect(after.state).toEqual({ open: [first, second], active: first })
    await after.close()
  })
})

describe('app.md APP-7.1 to APP-7.3: joining from a join link', () => {
  it('a user invitation asks for the new credentials and joins, the dataset in a tab beside the first; one of a cluster held already goes back to the app', { timeout: 120_000 }, async () => {
    const home = `minderal-app-test-${crypto.randomUUID()}`
    const app = location.origin + location.pathname
    history.replaceState(null, '', joinLink(app, parseInvitation(inject('joinInvitation'))!).replace(app, location.pathname + location.search))
    const host = mount(home)
    // the first visit's dataset is made as always, and the join screen shows over it
    await until(() => document.querySelector('.join') !== null)
    await until(() => document.querySelector('.join input[name=username]') !== null)
    expect(document.querySelector('.join h2')?.textContent).toBe('Join a dataset')
    expect(document.activeElement?.getAttribute('name')).toBe('username')
    await userEvent.keyboard('beto')
    await userEvent.type(document.querySelector('.join input[name=password]')!, 'beto-password-1')
    await userEvent.type(document.querySelector('.join input[name=again]')!, 'not the same')
    ;(document.querySelector('.join button[type=submit]') as HTMLButtonElement).click()
    await until(() => document.querySelector('.join .failure') !== null)
    expect(document.querySelector('.join .failure')?.textContent).toContain('differ')
    await userEvent.clear(document.querySelector('.join input[name=again]')!)
    await userEvent.type(document.querySelector('.join input[name=again]')!, 'beto-password-1')
    ;(document.querySelector('.join button[type=submit]') as HTMLButtonElement).click()
    await until(() => document.querySelector('.join') === null, 90_000)
    // two open: the bar of tabs shows, the joined one in front, and the address is the app's own again
    const tabs = (): HTMLButtonElement[] => [...host.querySelectorAll<HTMLButtonElement>('[aria-label=Datasets] [role=tab]')]
    await until(() => tabs().length === 2)
    expect(tabs()[1]!.getAttribute('aria-selected')).toBe('true')
    expect(shown(host).map((one) => one.dataset['dataset'])).toEqual([inject('joinCluster')])
    expect(location.hash).toBe('')
    for (const { app: vue, host: node } of mounted.splice(0)) {
      vue.unmount()
      node.remove()
    }
    // another invitation of the same cluster on this device: back to the app, nothing else
    history.replaceState(null, '', joinLink(app, parseInvitation(inject('joinDeviceLink'))!).replace(app, location.pathname + location.search))
    const again = mount(home)
    await until(() => location.hash === '' && again.querySelectorAll('[aria-label=Datasets] [role=tab]').length === 2, 30_000)
    expect(document.querySelector('.join')).toBeNull()
  })
})

