import { createDataset, type Core } from '@minderal/core'
import { afterEach, describe, expect, it } from 'vitest'
import { createApp, type App } from 'vue'
import AppView from '../src/renderer/AppView.vue'

/** Events that run functions in the browser (dataset.md DS-23.24, §24; core-ui.md UI-4.7). */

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

async function until(check: () => boolean | Promise<boolean>, timeout = 4000): Promise<void> {
  const started = performance.now()
  while (!(await check())) {
    if (performance.now() - started > timeout) throw new Error('timed out')
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

/** §24's staff desk as the app's home: a list of employees, each with a Mark button. */
async function setup(input = false) {
  const core = await createDataset({ home: `minderal-app-test-${crypto.randomUUID()}` })
  cores.push(core)
  const data = core.dataset
  const employee = await data.create('core:neuron', { '@name': 'employee', '@fields': { name: 'core:string', marked: { '@extends': 'core:boolean', '@default': false } }, '@to': { 'core:string': 'name' } }, definition)
  const notification = await data.create('core:neuron', { '@name': 'notification', '@fields': { text: 'core:string', at: 'core:timestamp' }, '@to': { 'core:string': 'text' } }, definition)
  const desk = await data.create(
    'core:neuron',
    {
      '@name': 'staff desk',
      '@fields': { employees: { '@extends': 'core:list', '@items_extend': employee.id }, notifications: { '@extends': 'core:list', '@items_extend': notification.id } },
      '@to': {
        'core:ui': 'core:ui-list()',
        'core:ui-list': {
          '@of': '${employees}',
          '@each': 'employee',
          'core:ui-row': {
            ...(input ? { name: { '@extends': 'core:ui-text-input', '@order': 1, '@value': '${employee.name}' } } : {}),
            'core:ui-row-options': { '@order': 2, 'core:ui-button': { '@text': 'Mark', '@click': 'mark()' } },
          },
        },
      },
      '@functions': {
        mark: {
          '@fields': { employee: employee.id },
          '@report': '${employee} was marked',
          '@steps': [
            { '@extends': '@check()', '@that': { 'employee.marked': false }, '@message': 'Already marked' },
            { '@extends': 'employee.@set()', '@values': { marked: true } },
            { '@extends': 'notifications.@add_new()', '@values': { text: '${employee} was marked', at: '${@now}' } },
            { '@extends': 'employee.@log()', '@message': 'Marked' },
          ],
        },
      },
    },
    definition,
  )
  const employees = await data.create('core:list', { '@items_extend': employee.id })
  const notifications = await data.create('core:list', { '@items_extend': notification.id })
  const front = await data.create(desk.id, { employees: employees.id, notifications: notifications.id })
  const ana = await data.create(employee.id, { name: 'Ana' })
  const bo = await data.create(employee.id, { name: 'Bo', marked: true })
  await data.add(employees.id, ana.id)
  await data.add(employees.id, bo.id)
  const app = await data.readSingleton('core:app')
  await data.update(app.id, app.rev, { '@home': front.id, '@to': { 'core:ui': { '@extends': 'core:ui-grid', '@y_slots': 0, '@children': { body: { 'core:ui-content': { '@of': '${@home}' } } } } } })
  const host = document.createElement('div')
  host.style.width = '900px'
  document.body.append(host)
  const view = createApp(AppView, { core })
  view.mount(host)
  mounted.push({ app: view, host })
  return { core, host, ana: ana.id, bo: bo.id, notifications: notifications.id }
}

const buttons = (host: HTMLElement): HTMLButtonElement[] => [...host.querySelectorAll('.stage button')].filter((button) => button.textContent?.trim() === 'Mark') as HTMLButtonElement[]

describe('events run functions', () => {
  it('DS-23.24, DS-24.21, UI-4.7: the Mark button marks the employee of its row, adds a notification, logs it, and shows the report', async () => {
    const { core, host, ana, notifications } = await setup()
    await until(() => buttons(host).length === 2)
    expect(buttons(host).every((button) => !button.disabled)).toBe(true)
    buttons(host)[0]!.click()
    await until(() => host.querySelector('.runs .report')?.textContent?.includes('Ana was marked') === true)
    expect((await core.dataset.read(ana))?.values['marked']?.value).toBe(true)
    expect((await core.dataset.items(notifications)).items).toHaveLength(1)
    expect(typeof (await core.dataset.read(ana))?.stored['@logs']).toBe('string')
  })

  it('DS-24.17: a run that fails writes nothing, and says why', async () => {
    const { core, host, bo, notifications } = await setup()
    await until(() => buttons(host).length === 2)
    buttons(host)[1]!.click()
    await until(() => host.querySelector('.runs .report.failed') !== null)
    expect(host.querySelector('.runs .report')?.textContent).toContain('Already marked')
    expect((await core.dataset.items(notifications)).items).toHaveLength(0)
    expect((await core.dataset.read(bo))?.stored['@logs']).toBeUndefined()
  })

  it('UI-4.7, DS-24.15: before it runs on a neuron with unsaved edits, it asks; saving runs it on the saved neuron', async () => {
    const { core, host, ana } = await setup(true)
    await until(() => buttons(host).length === 2 && host.querySelector('.stage input') !== null)
    const field = host.querySelector('.stage input') as HTMLInputElement
    field.value = 'Ana López'
    field.dispatchEvent(new Event('input'))
    field.dispatchEvent(new Event('change'))
    await until(() => host.querySelector('.edits .unsaved') !== null)
    buttons(host)[0]!.click()
    await until(() => host.querySelector('.runs')?.textContent?.includes('unsaved edits') === true)
    // nothing ran yet
    expect((await core.dataset.read(ana))?.values['marked']?.value).toBe(false)
    ;([...host.querySelectorAll('.runs button')].find((button) => button.textContent?.includes('Save and run')) as HTMLButtonElement).click()
    await until(() => host.querySelector('.runs .report')?.textContent?.includes('Ana López was marked') === true)
    const read = (await core.dataset.read(ana))!
    expect([read.values['name']?.value, read.values['marked']?.value]).toEqual(['Ana López', true])
  })
})
