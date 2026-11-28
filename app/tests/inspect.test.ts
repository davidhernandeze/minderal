import { createDataset, type Core } from '@minderal/core'
import { afterEach, describe, expect, it } from 'vitest'
import { createApp, type App, type Component } from 'vue'
import CopyPane from '../src/inspect/CopyPane.vue'
import ParsePane from '../src/inspect/ParsePane.vue'

/**
 * Inspect for phase 11 (dataset.md §19, DS-14.19, DS-14.22): the playground parses any input into any definition and
 * shows the keys it went through; the copy marks outdated and theoretical values and previews an update's effect.
 */

const cores: Core[] = []
const mounted: { app: App; host: HTMLElement }[] = []
const definition = { as: 'definition' } as const

afterEach(async () => {
  for (const { app, host } of mounted.splice(0)) {
    app.unmount()
    host.remove()
  }
  for (const core of cores.splice(0)) await core.close()
})

async function until(check: () => boolean | Promise<boolean>, timeout = 4000): Promise<void> {
  const started = performance.now()
  while (!(await check())) {
    if (performance.now() - started > timeout) throw new Error('timed out')
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

async function fresh(): Promise<Core> {
  const core = await createDataset({ home: `minderal-app-test-${crypto.randomUUID()}` })
  cores.push(core)
  return core
}

function mount(component: Component, core: Core): HTMLElement {
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(component, { core })
  app.mount(host)
  mounted.push({ app, host })
  return host
}

function choose(select: HTMLSelectElement, value: string): void {
  select.value = value
  select.dispatchEvent(new Event('change'))
}

describe('Inspect: parsing and changing types', () => {
  it('§19: the playground parses an input into a definition, and lists the keys it went through', async () => {
    const core = await fresh()
    const empty = await core.dataset.create('core:neuron', { '@name': 'empty_employee', '@fields': { name: 'core:string' } }, definition)
    const employee = await core.dataset.create(
      'core:neuron',
      { '@name': 'employee', '@fields': { name: 'core:string' }, '@to': { 'core:string': 'name' }, '@from': { 'core:string': { '@extends': 'core:parse-into-field', '@field': 'name', '@returns': [empty.id] }, [empty.id]: {} } },
      definition,
    )
    const host = mount(ParsePane, core)
    await until(() => host.querySelector(`select option[value="${employee.id}"]`) !== null)
    choose(host.querySelector('select') as HTMLSelectElement, employee.id)
    await until(() => host.querySelector('pre.ok')?.textContent?.includes('"Ana"') === true)
    expect([...host.querySelectorAll('.keys li')].map((item) => item.textContent?.trim())).toEqual(['core:string', 'empty_employee'])
    const textarea = host.querySelector('textarea') as HTMLTextAreaElement
    textarea.value = '25'
    textarea.dispatchEvent(new Event('input'))
    await until(() => host.querySelector('.refusals') !== null)
    expect(host.textContent).toContain('Refused')
  })

  it('DS-14.19, DS-14.22: the copy marks an outdated value, and previews what an update would make outdated or invalid', async () => {
    const core = await fresh()
    const data = core.dataset
    const kind = await data.create('core:neuron', { '@name': 'employee', '@fields': { position: 'core:string' } }, definition)
    const eng = await data.create(kind.id, { position: 'Eng' })
    const boss = await data.create(kind.id, { position: 'Boss' })
    const position = await data.create('core:string', { '@name': 'position', '@options': ['engineer'], '@default': 'engineer', '@from': { 'core:string': { '@extends': 'core:parse-values', '@values': [{ '@equals': 'Eng', '@then': 'engineer' }] } } }, definition)
    const host = mount(CopyPane, core)
    await until(() => host.querySelectorAll('.list li').length >= 4)
    // pick the definition, and preview the change of type
    const pick = (title: string): void => ([...host.querySelectorAll('.list li')].find((item) => item.querySelector('strong')?.textContent?.trim() === title) as HTMLElement).click()
    pick('employee')
    await until(() => host.querySelector('.actions textarea') !== null)
    const textarea = host.querySelector('.actions textarea') as HTMLTextAreaElement
    textarea.value = JSON.stringify({ '@fields': { position: position.id } })
    textarea.dispatchEvent(new Event('input'))
    const previewButton = [...host.querySelectorAll('.actions button')].find((button) => button.textContent?.includes('Preview')) as HTMLButtonElement
    previewButton.click()
    await until(() => host.querySelector('.impact') !== null)
    const impact = host.querySelector('.impact')?.textContent ?? ''
    expect(impact).toContain(`${eng.id} (position)`)
    expect(impact).toContain(boss.id)
    expect(impact).toContain('position: core:string')
    // write it, and the Eng employee's position reads as outdated
    const update = [...host.querySelectorAll('.actions button')].find((button) => button.textContent?.trim() === 'Update') as HTMLButtonElement
    update.click()
    await until(() => [...host.querySelectorAll('.list li')].some((item) => item.textContent?.includes('invalid')))
    pick(eng.id)
    await until(() => host.querySelector('.values .outdated') !== null)
    expect(host.querySelector('.values .outdated')?.textContent?.trim()).toBe('outdated')
  })
})

describe('Inspect: definers (core-ui.md UI-4.9)', () => {
  it('shows each definer value a neuron keeps with its output, and copies it when asked', async () => {
    const core = await fresh()
    const data = core.dataset
    const titled = await data.create('core:define', { '@name': 'titled grid', '@fields': { heading: 'core:string' }, '@to': { 'core:ui-grid': { '@y_slots': 0, '@children': { heading: { 'core:ui-text': { '@text': '${@params.heading}' } } } } } }, definition)
    const notice = await data.create('core:neuron', { '@to': { 'core:ui': { '@extends': titled.id, heading: 'Notice' } } })
    const host = mount(CopyPane, core)
    await until(() => [...host.querySelectorAll('.list li')].some((item) => item.textContent?.includes(notice.id)))
    ;([...host.querySelectorAll('.list li')].find((item) => item.textContent?.includes(notice.id)) as HTMLElement).click()
    await until(() => host.querySelector('.definers pre') !== null)
    expect(host.querySelector('.definers pre')?.textContent).toContain('"@text": "Notice"')
    ;([...host.querySelectorAll('.definers button')].find((button) => button.textContent?.includes('Copy')) as HTMLButtonElement).click()
    await until(async () => ((await data.read(notice.id))?.stored['@to'] as Record<string, Record<string, unknown>> | undefined)?.['core:ui']?.['@extends'] === 'core:ui-grid')
    expect(((await data.read(notice.id))!.stored['@to'] as Record<string, unknown>)['core:ui']).toEqual({ '@extends': 'core:ui-grid', '@y_slots': 0, '@children': { heading: { 'core:ui-text': { '@text': 'Notice' } } } })
  })
})
