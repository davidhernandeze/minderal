import { createDataset, type Core } from '@minderal/core'
import { afterEach, describe, expect, it } from 'vitest'
import { createApp, nextTick, type App } from 'vue'
import AppView from '../src/renderer/AppView.vue'

/** Editing in the browser (dataset.md DS-18.9–18.11, DS-18.14, DS-23.19, core-ui.md UI-4.4, UI-4.5). */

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

async function until(check: () => boolean, timeout = 4000): Promise<void> {
  const started = performance.now()
  while (!check()) {
    if (performance.now() - started > timeout) throw new Error('timed out')
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

/** An app whose home is a person shown as a form, and whose header shows the person's text. */
async function setup(): Promise<{ core: Core; host: HTMLElement; ana: string }> {
  const core = await createDataset({ home: `minderal-app-test-${crypto.randomUUID()}` })
  cores.push(core)
  const person = await core.dataset.create(
    'core:neuron',
    { '@name': 'person', '@fields': { first_name: 'core:string', nickname: { '@extends': 'core:string', '@max': 8, '@nullable': true }, active: { '@extends': 'core:boolean', '@default': false } }, '@to': { 'core:string': 'first_name' } },
    definition,
  )
  const ana = await core.dataset.create(person.id, { first_name: 'Ana' })
  const app = await core.dataset.readSingleton('core:app')
  await core.dataset.update(app.id, app.rev, {
    '@home': ana.id,
    '@to': { 'core:ui': { '@extends': 'core:ui-grid', '@y_slots': 0, '@children': { title: { 'core:ui-text': { '@text': '${@home.core:string()}' } }, body: { '@order': 1, 'core:ui-content': { '@of': '${@home}' } } } } },
  })
  const host = document.createElement('div')
  host.style.width = '900px'
  document.body.append(host)
  const view = createApp(AppView, { core })
  view.mount(host)
  mounted.push({ app: view, host })
  return { core, host, ana: ana.id }
}

const input = (host: HTMLElement, label: string): HTMLInputElement => host.querySelector(`.stage input[aria-label="${label}"]`) as HTMLInputElement
const title = (host: HTMLElement): string => host.querySelector('.stage [data-cell="title"]')?.textContent?.trim() ?? ''

function type(field: HTMLInputElement, value: string): void {
  field.value = value
  field.dispatchEvent(new Event('input'))
  field.dispatchEvent(new Event('change'))
}

describe('editing in the browser', () => {
  it('DS-23.19, DS-18.7, DS-18.9, DS-18.14, DS-18.10: an input edits its field; the edit is marked and read everywhere; preview, save', async () => {
    const { core, host, ana } = await setup()
    await until(() => input(host, 'First Name') !== null && title(host) === 'Ana')
    type(input(host, 'First Name'), 'Ana María')
    // read as if stored, by every part: the header shows the edited text (DS-18.7)
    await until(() => title(host) === 'Ana María')
    await until(() => host.querySelector('.edits .unsaved')?.textContent === '1 unsaved edit')
    expect(input(host, 'First Name').closest('.input')?.classList.contains('edited')).toBe(true)
    // nothing is stored yet (DS-18.9)
    expect((await core.dataset.read(ana))?.values['first_name']?.value).toBe('Ana')
    const checkbox = input(host, 'Active')
    checkbox.checked = true
    checkbox.dispatchEvent(new Event('change'))
    await until(() => host.querySelector('.edits .unsaved')?.textContent === '2 unsaved edits')
    ;([...host.querySelectorAll('.edits button')].find((button) => button.textContent === 'Preview') as HTMLButtonElement).click()
    await until(() => host.querySelector('.edits .plan') !== null)
    expect(host.querySelector('.edits .plan')?.textContent).toContain('first_name: "Ana" → "Ana María"')
    ;([...host.querySelectorAll('.edits button')].find((button) => button.textContent === 'Save') as HTMLButtonElement).click()
    await until(() => host.querySelector('.edits .unsaved') === null)
    const saved = await core.dataset.read(ana)
    expect([saved?.values['first_name']?.value, saved?.values['active']?.value]).toEqual(['Ana María', true])
  })

  it('DS-18.9, UI-4.5: a refused value says why and leaves the content as it was; discarding drops every edit', async () => {
    const { host } = await setup()
    await until(() => input(host, 'Nickname') !== null)
    type(input(host, 'Nickname'), 'far too long a nickname')
    await until(() => host.querySelector('.stage .refused') !== null)
    expect(host.querySelector('.stage .refused')?.textContent).toContain('too_long')
    expect(host.querySelector('.edits')).toBeNull()
    type(input(host, 'First Name'), 'Anita')
    await until(() => title(host) === 'Anita')
    ;([...host.querySelectorAll('.edits button')].find((button) => button.textContent === 'Discard') as HTMLButtonElement).click()
    await until(() => title(host) === 'Ana')
    await nextTick()
    expect(input(host, 'First Name').value).toBe('Ana')
  })

  it('DS-18.11, UI-4.4: when a newer revision arrives, the instance adapts: edits to fields that changed give way and are reported, the rest are kept', async () => {
    const { core, host, ana } = await setup()
    await until(() => input(host, 'First Name') !== null)
    type(input(host, 'First Name'), 'Ana María')
    type(input(host, 'Nickname'), 'Anni')
    await until(() => host.querySelector('.edits .unsaved')?.textContent === '2 unsaved edits')
    // someone else changes the first name, and not the nickname
    const stored = (await core.dataset.read(ana))!
    await core.dataset.update(ana, stored.rev, { first_name: 'Ana L.' })
    await until(() => host.querySelector('.edits .message')?.textContent?.includes('first_name gave way') === true)
    await until(() => host.querySelector('.edits .unsaved')?.textContent === '1 unsaved edit')
    await until(() => title(host) === 'Ana L.' && input(host, 'Nickname').value === 'Anni')
  })
})
