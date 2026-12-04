import { createDataset, type Core } from '@minderal/core'
import { afterEach, describe, expect, it } from 'vitest'
import { createApp, type App } from 'vue'
import AppView from '../src/renderer/AppView.vue'

/** Editing in the browser: inputs save as a person goes (dataset.md DS-23.19, DS-23.61, core-ui.md UI-4.4). */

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

/** An app whose home is a person, a widget, shown as the form of its fields (DS-26.21). */
async function setup(): Promise<{ core: Core; host: HTMLElement; ana: string }> {
  const core = await createDataset({ home: `minderal-app-test-${crypto.randomUUID()}` })
  cores.push(core)
  const person = await core.dataset.create(
    'core:widget',
    {
      '@name': 'person',
      '@fields': { first_name: 'core:string', nickname: { '@extends': 'core:string', '@max': 8, '@nullable': true }, active: { '@extends': 'core:boolean', '@default': false } },
    },
    definition,
  )
  const ana = await core.dataset.create(person.id, { '@name': 'Ana', first_name: 'Ana' })
  const app = await core.dataset.readSingleton('core:app')
  await core.dataset.update(app.id, app.rev, { 'core:neuron': ana.id })
  const host = document.createElement('div')
  host.style.width = '900px'
  host.style.height = '700px'
  document.body.append(host)
  const view = createApp(AppView, { core })
  view.mount(host)
  mounted.push({ app: view, host })
  return { core, host, ana: ana.id }
}

/** An input, by what it is read as: the field it edits (DS-26.21). */
const input = (host: HTMLElement, label: string): HTMLInputElement => host.querySelector(`.stage input[aria-label="${label}"]`) as HTMLInputElement

function type(field: HTMLInputElement, value: string): void {
  field.dispatchEvent(new Event('focus'))
  field.value = value
  field.dispatchEvent(new Event('input'))
}

describe('editing in the browser', () => {
  it('DS-23.19, DS-23.61: an input saves its field as a person goes: a check at once, what is written a moment after they stop', async () => {
    const { core, host, ana } = await setup()
    await until(() => input(host, 'First name') !== null, 8000)
    const stored = async (field: string) => (await core.dataset.read(ana))?.values[field]?.value
    type(input(host, 'First name'), 'Ana María')
    // not at once: a moment after the person stops
    expect(await stored('first_name')).toBe('Ana')
    await expect.poll(async () => stored('first_name'), { timeout: 3000 }).toBe('Ana María')
    const checkbox = input(host, 'Active')
    checkbox.checked = true
    checkbox.dispatchEvent(new Event('change'))
    await expect.poll(async () => stored('active'), { timeout: 3000 }).toBe(true)
    // leaving the input saves what waits at once; an emptied text is null
    type(input(host, 'Nickname'), 'Anni')
    input(host, 'Nickname').dispatchEvent(new Event('blur'))
    await expect.poll(async () => stored('nickname'), { timeout: 1000 }).toBe('Anni')
    type(input(host, 'Nickname'), '')
    input(host, 'Nickname').dispatchEvent(new Event('blur'))
    await expect.poll(async () => stored('nickname'), { timeout: 1000 }).toBe(null)
  })

  it('DS-18.9, UI-4.5: a refused value says why and leaves what is stored as it was', async () => {
    const { core, host, ana } = await setup()
    await until(() => input(host, 'Nickname') !== null, 8000)
    type(input(host, 'Nickname'), 'far too long a nickname')
    input(host, 'Nickname').dispatchEvent(new Event('blur'))
    await until(() => host.querySelector('.stage .refused') !== null)
    expect(host.querySelector('.stage .refused')?.textContent).toContain('too_long')
    expect((await core.dataset.read(ana))?.values['nickname']?.value).toBe(null)
  })

  it('UI-4.4: a write elsewhere comes into an input a person is not writing in', async () => {
    const { core, host, ana } = await setup()
    await until(() => input(host, 'First name') !== null, 8000)
    const stored = (await core.dataset.read(ana))!
    await core.dataset.update(ana, stored.rev, { first_name: 'Ana L.' })
    await until(() => input(host, 'First name').value === 'Ana L.')
  })
})
