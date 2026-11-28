import { createDataset, type Core } from '@minderal/core'
import { afterEach, describe, expect, it } from 'vitest'
import { createApp, type App } from 'vue'
import AppView from '../src/renderer/AppView.vue'

/** A table of a query's result in the browser (dataset.md DS-23.21, DS-25.14, DS-25.19). */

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

async function until(check: () => boolean | Promise<boolean>, timeout = 6000): Promise<void> {
  const started = performance.now()
  while (!(await check())) {
    if (performance.now() - started > timeout) throw new Error('timed out')
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

describe('courses by student', () => {
  it('a student is drawn as the table of their courses, from the index of a composed definition, with headers and a column read through the course', async () => {
    const core = await createDataset({ home: `minderal-app-test-${crypto.randomUUID()}` })
    cores.push(core)
    const data = core.dataset
    const teacher = await data.create('core:neuron', { '@name': 'teacher', '@fields': { name: 'core:string' }, '@to': { 'core:string': 'name' } }, definition)
    const course = await data.create('core:neuron', { '@name': 'course', '@fields': { title: 'core:string', teacher: teacher.id }, '@to': { 'core:string': 'title' } }, definition)
    const draft = await data.create('core:neuron', { '@name': 'student', '@fields': { name: 'core:string', courses: { '@extends': 'core:list', '@items_extend': course.id } }, '@to': { 'core:string': 'name' } }, definition)
    const byStudent = await data.create('core:composed', { '@parts': [{ '@name': 'student', '@from': draft.id }, { '@name': 'course', '@from': '${student.courses}' }], '@indexed_by': ['student', 'course.title'] }, definition)
    await data.update(draft.id, draft.rev, {
      '@to': {
        'core:string': 'name',
        'core:ui': 'core:ui-table()',
        'core:ui-table': {
          '@each': 'row',
          '@of': { '@extends': 'core:query-table', '@from': byStudent.id, '@where': { student: '${core:neuron-id()}' }, '@order_by': ['course.title'] },
          '@headers': { course: 'Course', teacher: 'Teacher' },
          'core:ui-table-row': { course: { '@order': 0 }, teacher: { '@extends': 'core:ui-text', '@order': 1, '@text': '${row.course.teacher}' } },
        },
      },
    })
    const vidal = await data.create(teacher.id, { name: 'Vidal' })
    const soto = await data.create(teacher.id, { name: 'Soto' })
    const list = await data.create('core:list', { '@items_extend': course.id })
    for (const [title, by] of [['Chemistry', vidal], ['Algebra', soto]] as const) await data.add(list.id, (await data.create(course.id, { title, teacher: by.id })).id)
    const lucia = await data.create(draft.id, { name: 'Lucía', courses: list.id })
    const app = await data.readSingleton('core:app')
    await data.update(app.id, app.rev, { '@home': lucia.id, '@to': { 'core:ui': { '@extends': 'core:ui-grid', '@y_slots': 0, '@children': { body: { 'core:ui-content': { '@of': '${@home}' } } } } } })
    const host = document.createElement('div')
    host.style.width = '900px'
    document.body.append(host)
    const view = createApp(AppView, { core })
    view.mount(host)
    mounted.push({ app: view, host })
    const cells = (): string[][] => [...host.querySelectorAll('.stage tbody tr')].map((row) => [...row.querySelectorAll('td')].map((cell) => cell.textContent?.trim() ?? ''))
    await until(() => cells().length === 2)
    expect([...host.querySelectorAll('.stage thead th')].map((th) => th.textContent?.trim())).toEqual(['Course', 'Teacher'])
    expect(cells()).toEqual([
      ['Algebra', 'Soto'],
      ['Chemistry', 'Vidal'],
    ])
  })
})
