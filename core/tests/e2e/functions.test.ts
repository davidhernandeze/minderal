import { createDataset, NeuronRefusedError, type Core, type NeuronInstance } from '@minderal/core'
import { describe, expect, it } from 'vitest'
import { freshHome, track } from '../support/datasets.js'

/** Functions (dataset.md §24): steps that change data, written as a whole, with a report. */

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

/** §24's staff desk: employees, notifications, and mark and mark_all. */
async function desk() {
  const core = await fresh()
  const data = core.dataset
  const employee = await data.create('core:neuron', { '@name': 'employee', '@fields': { name: 'core:string', marked: { '@extends': 'core:boolean', '@default': false } }, '@to': { 'core:string': 'name' } }, definition)
  const notification = await data.create('core:neuron', { '@name': 'notification', '@fields': { text: 'core:string', at: 'core:timestamp' }, '@to': { 'core:string': 'text' } }, definition)
  const staffDesk = await data.create(
    'core:neuron',
    {
      '@name': 'staff desk',
      '@fields': {
        employees: { '@extends': 'core:list', '@items_extend': employee.id },
        notifications: { '@extends': 'core:list', '@items_extend': notification.id },
      },
      '@functions': {
        mark: {
          '@fields': { employee: employee.id },
          '@report': '${employee} was marked',
          '@steps': [
            { '@extends': '@check()', '@that': { 'employee.marked': false }, '@message': 'Already marked' },
            { '@extends': 'employee.@set()', '@values': { marked: true } },
            { '@extends': 'notifications.@add_new()', '@result': 'note', '@values': { text: '${employee} was marked', at: '${@now}' } },
            { '@extends': 'employee.@log()', '@message': 'Notified in ${note}' },
          ],
        },
        mark_all: [{ '@extends': 'mark()', '@of': '${employees}', '@each': 'one', employee: '${one}', '@optional': true }],
      },
    },
    definition,
  )
  const employees = await data.create('core:list', { '@items_extend': employee.id })
  const notifications = await data.create('core:list', { '@items_extend': notification.id })
  const front = await data.create(staffDesk.id, { employees: employees.id, notifications: notifications.id })
  const ana = await data.create(employee.id, { name: 'Ana' })
  const bo = await data.create(employee.id, { name: 'Bo', marked: true })
  await data.add(employees.id, ana.id)
  await data.add(employees.id, bo.id)
  return { core, data, employee, notification, staffDesk, front, employees, notifications, ana, bo }
}

describe('§24 examples: the staff desk', () => {
  it('DS-24.5–24.9, DS-24.12, DS-24.16, DS-24.21: mark sets the employee, adds a notification, logs it, and reports', async () => {
    const { data, front, ana, notifications } = await desk()
    const report = await data.run(front.id, 'mark', { employee: ana.id })
    expect([report.ok, report.failed, report.report]).toEqual([true, null, 'Ana was marked'])
    expect((await data.read(ana.id))?.values['marked']?.value).toBe(true)
    const items = await data.items(notifications.id)
    expect(items.items).toHaveLength(1)
    const note = (await data.read(items.items[0]!.id))!
    expect(note.values['text']?.value).toBe('Ana was marked')
    // its log: a log list with the derived id, set in @logs, and one entry named after the function (DS-22.17, DS-22.18)
    const marked = (await data.read(ana.id))!
    const logs = marked.stored['@logs'] as string
    const entries = await data.children(logs)
    expect(entries.items).toHaveLength(1)
    const entry = (await data.read(entries.items[0]!.id))!
    expect([entry.values['@event_type']?.value, entry.values['@message']?.value]).toEqual(['mark', `Notified in ${note.text}`])
    expect(report.written).toContain(ana.id)
  })

  it('DS-24.17: mark stops at an employee already marked and writes nothing; mark_all skips them', async () => {
    const { data, front, ana, bo, notifications } = await desk()
    const stopped = await data.run(front.id, 'mark', { employee: bo.id })
    expect([stopped.ok, stopped.failed?.refusals.map((one) => `${one.code} ${String(one.values['message'])}`), stopped.written]).toEqual([false, ['check_failed Already marked'], []])
    expect((await data.items(notifications.id)).items).toHaveLength(0)
    const all = await data.run(front.id, 'mark_all')
    // the report is mark_all's, which has no @report: not that of a mark inside it (DS-24.21)
    expect([all.ok, all.skipped.length, all.report]).toEqual([true, 1, null])
    expect((await data.read(ana.id))?.values['marked']?.value).toBe(true)
    expect((await data.items(notifications.id)).items).toHaveLength(1)
  })
})

describe('§24 examples: custom functions, orphan_last and the limits', () => {
  it('DS-24.1–24.5: the same function as a custom function, declared by its id; one extending it sets defaults only', async () => {
    const { data, staffDesk, employee, front, ana } = await desk()
    const markOne = await data.create('core:function', { '@name': 'mark an employee', '@runs_on': staffDesk.id, '@fields': { employee: employee.id }, '@steps': [{ '@extends': 'employee.@set()', '@values': { marked: true } }] }, definition)
    expect(markOne.state).toBe('valid')
    const desk2 = await data.create(staffDesk.id, { '@name': 'desk with a function', '@functions': { mark_one: `${markOne.id}()` } }, definition)
    const one = await data.create(desk2.id, { employees: front.stored['employees'], notifications: front.stored['notifications'] })
    const report = await data.run(one.id, 'mark_one', { employee: ana.id })
    expect(report.failed).toBe(null)
    expect(report.ok).toBe(true)
    expect((await data.read(ana.id))?.values['marked']?.value).toBe(true)
    // a function that extends another holds no @steps, and its @fields only overrides (DS-24.3)
    expect(await refused(data.create(markOne.id, { '@steps': ['@delete()'] }, definition))).toEqual(['not_allowed DS-24.3 @steps'])
    expect(await refused(data.create('core:function', { '@fields': { a: 'core:string' } }, definition))).toEqual(['required DS-24.3 @steps'])
    expect(await refused(data.create('core:function', { '@steps': ['@delete()'], '@to': { 'core:string': '@runs_on' } }, definition))).toEqual(['not_allowed DS-24.3 @to'])
  })

  it('DS-24.8, DS-24.17: orphan_last with an empty list fails at its first step, and the total stays', async () => {
    const core = await fresh()
    const data = core.dataset
    const draft = await data.create('core:neuron', { '@name': 'person', '@fields': { name: 'core:string' } }, definition)
    const person = await data.update(draft.id, draft.rev, { '@fields': { name: 'core:string', mother: { '@extends': draft.id, '@nullable': true } }, '@functions': { orphan: { '@extends': '@set()', '@values': { mother: null } } } })
    const counter = await data.create(
      'core:neuron',
      { '@fields': { person_list: { '@extends': 'core:list', '@items_extend': person.id }, total_orphaned: { '@extends': 'core:small-int', '@default': 0 } }, '@functions': { orphan_last: ['person_list[-1].orphan()', 'total_orphaned.@increment()'] } },
      definition,
    )
    const list = await data.create('core:list', { '@items_extend': person.id })
    const one = await data.create(counter.id, { person_list: list.id })
    const empty = await data.run(one.id, 'orphan_last')
    expect([empty.ok, empty.failed?.refusals[0]?.code]).toEqual([false, 'nothing_there'])
    const ana = await data.create(person.id, { name: 'Ana' })
    const luis = await data.create(person.id, { name: 'Luis', mother: ana.id })
    await data.add(list.id, luis.id)
    const done = await data.run(one.id, 'orphan_last')
    expect([done.ok, done.result]).toEqual([true, 1])
    expect([(await data.read(luis.id))?.values['mother']?.value, (await data.read(one.id))?.values['total_orphaned']?.value]).toEqual([null, 1])
    // at the limit of a small-int: out_of_range, and the mother stays (DS-24.16)
    const full = await data.create(counter.id, { person_list: list.id, total_orphaned: 32767 })
    await data.update(luis.id, (await data.read(luis.id))!.rev, { mother: ana.id })
    const over = await data.run(full.id, 'orphan_last')
    expect([over.ok, over.failed?.refusals[0]?.code, over.written]).toEqual([false, 'out_of_range', []])
    expect((await data.read(luis.id))?.values['mother']?.value).toBe(ana.id)
  })

  it('DS-24.16, DS-24.17: a value too long fails and writes nothing; two neurons that require each other are stored, checked at the end', async () => {
    const core = await fresh()
    const data = core.dataset
    const draft = await data.create('core:neuron', { '@name': 'twin', '@fields': { first_name: { '@extends': 'core:string', '@max': 5 } } }, definition)
    const twin = await data.update(draft.id, draft.rev, { '@fields': { first_name: { '@extends': 'core:string', '@max': 5 }, other: { '@extends': draft.id, '@nullable': true } } })
    const host = await data.create('core:neuron', { '@functions': { long: [{ '@extends': '@create()', '@definition': twin.id, '@values': { first_name: 'Too long a name' } }] } })
    const failed = await data.run(host.id, 'long')
    expect([failed.ok, failed.failed?.refusals[0]?.code, failed.written]).toEqual([false, 'too_long', []])
    // a required relation: the first created without it, then set (DS-24.16)
    const pair = await data.create('core:neuron', { '@name': 'pair', '@fields': { name: 'core:string' } }, definition)
    const pairs = await data.update(pair.id, pair.rev, { '@fields': { name: 'core:string', partner: pair.id } })
    const maker = await data.create('core:neuron', {
      '@functions': {
        twins: [
          { '@extends': '@create()', '@definition': pairs.id, '@values': { name: 'A' }, '@result': 'a' },
          { '@extends': '@create()', '@definition': pairs.id, '@values': { name: 'B', partner: '${a}' }, '@result': 'b' },
          { '@extends': 'a.@set()', '@values': { partner: '${b}' } },
        ],
      },
    })
    const made = await data.run(maker.id, 'twins')
    expect([made.ok, made.written.length]).toEqual([true, 2])
    // without the last step, the first neuron misses its partner at the end: nothing is stored
    const half = await data.create('core:neuron', { '@functions': { half: [{ '@extends': '@create()', '@definition': pairs.id, '@values': { name: 'A' } }] } })
    const broken = await data.run(half.id, 'half')
    expect([broken.ok, broken.failed?.step, broken.failed?.refusals[0]?.code]).toEqual([false, 'the end of the run', 'required'])
  })

  it('DS-24.11: an asynchronous step in a synchronous function is refused on writing, and so is an input its function does not declare', async () => {
    const core = await fresh()
    const data = core.dataset
    const waiting = await data.create('core:async-function', { '@steps': ['@check()'] }, definition)
    expect(waiting.state).toBe('valid')
    expect(await refused(data.create('core:neuron', { '@functions': { go: [`${waiting.id}()`] } }))).toEqual(['not_allowed DS-24.11 @functions.go.0'])
    expect((await data.create('core:neuron', { '@functions': { go: { '@extends': 'core:async-function', '@steps': [`${waiting.id}()`] } } })).state).toBe('valid')
    expect(await refused(data.create('core:neuron', { '@functions': { go: [{ '@extends': '@set()', '@valuez': {} }] } }))).toEqual(['unknown_key DS-24.11 @functions.go.0.@valuez'])
    expect(await refused(data.create('core:neuron', { '@functions': { go: [{ '@extends': '@log()', '@message': 3 }] } }))).toEqual(['wrong_form DS-14.11 @functions.go.0.@message'])
    expect(await refused(data.create('core:neuron', { '@functions': { go: ['not a path'] } }))).toEqual(['not_valid DS-24.8 @functions.go.0'])
  })
})

describe('§24 also to cover', () => {
  it('DS-24.19, DS-13.7: a function that calls itself on the next neuron of a chain goes 8 deep, and then fails', async () => {
    const core = await fresh()
    const data = core.dataset
    const draft = await data.create('core:neuron', { '@name': 'link', '@fields': { n: 'core:integer' } }, definition)
    const link = await data.update(draft.id, draft.rev, { '@fields': { n: 'core:integer', next: { '@extends': draft.id, '@nullable': true } }, '@functions': { walk: [{ '@extends': 'next.walk()', '@if': { next: { '@not': null } } }, 'n.@increment()'] } })
    let next: NeuronInstance | undefined
    const chain: NeuronInstance[] = []
    for (let index = 0; index < 9; index += 1) {
      next = await data.create(link.id, next === undefined ? { n: 0 } : { n: 0, next: next.id })
      chain.push(next)
    }
    expect((await data.run(chain[7]!.id, 'walk')).failed).toBe(null)
    const deep = await data.run(chain[8]!.id, 'walk')
    expect([deep.ok, deep.failed?.refusals[0]?.code]).toEqual([false, 'too_deep'])
  })

  it('DS-24.9, DS-24.12: @each named like an input is the item; @return ends the inner function only; @restore of a purged id fails; a report that reads a deleted neuron is empty', async () => {
    const core = await fresh()
    const data = core.dataset
    const tag = await data.create('core:neuron', { '@name': 'tag', '@fields': { label: 'core:string', count: { '@extends': 'core:integer', '@default': 0 } }, '@to': { 'core:string': 'label' } }, definition)
    const box = await data.create(
      'core:neuron',
      {
        '@fields': { tags: { '@extends': 'core:list', '@items_extend': tag.id }, last: { '@extends': 'core:string', '@nullable': true } },
        '@functions': {
          bump: { '@fields': { tag: tag.id }, '@steps': ['tag.count.@increment()', { '@extends': '@return()', '@value': 'done' }, 'tag.count.@increment()'] },
          bump_all: [{ '@extends': 'bump()', '@of': '${tags}', '@each': 'tag', tag: '${tag}' }, { '@extends': '@set()', '@values': { last: 'after' } }],
          drop: { '@fields': { tag: tag.id }, '@report': 'Dropped ${tag}', '@steps': ['tag.@delete()'] },
          back: { '@fields': { id: 'core:data-neuron-id' }, '@steps': [{ '@extends': '@restore()', '@id': '${id}' }] },
        },
      },
      definition,
    )
    const tags = await data.create('core:list', { '@items_extend': tag.id })
    const one = await data.create(box.id, { tags: tags.id })
    const a = await data.create(tag.id, { label: 'a' })
    await data.add(tags.id, a.id)
    const bumped = await data.run(one.id, 'bump_all')
    expect([bumped.ok, (await data.read(a.id))?.values['count']?.value, (await data.read(one.id))?.values['last']?.value]).toEqual([true, 1, 'after'])
    const dropped = await data.run(one.id, 'drop', { tag: a.id })
    expect([dropped.ok, dropped.report]).toEqual([true, 'Dropped '])
    const deleted = (await data.read(a.id))!
    await data.purge(a.id, deleted.rev)
    const back = await data.run(one.id, 'back', { id: a.id })
    expect([back.ok, back.failed?.refusals[0]?.code]).toEqual([false, 'nothing_there'])
  })

  it('DS-24.14, DS-24.15, DS-24.18, DS-24.12: any function of a neuron runs, a core one too, on a valid neuron; @now is read once; @toggle and @decrement change a field', async () => {
    const core = await fresh()
    const data = core.dataset
    const item = await data.create('core:neuron', { '@name': 'item', '@fields': { done: { '@extends': 'core:boolean', '@default': false }, left: { '@extends': 'core:integer', '@default': 3 }, first: { '@extends': 'core:timestamp', '@nullable': true }, second: { '@extends': 'core:timestamp', '@nullable': true } } }, definition)
    const one = await data.create(item.id, {})
    expect((await data.run(one.id, '@set', { '@values': { left: 5 } })).ok).toBe(true)
    expect(await refused(data.create('core:neuron', { '@functions': { go: [] } }))).toEqual(['too_short DS-24.4 @functions.go'])
    // an invalid neuron: its values break a field that was later made stricter
    const host = await data.create(item.id, { left: 3 })
    const strict = (await data.read(item.id))!
    await data.update(item.id, strict.rev, { '@fields': { ...(strict.stored['@fields'] as object), left: { '@extends': 'core:integer', '@default': 1, '@max': 2 } } })
    expect((await data.read(host.id))?.state).toBe('invalid')
    const stamps = await data.create(item.id, { '@functions': { stamp: [{ '@extends': '@set()', '@values': { first: '${@now}' } }, 'done.@toggle()', { '@extends': 'left.@decrement()', '@by': 2 }, { '@extends': '@set()', '@values': { second: '${@now}' } }] } })
    const report = await data.run(stamps.id, 'stamp')
    const read = (await data.read(stamps.id))!
    expect([report.ok, read.values['done']?.value, read.values['left']?.value, read.values['first']?.value === read.values['second']?.value]).toEqual([true, true, -1, true])
    // not on a missing neuron, and not on an invalid one (DS-24.15)
    expect((await data.run('data:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d01', '@delete')).failed?.refusals[0]?.code).toBe('nothing_there')
    expect((await data.run(host.id, '@delete')).failed?.refusals[0]?.code).toBe('not_valid')
  })
})

describe('DS-22.17–22.19: logs', () => {
  it('only functions write log entries; none is updated', async () => {
    const { data, front, ana } = await desk()
    await data.run(front.id, 'mark', { employee: ana.id })
    const logs = (await data.read(ana.id))!.stored['@logs'] as string
    const entry = (await data.read((await data.children(logs)).items[0]!.id))!
    expect(await refused(data.create('core:neuron-log', { '@parent': logs, '@message': 'by hand' }))).toEqual(['not_allowed DS-22.19'])
    expect(await refused(data.update(entry.id, entry.rev, { '@message': 'changed' }))).toEqual(['not_allowed DS-22.19'])
    const logged = await data.run(ana.id, '@log', { '@message': 'Directly' })
    expect(logged.ok).toBe(true)
    const second = (await data.read((await data.children(logs)).items[1]!.id))!
    expect([second.values['@event_type']?.value, second.values['@message']?.value]).toEqual(['@log', 'Directly'])
  })
})

describe('DS-23.24: events', () => {
  it('a button in an item runs its step on what the layer starts at, with the item as the one input it does not set', async () => {
    const { core, data, staffDesk, front, ana, notifications } = await desk()
    const current = (await data.read(staffDesk.id))!
    await data.update(staffDesk.id, current.rev, {
      '@to': {
        'core:ui': 'core:ui-grid-list()',
        'core:ui-grid-list': { '@of': '${employees}', '@each': 'employee', 'core:ui-grid-row': { 'core:ui-row-options': { '@order': 2, 'core:ui-button': { '@text': 'Mark', '@click': 'mark()' } } } },
      },
    })
    const part = await core.ui.element(front.id)
    const page = await core.ui.items(part.element.items!.address)
    const find = (element: { ui: string | null; children: readonly unknown[]; attributes: Record<string, unknown> }): Record<string, unknown> | undefined => {
      if (element.ui === 'core:ui-button') return element.attributes
      for (const child of element.children) {
        const found = find(child as typeof element)
        if (found !== undefined) return found
      }
      return undefined
    }
    const anaRow = page.items.find((item) => JSON.stringify(item.element).includes(ana.id)) ?? page.items[0]!
    const click = find(anaRow.element as never)?.['@click']
    expect((click as Record<string, unknown>)['@run']).toBe('mark()')
    const report = await core.ui.run(click as never)
    expect([report.ok, report.report]).toEqual([true, 'Ana was marked'])
    expect((await data.items(notifications.id)).items).toHaveLength(1)
    // { "@open" } runs nothing
    await expect(core.ui.run({ '@open': ana.id })).rejects.toThrow()
  })
})

describe('values, fields and names', () => {
  it('DS-24.10, DS-24.13, DS-24.22, DS-24.23: values parse into their declarations; a core function that changes a value runs on a field; a declared function is never replaced; @increment starts from the copy', async () => {
    const core = await fresh()
    const data = core.dataset
    const counter = await data.create('core:neuron', { '@name': 'counter', '@fields': { n: { '@extends': 'core:integer', '@default': 0 }, label: { '@extends': 'core:string', '@nullable': true } } }, definition)
    const one = await data.create(counter.id, { n: 4 })
    // an input left without a value, neither nullable nor with a default, fails the step (DS-24.10)
    const host = await data.create(counter.id, { '@functions': { need: { '@fields': { by: { '@extends': 'core:integer', '@min': 1 } }, '@steps': [{ '@extends': 'n.@increment()', '@by': '${by}' }] } } })
    expect((await data.run(host.id, 'need')).failed?.refusals[0]?.code).toBe('required')
    // a value that its declaration refuses fails the step
    expect((await data.run(host.id, 'need', { by: 'many' })).failed?.refusals[0]?.code).toBe('not_valid')
    expect((await data.run(host.id, 'need', { by: 3 })).result).toBe(3)
    // the template of a value is text where the field takes text, and the result of its path where it does not
    const labelled = await data.create(counter.id, { '@functions': { name_it: [{ '@extends': '@set()', '@values': { label: 'n is ${n}' } }] } })
    await data.run(labelled.id, 'name_it')
    expect((await data.read(labelled.id))?.values['label']?.value).toBe('n is 0')
    // @increment on the neuron, not a field of it, fails (DS-24.13)
    expect((await data.run(one.id, 'n.@increment')).ok).toBe(true)
    expect((await data.read(one.id))?.values['n']?.value).toBe(5)
    const wrong = await data.create(counter.id, { '@functions': { bad: ['@toggle()'] } })
    expect((await data.run(wrong.id, 'bad')).failed?.refusals[0]?.code).toBe('unknown_function')
    // a core name, or a name the chain declares, is never declared again (DS-24.22, DS-9.5)
    expect(await refused(data.create(counter.id, { '@functions': { '@set': ['@delete()'] } }))).toEqual(['not_allowed DS-9.5 @functions.@set'])
  })
})
