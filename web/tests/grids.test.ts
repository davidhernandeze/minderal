import { createDataset, type Core, type Element, type GridOutput, type NeuronInstance } from '@minderal/core'
import { afterEach, describe, expect, it } from 'vitest'
import { createApp, h, nextTick, provide, ref, type App } from 'vue'
import cases from '../../docs/grid-cases.json' with { type: 'json' }
import AppView from '../src/renderer/AppView.vue'
import { rendererKey } from '../src/renderer/context'
import ElementView from '../src/renderer/ElementView.vue'

/**
 * Grids drawn with CSS grid from the output of the calculator (core-ui.md §5, §6), in Chromium. Boxes are
 * compared in rem, within one device pixel (UI-6.6).
 */

const definition = { as: 'definition' } as const
const cores: Core[] = []
const mounted: { app: App; host: HTMLElement }[] = []

afterEach(async () => {
  for (const { app, host } of mounted.splice(0)) {
    app.unmount()
    host.remove()
  }
  history.replaceState(null, '', location.pathname)
  await Promise.all(cores.splice(0).map(async (core) => core.close()))
})

async function fresh(): Promise<Core> {
  const core = await createDataset({ home: `minderal-app-test-${crypto.randomUUID()}` })
  cores.push(core)
  return core
}

function mount(component: Parameters<typeof createApp>[0], props: Record<string, unknown>, style: Partial<CSSStyleDeclaration> = {}): HTMLElement {
  const host = document.createElement('div')
  Object.assign(host.style, style)
  document.body.append(host)
  const app = createApp(component, props)
  app.mount(host)
  mounted.push({ app, host })
  return host
}

/** One element drawn in a box of a stated size in px. */
function draw(core: Core, element: Element, width: number, height: number): HTMLElement {
  return mount(
    {
      setup() {
        provide(rendererKey, { core, open: ref<string | null>(null), openNeuron: () => undefined })
        return () => h(ElementView, { element })
      },
    },
    {},
    { width: `${width}px`, height: `${height}px`, position: 'relative' },
  )
}

async function settle(): Promise<void> {
  for (let round = 0; round < 4; round += 1) {
    await nextTick()
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)))
  }
}

async function until(check: () => boolean, timeout = 4000): Promise<void> {
  const started = performance.now()
  while (!check()) {
    if (performance.now() - started > timeout) throw new Error('timed out')
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

/** The base size of a page no app has set one on: the browser's default text size. */
const BASE = 16
/** The base size in effect: 1 rem in CSS px, as an app sets it (UI-5.1, UI-5.2). */
const rem = (): number => parseFloat(getComputedStyle(document.documentElement).fontSize)
/** The rounding of one device pixel, in rem (UI-6.6). */
const pixel = (): number => 1 / (window.devicePixelRatio || 1) / rem() + 1e-3

/** A box relative to another, in rem. */
function box(node: Element | globalThis.Element, within: globalThis.Element): { x: number; y: number; width: number; height: number } {
  const one = (node as globalThis.Element).getBoundingClientRect()
  const frame = within.getBoundingClientRect()
  const size = rem()
  return { x: (one.left - frame.left) / size, y: (one.top - frame.top) / size, width: one.width / size, height: one.height / size }
}

/** The tracks of one axis in rem, as UI-6.2 says: equal, sharing the length less the gaps; or at least their least length. */
function tracks(value: number | readonly number[], length: number, gap: number): number[] {
  if (typeof value === 'number') return Array.from({ length: value }, () => (length - gap * (value - 1)) / value)
  return [...value]
}

/** Where the cells of a child are, from the tracks: its offset and length on one axis. */
function span(lengths: readonly number[], gap: number, first: number, count: number): [number, number] {
  const offset = lengths.slice(0, first).reduce((sum, one) => sum + one + gap, 0)
  const length = lengths.slice(first, first + count).reduce((sum, one) => sum + one, 0) + gap * (count - 1)
  return [offset, length]
}

function near(actual: number, expected: number, what: string): void {
  expect(Math.abs(actual - expected), `${what}: ${actual} rem, expected ${expected} rem`).toBeLessThanOrEqual(pixel())
}

describe('core-ui.md §6 grids', () => {
  it('UI-6.1, UI-6.2, UI-6.5, UI-6.6, DS-23.51: every case of grid-cases.json is drawn at its cells, the boxes within one device pixel', async () => {
    const core = await fresh()
    const kind = await core.dataset.create('core:neuron', { '@fields': { name: 'core:string' }, '@to': { 'core:string': 'name' } }, definition)
    const one = await core.dataset.create(kind.id, { name: 'Ana' })
    const width = 40
    const height = 30
    let drawn = 0
    for (const each of cases.cases as { name: string; input: Record<string, unknown>; output: GridOutput | null }[]) {
      if (each.output === null) continue
      const grid = await core.dataset.create('core:ui-grid', each.input, definition)
      const element = (await core.ui.element(one.id, grid.id, { width, height })).element
      expect(element.layout, each.name).toEqual(each.output)
      const host = draw(core, element, width * BASE, height * BASE)
      await settle()
      const frame = host.querySelector('.grid') as HTMLElement
      const gap = typeof element.attributes['@gap'] === 'number' ? element.attributes['@gap'] : 1
      const columns = tracks(each.output.x_tracks, width, gap)
      const lines = tracks(each.output.y_tracks, height, gap)
      for (const [key, cell] of Object.entries(each.output.children)) {
        const node = host.querySelector(`[data-cell="${key}"]`)
        expect(node, `${each.name}: ${key}`).not.toBeNull()
        const drawnBox = box(node as HTMLElement, frame)
        const [x, w] = span(columns, gap, cell.x, cell.x_span)
        const [y, hh] = span(lines, gap, cell.y, cell.y_span)
        near(drawnBox.x, x, `${each.name}: ${key} x`)
        near(drawnBox.width, w, `${each.name}: ${key} width`)
        near(drawnBox.y, y, `${each.name}: ${key} y`)
        near(drawnBox.height, hh, `${each.name}: ${key} height`)
      }
      // fixed children lie on an overlay of the area, with no gaps (UI-6.4, DS-23.47)
      const fixedColumns = typeof element.attributes['@x_fixed_slots'] === 'number' ? element.attributes['@x_fixed_slots'] : 12
      const fixedLines = typeof element.attributes['@y_fixed_slots'] === 'number' ? element.attributes['@y_fixed_slots'] : 12
      for (const [key, cell] of Object.entries(each.output.fixed)) {
        const drawnBox = box(host.querySelector(`[data-fixed="${key}"]`) as HTMLElement, frame)
        near(drawnBox.x, (cell.x * width) / fixedColumns, `${each.name}: fixed ${key} x`)
        near(drawnBox.width, (cell.x_span * width) / fixedColumns, `${each.name}: fixed ${key} width`)
        near(drawnBox.y, (cell.y * height) / fixedLines, `${each.name}: fixed ${key} y`)
        near(drawnBox.height, (cell.y_span * height) / fixedLines, `${each.name}: fixed ${key} height`)
      }
      // a child that is left out is not drawn (UI-6.1)
      for (const key of Object.keys(each.output.left_out)) expect(host.querySelector(`[data-cell="${key}"], [data-fixed="${key}"]`)).toBeNull()
      drawn += 1
    }
    expect(drawn).toBe(cases.cases.length - 1)
  })

  it('UI-6.2: a track of an axis that grows is as long as the longest of its least length and of what a child in it needs', async () => {
    const core = await fresh()
    const kind = await core.dataset.create('core:neuron', { '@fields': { name: 'core:string' }, '@to': { 'core:string': 'name' } }, definition)
    const one = await core.dataset.create(kind.id, { name: 'Ana' })
    // photo sets 12 rem; bio holds a grid whose own line is 15 rem
    const grid = await core.dataset.create('core:ui-grid', { '@x_slots': 3, '@y_slots': 0, '@children': { photo: { '@x_size': 1, '@height': 12 }, bio: { '@order': 1, '@x_size': 2, '@y_slots': 0, '@children': { long: { '@height': 15 } } } } }, definition)
    const element = (await core.ui.element(one.id, grid.id, { width: 30, height: 40 })).element
    const host = draw(core, element, 30 * BASE, 40 * BASE)
    await settle()
    const frame = host.querySelector('.grid') as HTMLElement
    near(box(host.querySelector('[data-cell="photo"]') as HTMLElement, frame).height, 15, 'the line')
    const short = await core.dataset.create('core:ui-grid', { '@x_slots': 3, '@y_slots': 0, '@children': { photo: { '@x_size': 1, '@height': 12 }, bio: { '@order': 1, '@x_size': 2, '@y_slots': 0, '@children': { line: { '@height': 3 } } } } }, definition)
    const shortHost = draw(core, (await core.ui.element(one.id, short.id, { width: 30, height: 40 })).element, 30 * BASE, 40 * BASE)
    await settle()
    near(box(shortHost.querySelector('[data-cell="bio"]') as HTMLElement, shortHost.querySelector('.grid') as HTMLElement).height, 12, 'the line')
  })

  it('UI-6.3, UI-6.4, DS-23.46: a grid clips what it holds, scrolls when it sets @scroll_y; the overlay lets input through where no fixed child is', async () => {
    const core = await fresh()
    const data = core.dataset
    const task = await data.create('core:neuron', { '@fields': { name: 'core:string' }, '@to': { 'core:string': 'name' } }, definition)
    const tasks = await data.create('core:list', {})
    for (let index = 0; index < 30; index += 1) await data.add(tasks.id, (await data.create(task.id, { name: `Task ${index}` })).id)
    const layout = (scroll: boolean) =>
      data.create(
        'core:ui-grid',
        {
          '@y_slots': 12,
          '@children': { title: { '@y_size': 2, 'core:ui-text': { '@text': '${name}' } }, items: { '@order': 1, '@y_size': 0, '@scroll_y': scroll, 'core:ui-grid-list': { '@of': '${tasks}', 'core:ui-grid-row': { 'core:ui-text': { '@text': '${name}' } } } } },
          '@fixed_children': { add: { '@x': 11, '@y': 11, 'core:ui-button': { '@text': 'Add', '@click': 'add_task()' } } },
        },
        definition,
      )
    const kind = await data.create('core:neuron', { '@fields': { name: 'core:string', tasks: 'core:list' } }, definition)
    const groceries = await data.create(kind.id, { name: 'Groceries', tasks: tasks.id })
    for (const scroll of [false, true]) {
      const grid = await layout(scroll)
      const host = draw(core, (await core.ui.element(groceries.id, grid.id, { width: 30, height: 30 })).element, 30 * BASE, 30 * BASE)
      await until(() => host.querySelectorAll('[data-cell="items"] li').length === 20)
      const items = host.querySelector('[data-cell="items"] .grid') as HTMLElement
      // the list is longer than its cells: clipped, or scrolled
      expect(items.scrollHeight).toBeGreaterThan(items.clientHeight)
      expect(getComputedStyle(items).overflowY).toBe(scroll ? 'auto' : 'hidden')
      near(box(items, host.querySelector('.grid') as HTMLElement).height, 10 * ((30 - 11) / 12) + 9, 'the items')
      // a point in an empty cell of the overlay reaches what is under it; the fixed button takes its own
      const frame = (host.querySelector('.grid-frame') as HTMLElement).getBoundingClientRect()
      const under = document.elementFromPoint(frame.left + frame.width * 0.5, frame.top + frame.height * 0.5)
      expect(under?.closest('[data-cell="items"]')).not.toBeNull()
      const corner = document.elementFromPoint(frame.left + frame.width * (11.5 / 12), frame.top + frame.height * (11.5 / 12))
      expect(corner?.closest('[data-fixed="add"]')).not.toBeNull()
      if (scroll) {
        // scrolling moves what the grid holds, not the fixed children (DS-23.47)
        const before = (host.querySelector('[data-fixed="add"]') as HTMLElement).getBoundingClientRect().top
        items.scrollTop = 200
        await settle()
        expect(items.scrollTop).toBeGreaterThan(0)
        expect((host.querySelector('[data-fixed="add"]') as HTMLElement).getBoundingClientRect().top).toBe(before)
      }
    }
  })
})

const responsive = (dictionary: Record<string, unknown>) => ({ '@extends': 'core:define-ui-responsive', 'core:area-threshold-dictionary': dictionary })

/**
 * The countdown and the titled list of §23, each chosen by area thresholds (dataset.md DS-26.11). One is the app's home,
 * which its workspace shows (DS-23.31). The countdown is wide from sm, which a workspace reaches within its 20 rem
 * (DS-23.32, DS-23.64).
 */
async function showcase(shows: 'launch' | 'groceries' = 'launch'): Promise<{ core: Core; launch: NeuronInstance; groceries: NeuronInstance }> {
  const core = await fresh()
  const data = core.dataset
  const countdownLayout = await data.create(
    'core:ui-grid',
    {
      '@name': 'countdown layout',
      '@y_slots': 4,
      '@children': { title: { '@hidden': true, 'core:ui-text': { '@text': '${title}' } }, time: { '@order': 1, '@y_size': 0, 'core:ui-text': { '@text': '${ends_at}', '@color': '${color}' } } },
    },
    definition,
  )
  const countdownWide = await data.create(countdownLayout.id, { '@name': 'countdown layout, wide', '@children': { title: { '@hidden': false, '@y_size': 1 } } }, definition)
  const countdown = await data.create(
    'core:neuron',
    {
      '@name': 'countdown',
      '@fields': { title: 'core:string', ends_at: 'core:timestamp', color: 'core:theme-color' },
      '@to': { 'core:string': 'title', 'core:ui': responsive({ 'core:area-threshold': { '@extends': countdownLayout.id }, 'core:area-threshold-sm': { '@extends': countdownWide.id } }) },
    },
    definition,
  )
  const launch = await data.create(countdown.id, { title: 'Launch', ends_at: '2026-12-31T23:59:59Z', color: 'danger' })
  const titledList = await data.create(
    'core:ui-grid',
    {
      '@name': 'titled list',
      '@y_slots': 12,
      '@children': {
        title: { '@y_size': 2, 'core:ui-text': { '@text': '${name}' } },
        items: { '@order': 1, '@y_size': 0, '@scroll_y': true, 'core:ui-grid-list': { '@of': '${tasks}', 'core:ui-grid-row': { 'core:ui-text': { '@text': '${core:string()}' } } } },
      },
      '@fixed_children': { add: { '@x': 11, '@y': 11, 'core:ui-button': { '@text': 'Add', '@click': 'add_task()' } } },
    },
    definition,
  )
  const titledWide = await data.create(titledList.id, { '@name': 'titled list, wide', '@children': { title: { '@y_size': 1 } } }, definition)
  const taskList = await data.create(
    'core:neuron',
    {
      '@name': 'task list',
      '@fields': { name: 'core:string', tasks: 'core:list' },
      '@to': { 'core:string': 'name', 'core:ui': responsive({ 'core:area-threshold': { '@extends': titledList.id }, 'core:area-threshold-md': { '@extends': titledWide.id } }) },
    },
    definition,
  )
  const tasks = await data.create('core:list', {})
  await data.add(tasks.id, launch.id)
  const groceries = await data.create(taskList.id, { name: 'Groceries', tasks: tasks.id })
  const app = (await data.read(core.ui.appId)) as NeuronInstance
  await data.update(app.id, app.rev, { 'core:neuron': shows === 'launch' ? launch.id : groceries.id })
  return { core, launch, groceries }
}

/** The cells of what the focused workspace shows (DS-23.32). */
const shownCells = '[data-ui="core:ui-router"] > .content > .element > .grid-frame > .grid > [data-cell]'

describe('core-ui.md §5 sizes', () => {
  it('UI-5.2–5.4, DS-23.41, DS-26.11: the countdown changes layout at the sm width, and gives the narrow layout at a large base size', async () => {
    const { core } = await showcase('launch')
    // the sidebar open, with the settings of this device (DS-23.31)
    await core.dataset.runStep(core.ui.appId, { '@extends': '@set_local()', '@neuron': core.ui.appId, '@values': { '@sidebar_hidden': false } })
    const host = mount(AppView, { core }, { width: '360px' })
    // the countdown the workspace shows: the time alone below sm (20 rem), its title above it from sm up
    const countdownCells = (): string[] => [...host.querySelectorAll(shownCells)].map((node) => (node as HTMLElement).dataset['cell'] as string)
    await until(() => countdownCells().join() === 'time', 15000)
    host.style.width = '1300px'
    await until(() => countdownCells().join() === 'title,time', 15000)
    expect(host.querySelector('[data-cell="time"]')?.textContent).toContain('2026-12-31')
    // a person zooms in, a quarter each time, to 119 px: the television shows the narrow layout, the time alone
    await until(() => host.querySelector('button.zoom-in') !== null, 15000)
    const zoomIn = host.querySelector('button.zoom-in') as HTMLButtonElement
    for (let step = 0; step < 8; step += 1) zoomIn.click()
    await until(() => countdownCells().join() === 'time', 15000)
    expect(getComputedStyle(document.documentElement).fontSize).toBe('135px')
    // zooming out as many steps goes back to the default text size, 22 px
    await until(() => host.querySelector('button.zoom-out') !== null, 15000)
    for (let step = 0; step < 8; step += 1) (host.querySelector('button.zoom-out') as HTMLButtonElement).click()
    await until(() => getComputedStyle(document.documentElement).fontSize === '22px', 15000)
    await until(() => countdownCells().join() === 'title,time', 15000)
  })

  it('UI-5.1, UI-5.6, DS-23.46: a window size given in the address draws as for that size; a divided axis divides what one sees', async () => {
    const { core } = await showcase('groceries')
    // a phone 480 × 800 px, about 21.8 rem wide and 36.4 rem high at 22 px: the titled list, as the content, takes lines a twelfth of the workspace less the gaps
    history.replaceState(null, '', `${location.pathname}?window=480x800`)
    const host = mount(AppView, { core })
    await until(() => host.querySelector('.content [data-cell="title"]') !== null)
    await settle()
    // the base size is this renderer's default, 22 px, until a person sets another (UI-5.1)
    expect(getComputedStyle(document.documentElement).fontSize).toBe('22px')
    const stage = host.querySelector('.stage') as HTMLElement
    expect([stage.clientWidth, stage.clientHeight]).toEqual([480, 800])
    // the workspace is the window less the app's line of pane buttons, 2.5 rem (DS-23.31); a pane with one tab shows
    // no tab bar (DS-29.16)
    const workspace = 800 / 22 - 2.5
    const line = (workspace - 11) / 12
    const titled = host.querySelector('.content .grid') as HTMLElement
    near(box(host.querySelector('.content [data-cell="title"]') as HTMLElement, titled).height, 2 * line + 1, 'the title')
    near(box(host.querySelector('.content [data-cell="items"]') as HTMLElement, titled).height, 10 * line + 9, 'the items')
    near(box(host.querySelector('.content [data-fixed="add"]') as HTMLElement, titled).y, (11 * workspace) / 12, 'the button')
  })
})

describe('core-ui.md UI-4.1, UI-5.7, UI-4.10: asking again only past the range a part holds for, and falling back to a button', () => {
  it('UI-5.7: a window resized within the range a part holds for asks for nothing; past it, the part is asked for again', async () => {
    const { core } = await showcase('launch')
    const asked: number[] = []
    const content = core.ui.content.bind(core.ui)
    core.ui.content = async (address, open, size) => {
      asked.push(size?.width ?? -1)
      return content(address, open, size)
    }
    const host = mount(AppView, { core }, { width: '1300px' })
    const countdownCells = (): string[] => [...host.querySelectorAll(shownCells)].map((node) => (node as HTMLElement).dataset['cell'] as string)
    await until(() => countdownCells().join() === 'title,time', 8000)
    await settle()
    const first = asked.length
    // still from lg (64 rem), where the frame's sidebar is a quarter, and the workspace still at its 20 rem, so sm still
    // fits: the same part, so nothing is asked
    host.style.width = '1290px'
    await settle()
    expect(asked.length).toBe(first)
    // below sm: asked again, and drawn with the narrow layout
    host.style.width = '350px'
    await until(() => asked.length > first)
    await until(() => countdownCells().join() === 'time', 8000)
  })

  it('UI-4.10, DS-26.11, DS-23.27: an app that no threshold fits is drawn as its button, which opens it', async () => {
    const core = await fresh()
    const data = core.dataset
    const tall = await data.create('core:area-threshold', { '@name': 'tall', '@min_height': 200 }, definition)
    const app = (await data.read(core.ui.appId)) as NeuronInstance
    await data.update(app.id, app.rev, {
      '@to': {
        'core:string': { '@extends': 'core:to-string-template', '@expression': 'Tiny app' },
        'core:ui': responsive({ [tall.id]: { '@extends': 'core:ui-text', '@text': 'a tall app' } }),
        'core:ui-button': { '@text': '${core:string()}', '@click': { '@open': '${@}' } },
      },
    })
    const host = mount(AppView, { core }, { width: '400px' })
    await until(() => host.querySelector('.stage .ui-button') !== null)
    const button = host.querySelector('.stage .ui-button') as HTMLButtonElement
    expect([button.textContent?.trim(), button.disabled]).toEqual(['Tiny app', false])
  })
})

describe('dataset.md DS-23.46, DS-26.19, DS-23.54: a widget whose fields are longer than its content scrolls down', () => {
  it('its form takes the height it needs and scrolls, with the standard padding across and none down', async () => {
    const core = await fresh()
    const fields = Object.fromEntries(Array.from({ length: 30 }, (_, index) => [`field_${index}`, { '@extends': 'core:string', '@nullable': true }]))
    const kind = await core.dataset.create('core:widget', { '@name': 'Many', '@fields': fields }, definition)
    const one = await core.dataset.create(kind.id, { '@name': 'Many' })
    await core.ui.app({ width: 24, height: 20 })
    const workspace = (await core.ui.panes()).workspace!
    await core.dataset.runStep(workspace, { '@extends': '@navigate()', '@router': workspace, '@neuron': one.id })
    history.replaceState(null, '', `${location.pathname}?window=480x400`)
    const host = mount(AppView, { core }, {})
    const content = (): HTMLElement | undefined => [...host.querySelectorAll<HTMLElement>('[data-cell="content"]')].at(-1)
    await until(() => (content()?.querySelectorAll('input').length ?? 0) === 30, 8000)
    await settle()
    const scroller = content()!.querySelector('.grid') as HTMLElement
    const style = getComputedStyle(scroller)
    expect([style.overflowY, style.paddingTop, style.paddingBottom, style.paddingLeft]).toEqual(['auto', '0px', '0px', `${rem()}px`])
    // every field keeps its height: the form is longer than what one sees, and scrolls
    expect(content()!.querySelector<HTMLElement>('[data-cell="field_0"]')!.clientHeight).toBeGreaterThan(0)
    expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight)
    scroller.scrollTop = scroller.scrollHeight
    expect(scroller.scrollTop).toBeGreaterThan(0)
  })
})

describe('dataset.md DS-23.64, DS-23.32: a workspace on a wide window', () => {
  it('is never wider than 48 rem, centered across the window, the widget it shows within it', async () => {
    const core = await fresh()
    const note = await core.dataset.create('core:widget-note', { '@name': 'Wide', text: 'Hello' })
    await core.ui.app({ width: 100, height: 30 })
    const workspace = (await core.ui.panes()).workspace!
    await core.dataset.runStep(workspace, { '@extends': '@navigate()', '@router': workspace, '@neuron': note.id })
    history.replaceState(null, '', `${location.pathname}?window=2000x600`)
    const host = mount(AppView, { core }, {})
    await until(() => host.querySelector('.neuron-text') !== null, 8000)
    await settle()
    // the widget's top, the last: the frame has a top line of its own (DS-23.31)
    const widget = [...host.querySelectorAll<HTMLElement>('[data-cell="top"]')].at(-1)!.closest('.grid-frame') as HTMLElement
    const stage = host.querySelector('.stage') as HTMLElement
    const shown = box(widget, stage)
    near(shown.width, 48, 'the widget')
    near(shown.x, (2000 / rem() - 48) / 2, 'its left edge')
  })
})
