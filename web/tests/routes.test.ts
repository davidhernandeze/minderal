import { createDataset, type Core } from '@minderal/core'
import { afterEach, describe, expect, it } from 'vitest'
import { createApp, type App } from 'vue'
import AppView from '../src/renderer/AppView.vue'
import { routeOf, stepOf } from '../src/routes'

/** The app opened at a route (app.md APP-12.6): a shortcut of its icon, or what another app shares. */
const mounted: { app: App; host: HTMLElement }[] = []
const cores: Core[] = []
const start = location.href
afterEach(async () => {
  for (const { app, host } of mounted.splice(0)) {
    app.unmount()
    host.remove()
  }
  await Promise.all(cores.splice(0).map(async (core) => core.close()))
  history.replaceState(history.state, '', start)
})

async function until(check: () => boolean | Promise<boolean>, timeout = 15_000): Promise<void> {
  const started = performance.now()
  while (!(await check())) {
    if (performance.now() - started > timeout) throw new Error('timed out')
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

/** The app drawn at an address; the widget its workspace shows once one opens. */
async function openedAt(address: string): Promise<{ core: Core; shown: () => Promise<string | undefined>; home: () => Promise<string[]> }> {
  const core = await createDataset({ home: `minderal-app-test-${crypto.randomUUID()}` })
  cores.push(core)
  await core.ui.app({ width: 80, height: 40 })
  history.replaceState(history.state, '', address)
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(AppView, { core })
  app.mount(host)
  mounted.push({ app, host })
  const shown = async (): Promise<string | undefined> => {
    const workspace = (await core.ui.panes()).workspace
    const value = workspace === null ? undefined : (await core.dataset.read(workspace))?.values['core:data-neuron-id']?.value
    return typeof value === 'string' ? value : undefined
  }
  const home = async (): Promise<string[]> => {
    const homeId = (await core.dataset.read(core.ui.appId))?.stored['core:neuron'] as string
    const list = (await core.dataset.read(homeId))?.stored['core:list']
    return typeof list === 'string' ? (await core.dataset.items(list, { limit: 1000 })).items.map((one) => one.id) : []
  }
  return { core, shown, home }
}

describe('app.md APP-12.6: routes', () => {
  it('an address reads as a route: a preset to make, or what was shared, its address below its text unless the text holds it', () => {
    const at = (path: string) => routeOf(new URL(path, location.origin))
    expect(at('/new?preset=core:widget-note')).toEqual({ kind: 'new', preset: 'core:widget-note' })
    expect(at('/new')).toBeUndefined()
    expect(at('/')).toBeUndefined()
    expect(at('/share?title=Lima&text=See%20this&url=https://x.org/a')).toEqual({ kind: 'share', title: 'Lima', text: 'See this\nhttps://x.org/a' })
    expect(at('/share?text=See%20https://x.org/a&url=https://x.org/a')).toEqual({ kind: 'share', title: null, text: 'See https://x.org/a' })
    expect(at('/share?url=https://x.org/a&title=%20')).toEqual({ kind: 'share', title: null, text: 'https://x.org/a' })
    expect(stepOf({ kind: 'new', preset: 'core:widget-note' })).toEqual({ '@extends': 'new_of_preset()', preset: 'core:widget-note' })
  })

  it('opened from a share, a note of it is made under the home and opened; the address goes back to the app’s own', async () => {
    const { core, shown, home } = await openedAt('/share?title=Trip%20ideas&text=Lima%20in%20May&url=https://example.com/lima')
    // the workspace shows the home until the note opens
    await until(async () => (await home()).includes((await shown()) ?? ''))
    const note = (await shown())!
    expect((await core.dataset.read(note))?.stored).toMatchObject({ '@extends': 'core:widget-note', '@name': 'Trip ideas', text: 'Lima in May\nhttps://example.com/lima' })
    expect(await home()).toContain(note)
    expect(location.pathname + location.search).toBe('/')
  })

  it('opened from the New note shortcut, an empty note is made, of no folder, and opened', async () => {
    const { core, shown, home } = await openedAt('/new?preset=core:widget-note')
    // the workspace shows the home until the note opens
    const isNote = async (): Promise<boolean> => {
      const id = await shown()
      return id !== undefined && (await core.dataset.read(id))?.stored['@extends'] === 'core:widget-note'
    }
    await until(isNote)
    const note = (await shown())!
    expect((await core.dataset.read(note))?.stored).toMatchObject({ '@extends': 'core:widget-note', '@shaped': true })
    // a widget of no folder: its kind's table lists it, the home does not (DS-28.16)
    expect(await home()).not.toContain(note)
    expect(location.pathname).toBe('/')
  })
})
