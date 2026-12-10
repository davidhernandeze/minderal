import { createDataset, type Core } from '@minderal/core'
import { afterEach, describe, expect, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { createApp, type App } from 'vue'
import AppView from '../src/renderer/AppView.vue'

/**
 * A neuron text (dataset.md DS-23.65, DS-24.31): a person types a dot and a name, chooses from the list below it with
 * the keyboard, and the note holds a mark there, drawn as a link that opens the neuron in a new tab.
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

describe('dataset.md DS-23.65, DS-24.31: writing a mark', () => {
  it('a dot and a name list the neurons so named; Enter puts a link; Escape closes the list; a dot in a word lists none', async () => {
    const core = await createDataset({ home: `minderal-app-test-${crypto.randomUUID()}` })
    cores.push(core)
    const person = await core.dataset.create('core:widget-note', { '@name': 'David' })
    // a widget whose text is a neuron string, which a neuron text writes; a note's is markdown, which its editor writes
    const story = (await core.dataset.create('core:widget', { '@name': 'Story', '@fields': { text: { '@extends': 'core:neuron-string', '@nullable': true } } }, { as: 'definition' })).id
    const note = await core.dataset.create(story, { '@name': 'Plans' })
    await core.ui.app({ width: 80, height: 40 })
    const workspace = (await core.ui.panes()).workspace!
    await core.dataset.runStep(workspace, { '@extends': '@navigate()', '@router': workspace, '@neuron': note.id })
    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp(AppView, { core })
    app.mount(host)
    mounted.push({ app, host })
    const area = (): HTMLElement | null => host.querySelector('.neuron-text .area')
    await until(() => area() !== null)
    const options = (): string[] => [...host.querySelectorAll('.mentions [role=option]')].map((one) => one.textContent?.trim() ?? '')

    await userEvent.click(area()!)
    // a dot alone lists the neurons at once
    await userEvent.keyboard('Movies with .')
    await until(() => options().includes('David') && options().includes('Plans'))
    await userEvent.keyboard('Da')
    await until(() => options().length === 1)
    await until(() => options().includes('David'))
    expect(area()!.getAttribute('aria-activedescendant')).toMatch(/-0$/)
    await userEvent.keyboard('{Enter}')
    await until(() => host.querySelector('.mention') !== null)
    await userEvent.keyboard(' tonight')
    await until(() => (area()!.textContent ?? '').endsWith('tonight'))
    // the mark is where the dot was, saved
    await expect.poll(async () => (await core.dataset.read(note.id))?.stored.text, { timeout: 5000 }).toBe(`Movies with {{${person.id}}} tonight`)
    expect(host.querySelector('.mention')?.textContent).toBe('David')

    // a dot inside a word lists nothing; Escape closes the list and it stays closed while the word goes on
    await userEvent.keyboard(' file.Da')
    await new Promise((resolve) => setTimeout(resolve, 400))
    expect(options()).toEqual([])
    await userEvent.keyboard(' .Da')
    await until(() => options().length > 0)
    await userEvent.keyboard('{Escape}')
    await userEvent.keyboard('v')
    await new Promise((resolve) => setTimeout(resolve, 400))
    expect(options()).toEqual([])

    // a dot right after a link lists the neuron's fields, with their values; one chosen makes the link a reference
    // to it, which shows its value, highlighted
    await core.dataset.update(person.id, (await core.dataset.read(person.id))!.rev, { text: 'likes films' })
    await userEvent.keyboard(' with .Da')
    await until(() => options().includes('David'))
    await userEvent.keyboard('{Enter}')
    await until(() => host.querySelectorAll('.mention').length === 2)
    await userEvent.keyboard('.')
    await until(() => options().length > 0)
    expect(options()).toEqual(['Textlikes films'])
    await userEvent.keyboard('{Enter}')
    await until(() => host.querySelector('.mention.reference') !== null)
    expect(host.querySelector('.mention.reference')?.textContent).toBe('likes films')
    expect(host.querySelector('.mention.reference')?.getAttribute('title')).toBe('David · Text')
    await expect.poll(async () => (await core.dataset.read(note.id))?.stored.text, { timeout: 5000 }).toMatch(new RegExp(`with \\{\\{${person.id}\\.text\\}\\}$`))

    // a relation is listed as a field that names a neuron: chosen, its neuron takes the link's place, and a dot after
    // it lists that neuron's fields in turn
    const personKind = (await core.dataset.create('core:widget', { '@name': 'Person', '@fields': { friend: { '@extends': 'core:neuron', '@nullable': true }, email: { '@extends': 'core:string', '@nullable': true } } }, { as: 'definition' })).id
    const carla = await core.dataset.create(personKind, { '@name': 'Carla', email: 'carla@example.com' })
    const beto = await core.dataset.create(personKind, { '@name': 'Beto', friend: carla.id })
    await core.dataset.create(personKind, { '@name': 'Ana', friend: beto.id })
    await userEvent.keyboard(' and .Ana')
    await until(() => options().includes('Ana'))
    await userEvent.keyboard('{Enter}')
    await until(() => [...host.querySelectorAll('.mention')].some((one) => one.textContent === 'Ana'))
    await userEvent.keyboard('.')
    await until(() => options().length > 0)
    expect(options()).toEqual(['Friend→ Beto', 'Email'])
    // a dot typed at once, while the link is still being put, lists the new neuron's fields as soon as it is drawn
    await userEvent.keyboard('{Enter}.')
    await until(() => [...host.querySelectorAll('.mention')].some((one) => one.textContent === 'Beto'))
    await until(() => options().includes('Friend→ Carla'))
    expect(options()).toEqual(['Friend→ Carla', 'Email'])
    await userEvent.keyboard('fr')
    await until(() => options().length === 1)
    await userEvent.keyboard('{Enter}')
    await until(() => [...host.querySelectorAll('.mention')].some((one) => one.textContent === 'Carla'))
    await userEvent.keyboard('.em')
    await until(() => options().includes('Emailcarla@example.com'))
    await userEvent.keyboard('{Enter}')
    await until(() => [...host.querySelectorAll('.mention.reference')].some((one) => one.textContent === 'carla@example.com'))
    await expect.poll(async () => (await core.dataset.read(note.id))?.stored.text, { timeout: 5000 }).toMatch(new RegExp(`and \\{\\{${carla.id}\\.email\\}\\}$`))

    // the link opens the neuron in a new tab of the pane in focus
    const tabs = (await core.ui.panes()).panes[0]!.tabs.length
    await userEvent.click(host.querySelector('.mention')!)
    await expect.poll(async () => (await core.ui.panes()).panes[0]!.tabs.length, { timeout: 5000 }).toBe(tabs + 1)
  })

  it('a dot and @ list the fields of the neuron it edits; one chosen is a reference to it', async () => {
    const core = await createDataset({ home: `minderal-app-test-${crypto.randomUUID()}` })
    cores.push(core)
    const contact = (await core.dataset.create('core:widget', { '@name': 'Contact', '@fields': { email: { '@extends': 'core:string', '@nullable': true }, story: { '@extends': 'core:neuron-string', '@nullable': true } } }, { as: 'definition' })).id
    const ana = await core.dataset.create(contact, { '@name': 'Ana', email: 'ana@example.com' })
    await core.ui.app({ width: 80, height: 40 })
    const workspace = (await core.ui.panes()).workspace!
    await core.dataset.runStep(workspace, { '@extends': '@navigate()', '@router': workspace, '@neuron': ana.id })
    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp(AppView, { core })
    app.mount(host)
    mounted.push({ app, host })
    const area = (): HTMLElement | null => host.querySelector('.neuron-text .area')
    await until(() => area() !== null)
    const options = (): string[] => [...host.querySelectorAll('.mentions [role=option]')].map((one) => one.textContent?.trim() ?? '')

    await userEvent.click(area()!)
    await userEvent.keyboard('Write to .@')
    await until(() => options().length > 0)
    expect(options()).toEqual(['Emailana@example.com'])
    await userEvent.keyboard('em{Enter}')
    await until(() => host.querySelector('.mention.reference') !== null)
    expect(host.querySelector('.mention.reference')?.textContent).toBe('ana@example.com')
    await expect.poll(async () => (await core.dataset.read(ana.id))?.stored.story, { timeout: 5000 }).toBe(`Write to {{${ana.id}.email}}`)
    // the email changes while the person still writes here: the reference shows it, and what they write stays
    await userEvent.keyboard(' now')
    await until(() => (area()!.textContent ?? '').endsWith('now'))
    await core.dataset.update(ana.id, (await core.dataset.read(ana.id))!.rev, { email: 'ana@new.example' })
    await until(() => host.querySelector('.mention.reference')?.textContent === 'ana@new.example')
    expect(document.activeElement).toBe(area())
    await userEvent.keyboard('!')
    await until(() => (area()!.textContent ?? '').endsWith('now!'))
  })
})
