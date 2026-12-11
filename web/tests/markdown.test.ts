import { createDataset, type Core } from '@minderal/core'
import { afterEach, describe, expect, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { createApp, type App } from 'vue'
import AppView from '../src/renderer/AppView.vue'

/**
 * The markdown editor (dataset.md DS-23.78, §30; core-ui.md §8): a note's text, typed in a text box over the same text
 * drawn as it reads; the keys of DS-30.9; marks drawn as chips; links and marks opened with Ctrl or ⌘ and a click.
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
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

async function noteOpen(values: Record<string, unknown> = {}, definition = 'core:widget-note'): Promise<{ core: Core; host: HTMLElement; note: string }> {
  const core = await createDataset({ home: `minderal-app-test-${crypto.randomUUID()}` })
  cores.push(core)
  const note = (await core.dataset.create(definition, { '@name': 'Trip', ...values })).id
  await core.ui.app({ width: 80, height: 40 })
  const workspace = (await core.ui.panes()).workspace!
  await core.dataset.runStep(workspace, { '@extends': '@navigate()', '@router': workspace, '@neuron': note })
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(AppView, { core })
  app.mount(host)
  mounted.push({ app, host })
  await until(() => host.querySelector('.markdown textarea') !== null)
  return { core, host, note }
}

describe('core-ui.md §8, dataset.md DS-23.78, DS-30.5, DS-30.9: the markdown editor', () => {
  it('UI-8.1, UI-8.2, UI-8.3: draws each line as it reads over the text typed, each character in its place; Enter goes on with a list, pairs close', async () => {
    const { core, host, note } = await noteOpen()
    const box = host.querySelector<HTMLTextAreaElement>('.markdown textarea')!
    const lines = (): HTMLElement[] => [...host.querySelectorAll<HTMLElement>('.markdown .view > .line')]
    await userEvent.click(box)
    // Enter on the empty item ends the list, the line left for what follows
    await userEvent.keyboard('# Packing{Enter}- passport{Enter}a *charger{End}{Enter}{Enter}see https://x.org and `npm i`')
    await expect.poll(async () => (await core.dataset.read(note))?.stored.text, { timeout: 5000 }).toBe('# Packing\n- passport\n- a *charger*\nsee https://x.org and `npm i`')
    await until(() => lines().length === 4)
    // what is drawn is what is typed, line by line
    expect(lines().map((line) => line.textContent)).toEqual(box.value.split('\n').map((line) => (line === '' ? '' : line)))
    expect(lines().map((line) => line.className)).toEqual(['line heading h1', 'line item', 'line item', 'line text'])
    expect(lines()[2]!.querySelector('i')?.textContent).toBe('charger')
    expect(lines()[3]!.querySelector<HTMLElement>('.u')?.dataset.href).toBe('https://x.org')
    expect(lines()[3]!.querySelector('code')?.textContent).toBe('npm i')
    // the text box lays out as the drawing does: the same font and the same lines
    const drawn = getComputedStyle(host.querySelector('.markdown .view')!)
    const typed = getComputedStyle(box)
    expect([typed.fontFamily, typed.fontSize, typed.lineHeight, typed.whiteSpace]).toEqual([drawn.fontFamily, drawn.fontSize, drawn.lineHeight, drawn.whiteSpace])
    // Tab nests the item under the one above; a line moves with Alt and an arrow
    box.setSelectionRange(box.value.indexOf('- a'), box.value.indexOf('- a'))
    await userEvent.keyboard('{Tab}')
    await until(() => box.value.includes('\n  - a *charger*'))
    await userEvent.keyboard('{Alt>}{ArrowUp}{/Alt}')
    await until(() => box.value.startsWith('# Packing\n  - a *charger*\n- passport'))
  })

  it('UI-8.4, UI-8.5: a mark is a chip of the neuron it names, as wide as it is written, and shows the mark while the caret is in it', async () => {
    const { core, host, note } = await noteOpen()
    const ana = (await core.dataset.create('core:widget-note', { '@name': 'Ana', text: 'likes films' })).id
    const box = host.querySelector<HTMLTextAreaElement>('.markdown textarea')!
    const options = (): string[] => [...host.querySelectorAll('.markdown .marks [role=option]')].map((one) => one.textContent?.trim() ?? '')
    await userEvent.click(box)
    await userEvent.keyboard('Call .An')
    await until(() => options().includes('Ana'))
    await userEvent.keyboard('{Enter}')
    await expect.poll(async () => (await core.dataset.read(note))?.stored.text, { timeout: 5000 }).toBe(`Call {{${ana}}}`)
    const mark = (): HTMLElement | null => host.querySelector('.markdown .mark')
    await until(() => mark()?.querySelector('.chip')?.textContent === 'Ana')
    // as wide as the mark written: what follows it stays where the text box has it
    expect(mark()!.firstChild?.textContent).toBe(`{{${ana}}}`)
    expect(mark()!.classList.contains('raw')).toBe(false)
    box.setSelectionRange(8, 8)
    box.dispatchEvent(new Event('select'))
    await until(() => mark()!.classList.contains('raw'))
    // a dot right after it lists its fields; one chosen reads that field
    box.setSelectionRange(box.value.length, box.value.length)
    await userEvent.keyboard('.')
    await until(() => options().includes('Textlikes films'))
    await userEvent.keyboard('{Enter}')
    await expect.poll(async () => (await core.dataset.read(note))?.stored.text, { timeout: 5000 }).toBe(`Call {{${ana}.text}}`)
    await until(() => host.querySelector('.markdown .mark .chip.reference')?.textContent === 'likes films')
    // Ctrl and a click opens the neuron in a new tab
    const tabs = (await core.ui.panes()).panes[0]!.tabs.length
    box.setSelectionRange(7, 7)
    box.dispatchEvent(new MouseEvent('click', { ctrlKey: true, bubbles: true }))
    await expect.poll(async () => (await core.ui.panes()).panes[0]!.tabs.length, { timeout: 5000 }).toBeGreaterThan(tabs)
  })

  it('UI-8.7, UI-8.8: a heading folds its section out of the text box and back, the text the same; the fold is kept on this device', async () => {
    const text = '# A\none\ntwo\n# B\nthree'
    const { core, host, note } = await noteOpen({ text })
    const box = host.querySelector<HTMLTextAreaElement>('.markdown textarea')!
    const toggles = (): HTMLButtonElement[] => [...host.querySelectorAll<HTMLButtonElement>('.markdown .gutter .toggle')]
    await until(() => toggles().length === 2)
    // no line numbers until they are switched on
    expect(host.querySelector('.markdown .gutter .number')).toBeNull()
    await userEvent.click(box)
    toggles()[0]!.click()
    await until(() => box.value === '# A\n# B\nthree')
    await until(() => host.querySelector('.markdown .view .more')?.textContent === '  ⋯ 2 lines')
    // typing under a folded heading keeps what it folds: the text is the text box with the fold put back
    box.setSelectionRange(box.value.length, box.value.length)
    await userEvent.keyboard('!')
    await expect.poll(async () => (await core.dataset.read(note))?.stored.text, { timeout: 5000 }).toBe(`${text}!`)
    // the fold is the widget's on this device: a new editor of it shows it folded
    const app = mounted.at(-1)!
    app.app.unmount()
    const again = createApp(AppView, { core })
    again.mount(app.host)
    app.app = again
    await until(() => host.querySelector<HTMLTextAreaElement>('.markdown textarea')?.value === '# A\n# B\nthree!')
    // opened again, the text box holds it all
    host.querySelector<HTMLButtonElement>('.markdown .gutter .toggle.closed')!.click()
    await until(() => host.querySelector<HTMLTextAreaElement>('.markdown textarea')?.value === `${text}!`)
  })

  it('DS-30.9: Tab and Shift+Tab indent and outdent any line, the caret kept in the text', async () => {
    const { host } = await noteOpen({ text: 'plain' })
    const box = host.querySelector<HTMLTextAreaElement>('.markdown textarea')!
    await userEvent.click(box)
    box.setSelectionRange(2, 2)
    await userEvent.keyboard('{Tab}')
    await until(() => box.value === '  plain')
    expect([document.activeElement === box, box.selectionStart]).toEqual([true, 4])
    await userEvent.keyboard('{Shift>}{Tab}{/Shift}')
    await until(() => box.value === 'plain')
    expect(document.activeElement).toBe(box)
  })

  it('UI-8.9: the bar, on top, indents and moves the caret\'s line, sizes the text, and switches line numbers, the caret kept in the text', async () => {
    const { host } = await noteOpen({ text: '- a\n- b' })
    const box = host.querySelector<HTMLTextAreaElement>('.markdown textarea')!
    const button = (label: string): HTMLButtonElement => host.querySelector<HTMLButtonElement>(`.markdown .bar [aria-label="${label}"]`)!
    // on top of the text
    const bar = host.querySelector('.markdown .bar')!
    expect(bar.compareDocumentPosition(host.querySelector('.markdown .body')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await userEvent.click(box)
    box.setSelectionRange(box.value.length, box.value.length)
    await userEvent.keyboard('{ArrowLeft}{ArrowRight}')
    await until(() => !button('Indent').disabled)
    await userEvent.click(button('Indent'))
    await until(() => box.value === '- a\n  - b')
    expect(document.activeElement).toBe(box)
    await userEvent.click(button('Move line up'))
    await until(() => box.value === '  - b\n- a')
    // line numbers, a two-state button
    const numbers = button('Line numbers')
    expect(numbers.getAttribute('aria-pressed')).toBe('false')
    await userEvent.click(numbers)
    await until(() => host.querySelectorAll('.markdown .gutter .number').length === 2)
    expect(button('Line numbers').getAttribute('aria-pressed')).toBe('true')
    // a step larger
    const before = parseFloat(getComputedStyle(box).fontSize)
    await userEvent.click(button('Larger text'))
    await until(() => parseFloat(getComputedStyle(box).fontSize) > before)
  })

  it('UI-8.10: a markdown widget saves its text to sections, one per heading, by its event; it reads them back whole', async () => {
    const { core, host, note } = await noteOpen({}, 'core:widget-markdown')
    const box = host.querySelector<HTMLTextAreaElement>('.markdown textarea')!
    await userEvent.click(box)
    await userEvent.keyboard('Packing{Enter}# Day 1{Enter}fly')
    const sections = async (): Promise<unknown[]> => {
      const list = (await core.dataset.read(note))?.values['core:list']?.value
      if (typeof list !== 'string') return []
      const page = await core.dataset.children(list)
      return Promise.all(page.items.map(async (item) => (await core.dataset.read(item.id))?.stored['core:markdown']))
    }
    await expect.poll(sections, { timeout: 5000 }).toEqual(['Packing', '# Day 1\nfly'])
    // folds of it are kept too
    await until(() => host.querySelectorAll('.markdown .gutter .toggle').length === 1)
    host.querySelector<HTMLButtonElement>('.markdown .gutter .toggle')!.click()
    await until(() => box.value === 'Packing\n# Day 1')
    await new Promise((resolve) => setTimeout(resolve, 300))
    const app = mounted.at(-1)!
    app.app.unmount()
    const again = createApp(AppView, { core })
    again.mount(app.host)
    app.app = again
    await until(() => host.querySelector<HTMLTextAreaElement>('.markdown textarea')?.value === 'Packing\n# Day 1')
  })

  it('UI-8.10: a save never shows the text from before it, and the scroll stays where it is', async () => {
    const { core, host, note } = await noteOpen({}, 'core:widget-markdown')
    const long = Array.from({ length: 80 }, (_, index) => `line ${index}`).join('\n')
    expect((await core.dataset.runStep(note, { '@extends': 'set_markdown()', text: long, base: '' })).ok).toBe(true)
    const editor = (): HTMLTextAreaElement => host.querySelector<HTMLTextAreaElement>('.markdown textarea')!
    await until(() => editor()?.value === long)
    await userEvent.click(editor())
    await userEvent.keyboard('{Control>}{End}{/Control}')
    // what scrolls, scrolled to the end
    const scrolling: HTMLElement[] = []
    for (let at: HTMLElement | null = editor(); at !== null; at = at.parentElement) if (at.scrollHeight > at.clientHeight + 1) scrolling.push(at)
    expect(scrolling.length).toBeGreaterThan(0)
    for (const one of scrolling) one.scrollTop = one.scrollHeight
    const before = scrolling.map((one) => one.scrollTop)
    await userEvent.keyboard(' at 9')
    // every frame until the save is long done: what the box shows, and where it is scrolled
    const seen = new Set<string>()
    const scrolled = new Set<string>()
    const end = performance.now() + 2500
    await new Promise<void>((resolve) => {
      const look = (): void => {
        seen.add(editor().value)
        scrolled.add(JSON.stringify(scrolling.map((one) => one.scrollTop)))
        if (performance.now() < end) requestAnimationFrame(look)
        else resolve()
      }
      look()
    })
    expect([...seen]).toEqual([`${long} at 9`])
    expect([...scrolled]).toEqual([JSON.stringify(before)])
  })

  it('UI-8.10: what another person saves while one writes is merged in, and comes in once nothing waits (DS-30.14)', async () => {
    const { core, host, note } = await noteOpen({}, 'core:widget-markdown')
    const box = host.querySelector<HTMLTextAreaElement>('.markdown textarea')!
    const text = async (): Promise<string> => {
      const list = (await core.dataset.read(note))?.values['core:list']?.value
      if (typeof list !== 'string') return ''
      const page = await core.dataset.children(list)
      return (await Promise.all(page.items.map(async (item) => (await core.dataset.read(item.id))?.stored['core:markdown']))).join('\n')
    }
    await userEvent.click(box)
    await userEvent.keyboard('# Day 1{Enter}fly{Enter}# Day 2{Enter}rest')
    await expect.poll(text, { timeout: 5000 }).toBe('# Day 1\nfly\n# Day 2\nrest')
    // the list made by the first save, the editor is drawn again
    const editor = (): HTMLTextAreaElement => host.querySelector<HTMLTextAreaElement>('.markdown textarea')!
    await until(() => editor().value === '# Day 1\nfly\n# Day 2\nrest')
    // this person writes in Day 1; before it is saved, another changes Day 2
    await userEvent.click(editor())
    await userEvent.keyboard('{Control>}{End}{/Control}{ArrowUp}{ArrowUp}{End} at 9')
    expect((await core.dataset.runStep(note, { '@extends': 'set_markdown()', text: '# Day 1\nfly\n# Day 2\nsleep', base: '# Day 1\nfly\n# Day 2\nrest' })).ok).toBe(true)
    await expect.poll(text, { timeout: 5000 }).toBe('# Day 1\nfly at 9\n# Day 2\nsleep')
    await until(() => editor().value === '# Day 1\nfly at 9\n# Day 2\nsleep', 5000)
  })
})
