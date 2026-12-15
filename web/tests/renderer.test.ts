import { createDataset, joinDataset, type Core, type Element, type NeuronInstance } from '@minderal/core'
import { afterEach, describe, expect, inject, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { createApp, h, nextTick, provide, ref, type App } from 'vue'
import { HarnessCluster } from '../../core/tests/support/harness.js'
import { rendererKey } from '../src/renderer/context'
import AppView from '../src/renderer/AppView.vue'
import ElementView from '../src/renderer/ElementView.vue'
import { drawnAs } from '../src/renderer/registry'
import { homeOf, opened } from './opened'

/**
 * The renderer draws what the core works out (core-ui.md §1, §3, §4), in Chromium. Each test mounts its
 * components on a fresh page node and a fresh dataset.
 */

const definition = { as: 'definition' } as const
const cores: Core[] = []
const mounted: { app: App; host: HTMLElement }[] = []

afterEach(async () => {
  for (const { app, host } of mounted.splice(0)) {
    app.unmount()
    host.remove()
  }
  await Promise.all(cores.splice(0).map(async (core) => core.close()))
})

async function fresh(): Promise<Core> {
  const core = await createDataset({ home: `minderal-app-test-${crypto.randomUUID()}` })
  cores.push(core)
  return core
}

function mount(component: Parameters<typeof createApp>[0], props: Record<string, unknown> = {}): HTMLElement {
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(component, props)
  app.mount(host)
  mounted.push({ app, host })
  return host
}

/** One element, drawn inside the renderer's context. */
function draw(core: Core, element: Element, opened: string[] = []): HTMLElement {
  return mount({
    setup() {
      provide(rendererKey, { core, open: ref<string | null>(null), openNeuron: (id: string) => opened.push(id) })
      return () => h(ElementView, { element })
    },
  })
}

async function settle(): Promise<void> {
  for (let round = 0; round < 5; round += 1) {
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

/**
 * Clicks what `find` gives until `done`: a redraw may replace a button just as it is clicked. It clicks again only after
 * half a second, as a person might: clicking faster than a part is drawn keeps asking for it, each answer superseded.
 */
async function clickUntil(find: () => HTMLElement | undefined | null, done: () => boolean, timeout = 10_000): Promise<void> {
  let last = -Infinity
  await until(() => {
    if (done()) return true
    if (performance.now() - last > 500) {
      find()?.click()
      last = performance.now()
    }
    return false
  }, timeout)
}

async function until(check: () => boolean, timeout = 4000): Promise<number> {
  const started = performance.now()
  while (!check()) {
    if (performance.now() - started > timeout) throw new Error('timed out')
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  return performance.now() - started
}

describe('core-ui.md §3 safe rendering', () => {
  it('T2, UI-3.1: every payload is drawn as its literal text, and the sentinel never runs', async () => {
    const core = await fresh()
    let ran = false
    ;(window as unknown as Record<string, unknown>)['x'] = () => {
      ran = true
    }
    const payloads = ['"); x()//', '${constructor.constructor("x()")()}', '{{7*7}}', '<script>x()</script>', '<img src=x onerror=x()>', 'javascript:x()']
    const kind = await core.dataset.create(
      'core:neuron',
      {
        '@fields': { name: 'core:string', note: 'core:string', tags: { '@extends': 'core:inline-list', '@items_extend': 'core:string', '@max_items': 10 } },
        '@to': { 'core:string': 'name', 'core:ui-grid-row': { 'core:ui-text': { '@text': '${name}' }, note: { '@extends': 'core:ui-flag', '@order': 1, '@text': '${note}' }, go: { '@extends': 'core:ui-button', '@order': 2, '@text': '${name}', '@click': 'run()' } } },
      },
      definition,
    )
    for (const payload of payloads) {
      const one = await core.dataset.create(kind.id, { name: payload, note: payload, tags: [payload] })
      const row = draw(core, (await core.ui.element(one.id, 'core:ui-grid-row')).element)
      const form = draw(core, (await core.ui.element(one.id, 'core:ui-form')).element)
      await settle()
      expect([...row.querySelectorAll('.text, .flag, .ui-button')].map((node) => node.textContent?.trim())).toEqual([payload, payload, payload])
      expect([...form.querySelectorAll('input[type=text]')].map((node) => (node as HTMLInputElement).value)).toEqual([payload, payload])
      // nothing a value holds became markup
      expect(row.querySelectorAll('script, img, b').length + form.querySelectorAll('script, img, b').length).toBe(0)
    }
    expect(ran).toBe(false)
    delete (window as unknown as Record<string, unknown>)['x']
  })

  it('UI-3.2: a URL is followed only on the schemes https, http and mailto', async () => {
    const core = await fresh()
    const hrefs: (string | null)[] = []
    // a custom text that shows the value it is given (DS-23.14)
    const link = await core.dataset.create('core:ui-text', { '@text': '${@}' }, definition)
    for (const value of ['https://example.com/a', 'mailto:ana@example.com', 'javascript:x()', 'data:text/html,<b>x</b>']) {
      const element = (await core.ui.element({ kind: 'value', value, type: 'core:url' }, link.id)).element
      const host = draw(core, element)
      await settle()
      hrefs.push(host.querySelector('a')?.getAttribute('href') ?? null)
      expect(host.textContent?.trim()).toBe(value)
    }
    expect(hrefs).toEqual(['https://example.com/a', 'mailto:ana@example.com', null, null])
  })
})

describe('core-ui.md §1 and §4 drawing', () => {
  it('UI-1.1–1.4, UI-4.1–4.3: elements of a custom UI are drawn as the nearest supported one, and the rest as the generic element', async () => {
    const core = await fresh()
    const data = core.dataset
    const card = await data.create('core:ui-grid-row', { '@children': { 'core:ui-text': { '@text': '${core:string()}' }, tick: { '@extends': 'core:ui-icon', '@order': 1, '@icon': 'check', '@text': 'checked' } } }, definition)
    const kind = await data.create('core:neuron', { '@fields': { name: 'core:string' }, '@to': { 'core:string': 'name', 'core:ui': {} } }, definition)
    const one = await data.create(kind.id, { name: 'Ada' })
    const element = (await core.ui.element(one.id, card.id)).element
    expect(drawnAs(element)).toBe('core:ui-grid-row')
    const host = draw(core, element)
    await settle()
    // children in their order; an icon is given to assistive technology as what it is read as
    expect([...host.querySelectorAll('.text, svg')].map((node) => (node.tagName === 'svg' ? node.getAttribute('aria-label') : node.textContent))).toEqual(['Ada', 'checked'])
    expect(host.querySelector('svg')?.getAttribute('aria-label')).toBe('checked')
    // core:ui itself is drawn by nothing here: the generic element says this core UI cannot display it
    const plain = draw(core, (await core.ui.element(one.id)).element)
    await settle()
    expect(plain.querySelector('.generic')?.textContent).toContain('cannot display core:ui')
  })

  it('UI-4.8, DS-3.16: what was left out may be shown without stopping the rest; an unresolved neuron offers its fix', async () => {
    const core = await fresh()
    const data = core.dataset
    const kind = await data.create('core:neuron', { '@fields': { name: 'core:string' }, '@to': { 'core:string': 'name', 'core:ui-grid-row': { 'core:ui-text': { '@text': '${name}' }, save: { '@text': 'Save' } } } }, definition)
    const host = draw(core, (await core.ui.element((await data.create(kind.id, { name: 'Bo' })).id, 'core:ui-grid-row')).element)
    await settle()
    expect(host.querySelector('.text')?.textContent).toBe('Bo')
    ;(host.querySelector('.left-out') as HTMLButtonElement).click()
    await settle()
    expect(host.querySelector('.left-out-list')?.textContent).toContain('required (DS-23.13)')
    // a deleted definition: the element says so and offers to restore it
    const gone = await data.create('core:neuron', { '@fields': { name: 'core:string' } }, definition)
    const orphan = await data.create(gone.id, { name: 'Ori' })
    const { rawDocuments } = await import('@minderal/core/testing')
    const raw = await rawDocuments(core).get(gone.id)
    await rawDocuments(core).put({ ...raw, _id: gone.id, '@deleted_at': '2026-11-27T00:00:00.000Z' })
    const generic = draw(core, (await core.ui.element(orphan.id)).element)
    await settle()
    expect(generic.textContent).toContain('was deleted')
    ;(generic.querySelector('button') as HTMLButtonElement).click()
    await until(() => true)
    await expect.poll(async () => (await data.read(gone.id))?.deleted, { timeout: 3000 }).toBe(false)
  })

  it('UI-4.4–4.6, DS-23.31, DS-29.7, DS-29.3: the app opens a widget from Home, goes back, and keeps what is open on this device', async () => {
    const core = await fresh()
    const data = core.dataset
    const home = await homeOf(core)
    const note = (await data.runStep(home, { '@extends': 'add_widget()' })).result as unknown as string
    await data.runStep(note, { '@extends': '@set()', '@values': { '@extends': 'core:widget-note', '@shaped': true } })
    await data.update(note, (await data.read(note))!.rev, { '@name': 'Shopping', text: 'Milk' })
    await opened(core, home)
    let host = mount(AppView, { core })
    const area = (): string => host.querySelector<HTMLTextAreaElement>('.markdown textarea')?.value ?? ''
    const row = (): HTMLElement | null => host.querySelector('.row.clickable')
    await until(() => row()?.textContent?.includes('Shopping') === true, 8000)
    await clickUntil(row, () => area() === 'Milk')
    // what a workspace shows is kept on this device: a new page shows it still
    mounted.splice(0).forEach(({ app: one, host: node }) => {
      one.unmount()
      node.remove()
    })
    host = mount(AppView, { core })
    await until(() => area() === 'Milk', 8000)
    // navigating back to Home (DS-29.7)
    const workspace = (await core.ui.panes()).workspace!
    await data.runStep(workspace, { '@extends': '@navigate()', '@router': workspace, '@neuron': home })
    await until(() => row() !== null && area() === '', 8000)
    // a write to a neuron a part read asks for it again
    await data.update(note, (await data.read(note))!.rev, { '@name': 'Groceries' })
    await until(() => row()?.textContent?.includes('Groceries') === true, 8000)
  })

  it('UI-4.4: a write on another node, as the Media box node makes, re-renders the browser within the notice window', async () => {
    const cluster = await HarnessCluster.start()
    const box = 'def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d70'
    const living = 'data:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d71'
    const at = '2026-11-27T00:00:00.000Z'
    await cluster.put(box, {
      '@name': 'Speaker',
      '@created_at': at,
      '@fields': { room: 'core:string', playing: { '@extends': 'core:string', '@nullable': true } },
      '@to': { 'core:string': { '@extends': 'core:to-string-template', '@expression': 'Speaker, ${room}' }, 'core:ui-grid-row': { playing: { '@extends': 'core:ui-flag', '@order': 1, '@text': '${playing}' } } },
    })
    await cluster.put(living, { '@extends': box, '@created_at': at, room: 'Living room', playing: 'Morning radio' })
    const browser = await joinDataset(cluster.endpoint, { home: `minderal-app-test-${crypto.randomUUID()}`, storage: { engine: 'local' } })
    cores.push(browser)
    await expect.poll(async () => (await browser.dataset.read(living)) !== undefined, { timeout: 8000 }).toBe(true)
    // a list of the speakers on this browser, each by its text and what it plays
    const speakers = await browser.dataset.create('core:list', {})
    await browser.dataset.add(speakers.id, living)
    const panel = await browser.dataset.create('core:neuron', {
      '@fields': { speakers: 'core:list' },
      speakers: speakers.id,
      '@to': { 'core:ui': 'core:ui-grid-list()', 'core:ui-grid-list': { '@of': '${speakers}', 'core:ui-grid-row': { 'core:ui-text': { '@text': '${core:string()}' }, playing: { '@extends': 'core:ui-flag', '@order': 1, '@text': '${playing}' } } } },
    })
    const host = draw(browser, (await browser.ui.element(panel.id)).element)
    const row = (): string => [...host.querySelectorAll('.row .text, .row .flag')].map((node) => node.textContent?.trim()).join(' | ')
    await until(() => row() === 'Speaker, Living room | Morning radio', 8000)
    const stored = await cluster.get(living)
    await cluster.put(living, { ...stored, playing: 'Evening jazz' })
    const elapsed = await until(() => row() === 'Speaker, Living room | Evening jazz', 4000)
    // the notice window: a notice is sent 100 ms after a write, and the member pulls what it names
    expect(elapsed).toBeLessThan(1500)
    expect(inject('runtime')).toBe('browser')
  })
})

describe('trees (dataset.md DS-23.23)', () => {
  it('draws the first nodes; opening one shows its branches and what it shows open, and closing hides them', async () => {
    const core = await fresh()
    const data = core.dataset
    const draft = await data.create('core:neuron', { '@name': 'topic', '@fields': { name: 'core:string' }, '@to': { 'core:string': 'name', 'core:ui-tree-row': { 'core:ui-text': { '@text': '${name}' } } } }, definition)
    const topic = await data.update(draft.id, draft.rev, { '@fields': { name: 'core:string', under: { '@extends': draft.id, '@nullable': true } } })
    const root = await data.create(topic.id, { name: 'Science' })
    await data.create(topic.id, { name: 'Physics', under: root.id })
    await data.create(topic.id, { name: 'Biology', under: root.id })
    const map = await data.create('core:neuron', {
      '@fields': { top: topic.id },
      top: root.id,
      '@to': { 'core:ui': { '@extends': 'core:ui-tree', '@of': '${top}', '@each': 'node', '@branches': { '@inverse': 'under' }, 'core:ui-expanded': { 'core:ui-text': { '@text': 'about ${node}' } } } },
    })
    const host = draw(core, (await core.ui.element(map.id)).element)
    await until(() => host.querySelectorAll('[role=treeitem]').length === 1)
    expect(host.querySelector('[role=treeitem]')?.textContent).toContain('Science')
    expect(host.textContent).not.toContain('Physics')
    ;(host.querySelector('.toggle') as HTMLButtonElement).click()
    await until(() => host.textContent?.includes('Physics') === true && host.textContent.includes('about Science'))
    expect([...host.querySelectorAll('[role=group] [role=treeitem]')].map((one) => one.textContent?.includes('Physics') || one.textContent?.includes('Biology'))).toEqual([true, true])
    expect(host.querySelector('[role=treeitem]')?.getAttribute('aria-expanded')).toBe('true')
    ;(host.querySelector('.toggle') as HTMLButtonElement).click()
    await until(() => host.textContent?.includes('Physics') === false)
  })

  it('DS-29.16: with more than one pane, each shows its tabs; closing the only tab of one closes that pane', async () => {
    const core = await fresh()
    await core.ui.app({ width: 80, height: 40 })
    const host = mount(AppView, { core })
    await until(() => (host.textContent ?? '') !== '')
    await settle()
    // one pane with one tab: no tab bar
    expect(host.querySelectorAll('[role=tablist]').length).toBe(0)
    await core.dataset.runStep(core.ui.appId, { '@extends': 'add_pane()' })
    await until(() => host.querySelectorAll('[role=tablist]').length === 2)
    const closes = host.querySelectorAll<HTMLButtonElement>('.tabs .close')
    expect(closes.length).toBe(2)
    closes[1]!.click()
    await until(() => host.querySelectorAll('[role=tablist]').length === 0)
    expect((await core.ui.panes()).panes).toHaveLength(1)
    await settle()
  })

  it('UI-4.12: switching fast between two tabs, one on the start page and one on a widget, never shows that a part was not found', { timeout: 60_000 }, async () => {
    const core = await fresh()
    const home = await homeOf(core)
    const trip = (await core.dataset.runStep(home, { '@extends': 'add_widget()' })).result as unknown as string
    await core.dataset.runStep(trip, { '@extends': '@set()', '@values': { '@name': 'Trip', '@shaped': true } })
    await core.ui.app({ width: 80, height: 40 })
    const panes = await core.ui.panes()
    await core.dataset.runStep(panes.panes[0]!.id, { '@extends': 'add_tab()' })
    const second = (await core.ui.panes()).workspace!
    await core.dataset.runStep(second, { '@extends': '@navigate()', '@router': second, '@neuron': trip })
    const host = mount(AppView, { core })
    await until(() => host.querySelectorAll('[role=tab]').length === 2, 10_000)
    const seen: string[] = []
    const watching = new MutationObserver(() => {
      if (host.textContent?.includes('nothing at that address') === true) seen.push('nothing at that address')
    })
    watching.observe(host, { subtree: true, childList: true, characterData: true })
    for (let i = 0; i < 40; i += 1) {
      host.querySelectorAll<HTMLButtonElement>('[role=tab]')[i % 2]?.click()
      await new Promise((resolve) => setTimeout(resolve, i % 4 === 0 ? 0 : 25 + (i % 3) * 35))
    }
    await new Promise((resolve) => setTimeout(resolve, 1500))
    watching.disconnect()
    expect(seen).toEqual([])
    await settle()
  })

  it('DS-23.58, DS-23.66: an icon button is its text and a UI icon, no border, in the icon colors: at rest, under the pointer, on', async () => {
    const core = await fresh()
    await opened(core, await homeOf(core))
    const host = mount(AppView, { core })
    const plus = (): HTMLButtonElement | null => host.querySelector('.icon-button[aria-label="New widget"]')
    await until(() => plus() !== null)
    const button = plus()!
    expect(button.querySelector('.text')?.textContent).toBe('+')
    expect(button.querySelector('svg')?.getAttribute('data-icon')).toBe('widget')
    // solid, in tones of the color it stands in
    expect([...button.querySelectorAll('svg *')].every((shape) => [shape.getAttribute('fill'), shape.getAttribute('stroke')].includes('currentColor'))).toBe(true)
    const style = getComputedStyle(button)
    expect(style.borderStyle).toBe('none')
    const colorOf = (name: string): string => {
      const probe = document.createElement('span')
      probe.style.color = `var(${name})`
      button.parentElement!.append(probe)
      const color = getComputedStyle(probe).color
      probe.remove()
      return color
    }
    expect(style.color).toBe(colorOf('--icon'))
    button.classList.add('on')
    expect(getComputedStyle(button).color).toBe(colorOf('--icon-on'))
    await settle()
  })

  it('DS-23.61: a saved input never shows the value from before the save', async () => {
    const core = await fresh()
    const kind = (await core.dataset.create('core:widget', { '@name': 'Card', '@fields': { email: { '@extends': 'core:string', '@nullable': true }, notes: { '@extends': 'core:string', '@multiline': true, '@nullable': true } } }, definition)).id
    const card = await core.dataset.create(kind, { '@name': 'Mine', email: 'old@x.org', notes: 'old notes' })
    await core.ui.app({ width: 80, height: 40 })
    const workspace = (await core.ui.panes()).workspace!
    await core.dataset.runStep(workspace, { '@extends': '@navigate()', '@router': workspace, '@neuron': card.id })
    const host = mount(AppView, { core })
    const input = (): HTMLInputElement => host.querySelector<HTMLInputElement>('input.box.bare')!
    const area = (): HTMLTextAreaElement => host.querySelector<HTMLTextAreaElement>('textarea.area.bare')!
    await until(() => input() !== null && area() !== null)
    /** What a box shows every frame until its save is long done. */
    const watched = async (box: () => HTMLInputElement | HTMLTextAreaElement): Promise<string[]> => {
      const seen = new Set<string>()
      const end = performance.now() + 2500
      await new Promise<void>((resolve) => {
        const look = (): void => {
          seen.add(box().value)
          if (performance.now() < end) requestAnimationFrame(look)
          else resolve()
        }
        look()
      })
      return [...seen]
    }
    await userEvent.click(input())
    input().select()
    await userEvent.keyboard('new@x.org')
    expect(await watched(input)).toEqual(['new@x.org'])
    expect((await core.dataset.read(card.id))?.stored['email']).toBe('new@x.org')
    await userEvent.click(area())
    area().select()
    await userEvent.keyboard('new notes')
    expect(await watched(area)).toEqual(['new notes'])
    expect((await core.dataset.read(card.id))?.stored['notes']).toBe('new notes')
    await settle()
  })

  it('UI-9.3: a place is set to where the device is, once the browser allows it; refused, it says so', async () => {
    const core = await fresh()
    const kind = (await core.dataset.create('core:widget', { '@name': 'Spot', '@fields': { 'core:location': { '@nullable': true } } }, definition)).id
    const spot = await core.dataset.create(kind, { '@name': 'Mine' })
    await core.ui.app({ width: 80, height: 40 })
    const workspace = (await core.ui.panes()).workspace!
    await core.dataset.runStep(workspace, { '@extends': '@navigate()', '@router': workspace, '@neuron': spot.id })
    // the browser's position, as a person who allows it, then refuses it, gives it
    let allowed = true
    const original = Object.getOwnPropertyDescriptor(Navigator.prototype, 'geolocation')
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: (found: PositionCallback, failed: PositionErrorCallback) =>
          allowed ? found({ coords: { latitude: -12.0463741234, longitude: -77.0427929876 } } as GeolocationPosition) : failed({ code: 1, PERMISSION_DENIED: 1 } as GeolocationPositionError),
      },
    })
    try {
      const host = mount(AppView, { core })
      const button = (): HTMLButtonElement | null => host.querySelector('button[aria-label="Use current location"]')
      await until(() => button() !== null)
      button()!.click()
      await expect.poll(async () => (await core.dataset.read(spot.id))?.stored['core:location'], { timeout: 5000 }).toEqual({ lat: -12.046374, lng: -77.042793 })
      await until(() => host.querySelector<HTMLInputElement>('.line input')?.value === '-12.046374, -77.042793')
      allowed = false
      button()!.click()
      await until(() => host.querySelector('.refused')?.textContent?.includes('Location not allowed') === true)
      await settle()
    } finally {
      delete (navigator as unknown as Record<string, unknown>)['geolocation']
      if (original !== undefined) Object.defineProperty(Navigator.prototype, 'geolocation', original)
    }
  })

  it('DS-21.29, DS-23.61: a day of every year is a month and a day chosen apart, saved once both are; the days are those of the month', async () => {
    const core = await fresh()
    const kind = (await core.dataset.create('core:widget', { '@name': 'Friend', '@fields': { birthday: { '@extends': 'core:year-date', '@nullable': true } } }, definition)).id
    const friend = await core.dataset.create(kind, { '@name': 'Ana' })
    await core.ui.app({ width: 80, height: 40 })
    const workspace = (await core.ui.panes()).workspace!
    await core.dataset.runStep(workspace, { '@extends': '@navigate()', '@router': workspace, '@neuron': friend.id })
    const host = mount(AppView, { core })
    const month = (): HTMLSelectElement | null => host.querySelector('.year-date select[aria-label="Month"]')
    const day = (): HTMLSelectElement | null => host.querySelector('.year-date select[aria-label="Day"]')
    await until(() => month() !== null && day() !== null)
    // a month alone saves nothing; February has its 29 days
    await userEvent.selectOptions(month()!, '02')
    expect(day()!.options.length).toBe(30)
    expect((await core.dataset.read(friend.id))?.stored['birthday'] ?? null).toBeNull()
    await userEvent.selectOptions(day()!, '29')
    await expect.poll(async () => (await core.dataset.read(friend.id))?.stored['birthday'], { timeout: 5000 }).toBe('02-29')
    // another month keeps the day it has
    await userEvent.selectOptions(month()!, '07')
    await expect.poll(async () => (await core.dataset.read(friend.id))?.stored['birthday'], { timeout: 5000 }).toBe('07-29')
    await userEvent.selectOptions(day()!, '31')
    await expect.poll(async () => (await core.dataset.read(friend.id))?.stored['birthday'], { timeout: 5000 }).toBe('07-31')
    // a month of fewer days leaves the day to choose again, saving nothing until it is
    await userEvent.selectOptions(month()!, '04')
    await until(() => day()!.value === '' && day()!.options.length === 31)
    expect((await core.dataset.read(friend.id))?.stored['birthday']).toBe('07-31')
    await userEvent.selectOptions(day()!, '02')
    await expect.poll(async () => (await core.dataset.read(friend.id))?.stored['birthday'], { timeout: 5000 }).toBe('04-02')
    // none chosen empties it
    await userEvent.selectOptions(month()!, '')
    await expect.poll(async () => (await core.dataset.read(friend.id))?.stored['birthday'] ?? null, { timeout: 5000 }).toBeNull()
    await settle()
  })

  it('DS-23.62: the picker is a searchable dropdown of what it may name, narrowed as one writes; Create makes one of that name and chooses it', async () => {
    const core = await fresh()
    const kind = (await core.dataset.create('core:widget', { '@name': 'Card', '@fields': { link: { '@extends': 'core:widget-note', '@nullable': true } } }, definition)).id
    const card = await core.dataset.create(kind, { '@name': 'Mine' })
    await core.dataset.create('core:widget-note', { '@name': 'Shopping' })
    await core.dataset.create('core:widget-note', { '@name': 'Travel' })
    await core.ui.app({ width: 80, height: 40 })
    const workspace = (await core.ui.panes()).workspace!
    await core.dataset.runStep(workspace, { '@extends': '@navigate()', '@router': workspace, '@neuron': card.id })
    const host = mount(AppView, { core })
    // in a widget's form, a small button that opens its choices (DS-26.21), its search box at the top of the list
    await until(() => host.querySelector('.picker .action') !== null)
    const action = host.querySelector('.picker .action') as HTMLButtonElement
    expect(action.textContent?.trim()).toBe('Choose')
    expect(host.querySelector('.picker > .dropdown .search')).toBeNull()
    action.click()
    await until(() => document.querySelector('.picker-options .search') !== null)
    const search = document.querySelector('.picker-options .search') as HTMLInputElement
    await until(() => document.activeElement === search)
    const options = (): string[] => [...document.querySelectorAll('.picker-options .option')].map((one) => one.textContent?.trim() ?? '')
    await until(() => options().length === 2)
    expect(options()).toEqual(expect.arrayContaining(['Shopping', 'Travel']))
    // over everything, under its button: nothing of the layout covers it
    const list = document.querySelector('.picker-options') as HTMLElement
    const at = list.getBoundingClientRect()
    expect(list.contains(document.elementFromPoint(at.x + at.width / 2, at.y + 8))).toBe(true)
    expect(Math.abs(at.top - action.getBoundingClientRect().bottom)).toBeLessThan(10)
    // narrowed as one writes, and Create last
    await userEvent.type(search, 'Groc')
    await until(() => options().length === 0)
    expect(document.querySelector('.picker-options .create')?.textContent).toBe('Create “Groc”')
    ;(document.querySelector('.picker-options .create') as HTMLElement).click()
    await until(() => host.querySelector('.picker .target') !== null)
    const named = (await core.dataset.read(card.id))?.stored.link as string
    expect((await core.dataset.read(named))?.stored).toMatchObject({ '@extends': 'core:widget-note', '@name': 'Groc' })
    expect(host.querySelector('.picker .target')?.textContent).toContain('Groc')
    // something named: its button changes it
    expect((host.querySelector('.picker .action') as HTMLButtonElement).textContent?.trim()).toBe('Change')
    await settle()
  })

  it('DS-28.7: Add field opens the field editor over the workspace, its name in focus; Add with no name adds a field keyed by its type; a required relation to a folder, created on the spot, is added', { timeout: 60_000 }, async () => {
    const core = await fresh()
    const task = await core.dataset.create('core:widget-task', { title: 'Call' })
    await core.ui.app({ width: 80, height: 40 })
    const workspace = (await core.ui.panes()).workspace!
    await core.dataset.runStep(workspace, { '@extends': '@navigate()', '@router': workspace, '@neuron': task.id })
    const host = mount(AppView, { core })
    const button = (text: string): HTMLButtonElement | undefined => [...host.querySelectorAll<HTMLButtonElement>('button')].find((one) => one.textContent?.trim() === text)
    await until(() => button('Add field') !== undefined)
    button('Add field')!.click()
    // over the workspace, its name in focus
    await until(() => host.querySelector('.modal, [role="dialog"]') !== null && document.activeElement?.classList.contains('box') === true)
    // Add with no name: a text keyed by its type (DS-24.30), which the form reads as Text
    button('Add')!.click()
    await expect.poll(async () => (await core.dataset.read(task.id))?.stored['@fields'], { timeout: 5000 }).toEqual({ 'core:string': { '@max': 1000, '@nullable': true } })
    await until(() => host.querySelector('[role="dialog"], .modal') === null)
    await until(() => [...host.querySelectorAll('.text')].some((one) => one.textContent?.trim() === 'Text'))
    // again, its name in focus: a name, Relation to, Folder, Required
    button('Add field')!.click()
    await until(() => host.querySelector('.modal, [role="dialog"]') !== null && document.activeElement?.classList.contains('box') === true)
    await userEvent.keyboard('Shelf')
    await until(() => button('Relation to') !== undefined)
    await clickUntil(() => button('Relation to'), () => button('Relation to')?.classList.contains('chosen') === true && button('Folder') !== undefined)
    await clickUntil(() => button('Folder'), () => button('Folder')?.classList.contains('chosen') === true)
    const required = [...host.querySelectorAll<HTMLLabelElement>('label.check')].find((one) => one.textContent?.includes('Required'))!
    required.querySelector('input')!.click()
    // its value: a folder, made on the spot from a name
    await until(() => host.querySelector('[role="dialog"] .picker .search, .modal .picker .search') !== null)
    const search = host.querySelector('[role="dialog"] .picker .search, .modal .picker .search') as HTMLInputElement
    search.focus()
    await userEvent.type(search, 'Books')
    await until(() => document.querySelector('.picker-options .create') !== null)
    ;(document.querySelector('.picker-options .create') as HTMLElement).click()
    await until(() => host.querySelector('[role="dialog"] .picker .target, .modal .picker .target') !== null)
    button('Add')!.click()
    await expect.poll(async () => (await core.dataset.read(task.id))?.stored['@fields'], { timeout: 5000 }).toEqual({ 'core:string': { '@max': 1000, '@nullable': true }, shelf: { '@extends': 'core:widget-folder', '@label': 'Shelf' } })
    const shelf = (await core.dataset.read(task.id))?.stored['shelf'] as string
    expect((await core.dataset.read(shelf))?.stored).toMatchObject({ '@extends': 'core:widget-folder', '@name': 'Books' })
    await until(() => host.querySelector('[role="dialog"], .modal') === null)
    await settle()
  })

  it('DS-28.9: + on Home opens a new widget, its name in focus, What is?, Skip and the ready-made kinds; a name and Enter keep it empty; Note makes a note', { timeout: 60_000 }, async () => {
    const core = await fresh()
    const home = await homeOf(core)
    await opened(core, home)
    const host = mount(AppView, { core })
    const shows = async () => (await core.dataset.read((await core.ui.panes()).workspace!))?.values['core:data-neuron-id']?.value as string
    const add = async (): Promise<string> => {
      await until(() => host.querySelector('.icon-button[aria-label="New widget"]') !== null)
      ;(host.querySelector('.icon-button[aria-label="New widget"]') as HTMLButtonElement).click()
      await until(() => document.activeElement?.classList.contains('box') === true)
      await expect.poll(async () => (await core.dataset.read(await shows()))?.extends).toBe('core:widget-preset')
      return shows()
    }
    const widget = await add()
    // What is?, then Skip first and the ready-made kinds, in one flex
    const kinds = (): string[] => [...host.querySelectorAll('.flex .ui-button')].map((one) => one.textContent?.trim() ?? '')
    await until(() => kinds().includes('Note'))
    expect(host.textContent).toContain('What is?')
    expect(kinds()).toEqual(['Skip', 'Folder', 'Markdown', 'Note'])
    // still in focus once they show; "Unnamed", with the widget icon, until it has a name
    expect(document.activeElement?.classList.contains('box')).toBe(true)
    expect(host.querySelector('.title-input .box')?.getAttribute('placeholder')).toBe('Unnamed')
    // a name and Enter: the empty widget of that name, shaped, still open, What is? gone
    await userEvent.keyboard('Groceries{Enter}')
    await expect.poll(async () => (await core.dataset.read(widget))?.stored, { timeout: 5000 }).toMatchObject({ '@extends': 'core:widget-preset', '@name': 'Groceries', '@shaped': true })
    await until(() => !host.textContent?.includes('What is?'))
    expect(await shows()).toBe(widget)
    // another, made a note: what the person writes next goes in its text
    ;(host.querySelector('.icon-click, .crumb') as HTMLElement | null)?.blur()
    await core.dataset.runStep((await core.ui.panes()).workspace!, { '@extends': '@navigate()', '@router': (await core.ui.panes()).workspace!, '@neuron': home })
    const note = await add()
    await until(() => kinds().includes('Note'))
    await clickUntil(() => [...host.querySelectorAll<HTMLButtonElement>('.flex .ui-button')].find((one) => one.textContent?.trim() === 'Note'), () => host.querySelector('.markdown') !== null)
    expect((await core.dataset.read(note))?.stored).toMatchObject({ '@extends': 'core:widget-note', '@shaped': true })
    await settle()
  })

  it('DS-28.14, DS-28.15: a note shows its kind as a chip; Consolidate opens the editor, its fields by definition, and makes it a Person', { timeout: 60_000 }, async () => {
    const core = await fresh()
    const ana = await core.dataset.create('core:widget-note', { '@name': 'Ana' })
    await core.dataset.runStep(ana.id, { '@extends': '@add_field()', '@name': 'Email', '@kind': 'text' })
    await core.ui.app({ width: 80, height: 40 })
    const workspace = (await core.ui.panes()).workspace!
    await core.dataset.runStep(workspace, { '@extends': '@navigate()', '@router': workspace, '@neuron': ana.id })
    const host = mount(AppView, { core })
    const chips = (): string[] => [...host.querySelectorAll('[data-cell="kinds"] .chips .chip')].map((one) => one.textContent?.trim() ?? '')
    await until(() => chips().length === 1, 10_000)
    expect(chips()).toEqual(['Note'])
    const button = (text: string, within: ParentNode = host): HTMLButtonElement | undefined => [...within.querySelectorAll<HTMLButtonElement>('button')].find((one) => one.textContent?.trim() === text)
    await clickUntil(() => button('Consolidate'), () => host.querySelector('.consolidation') !== null)
    // its parents, and its fields by definition: Email the new one's, Note's text locked
    const dialog = host.querySelector('[role=dialog]')!
    expect([...dialog.querySelectorAll('.parents .chip')].map((one) => one.textContent?.trim())).toEqual(['Note'])
    expect([...dialog.querySelectorAll('.group')].map((one) => [one.querySelector('.name')?.textContent?.replace('🔒', '').trim(), [...one.querySelectorAll('.row .field')].map((row) => row.textContent?.trim())])).toEqual([
      ['New definition', ['Email']],
      ['Note', ['Text']],
    ])
    await until(() => document.activeElement?.classList.contains('box') === true)
    await userEvent.keyboard('Person')
    await clickUntil(() => button('Consolidate', host.querySelector('[role=dialog]') ?? host), () => host.querySelector('[role=dialog]') === null)
    await until(() => chips().join(',') === 'Person,Note', 10_000)
    const person = (await core.dataset.read(ana.id))?.stored['@extends'] as string
    expect((await core.dataset.read(person))?.stored).toMatchObject({ '@name': 'Person', '@extends': 'core:widget-note' })
    await settle()
  })

  it('DS-23.67, DS-28.10: a click on a widget\'s icon opens the icon selector over its workspace; a search narrows it, a click sets the icon', async () => {
    const core = await fresh()
    const note = await core.dataset.create('core:widget-note', { '@name': 'Pets' })
    await core.ui.app({ width: 80, height: 40 })
    const workspace = (await core.ui.panes()).workspace!
    await core.dataset.runStep(workspace, { '@extends': '@navigate()', '@router': workspace, '@neuron': note.id })
    const host = mount(AppView, { core })
    await until(() => host.querySelector('.icon-click[aria-label="Change icon"]') !== null)
    ;(host.querySelector('.icon-click[aria-label="Change icon"]') as HTMLButtonElement).click()
    // over the whole panel of its workspace, as a modal, its search in focus
    await until(() => host.querySelector('.icon-selector') !== null)
    const selector = host.querySelector('.icon-selector') as HTMLElement
    expect(getComputedStyle(selector).position).toBe('absolute')
    const panel = selector.parentElement!.getBoundingClientRect()
    expect([selector.getBoundingClientRect().width, selector.getBoundingClientRect().height]).toEqual([panel.width, panel.height])
    expect(panel.width).toBeLessThan(window.innerWidth + 1)
    await until(() => document.activeElement?.classList.contains('search') === true)
    const names = (): string[] => [...document.querySelectorAll('.icon-selector .icon')].map((one) => one.getAttribute('data-icon') ?? '')
    expect(names()).toEqual(expect.arrayContaining(['note', 'cat', 'bird', 'laptop', 'phone', 'house', 'office', 'person', 'people']))
    // each is the picture alone, with no background
    expect(getComputedStyle(document.querySelector('.icon-selector .icon')!).backgroundColor).toBe('rgba(0, 0, 0, 0)')
    await userEvent.keyboard('animals')
    await until(() => names().join() === 'cat,bird,dog,fish,rabbit,turtle,butterfly')
    ;(document.querySelector('.icon-selector .icon[data-icon="cat"]') as HTMLButtonElement).click()
    await until(() => document.querySelector('.icon-selector') === null)
    await expect.poll(async () => (await core.dataset.read(note.id))?.stored['@icon'], { timeout: 5000 }).toBe('cat')
    await until(() => host.querySelector('.icon-click svg[data-icon="cat"]') !== null)
    await settle()
  })
})
