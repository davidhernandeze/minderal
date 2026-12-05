import { createDataset, type Core } from '@minderal/core'
import { afterEach, describe, expect, it } from 'vitest'
import { createApp, type App } from 'vue'
import AppView from '../src/renderer/AppView.vue'

/**
 * A flex (dataset.md DS-23.72, core-ui.md UI-6.7): this core UI lays out its children one after another, each as wide as
 * it needs up to the most an item is, wrapping on as many lines as the cell takes, or growing across on one.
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

async function flexIn(width: number, wrap: boolean): Promise<HTMLElement> {
  const core = await createDataset({ home: `minderal-app-test-${crypto.randomUUID()}` })
  cores.push(core)
  const words = ['First', 'Second', 'A rather long label that is cut', 'Fourth', 'Fifth']
  const children = Object.fromEntries(words.map((text, index) => [`w${index}`, { '@extends': 'core:ui-text-button', '@order': index, '@text': text, '@click': { '@extends': '@log()', '@message': text } }]))
  const kind = await core.dataset.create('core:neuron', { '@to': { 'core:ui': { '@extends': 'core:ui-grid', '@children': { tags: { 'core:ui-flex': { '@item_max_width': 6, '@wrap': wrap, ...children } } } } } }, { as: 'definition' })
  const one = await core.dataset.create(kind.id, {})
  await core.ui.app({ width: 80, height: 40 })
  const workspace = (await core.ui.panes()).workspace!
  await core.dataset.runStep(workspace, { '@extends': '@navigate()', '@router': workspace, '@neuron': one.id })
  const host = document.createElement('div')
  host.style.width = `${width}px`
  host.style.height = '600px'
  document.body.append(host)
  const app = createApp(AppView, { core })
  app.mount(host)
  mounted.push({ app, host })
  await until(() => host.querySelectorAll('.flex .item').length === 5)
  return host.querySelector('.flex') as HTMLElement
}

describe('dataset.md DS-23.72, core-ui.md UI-6.7: a flex', () => {
  it('wraps its items on the lines the cell takes, each its own width up to the most, in their order', async () => {
    const flex = await flexIn(250, true)
    const items = [...flex.querySelectorAll<HTMLElement>('.item')]
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize)
    // each at most 6 rem, and a short one narrower: its own width
    for (const item of items) expect(item.getBoundingClientRect().width).toBeLessThanOrEqual(6 * rem + 0.5)
    expect(items[0]!.getBoundingClientRect().width).toBeLessThan(items[2]!.getBoundingClientRect().width)
    // more than one line, in their order
    const tops = items.map((item) => Math.round(item.getBoundingClientRect().top))
    expect(new Set(tops).size).toBeGreaterThan(1)
    expect([...tops].sort((a, b) => a - b)).toEqual(tops)
    expect(items.map((item) => item.dataset['key'])).toEqual(['w0', 'w1', 'w2', 'w3', 'w4'])
  })

  it('not wrapping, keeps them on one line that grows across, scrolling inside its cell', async () => {
    const flex = await flexIn(250, false)
    const tops = [...flex.querySelectorAll<HTMLElement>('.item')].map((item) => Math.round(item.getBoundingClientRect().top))
    expect(new Set(tops).size).toBe(1)
    expect(flex.scrollWidth).toBeGreaterThan(flex.clientWidth)
    expect(getComputedStyle(flex).overflowX).toBe('auto')
  })
})
