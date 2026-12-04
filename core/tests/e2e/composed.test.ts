import { createDataset, NeuronRefusedError, type Core } from '@minderal/core'
import { describe, expect, it } from 'vitest'
import { settleRows } from '@minderal/core/testing'
import { freshHome, track } from '../support/datasets.js'

/** Composed definitions (dataset.md DS-25.19–25.25): rows of neurons that relate, indexed as one. */

const definition = { as: 'definition' } as const

async function fresh(): Promise<Core> {
  return track(await createDataset({ home: freshHome() }))
}

async function refused(write: Promise<unknown>): Promise<string[]> {
  try {
    await write
    return ['written']
  } catch (error) {
    if (!(error instanceof NeuronRefusedError)) throw error
    return error.refusals.map((one) => `${one.code} ${one.rule}${one.at.length > 0 ? ` ${one.at.join('.')}` : ''}`)
  }
}

/** §25's courses by student: a student holds courses, a list of courses, each with a title and a teacher. */
async function school() {
  const core = await fresh()
  const data = core.dataset
  const teacher = await data.create('core:neuron', { '@name': 'teacher', '@fields': { name: 'core:string' }, '@to': { 'core:string': 'name' } }, definition)
  const course = await data.create('core:neuron', { '@name': 'course', '@fields': { title: 'core:string', teacher: { '@extends': teacher.id, '@nullable': true } }, '@to': { 'core:string': 'title' } }, definition)
  const student = await data.create('core:neuron', { '@name': 'student', '@fields': { name: 'core:string', courses: { '@extends': 'core:list', '@items_extend': course.id } }, '@to': { 'core:string': 'name' } }, definition)
  const byStudent = await data.create(
    'core:composed',
    { '@name': 'courses by student', '@parts': [{ '@name': 'student', '@from': student.id }, { '@name': 'course', '@from': '${student.courses}' }], '@indexed_by': ['student', 'course', 'course.title'] },
    definition,
  )
  const ruiz = await data.create(teacher.id, { name: 'Ruiz' })
  const algebra = await data.create(course.id, { title: 'Algebra', teacher: ruiz.id })
  const biology = await data.create(course.id, { title: 'Biology', teacher: ruiz.id })
  const make = async (name: string, courses: string[]) => {
    const list = await data.create('core:list', { '@items_extend': course.id })
    for (const id of courses) await data.add(list.id, id)
    return (await data.create(student.id, { name, courses: list.id })).id
  }
  const ana = await make('Ana', [biology.id, algebra.id])
  const bo = await make('Bo', [algebra.id])
  const cy = await make('Cy', [])
  return { core, data, teacher, course, student, byStudent, algebra, biology, ana, bo, cy }
}

const rows = async (core: Core, query: object): Promise<string[]> => {
  await settleRows(core)
  const result = await core.dataset.query({ '@extends': 'core:query-table', ...query })
  return Promise.all(result.ids.map(async (id) => String((await core.dataset.evaluate(id, 'core:string()')).ok ? ((await core.dataset.evaluate(id, 'core:string()')) as { value: { value: string } }).value.value : id)))
}

describe('§25 examples: courses by student', () => {
  it('DS-25.19–25.22: a row for each student and each of their courses, found by a part and ordered by a value of a part', async () => {
    const { core, byStudent, ana, cy } = await school()
    expect(byStudent.state).toBe('valid')
    expect(await rows(core, { '@from': byStudent.id, '@order_by': ['course.title', 'student'] })).toEqual(['Ana · Algebra', 'Bo · Algebra', 'Ana · Biology'])
    expect(await rows(core, { '@from': byStudent.id, '@where': { student: ana }, '@order_by': ['course.title'] })).toEqual(['Ana · Algebra', 'Ana · Biology'])
    // a student with no courses: no rows
    expect(await rows(core, { '@from': byStudent.id, '@where': { student: cy } })).toEqual([])
  })

  it('DS-25.23, DS-25.24: a write that concerns rows emits them again after it, and the query says it may be behind meanwhile', async () => {
    const { core, data, byStudent, algebra, bo, course } = await school()
    await settleRows(core)
    const current = (await data.read(algebra.id))!
    await data.update(algebra.id, current.rev, { title: 'Linear algebra' })
    // right after the write, a query from the composed definition says it may be behind
    expect((await data.query({ '@extends': 'core:query-table', '@from': byStudent.id })).behind).toBe(true)
    expect(await rows(core, { '@from': byStudent.id, '@where': { 'course.title': { '@starts_with': 'linear' } }, '@order_by': ['student'] })).toEqual(['Ana · Linear algebra', 'Bo · Linear algebra'])
    // a course added to Bo's list gives a new row
    const chemistry = await data.create(course.id, { title: 'Chemistry' })
    const list = (await data.read(bo))!.stored['courses'] as string
    await data.add(list, chemistry.id)
    expect(await rows(core, { '@from': byStudent.id, '@where': { student: bo }, '@order_by': ['course.title'] })).toEqual(['Bo · Chemistry', 'Bo · Linear algebra'])
  })

  it('DS-25.25, DS-25.19, DS-25.21: no neuron extends a composed definition; one through two neurons is invalid; a row is no candidate of another definition', async () => {
    const { data, byStudent, student, course, teacher } = await school()
    expect(await refused(data.create(byStudent.id, {}))).toEqual(['not_allowed DS-25.25 @extends'])
    const holder = await data.create('core:neuron', { '@functions': { make: [{ '@extends': '@create()', '@definition': byStudent.id }] } })
    expect((await data.run(holder.id, 'make')).failed?.refusals[0]?.code).toBe('not_allowed')
    expect(await refused(data.create('core:composed', { '@parts': [{ '@name': 'student', '@from': student.id }, { '@name': 'course', '@from': '${student.courses}' }], '@indexed_by': ['course.teacher.name'] }, definition))).toEqual(['not_valid DS-20.26 @indexed_by.0'])
    expect(await refused(data.create('core:composed', { '@parts': [{ '@name': 'course', '@from': course.id }] }, definition))).toEqual(['too_short DS-25.19 @parts'])
    expect((await data.query({ '@extends': 'core:query-table', '@from': student.id })).ids).toHaveLength(3)
    void teacher
  })
})
