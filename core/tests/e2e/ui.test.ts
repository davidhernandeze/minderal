import { createDataset, library, NeuronRefusedError, type Address, type Core, type Element, type NeuronInstance } from '@minderal/core'
import { rawDocuments } from '@minderal/core/testing'
import { describe, expect, it } from 'vitest'
import { freshHome, track } from '../support/datasets.js'
import { all } from '../support/frame.js'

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
    return error.refusals.map((one) => `${one.code} ${one.rule}`)
  }
}

/** One line for an element and each of its children: its key, its UI without `core:ui-`, its text and severity. */
function lines(element: Element, depth = 0): string[] {
  const pad = '  '.repeat(depth)
  const ui = element.ui === null ? 'generic' : element.ui.replace(/^core:ui-?/, '') || 'ui'
  const text = typeof element.attributes['@text'] === 'string' ? ` "${element.attributes['@text']}"` : ''
  const severity = typeof element.attributes['@severity'] === 'string' && element.attributes['@severity'] !== 'neutral' ? ` ${element.attributes['@severity']}` : ''
  const error = element.error === null ? '' : ` ${element.error.map((one) => `${one.code} ${one.rule}`).join(', ')}`
  const key = element.key === null || element.key === element.ui ? '' : `${element.key}: `
  return [`${pad}${key}${ui}${text}${severity}${error}`, ...element.children.flatMap((child) => lines(child, depth + 1))]
}

const reports = (element: Element): string[] => element.left_out.map((one) => `${one.code} ${one.rule} ${one.at.join('.')}`)

/** The §23 example: person, employee, contact, manager and the staff desk, with a custom UI. */
interface Office {
  core: Core
  person: NeuronInstance
  employee: NeuronInstance
  contact: NeuronInstance
  manager: NeuronInstance
  desk: NeuronInstance
  card: NeuronInstance
  staff: NeuronInstance
  ana: NeuronInstance
  luis: NeuronInstance
  carla: NeuronInstance
  front: NeuronInstance
  back: NeuronInstance
}

async function office(): Promise<Office> {
  const core = await fresh()
  const data = core.dataset
  const draft = await data.create('core:neuron', { '@name': 'person', '@fields': { first_name: 'core:string' } }, definition)
  const person = await data.update(draft.id, draft.rev, {
    '@fields': { first_name: 'core:string', last_name: { '@extends': 'core:string', '@nullable': true }, mother: { '@extends': draft.id, '@nullable': true } },
    '@to': { 'core:string': 'first_name', 'core:ui-grid-row': { 'core:ui-text': { '@text': '${first_name}' } } },
  })
  const employee = await data.create(
    person.id,
    {
      '@name': 'employee',
      '@fields': { marked: { '@extends': 'core:boolean', '@default': false } },
      '@to': {
        'core:ui-grid-row': {
          'core:ui-flag': { '@order': 1, '@text': 'Status', '@severity': { '@extends': 'core:to-choice', '@cases': [{ '@if': { marked: true }, '@then': 'danger' }], '@else': 'neutral' } },
        },
      },
    },
    definition,
  )
  const contact = await data.create(person.id, { '@name': 'contact', '@fields': { mail: 'core:email' }, '@to': { 'core:email': 'mail' } }, definition)
  const manager = await data.create(employee.id, { '@name': 'manager', '@to': { 'core:ui-grid-row': { 'core:ui-flag': null } } }, definition)
  const desk = await data.create(
    'core:neuron',
    {
      '@name': 'staff desk',
      '@fields': { employees: { '@extends': 'core:list', '@items_extend': employee.id }, notifications: 'core:list' },
      '@to': {
        'core:ui': 'core:ui-grid-list()',
        'core:ui-grid-list': {
          '@of': '${employees}',
          '@each': 'employee',
          'core:ui-grid-row': { 'core:ui-text': { '@text': '${employee}' }, 'core:ui-row-options': { '@order': 2, 'core:ui-danger-button': { '@text': 'Mark', '@click': 'mark()' } } },
        },
      },
    },
    definition,
  )
  const card = await data.create(
    'core:ui-grid-row',
    {
      '@name': 'person card',
      '@children': { 'core:ui-text': { '@text': '${core:string()}' }, mail: { '@extends': 'core:ui-text', '@order': 1, '@text': '${core:email()}' } },
    },
    definition,
  )
  const staff = await data.create('core:list', { '@items_extend': employee.id })
  const notifications = await data.create('core:list', {})
  const carla = await data.create(contact.id, { first_name: 'Carla', mail: 'carla@example.com' })
  const ana = await data.create(employee.id, { first_name: 'Ana', marked: true, mother: carla.id })
  const luis = await data.create(employee.id, { first_name: 'Luis' })
  await data.add(staff.id, ana.id)
  await data.add(staff.id, luis.id)
  const front = await data.create(desk.id, { employees: staff.id, notifications: notifications.id })
  const back = await data.create(desk.id, {
    employees: staff.id,
    notifications: notifications.id,
    '@to': { 'core:ui-grid-list': { 'core:ui-grid-row': { 'core:ui-row-options': { 'core:ui-danger-button': { '@text': 'Send notice' } } } } },
  })
  return { core, person, employee, contact, manager, desk, card, staff, ana, luis, carla, front, back }
}

async function itemsOf(core: Core, element: Element, limit = 50) {
  if (element.items === undefined) throw new Error(`no items: ${lines(element).join(' / ')}`)
  return core.ui.items(element.items.address, { limit })
}

describe('§23 UI definitions', () => {
  it('DS-23.1, DS-23.25, DS-23.26: the core UI definitions, their attributes and the primitives they use', () => {
    expect(library.chain('core:ui')).toEqual(['core:ui', 'core:inline', 'core:neuron'])
    expect(library.chain('core:ui-danger-button')).toEqual(['core:ui-danger-button', 'core:ui-button', 'core:ui', 'core:inline', 'core:neuron'])
    // attributes are parameters, in @fields (DS-8.14); @text has no default, @severity defaults to neutral
    expect(library.storedForm('core:ui-flag')?.['@fields']).toEqual({
      '@text': { '@extends': 'core:string', '@multiline': true, '@max': 100000 },
      '@severity': { '@extends': 'core:severity', '@default': 'neutral' },
    })
    expect(library.storedForm('core:ui-danger-button')?.['@severity']).toBe('danger')
    expect(library.storedForm('core:ui')?.['@fields']).toMatchObject({ '@order': { '@default': 0 }, '@hidden': { '@default': false }, '@of': { '@extends': 'core:source', '@nullable': true } })
    const parsed = (value: unknown, type: string): string => {
      const result = library.parse(value, { '@extends': type })
      return result.ok ? 'ok' : (result.refusals[0]?.code ?? '')
    }
    // DS-23.58: one of the core UI's own pictures
    expect([parsed('check', 'core:icon'), parsed('list', 'core:icon'), parsed('arrow-left', 'core:icon'), parsed('brain', 'core:icon')]).toEqual(['ok', 'ok', 'not_an_option', 'ok'])
    expect([parsed(1.25, 'core:size'), parsed(1.3, 'core:size'), parsed(300, 'core:size')]).toEqual(['ok', 'not_valid', 'out_of_range'])
    expect([parsed('warning', 'core:severity'), parsed('loud', 'core:severity')]).toEqual(['ok', 'not_an_option'])
    expect([parsed('${employees}', 'core:source'), parsed('the ${employees}', 'core:source'), parsed('employees', 'core:source')]).toEqual(['ok', 'not_valid', 'not_valid'])
    expect([parsed({ '@open': '${entry}' }, 'core:event'), parsed({ '@open': 'entry' }, 'core:event'), parsed('mark()', 'core:event')]).toEqual(['ok', 'not_valid', 'ok'])
    expect([parsed('employee', 'core:member-name'), parsed('Employee', 'core:member-name')]).toEqual(['ok', 'not_valid'])
  })

  it('DS-23.58, DS-23.66: UI icons are icons a neuron may name; an icon button is a button of an icon, a short text, a label and on or off', () => {
    expect(library.chain('core:ui-icon-button')).toEqual(['core:ui-icon-button', 'core:ui-button', 'core:ui', 'core:inline', 'core:neuron'])
    // its icon, nullable, as a button's: with none, it is its text, such as +
    expect(library.storedForm('core:ui-icon-button')?.['@fields']).toEqual({
      '@text': { '@extends': 'core:string', '@max': 100, '@default': '' },
      '@label': { '@extends': 'core:string', '@nullable': true, '@max': 100 },
      '@on': { '@extends': 'core:boolean', '@default': false },
    })
    for (const icon of ['zoom-in', 'zoom-out', 'sun', 'moon', 'tab', 'pane']) expect(library.parse(icon, { '@extends': 'core:icon' }).ok, icon).toBe(true)
  })

  it('DS-23.71: a text button is a button, its text alone; the checklist offers + Task as one', () => {
    expect(library.chain('core:ui-text-button')).toEqual(['core:ui-text-button', 'core:ui-button', 'core:ui', 'core:inline', 'core:neuron'])
    const actions = (library.storedForm('core:widget-checklist')?.['@to'] as { 'core:ui': { '@actions': Record<string, unknown>[] } })['core:ui']['@actions']
    expect(actions).toEqual([expect.objectContaining({ '@extends': 'core:ui-text-button', '@text': '+ Task' })])
  })

  it('DS-23.72: a flex holds its children in their order, for a core UI to lay out; it wraps by default', async () => {
    const core = await fresh()
    const kind = await core.dataset.create('core:neuron', {
      '@to': { 'core:ui': { '@extends': 'core:ui-grid', '@children': { tags: { 'core:ui-flex': { '@item_max_width': 6, b: { '@extends': 'core:ui-text', '@order': 1, '@text': 'Two' }, a: { '@extends': 'core:ui-text', '@text': 'One' } } } } } },
    }, { as: 'definition' })
    const one = await core.dataset.create(kind.id, {})
    const flex = all((await core.ui.element(one.id, 'core:ui', { width: 40, height: 10 })).element).find((element) => element.ui === 'core:ui-flex')!
    expect(flex.attributes).toMatchObject({ '@item_max_width': 6, '@wrap': true, '@gap': 0.5, '@align': 'start' })
    expect(flex.children.map((child) => [child.key, child.attributes['@text']])).toEqual([['a', 'One'], ['b', 'Two']])
    // the core places nothing in it: it has no layout of its own
    expect(flex.layout).toBeUndefined()
  })

  it('DS-23.27: the entries of @to that core definitions hold', () => {
    const to = (id: string): Record<string, unknown> => library.storedForm(id)?.['@to'] as Record<string, unknown>
    const ui = (id: string) => Object.keys(to(id) ?? {}).filter((key) => key.startsWith('core:ui'))
    // no UI by context: what shows a neuron or a value says how it looks
    for (const id of ['core:primitive', 'core:inline-list', 'core:list']) expect(ui(id), id).toEqual([])
    // any neuron shows as its form, when a form is asked (DS-1.7, DS-23.28)
    expect(to('core:neuron')['core:ui-form']).toEqual({})
    expect(ui('core:neuron')).toEqual(['core:ui-form'])
    // the icon of a boolean is code, an object with @reads in stored form (DS-16.3)
    expect(to('core:boolean')).toEqual({ 'core:ui-icon': { '@reads': [] }, 'core:not': { '@reads': [] } })
    expect(to('core:composed')).toMatchObject({ 'core:ui-table-row': { '@reads': [] } })
    expect(to('core:app')['core:ui']).toEqual({ '@extends': 'core:define-ui-panes', 'core:pane-id[]': '${core:pane-id[]}' })
    expect(to('core:pane')['core:ui']).toEqual({ '@extends': 'core:define-ui-tabbed', 'core:workspace-id': '${core:workspace-id}', 'core:tab-id[]': '${core:tab-id[]}', '@tab_bar': '${@tab_bar}' })
    expect(to('core:router')['core:ui']).toMatchObject({ '@extends': 'core:ui-grid', '@children': { crumbs: {}, content: {} } })
    expect(to('core:widget')['core:ui']).toEqual({ '@extends': 'core:define-ui-widget' })
  })
})

describe('§23 elements', () => {
  it('DS-23.63: a modal holds its children, titled, with the event that closes it; a hidden cell shows none', async () => {
    const core = await fresh()
    const kind = await core.dataset.create('core:widget', {
      '@name': 'Dialog',
      '@fields': { closed: { '@extends': 'core:boolean', '@local': true, '@default': false } },
      '@to': { 'core:ui': { '@extends': 'core:ui-grid', '@children': { dialog: { '@hidden': '${closed}', 'core:ui-modal': { '@title': 'Hello', '@close': { '@extends': '@set_local()', '@neuron': '${@}', '@values': { closed: true } }, 'core:ui-text': { '@text': 'Inside' } } } } } },
    }, { as: 'definition' })
    const one = await core.dataset.create(kind.id, {})
    const modal = async () => all((await core.ui.element(one.id, 'core:ui', { width: 40, height: 40 })).element).find((element) => element.ui === 'core:ui-modal')
    const open = (await modal())!
    expect(open.attributes['@title']).toBe('Hello')
    expect(all(open).some((element) => element.ui === 'core:ui-text' && element.attributes['@text'] === 'Inside')).toBe(true)
    // its close runs the event it is given, which hides the cell it is written in
    expect((await core.ui.run(open.attributes['@close'] as never)).ok).toBe(true)
    expect(await modal()).toBeUndefined()
  })

  it('DS-23.52, DS-23.53: a searchable list reads what is written as @search in its query, and nothing else sees it', async () => {
    const core = await fresh()
    const kind = await core.dataset.create('core:widget', {
      '@name': 'Finder',
      '@to': { 'core:ui': { '@extends': 'core:ui-grid', '@children': { list: { 'core:ui-grid-list': { '@search': true, '@each': 'found', '@of': { '@extends': 'core:query-table', '@from': 'core:widget-note', '@where': { '@name': { '@contains': '${@search}' } } }, 'core:ui-grid-row': { 'core:ui-text': { '@text': '${found.@name}' } } } } } } },
    }, { as: 'definition' })
    await core.dataset.create('core:widget-note', { '@name': 'Apples' })
    await core.dataset.create('core:widget-note', { '@name': 'Pears' })
    const one = await core.dataset.create(kind.id, {})
    const list = all((await core.ui.element(one.id, 'core:ui', { width: 40, height: 40 })).element).find((element) => element.items !== undefined)!
    expect(list.attributes['@search']).toBe(true)
    const names = async (search?: string) => (await core.ui.items(list.items!.address, search === undefined ? {} : { search }, { width: 40, height: 40 })).items.map((item) => all(item.element).find((element) => element.ui === 'core:ui-text')?.attributes['@text']).sort()
    // nothing written reads as "", so every one; what is written, those that hold it, from the first page again
    expect(await names()).toEqual(['Apples', 'Pears'])
    expect(await names('pea')).toEqual(['Pears'])
    // a step does not see it
    expect((await core.dataset.runStep(one.id, { '@extends': '@return()', '@value': '${@search}' })).result ?? null).toBeNull()
  })

  it('DS-23.2, DS-23.13–23.15, DS-23.20, DS-23.22, DS-23.24, DS-17.22: an employee\'s row is composed from two definitions; the staff desk draws each with its own', async () => {
    const { core, front, back, ana, luis, contact } = await office()
    // the row of person, and the flag employee adds to it (DS-23.15)
    expect(lines((await core.ui.element(ana.id, 'core:ui-grid-row')).element)).toEqual(['grid-row', '  text "Ana"', '  flag "Status" danger'])
    const list = await core.ui.element(front.id)
    expect(lines(list.element)).toEqual(['grid-list'])
    // the desk's item entry draws every employee, its name and the options: the employee is not asked (DS-23.20)
    const rows = await itemsOf(core, list.element)
    expect(rows.items.map((item) => lines(item.element))).toEqual([
      ['grid-row', '  text "Ana"', '  row-options', '    danger-button "Mark" danger'],
      ['grid-row', '  text "Luis"', '  row-options', '    danger-button "Mark" danger'],
    ])
    // the button reads the desk, and shows the employee of its row
    const button = rows.items[0]?.element.children[1]?.children[0]
    expect((button?.attributes['@click'] as Record<string, unknown>)['@run']).toBe('mark()')
    expect(button?.thing).toEqual({ kind: 'neuron', id: ana.id })
    expect(rows.items[1]?.element.thing).toEqual({ kind: 'neuron', id: luis.id })
    // one desk changes one text; everything else still comes from the definitions
    const other = await itemsOf(core, (await core.ui.element(back.id)).element)
    expect(lines(other.items[0]?.element as Element)).toEqual(['grid-row', '  text "Ana"', '  row-options', '    danger-button "Send notice" danger'])
    // a contact has the row of person as it is (DS-23.15)
    const carla = await core.dataset.create(contact.id, { first_name: 'Carla', mail: 'c@example.com' })
    expect(lines((await core.ui.element(carla.id, 'core:ui-grid-row')).element)).toEqual(['grid-row', '  text "Carla"'])
  })

  it('DS-23.16–23.18, DS-23.10, DS-23.13, DS-13.7: what is shown', async () => {
    const { core, person, employee, manager, card, ana } = await office()
    const data = core.dataset
    // core:ui-grid-row of a neuron whose chain has none: nothing there (DS-23.27, DS-16.15)
    const plain = await data.create('core:neuron', { '@fields': { name: 'core:string' }, '@to': { 'core:string': 'name' } }, definition)
    expect(lines((await core.ui.element((await data.create(plain.id, { name: 'Pia' })).id, 'core:ui-grid-row')).element)).toEqual(['generic not_valid DS-16.15'])
    // core:ui-input of a core:date: none in its chain, so nothing there; what edits a date says how (DS-23.27)
    const date = await core.ui.element({ kind: 'value', value: '2026-01-02', type: 'core:date' }, 'core:ui-input')
    expect(lines(date.element)).toEqual(['generic not_valid DS-16.15'])
    // core:ui-flag with @of a boolean: a flag is no context, so it is drawn itself, showing that value (DS-23.17)
    const flagged = await data.create(employee.id, { first_name: 'Eva', marked: true, '@to': { 'core:ui-grid-row': { 'core:ui-flag': { '@of': '${marked}', '@text': 'Marked' } } } })
    const flag = (await core.ui.element(flagged.id, 'core:ui-grid-row')).element.children[1]
    expect([flag?.ui, flag?.thing, flag?.attributes['@text'], flag?.left_out]).toEqual(['core:ui-flag', { kind: 'value', value: true, type: 'core:boolean' }, 'Marked', []])
    // person card with @of the mother, who has no such key: the card, of the mother
    const withCard = await data.create(employee.id, { first_name: 'Ivo', mother: ana.id, '@to': { 'core:ui-grid-row': { mum: { '@extends': card.id, '@of': '${mother.mother}' } } } })
    const mum = (await core.ui.element(withCard.id, 'core:ui-grid-row')).element.children.find((child) => child.key === 'mum')
    expect(lines(mum as Element)).toEqual([`mum: ${card.id}`, '  text "Carla"', '  mail: text "carla@example.com"'])
    // a child with @of a relation that holds nothing is left out, and not reported
    const orphan = await data.create(employee.id, { first_name: 'Olga', '@to': { 'core:ui-grid-row': { mum: { '@extends': card.id, '@of': '${mother}' } } } })
    const olga = (await core.ui.element(orphan.id, 'core:ui-grid-row')).element
    expect([lines(olga), olga.left_out]).toEqual([['grid-row', '  text "Olga"', '  flag "Status"'], []])
    // "core:ui-flag": null in the row of manager, which extends employee: the row without a flag
    expect(lines((await core.ui.element((await data.create(manager.id, { first_name: 'Max' })).id, 'core:ui-grid-row')).element)).toEqual(['grid-row', '  text "Max"'])
    // a definition without the flag, and a neuron that still sets its @severity: no flag, its @text is required
    const temp = await data.create(person.id, { '@name': 'temp' }, definition)
    const kept = await data.create(temp.id, { first_name: 'Tim', '@to': { 'core:ui-grid-row': { 'core:ui-flag': { '@severity': 'danger' } } } })
    const tim = (await core.ui.element(kept.id, 'core:ui-grid-row')).element
    expect([lines(tim), reports(tim)]).toEqual([['grid-row', '  text "Tim"'], ['required DS-23.10 core:ui-flag.@text']])
    // "save" with no @extends anywhere: nothing for it, reported
    const saving = await data.create(temp.id, { first_name: 'Sam', '@to': { 'core:ui-grid-row': { save: { '@text': 'Save' } } } })
    const sam = (await core.ui.element(saving.id, 'core:ui-grid-row')).element
    expect([lines(sam), reports(sam)]).toEqual([['grid-row', '  text "Sam"'], ['required DS-23.13 save.@extends']])
    // a person shows their spouse, who shows them: an error, at the second time
    const partner = await data.create(person.id, { '@fields': { spouse: { '@extends': person.id, '@nullable': true } } }, definition)
    const shows = await data.update(partner.id, partner.rev, { '@to': { 'core:ui': 'core:ui-form()', 'core:ui-form': { spouse_card: { '@extends': 'core:ui', '@order': 9, '@of': '${spouse}' } } } })
    const marta = await data.create(shows.id, { first_name: 'Marta' })
    const jordi = await data.create(shows.id, { first_name: 'Jordi', spouse: marta.id })
    await data.update(marta.id, marta.rev, { spouse: jordi.id })
    const form = (await core.ui.element(marta.id)).element
    const second = form.children.find((child) => child.key === 'spouse_card')?.children.find((child) => child.key === 'spouse_card')
    expect([form.children.find((child) => child.key === 'spouse_card')?.ui, second?.ui, second?.error?.[0]?.rule, second?.error?.[0]?.values]).toEqual([
      'core:ui-form',
      null,
      'DS-13.7',
      { reason: 'cycle', key: 'core:ui' },
    ])
  })

  it('DS-23.8, DS-23.9: children in the order of @order, then key; attributes are templates, single paths, conversions or JSON', async () => {
    const core = await fresh()
    const data = core.dataset
    const thing = await data.create(
      'core:neuron',
      {
        '@fields': { name: 'core:string', hide: { '@extends': 'core:boolean', '@default': true }, rank: { '@extends': 'core:integer', '@default': 3 } },
        '@to': {
          'core:string': 'name',
          'core:ui-grid-row': {
            b: { '@extends': 'core:ui-text', '@text': 'Hi ${name}' },
            a: { '@extends': 'core:ui-text', '@text': { '@extends': 'core:to-string-template', '@expression': '[${name}]' } },
            c: { '@extends': 'core:ui-text', '@order': -1, '@text': '${name}' },
            d: { '@extends': 'core:ui-text', '@order': '${rank}', '@text': 'ranked' },
            hidden: { '@extends': 'core:ui-text', '@hidden': '${hide}', '@text': 'never' },
          },
        },
      },
      definition,
    )
    const row = (await core.ui.element((await data.create(thing.id, { name: 'Zoe' })).id, 'core:ui-grid-row')).element
    expect(lines(row)).toEqual(['grid-row', '  c: text "Zoe"', '  a: text "[Zoe]"', '  b: text "Hi Zoe"', '  d: text "ranked"'])
    // a single ${path} into a type that is no text gives the result itself, parsed into the attribute
    expect(row.children.find((child) => child.key === 'd')?.attributes['@order']).toBe(3)
  })

  it('DS-23.10–23.12: undeclared attributes and children are left out and reported; an error replaces one element only', async () => {
    const core = await fresh()
    const data = core.dataset
    const kind = await data.create('core:neuron', { '@fields': { name: 'core:string', status: 'core:string' }, '@to': { 'core:string': 'name' } }, definition)
    // a neuron received from another copy: only what is written locally is refused (DS-23.11)
    const received = await data.create(kind.id, { name: 'Ada', status: 'loud' })
    const stored = await rawDocuments(core).get(received.id)
    await rawDocuments(core).put({
      ...stored,
      _id: received.id,
      '@to': {
        'core:ui-grid-row': {
          'core:ui-text': { '@text': '${name}', '@icon': 'star', inner: { '@extends': 'core:ui-text', '@text': 'x' } },
          'core:ui-flag': { '@order': 1, '@text': 'state', '@severity': '${status}' },
        },
      },
    })
    const row = (await core.ui.element(received.id, 'core:ui-grid-row')).element
    // the generic element in place of the flag has no @order, so it comes by its key
    expect(lines(row)).toEqual(['grid-row', '  core:ui-flag: generic not_an_option DS-21.7', '  text "Ada"'])
    expect(reports(row.children[1] as Element)).toEqual(['unknown_key DS-23.11 core:ui-text.@icon', 'unknown_key DS-23.11 core:ui-text.inner'])
    // a core name that this library does not define makes the neuron unresolved instead (DS-3.9)
    expect(row.children[0]?.error?.[0]?.at).toEqual(['core:ui-flag', '@severity'])
    // a local write is refused for an undeclared attribute, a child of an element that takes none, or a literal not valid for its attribute
    const write = async (to: unknown): Promise<string[]> => refused(data.create(kind.id, { name: 'Bo', status: 'ok', '@to': to }))
    expect(await write({ 'core:ui-grid-row': { 'core:ui-text': { '@icon': 'star' } } })).toEqual(['unknown_key DS-23.11'])
    expect(await write({ 'core:ui-grid-row': { 'core:ui-text': { inner: { '@extends': 'core:ui-text' } } } })).toEqual(['unknown_key DS-23.11'])
    expect(await write({ 'core:ui-grid-row': { 'core:ui-text': { '@order': 'first' } } })).toEqual(['not_valid DS-21.17'])
    expect(await write({ 'core:ui-grid-row': { 'core:ui-text': { '@order': '${status}', '@text': '${name}' } } })).toEqual(['written'])
    // a key whose UI definition is not in the copy is not checked, and changes no state (DS-16.2)
    expect(await write({ 'def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d99': { '@text': 1 } })).toEqual(['written'])
    expect(await write({ 'core:ui-grid-row': 12 })).toEqual(['no_conversion DS-19.5'])
  })

  it('DS-23.3, DS-23.4: a custom UI sets attributes at its root and holds @children; a UI id is no representation', async () => {
    const { core, card, carla } = await office()
    const data = core.dataset
    expect(card.state).toBe('valid')
    expect(await refused(data.create('core:ui-grid-row', { '@fields': { x: 'core:string' } }, definition))).toEqual(['not_allowed DS-23.3'])
    expect(await refused(data.create('core:ui-grid-row', { '@to': { 'core:string': '@name' } }, definition))).toEqual(['not_allowed DS-23.3'])
    expect(await refused(data.create('core:ui-grid-row', { '@fixed_children': {} }, definition))).toEqual(['not_allowed DS-23.3'])
    expect(await refused(data.create('core:ui-grid-row', { '@unique': true }, definition))).toEqual(['not_allowed DS-20.8'])
    expect(await refused(data.create('core:ui-text', { '@icon': 'star' }, definition))).toEqual(['unknown_key DS-19.4'])
    const colored = await data.create('core:ui-text', { '@text': 'Hello ${core:string()}', '@color': 'accent' }, definition)
    const hello = (await core.ui.element({ kind: 'neuron', id: carla.id }, colored.id)).element
    expect([hello.ui, hello.attributes['@text'], hello.attributes['@color']]).toEqual([colored.id, 'Hello Carla', 'accent'])
    // the id of a UI definition is no representation (DS-16.14), and a path that reaches one elsewhere is an error
    expect(await data.represent(carla.id, 'core:ui-grid-row')).toMatchObject({ ok: false, refusals: [{ rule: 'DS-16.14' }] })
    const reaching = await data.create(colored.id, { '@text': '${core:ui-grid-row()}' }, definition)
    expect((await core.ui.element(carla.id, reaching.id)).element.error?.[0]?.rule).toBe('DS-16.14')
  })

  it('DS-23.5–23.7: an entry is attributes and children, a path to a UI definition, or null; children by UI or by name', async () => {
    const { core, person, ana, carla } = await office()
    const data = core.dataset
    // @extends in an entry gives an element of that UI definition, which implements the key
    const fluid = await data.create(person.id, { '@to': { 'core:ui-grid-row': { '@extends': 'core:ui-row-fluid' } } }, definition)
    expect(lines((await core.ui.element((await data.create(fluid.id, { first_name: 'Fe' })).id, 'core:ui-grid-row')).element)).toEqual(['row-fluid', '  text "Fe"'])
    // null removes every entry the chain gives under the key, so the thing is asked for core:ui, and has none (DS-23.13,
    // DS-23.17, DS-23.27)
    const removed = await data.create(person.id, { first_name: 'Nil', '@to': { 'core:ui-grid-row': null } })
    expect(lines((await core.ui.element(removed.id, 'core:ui-grid-row')).element)).toEqual(['generic not_valid DS-16.15'])
    // a path gives the element of its last segment, here the row of the mother
    const pathed = await data.create(person.id, { first_name: 'Pat', mother: ana.id, '@to': { 'core:ui-grid-row': 'mother.core:ui-grid-row()' } })
    expect(lines((await core.ui.element(pathed.id, 'core:ui-grid-row')).element)).toEqual(['grid-row', '  text "Ana"', '  flag "Status" danger'])
    // whose UI must implement the key
    const wrong = await data.create(person.id, { first_name: 'Wes', '@to': { 'core:ui-grid-row': 'core:ui-text()' } })
    expect((await core.ui.element(wrong.id, 'core:ui-grid-row')).element.error?.[0]?.rule).toBe('DS-23.6')
    // a key that is the id of no UI definition counts as a name, so without @extends it is left out, and reported (DS-23.7)
    const odd = await rawDocuments(core).get(carla.id)
    await rawDocuments(core).put({ ...odd, _id: carla.id, '@to': { 'core:ui-grid-row': { 'core:string': { '@text': 'x' } } } })
    expect(reports((await core.ui.element(carla.id, 'core:ui-grid-row')).element)).toEqual(['required DS-23.13 core:string.@extends'])
    // with @extends, it is a child like a named one
    await rawDocuments(core).put({ ...(await rawDocuments(core).get(carla.id)), _id: carla.id, '@to': { 'core:ui-grid-row': { 'core:string': { '@extends': 'core:ui-text', '@text': 'x' } } } })
    expect(lines((await core.ui.element(carla.id, 'core:ui-grid-row')).element)).toContain('  core:string: text "x"')
    // neither a name nor an id is left out, and reported
    await rawDocuments(core).put({ ...(await rawDocuments(core).get(carla.id)), _id: carla.id, '@to': { 'core:ui-grid-row': { 'Odd-Key': { '@extends': 'core:ui-text', '@text': 'x' } } } })
    expect(reports((await core.ui.element(carla.id, 'core:ui-grid-row')).element)).toEqual(['not_valid DS-23.7 Odd-Key'])
  })

  it('DS-23.20: a grid list draws its items a page at a time with its one item entry; it takes no other child', async () => {
    const { core, staff, employee } = await office()
    const data = core.dataset
    for (const name of ['Cy', 'Di', 'Ed']) await data.add(staff.id, (await data.create(employee.id, { first_name: name })).id)
    // its item entry's paths start at each item
    const entry = { 'core:ui-grid-row': { 'core:ui-text': { '@text': '${first_name}' } } }
    await data.update(staff.id, (await data.read(staff.id))!.rev, { '@to': { 'core:ui': 'core:ui-grid-list()', 'core:ui-grid-list': entry } })
    const list = (await core.ui.element(staff.id)).element
    expect(list.ui).toBe('core:ui-grid-list')
    const first = await itemsOf(core, list, 2)
    expect(first.items.map((item) => lines(item.element))).toEqual([['grid-row', '  text "Ana"'], ['grid-row', '  text "Luis"']])
    const next = await core.ui.items(list.items?.address as Address, { limit: 2, after: first.next as string })
    expect(next.items.map((item) => lines(item.element)[1])).toEqual(['  text "Cy"', '  text "Di"'])
    // an inline list: each item is a value, ${@}
    const tags = await data.create('core:neuron', { '@fields': { tags: { '@extends': 'core:inline-list', '@items_extend': 'core:string', '@max_items': 5 } }, '@to': { 'core:ui': 'core:ui-grid-list()', 'core:ui-grid-list': { '@of': '${tags}', 'core:ui-text': { '@text': '${@}' } } } }, definition)
    const holder = await data.create(tags.id, { tags: ['red', 'green'] })
    expect((await itemsOf(core, (await core.ui.element(holder.id)).element)).items.map((item) => lines(item.element))).toEqual([['text "red"'], ['text "green"']])
    // with no item entry, it is an error in it
    const bare = await data.create('core:neuron', { '@fields': { tags: { '@extends': 'core:inline-list', '@items_extend': 'core:string', '@max_items': 5 } }, '@to': { 'core:ui': 'core:ui-grid-list()', 'core:ui-grid-list': { '@of': '${tags}' } } }, definition)
    expect((await core.ui.element((await data.create(bare.id, { tags: ['blue'] })).id)).element.error?.[0]?.rule).toBe('DS-23.20')
    // a list takes no other child
    const write = async (to: unknown) => refused(data.update(staff.id, (await data.read(staff.id))!.rev, { '@to': to }))
    expect(await write({ 'core:ui-grid-list': { ...entry, title: { '@extends': 'core:ui-text', '@text': 'title' } } })).toEqual(['unknown_key DS-23.11'])
  })

  it('DS-23.21: a table shows its items in rows, with the columns its own layers hold under @items_ui', async () => {
    const { core, person, employee, ana, luis } = await office()
    const data = core.dataset
    const surname = await data.create(person.id, { first_name: 'Rita', last_name: 'Gil' })
    const rita = await data.create(employee.id, { first_name: 'Rio', mother: surname.id })
    const team = await data.create('core:list', { '@items_extend': employee.id })
    for (const id of [ana.id, luis.id, rita.id]) await data.add(team.id, id)
    const board = await data.create(
      'core:neuron',
      {
        '@fields': { employees: 'core:list' },
        '@to': {
          'core:ui': 'core:ui-table()',
          'core:ui-table': {
              '@of': '${employees}',
              '@each': 'employee',
              '@headers': { 'core:ui-text': 'Name', mother: 'Mother' },
              'core:ui-table-row': {
                'core:ui-text': { '@text': '${employee}' },
                mother: {
                  '@extends': 'core:ui-text',
                  '@order': 1,
                  '@text': {
                    '@extends': 'core:to-choice',
                    '@cases': [{ '@if': { 'employee.mother': null }, '@then': 'none known' }],
                    '@else': { '@extends': 'core:to-string-template', '@expression': 'Ms. ${employee.mother.last_name}' },
                  },
                },
              },
          },
        },
      },
      definition,
    )
    const one = await data.create(board.id, { employees: team.id })
    const element = (await core.ui.element(one.id)).element
    expect(element.items?.columns).toEqual([
      { key: 'core:ui-text', header: 'Name' },
      { key: 'mother', header: 'Mother' },
    ])
    const rows = await itemsOf(core, element)
    // an employee has no core:ui-table-row, so it answers with the row it has (DS-23.17); the flag in that row is no
    // column, and is left out
    expect(rows.items.map((item) => lines(item.element))).toEqual([
      ['grid-row', '  text "Ana"', '  mother: text "Ms. "'],
      ['grid-row', '  text "Luis"', '  mother: text "none known"'],
      ['grid-row', '  text "Rio"', '  mother: text "Ms. Gil"'],
    ])
    // the @order of a column MUST be a literal, and a table without columns is left out, and reported
    const literal = await data.create('core:list', {})
    const asTable = async (entry: unknown): Promise<Element> => {
      const doc = await rawDocuments(core).get(literal.id)
      await rawDocuments(core).put({ ...doc, _id: literal.id, '@to': { 'core:ui': 'core:ui-table()', 'core:ui-table': entry } })
      return (await core.ui.element(literal.id)).element
    }
    expect((await asTable({ 'core:ui-table-row': { x: { '@extends': 'core:ui-text', '@order': '${n}' } } })).error?.[0]?.rule).toBe('DS-23.21')
    expect((await asTable({})).error?.[0]?.rule).toBe('DS-23.21')
  })

  it('DS-23.28, DS-16.20: a form has a child for each author field, named as the field, with its label', async () => {
    const { core, person, ana } = await office()
    const data = core.dataset
    const labelled = await data.create(person.id, { '@fields': { born: { '@extends': 'core:date', '@nullable': true, '@label': 'Born on' } } }, definition)
    const bea = await data.create(labelled.id, { first_name: 'Bea', mother: ana.id })
    // any neuron can be shown as its form (DS-1.7); each field is the element that fits its type, as in a widget's form
    // (DS-26.21): a relation, a picker of what it may name
    const form = (await core.ui.element(bea.id, 'core:ui-form')).element
    expect(form.children.map((child) => [child.key, child.ui, child.label ?? null])).toEqual([
      ['born', 'core:ui-date-input', 'Born on'],
      ['first_name', 'core:ui-text-input', 'First Name'],
      ['last_name', 'core:ui-text-input', 'Last Name'],
      ['mother', 'core:ui-neuron-picker', 'Mother'],
    ])
    expect(form.children[1]?.edits).toEqual({ neuron: bea.id, field: 'first_name' })
    // these are its farthest layer, so an entry changes or removes each one by its name
    const trimmed = await data.create(labelled.id, { first_name: 'Ben', '@to': { 'core:ui-form': { last_name: null, born: { '@disabled': true } } } })
    const fields = (await core.ui.element(trimmed.id, 'core:ui-form')).element.children
    // a picker shows even while its relation holds nothing: it is how one is chosen
    expect(fields.map((child) => [child.key, child.attributes['@disabled'] ?? null])).toEqual([
      ['born', true],
      ['first_name', false],
      ['mother', null],
    ])
  })

  it('DS-23.29: a part has a budget of 10,000 steps, at most 16 children deep and 256 children at each level', async () => {
    const core = await fresh()
    const data = core.dataset
    const kind = await data.create('core:neuron', { '@fields': { a: 'core:string' } }, definition)
    // each part of a template is a step: 200 children of 60 parts each exceed the budget
    const heavy: Record<string, unknown> = {}
    for (let index = 0; index < 200; index += 1) heavy[`c${index}`] = { '@extends': 'core:ui-text', '@text': '${a}'.repeat(60) }
    const many = await data.create(kind.id, { a: 'x', '@to': { 'core:ui-grid-row': heavy } })
    expect((await core.ui.element(many.id, 'core:ui-grid-row')).element.error?.[0]).toMatchObject({ code: 'too_many_steps', rule: 'DS-23.29' })
    let deep: Record<string, unknown> = { '@extends': 'core:ui-text', '@text': 'bottom' }
    for (let level = 0; level < 17; level += 1) deep = { '@extends': 'core:ui-grid-row', inner: deep }
    const nested = await data.create(kind.id, { a: 'x', '@to': { 'core:ui-grid-row': { inner: deep } } })
    expect((await core.ui.element(nested.id, 'core:ui-grid-row')).element.error?.[0]).toMatchObject({ code: 'too_deep', rule: 'DS-23.29' })
    const wide: Record<string, unknown> = {}
    for (let index = 0; index < 257; index += 1) wide[`c${index}`] = { '@extends': 'core:ui-text', '@text': 'x' }
    const broad = await data.create(kind.id, { a: 'x', '@to': { 'core:ui-grid-row': wide } })
    expect((await core.ui.element(broad.id, 'core:ui-grid-row')).element.error?.[0]?.rule).toBe('DS-23.29')
  })

  it('DS-23.30, T5: items are evaluated by themselves, each with its own budget; a UI that shows itself through a list is an error', async () => {
    const core = await fresh()
    const data = core.dataset
    const kind = await data.create('core:neuron', { '@fields': { a: 'core:string' }, '@to': { 'core:ui': { '@extends': 'core:ui-text', '@text': '${a}'.repeat(300) } } }, definition)
    // a list whose item entry asks each item for its own UI (DS-23.17)
    const asking = { 'core:ui-grid-row': { shown: { '@extends': 'core:ui', '@of': '${@}' } } }
    const shelf = await data.create('core:neuron', { '@fields': { items: 'core:list' }, '@to': { 'core:ui': 'core:ui-grid-list()', 'core:ui-grid-list': { '@of': '${items}', ...asking } } }, definition)
    const list = await data.create('core:list', { '@items_extend': kind.id })
    // 40 items of about 600 steps each: more than one budget together, each within its own
    for (let index = 0; index < 40; index += 1) await data.add(list.id, (await data.create(kind.id, { a: 'y' })).id)
    const page = await itemsOf(core, (await core.ui.element((await data.create(shelf.id, { items: list.id })).id)).element, 40)
    expect(page.items.map((item) => item.element.children[0]?.ui)).toEqual(Array.from({ length: 40 }, () => 'core:ui-text'))
    // a neuron whose UI is a list that holds the neuron itself, each item asked for core:ui
    const items = await data.create('core:list', {})
    const self = await data.create(shelf.id, { items: items.id })
    await data.add(items.id, self.id)
    const again = await itemsOf(core, (await core.ui.element(self.id)).element)
    expect(again.items[0]?.element.children[0]?.error?.[0]).toMatchObject({ rule: 'DS-13.7', values: { reason: 'cycle', key: 'core:ui' } })
    // a UI that shows its own neuron directly
    const mirror = await data.create('core:neuron', { '@fields': { a: 'core:string' }, '@to': { 'core:ui-grid-row': 'core:ui-grid-row()' } }, definition)
    expect((await core.ui.element((await data.create(mirror.id, { a: 'm' })).id, 'core:ui-grid-row')).element.error?.[0]?.rule).toBe('DS-13.7')
    // a chain of relations, each row showing the next: it stops at the depth of DS-23.29, and the core keeps serving
    const link = await data.create('core:neuron', { '@fields': { name: 'core:string' } }, definition)
    const linked = await data.update(link.id, link.rev, {
      '@fields': { name: 'core:string', next: { '@extends': link.id, '@nullable': true } },
      '@to': { 'core:ui': { '@extends': 'core:ui-grid-row', 'core:ui-text': { '@text': '${name}' }, next: { '@extends': 'core:ui', '@of': '${next}' } } },
    })
    let previous: string | null = null
    for (let index = 0; index < 40; index += 1) previous = (await data.create(linked.id, { name: `n${index}`, ...(previous === null ? {} : { next: previous }) })).id
    expect((await core.ui.element(previous as string)).element.error?.[0]?.rule).toBe('DS-23.29')
    expect((await data.read(previous as string))?.state).toBe('valid')
  })

  it('DS-23.30: more than 32 parts inside one another is an error', async () => {
    const core = await fresh()
    const data = core.dataset
    const box = await data.create('core:neuron', { '@fields': { items: { '@extends': 'core:list', '@nullable': true } }, '@to': { 'core:ui': 'core:ui-grid-list()', 'core:ui-grid-list': { '@of': '${items}', 'core:ui-grid-row': { shown: { '@extends': 'core:ui', '@of': '${@}' } } } } }, definition)
    let inner: string | undefined
    let top = ''
    for (let level = 0; level < 34; level += 1) {
      const list = await data.create('core:list', {})
      if (inner !== undefined) await data.add(list.id, inner)
      inner = (await data.create(box.id, { items: list.id })).id
      top = inner
    }
    let element = (await core.ui.element(top)).element
    let depth = 0
    while (element.ui !== null && depth < 40) {
      const page = await itemsOf(core, element)
      // the item's row, and in it the box it holds, asked for its UI
      element = page.items[0]?.element.children[0] ?? page.items[0]?.element ?? element
      depth += 1
      if (page.items.length === 0) break
    }
    expect([depth, element.error?.[0]?.code, element.error?.[0]?.rule]).toEqual([33, 'too_deep', 'DS-23.30'])
  })

  it('DS-23.33: the frame belongs to core:app, which the app neuron does not hold; an @to of its own changes it', async () => {
    const core = await fresh()
    expect((await rawDocuments(core).get(core.ui.appId))?.['@to']).toBeUndefined()
    // the panes of DS-23.31
    const frame = (await core.ui.app({ width: 80, height: 50 })).element
    expect(all(frame).find((child) => child.key === 'panes')?.layout?.children).toEqual({ pane_0: { x: 0, y: 0, x_span: 1, y_span: 1 } })
    const app = (await core.dataset.read(core.ui.appId)) as NeuronInstance
    await core.dataset.update(app.id, app.rev, { '@to': { 'core:ui': { '@extends': 'core:ui-text', '@text': 'Office' } } })
    expect(lines((await core.ui.app({ width: 80, height: 50 })).element)).toEqual(['text "Office"'])
  })

  it('DS-3.16, DS-13.9: an unresolved neuron shows the generic element with what it misses; errors change no neuron', async () => {
    const { core, person, ana } = await office()
    const data = core.dataset
    const gone = await data.create(person.id, { '@name': 'gone' }, definition)
    const orphan = await data.create(gone.id, { first_name: 'Ori' })
    // a definition with implementations is never deleted locally (DS-8.19): this one arrived deleted from another copy
    const raw = await rawDocuments(core).get(gone.id)
    await rawDocuments(core).put({ ...raw, _id: gone.id, '@deleted_at': '2026-11-27T00:00:00.000Z' })
    const shown = (await core.ui.element(orphan.id)).element
    expect([shown.ui, shown.missing]).toEqual([null, [{ id: gone.id, reason: 'deleted' }]])
    const stored = await rawDocuments(core).get(ana.id)
    await rawDocuments(core).put({ ...stored, _id: ana.id, '@extends': 'core:nothing-yet' })
    expect((await core.ui.element(ana.id)).element.missing).toEqual([{ id: 'core:nothing-yet', reason: 'core' }])
    const before = (await rawDocuments(core).get(orphan.id))?._rev
    await core.ui.element(orphan.id, 'core:ui-grid-row')
    expect((await rawDocuments(core).get(orphan.id))?._rev).toBe(before)
  })

  it('T2, UI-3.1: code-like payloads in every string position are kept as literal text, and nothing runs', async () => {
    const core = await fresh()
    const data = core.dataset
    const payloads = ['"); x()//', '${constructor.constructor("x()")()}', '{{7*7}}', '<script>x()</script>', '<img src=x onerror=x()>', 'javascript:x()']
    let ran = false
    ;(globalThis as Record<string, unknown>)['x'] = () => {
      ran = true
    }
    const kind = await data.create('core:neuron', { '@fields': { name: 'core:string', note: 'core:string' }, '@to': { 'core:string': 'name', 'core:ui-grid-row': { 'core:ui-text': { '@text': '${name}' }, note: { '@extends': 'core:ui-flag', '@order': 1, '@text': 'note: ${note}' } } } }, definition)
    for (const payload of payloads) {
      const one = await data.create(kind.id, { name: payload, note: payload })
      const row = (await core.ui.element(one.id, 'core:ui-grid-row')).element
      expect(row.children.map((child) => child.attributes['@text'])).toEqual([payload, `note: ${payload}`])
      expect((await core.ui.element(one.id, 'core:ui-form')).element.children.map((child) => child.attributes['@value'])).toEqual([payload, payload])
    }
    // as a template in a definition, a payload is a path that does not parse, or literal text
    const literal = await data.create('core:neuron', { '@to': { 'core:ui-grid-row': { 'core:ui-text': { '@text': '{{7*7}} <b>x()</b>' } } } }, definition)
    expect((await core.ui.element((await data.create(literal.id, {})).id, 'core:ui-grid-row')).element.children[0]?.attributes['@text']).toBe('{{7*7}} <b>x()</b>')
    expect(await refused(data.create('core:neuron', { '@to': { 'core:ui-grid-row': { 'core:ui-text': { '@text': '${constructor.constructor("x()")()}' } } } }, definition))).toEqual(['not_valid DS-16.19'])
    expect(ran).toBe(false)
    delete (globalThis as Record<string, unknown>)['x']
  })

  it('UI-4.1, UI-4.3, UI-4.4: elements are plain JSON with children in order, and say what they read so a core UI asks again', async () => {
    const { core, front, staff, ana, luis, employee } = await office()
    const part = await core.ui.element(front.id)
    expect(JSON.parse(JSON.stringify(part))).toEqual(part)
    expect(part.reads.neurons).toEqual(expect.arrayContaining([front.id, staff.id]))
    const page = await itemsOf(core, part.element)
    expect(page.reads.parents).toEqual([staff.id])
    expect(page.reads.neurons).toContain(ana.id)
    let asked = 0
    const stop = core.ui.watch(page.reads, () => (asked += 1))
    const current = (await core.dataset.read(ana.id)) as NeuronInstance
    await core.dataset.update(ana.id, current.rev, { first_name: 'Ana María' })
    await expect.poll(() => asked, { timeout: 4000 }).toBeGreaterThan(0)
    const seen = asked
    // a new item of a list whose children the page read
    await core.dataset.add(staff.id, (await core.dataset.create(employee.id, { first_name: 'Nora' })).id)
    await expect.poll(() => asked, { timeout: 4000 }).toBeGreaterThan(seen)
    stop()
    const nora = (await core.dataset.readAll()).find((one) => one.values['first_name']?.value === 'Nora')!
    expect((await itemsOf(core, part.element)).items.map((item) => item.element.thing)).toEqual([ana.id, luis.id, nora.id].map((id) => ({ kind: 'neuron', id })))
  })
})
describe('dataset.md DS-23.56: the size and weight of text', () => {
  it('text is 1 rem and normal by default; a title extends it, larger and bold; an element may set either', async () => {
    const core = await fresh()
    const shown = await core.dataset.create('core:neuron', {
      '@to': { 'core:ui': { '@extends': 'core:ui-grid', '@x_slots': 3, '@children': { plain: { 'core:ui-text': { '@text': 'a' } }, title: { 'core:ui-title': { '@text': 'b' } }, small: { 'core:ui-title': { '@text': 'c', '@font_size': 1.5, '@font_weight': 'medium' } } } } },
    })
    const grid = (await core.ui.element(shown.id, 'core:ui', { width: 40, height: 20 })).element
    const text = (key: string) => all(grid).find((one) => one.key === key)?.children[0]?.attributes
    expect(text('plain')).toMatchObject({ '@font_size': 1, '@font_weight': 'normal' })
    expect(text('title')).toMatchObject({ '@font_size': 1.25, '@font_weight': 'bold' })
    expect(text('small')).toMatchObject({ '@font_size': 1.5, '@font_weight': 'medium' })
  })
})
