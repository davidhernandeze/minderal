import { createDataset, joinDataset, type Core, type Element, type NeuronInstance } from '@minderal/core'
import { afterEach, describe, expect, inject, it } from 'vitest'
import { createApp, h, nextTick, provide, ref, type App } from 'vue'
import { HarnessCluster } from '../../core/tests/support/harness.js'
import { rendererKey } from '../src/renderer/context'
import AppView from '../src/renderer/AppView.vue'
import ElementView from '../src/renderer/ElementView.vue'
import { drawnAs } from '../src/renderer/registry'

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

  it('UI-4.4–4.6, DS-23.31, DS-29.7, DS-29.3: the app opens a widget from its home, goes back, and keeps what is open on this device', async () => {
    const core = await fresh()
    const data = core.dataset
    const home = (await data.read(core.ui.appId))?.stored['core:neuron'] as string
    const note = (await data.runStep(home, { '@extends': 'add_widget()', definition: 'core:widget-note' })).result as unknown as string
    await data.update(note, (await data.read(note))!.rev, { '@name': 'Shopping', text: 'Milk' })
    let host = mount(AppView, { core })
    const area = (): string => (host.querySelector('textarea') as HTMLTextAreaElement | null)?.value ?? ''
    const row = (): HTMLElement | null => host.querySelector('.row.clickable')
    await until(() => row()?.textContent?.includes('Shopping') === true, 8000)
    row()!.click()
    await until(() => area() === 'Milk', 8000)
    // what a workspace shows is kept on this device: a new page shows it still
    mounted.splice(0).forEach(({ app: one, host: node }) => {
      one.unmount()
      node.remove()
    })
    host = mount(AppView, { core })
    await until(() => area() === 'Milk', 8000)
    // Home goes back to the home
    ;(host.querySelector('.bar button') as HTMLButtonElement).click()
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
})
