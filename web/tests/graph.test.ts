import { createDataset, type Core } from '@minderal/core'
import { afterEach, describe, expect, it } from 'vitest'
import { createApp, type App } from 'vue'
import AppView from '../src/renderer/AppView.vue'

/**
 * A graph (dataset.md DS-23.69) stands centered in its box, which never scrolls: holding the right button of a mouse, or
 * two fingers, moves it freely inside, no further than keeps its center in the box.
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

describe('dataset.md DS-23.69: moving a graph', () => {
  it('the right button, or two fingers, hold the graph and move it inside its box; the left button and one finger do not; nothing scrolls', async () => {
    const core = await createDataset({ home: `minderal-app-test-${crypto.randomUUID()}` })
    cores.push(core)
    const hub = await core.dataset.create('core:widget-note', { '@name': 'Hub' })
    for (const name of ['One', 'Two', 'Three']) await core.dataset.create('core:widget-note', { '@name': name })
    const graph = await core.dataset.create('core:widget-graph', { '@name': 'Notes', center: hub.id, nodes_of: 'core:widget-note' })
    await core.ui.app({ width: 80, height: 40 })
    const workspace = (await core.ui.panes()).workspace!
    await core.dataset.runStep(workspace, { '@extends': '@navigate()', '@router': workspace, '@neuron': graph.id })
    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp(AppView, { core })
    app.mount(host)
    mounted.push({ app, host })
    await until(() => host.querySelector('.graph .canvas') !== null)
    const box = host.querySelector('.graph') as HTMLElement
    const canvas = (): HTMLElement => box.querySelector('.canvas') as HTMLElement
    expect(getComputedStyle(box).overflow).toBe('hidden')
    const at = canvas().style.transform
    expect(at).toContain('-50% + 0px')
    const drag = (button: number, dx: number, dy: number): void => {
      const start = box.getBoundingClientRect()
      const x = start.left + start.width / 2
      const y = start.top + start.height / 2
      box.dispatchEvent(new PointerEvent('pointerdown', { button, buttons: button === 2 ? 2 : 1, clientX: x, clientY: y, pointerId: 1, pointerType: 'mouse', bubbles: true }))
      box.dispatchEvent(new PointerEvent('pointermove', { button, clientX: x + dx, clientY: y + dy, pointerId: 1, pointerType: 'mouse', bubbles: true }))
      box.dispatchEvent(new PointerEvent('pointerup', { button, clientX: x + dx, clientY: y + dy, pointerId: 1, pointerType: 'mouse', bubbles: true }))
    }
    // the left button: nothing moves
    drag(0, 40, 30)
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(canvas().style.transform).toBe(at)
    // the right button: it moves with the pointer, and its menu does not open
    drag(2, 40, 30)
    await until(() => canvas().style.transform.includes('+ 40px') && canvas().style.transform.includes('+ 30px'))
    const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
    box.dispatchEvent(menu)
    expect(menu.defaultPrevented).toBe(true)
    // no further than keeps its center in the box
    drag(2, 100_000, 0)
    await until(() => canvas().style.transform.includes(`+ ${box.clientWidth / 2}px`))
    expect(box.scrollLeft + box.scrollTop).toBe(0)

    // on a touch screen: one finger is the page's, and moves nothing; two move it by the point between them
    const touch = (type: string, points: readonly [number, number][]): TouchEvent => {
      const touches = points.map(([x, y], index) => new Touch({ identifier: index, target: box, clientX: x, clientY: y }))
      const event = new TouchEvent(type, { touches, targetTouches: touches, changedTouches: touches, bubbles: true, cancelable: true })
      box.dispatchEvent(event)
      return event
    }
    const before = canvas().style.transform
    touch('touchstart', [[100, 100]])
    touch('touchmove', [[150, 140]])
    touch('touchend', [])
    expect(canvas().style.transform).toBe(before)
    const start = touch('touchstart', [[100, 100], [140, 100]])
    expect(start.defaultPrevented).toBe(true)
    touch('touchmove', [[80, 90], [120, 90]])
    touch('touchend', [])
    await until(() => canvas().style.transform !== before)
    expect(canvas().style.transform).toContain(`+ ${box.clientWidth / 2 - 20}px`)
  })
})
