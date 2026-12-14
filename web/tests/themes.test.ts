import { createDataset, type Core, type Theme } from '@minderal/core'
import { rawDocuments } from '@minderal/core/testing'
import { afterEach, describe, expect, it } from 'vitest'
import { createApp, h, provide, ref, type App } from 'vue'
import AppView from '../src/renderer/AppView.vue'
import { rendererKey } from '../src/renderer/context'
import ElementView from '../src/renderer/ElementView.vue'
import { elementLook, themeKey, themeStyle } from '../src/renderer/theme'
import { opened } from './opened'

/** Themes in the browser (core-ui.md §2, dataset.md §7): the active theme as custom properties, picked per device. */

const cores: Core[] = []
const mounted: { app: App; host: HTMLElement }[] = []
const definition = { as: 'definition' } as const

afterEach(async () => {
  for (const { app, host } of mounted.splice(0)) {
    app.unmount()
    host.remove()
  }
  localStorage.clear()
  for (const core of cores.splice(0)) await core.close()
})

async function fresh(): Promise<Core> {
  const core = await createDataset({ home: `minderal-app-test-${crypto.randomUUID()}` })
  cores.push(core)
  return core
}

function mount(component: Parameters<typeof createApp>[0], props: Record<string, unknown> = {}): HTMLElement {
  const host = document.createElement('div')
  host.style.width = '800px'
  document.body.append(host)
  const app = createApp(component, props)
  app.mount(host)
  mounted.push({ app, host })
  return host
}

async function until(check: () => boolean, timeout = 4000): Promise<void> {
  const started = performance.now()
  while (!check()) {
    if (performance.now() - started > timeout) throw new Error('timed out')
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

const rgb = (hex: string): string => {
  const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16))
  return `rgb(${r}, ${g}, ${b})`
}

describe('core-ui.md §2 themes', () => {
  it("UI-2.2, UI-2.3, UI-2.6, DS-7.1, DS-7.2, DS-7.5: a person switches between light and dark, the app's own themes; their variables color the stage and what elements name", async () => {
    const core = await fresh()
    const orange = await core.dataset.create('core:theme-dark', { '@title': 'Orange night', '@accent': '#ff8a3d', '@fields': { brand: 'core:color' }, brand: '#00b894' })
    const kind = await core.dataset.create('core:neuron', { '@fields': { name: 'core:string' }, '@to': { 'core:string': 'name', 'core:ui': { '@extends': 'core:ui-grid-row', mark: { '@extends': 'core:ui-text', '@text': 'brand', '@color': 'brand' }, odd: { '@extends': 'core:ui-text', '@order': 1, '@text': 'red', '@color': 'red' } } } }, definition)
    const one = await core.dataset.create(kind.id, { name: 'One' })
    const app = await core.dataset.readSingleton('core:app')
    // the app's dark theme is its own (DS-7.5, DS-23.31)
    await core.dataset.update(app.id, app.rev, { '@dark_theme': orange.id })
    await opened(core, one.id)
    // the sidebar open, where the app places the theme switch (DS-23.31)
    await core.dataset.runStep(core.ui.appId, { '@extends': '@set_local()', '@neuron': core.ui.appId, '@values': { '@sidebar_hidden': false } })
    const host = mount(AppView, { core })
    const stage = host.querySelector('.stage') as HTMLElement
    await until(() => stage.dataset['theme'] !== undefined && host.querySelector('[data-key="mark"] .text, [data-key="mark"]') !== null)
    // none picked: the system setting decides, here light or dark as the browser says
    const dark = window.matchMedia('(prefers-color-scheme: dark)').matches
    expect(stage.dataset['theme']).toBe(dark ? orange.id : 'core:theme-light')
    // the button shows the sun in light and the moon in dark, and switches to the other
    await until(() => host.querySelector('button.theme') !== null)
    const toggle = host.querySelector('button.theme') as HTMLButtonElement
    const icon = (): string | undefined => toggle.querySelector('svg')?.dataset['icon']
    expect(icon()).toBe(dark ? 'moon' : 'sun')
    // switching to dark picks the app's: the stage takes its colors, its mode, and its variables by name; the theme is UI
    // state, so switching writes no neuron, and every value comes from the core (DS-7.1, DS-7.2)
    const before = JSON.stringify((await rawDocuments(core).list()).map((one) => [one._id, one._rev]))
    toggle.click()
    await until(() => stage.dataset['theme'] === (dark ? 'core:theme-light' : orange.id))
    if (dark) {
      expect(icon()).toBe('sun')
      toggle.click()
    }
    await until(() => stage.dataset['theme'] === orange.id)
    await until(() => icon() === 'moon')
    // the theme colors the whole view, its bar of controls included: the stage inherits its variables
    const style = getComputedStyle(stage)
    const view = getComputedStyle(host.querySelector('.app-view') as HTMLElement)
    expect([style.getPropertyValue('--tc-accent').trim(), style.getPropertyValue('--tv-brand').trim(), style.colorScheme, view.backgroundColor]).toEqual(['#ff8a3d', '#00b894', 'dark', rgb('#14171a')])
    const colorOf = (key: string): string => getComputedStyle(host.querySelector(`.stage [data-key="${key}"] > :first-child`) as HTMLElement).color
    await until(() => colorOf('mark') === rgb('#00b894'))
    expect(JSON.stringify((await rawDocuments(core).list()).map((one) => [one._id, one._rev]))).toBe(before)
    // a name the theme lacks shows the default of core:color (UI-2.4)
    expect(colorOf('odd')).toBe(rgb('#808080'))
    // it is UI state of this device: kept across a reload of the view
    expect(JSON.parse(localStorage.getItem(`minderal-app:ui:${core.datasetId}`) ?? '{}').theme).toBe(orange.id)
    // and back to light, the core's, since the app has no light theme of its own
    toggle.click()
    await until(() => stage.dataset['theme'] === 'core:theme-light')
  })

  it('UI-2.5, UI-2.7: over a background with no @color, the theme\'s text or background, whichever contrasts more; components draw in theme variables', async () => {
    const core = await fresh()
    const light = await core.ui.theme({ picked: 'core:theme-light', system: null })
    expect(elementLook({ '@background': '@danger' }, light)).toEqual({ background: 'var(--tc-danger, #808080)', color: '#ffffff' })
    expect(elementLook({ '@background': '@surface' }, light)).toEqual({ background: 'var(--tc-surface, #808080)', color: '#1b1f24' })
    expect(elementLook({ '@background': '@danger', '@color': '@text' }, light)).toEqual({ background: 'var(--tc-danger, #808080)', color: 'var(--tc-text, #808080)' })
    // a severity is its variable; the renderer's own colors are the theme's
    const style = themeStyle(light)
    expect([style['--danger'], style['--muted'], style['--ok'], style['--warn'], style['--info'], style['--on-accent']]).toEqual(['var(--tc-danger, #808080)', 'var(--tc-neutral, #808080)', 'var(--tc-success, #808080)', 'var(--tc-warning, #808080)', 'var(--tc-info, #808080)', '#ffffff'])
    const kind = await core.dataset.create('core:neuron', { '@fields': { name: 'core:string' }, '@to': { 'core:string': 'name', 'core:ui-grid-row': { 'core:ui-flag': { '@text': 'late', '@severity': 'danger' }, box: { '@extends': 'core:ui-text', '@order': 1, '@text': 'boxed', '@background': '@danger' } } } }, definition)
    const one = await core.dataset.create(kind.id, { name: 'One' })
    const element = (await core.ui.element(one.id, 'core:ui-grid-row')).element
    const host = mount({
      setup() {
        provide(rendererKey, { core, open: ref<string | null>(null), openNeuron: () => undefined })
        provide(themeKey, ref<Theme>(light))
        return () => h('div', { style: themeStyle(light) }, [h(ElementView, { element })])
      },
    })
    await until(() => host.querySelector('.flag') !== null)
    expect(getComputedStyle(host.querySelector('.flag') as HTMLElement).color).toBe(rgb('#c62828'))
    const boxed = host.querySelector('[data-key="box"] > :first-child') as HTMLElement
    expect([getComputedStyle(boxed).backgroundColor, getComputedStyle(boxed).color]).toEqual([rgb('#c62828'), rgb('#ffffff')])
  })

  it('T6, UI-3.3: a theme value that is no parsed color, or a name that is no variable name, never reaches a style', () => {
    const broken: Theme = { id: 'x', title: 'x', mode: 'dark', picked: true, variables: { '@accent': 'red; background:url(x)', brand: '#00b894', 'bad name': '#ffffff' } }
    const style = themeStyle(broken)
    expect(style['--tc-accent']).toBeUndefined()
    expect(style['--tv-brand']).toBe('#00b894')
    expect(Object.values(style).some((value) => value.includes('url('))).toBe(false)
    expect(Object.keys(style).some((key) => key.includes(' '))).toBe(false)
    expect(elementLook({ '@color': 'x); background:url(y' }, broken)).toEqual({})
    // an accent that is not a color: what is drawn over it reads over the default of core:color
    expect(style['--on-accent']).toMatch(/^#[0-9a-f]{6}$/)
  })
})
