import { createDataset, library, NeuronRefusedError, type Address, type Core, type Element, type NeuronInstance } from '@minderal/core'
import { rawDocuments } from '@minderal/core/testing'
import { describe, expect, it } from 'vitest'
import { freshHome, track } from '../support/datasets.js'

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
    '@to': { 'core:string': 'first_name', 'core:ui-row': { 'core:ui-text': { '@text': '${first_name}' } } },
  })
  const employee = await data.create(
    person.id,
    {
      '@name': 'employee',
      '@fields': { marked: { '@extends': 'core:boolean', '@default': false } },
      '@to': {
        'core:ui-row': {
          'core:ui-flag': { '@order': 1, '@text': 'Status', '@severity': { '@extends': 'core:to-choice', '@cases': [{ '@if': { marked: true }, '@then': 'danger' }], '@else': 'neutral' } },
        },
      },
    },
    definition,
  )
  const contact = await data.create(person.id, { '@name': 'contact', '@fields': { mail: 'core:email' }, '@to': { 'core:email': 'mail' } }, definition)
  const manager = await data.create(employee.id, { '@name': 'manager', '@to': { 'core:ui-row': { 'core:ui-flag': null } } }, definition)
  const desk = await data.create(
    'core:neuron',
    {
      '@name': 'staff desk',
      '@fields': { employees: { '@extends': 'core:list', '@items_extend': employee.id }, notifications: 'core:list' },
      '@to': {
        'core:ui': 'core:ui-list()',
        'core:ui-list': {
          '@of': '${employees}',
          '@each': 'employee',
          'core:ui-row': { 'core:ui-row-options': { '@order': 2, 'core:ui-danger-button': { '@text': 'Mark', '@click': 'mark()' } } },
        },
      },
    },
    definition,
  )
  const card = await data.create(
    'core:ui-row',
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
    '@to': { 'core:ui-list': { 'core:ui-row': { 'core:ui-row-options': { 'core:ui-danger-button': { '@text': 'Send notice' } } } } },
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
    // attributes are parameters, in @fields (DS-8.14); @text has no default, @severity defaults to neutral (gap 11)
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
    expect([parsed('arrow-left', 'core:icon'), parsed('Arrow', 'core:icon'), parsed('a'.repeat(65), 'core:icon')]).toEqual(['ok', 'not_valid', 'too_long'])
    expect([parsed(1.25, 'core:size'), parsed(1.3, 'core:size'), parsed(300, 'core:size')]).toEqual(['ok', 'not_valid', 'out_of_range'])
    expect([parsed('warning', 'core:severity'), parsed('loud', 'core:severity')]).toEqual(['ok', 'not_an_option'])
    expect([parsed('${employees}', 'core:source'), parsed('the ${employees}', 'core:source'), parsed('employees', 'core:source')]).toEqual(['ok', 'not_valid', 'not_valid'])
    expect([parsed({ '@open': '${entry}' }, 'core:event'), parsed({ '@open': 'entry' }, 'core:event'), parsed('mark()', 'core:event')]).toEqual(['ok', 'not_valid', 'ok'])
    expect([parsed('employee', 'core:member-name'), parsed('Employee', 'core:member-name')]).toEqual(['ok', 'not_valid'])
  })

  it('DS-23.27: the entries of @to that core definitions hold', () => {
    const to = (id: string): Record<string, unknown> => library.storedForm(id)?.['@to'] as Record<string, unknown>
    expect(to('core:primitive')).toMatchObject({
      'core:ui': '@.core:ui-text()',
      'core:ui-text': { '@text': '${@.core:string()}' },
      'core:ui-table-row': {},
      'core:ui-input': '@.core:ui-text-input()',
      'core:ui-text-input': { '@value': '${@}' },
    })
    expect(to('core:neuron')).toMatchObject({ 'core:ui': 'core:ui-form()', 'core:ui-form': {}, 'core:ui-row': { 'core:ui-text': { '@text': '${core:string()}' } }, 'core:ui-button': { '@text': '${core:string()}', '@click': { '@open': '${@}' } }, 'core:ui-table-row': {} })
    expect(to('core:inline-list')).toMatchObject({ 'core:ui-list': {}, 'core:ui-table': {} })
    // the icon of a boolean is code, an object with @reads in stored form (DS-16.3)
    expect(to('core:boolean')).toMatchObject({ 'core:ui': '@.core:ui-icon()', 'core:ui-icon': { '@reads': [] }, 'core:ui-input': '@.core:ui-checkbox()', 'core:ui-checkbox': { '@value': '${@}' } })
    expect(to('core:list')).toMatchObject({ 'core:ui': 'core:ui-list()', 'core:ui-list': {}, 'core:ui-table': {} })
    expect(to('core:app')).toEqual({
      'core:ui': 'core:ui-app()',
      'core:ui-app': {
        header: { '@extends': 'core:ui-row', 'core:ui-text': { '@text': '${core:string()}' } },
        menu: { '@extends': 'core:ui-list', '@order': 1, '@of': '${@menu}', '@each': 'entry', 'core:ui-row': { '@click': { '@open': '${entry}' } } },
        content: { '@extends': 'core:ui-content', '@order': 2, '@of': '${@home}' },
      },
    })
  })
})

describe('§23 elements', () => {
  it('DS-23.2, DS-23.13–23.15, DS-23.22, DS-23.24, DS-17.22: the staff desk rows are composed from three definitions', async () => {
    const { core, front, back, ana, luis, contact } = await office()
    const list = await core.ui.element(front.id)
    expect(lines(list.element)).toEqual(['list'])
    const rows = await itemsOf(core, list.element)
    expect(rows.items.map((item) => lines(item.element))).toEqual([
      ['row', '  text "Ana"', '  flag "Status" danger', '  row-options', '    danger-button "Mark" danger'],
      ['row', '  text "Luis"', '  flag "Status"', '  row-options', '    danger-button "Mark" danger'],
    ])
    // the button reads the desk, and shows the employee of its row; its step is kept until functions run (phase 12)
    const button = rows.items[0]?.element.children[2]?.children[0]
    expect((button?.attributes['@click'] as Record<string, unknown>)['@run']).toBe('mark()')
    expect(button?.thing).toEqual({ kind: 'neuron', id: ana.id })
    expect(rows.items[1]?.element.thing).toEqual({ kind: 'neuron', id: luis.id })
    // one desk changes one text; everything else still comes from the definitions
    const other = await itemsOf(core, (await core.ui.element(back.id)).element)
    expect(lines(other.items[0]?.element as Element)).toEqual(['row', '  text "Ana"', '  flag "Status" danger', '  row-options', '    danger-button "Send notice" danger'])
    // a contact has the row of person as it is (DS-23.15)
    const carla = await core.dataset.create(contact.id, { first_name: 'Carla', mail: 'c@example.com' })
    expect(lines((await core.ui.element(carla.id, 'core:ui-row')).element)).toEqual(['row', '  text "Carla"'])
  })

  it('DS-23.16–23.18, DS-23.10, DS-23.13, DS-13.7: what is shown', async () => {
    const { core, person, employee, manager, card, ana } = await office()
    const data = core.dataset
    // core:ui-row of a person whose definition has none: the row of core:neuron, its text
    const plain = await data.create('core:neuron', { '@fields': { name: 'core:string' }, '@to': { 'core:string': 'name' } }, definition)
    expect(lines((await core.ui.element((await data.create(plain.id, { name: 'Pia' })).id, 'core:ui-row')).element)).toEqual(['row', '  text "Pia"'])
    // core:ui-input of a core:date: the one of core:primitive, a box to write in
    const date = await core.ui.element({ kind: 'value', value: '2026-01-02', type: 'core:date' }, 'core:ui-input')
    expect([date.element.ui, date.element.attributes['@value']]).toEqual(['core:ui-text-input', '2026-01-02'])
    // core:ui-flag with @of a boolean, which has no such key: its core:ui, an icon, read as the flag's text
    const flagged = await data.create(employee.id, { first_name: 'Eva', marked: true, '@to': { 'core:ui-row': { 'core:ui-flag': { '@of': '${marked}', '@text': 'Marked' } } } })
    const icon = (await core.ui.element(flagged.id, 'core:ui-row')).element.children[1]
    expect([icon?.ui, icon?.attributes['@icon'], icon?.attributes['@text'], icon?.left_out]).toEqual(['core:ui-icon', 'check', 'Marked', []])
    // person card with @of the mother, who has no such key: the card, of the mother
    const withCard = await data.create(employee.id, { first_name: 'Ivo', mother: ana.id, '@to': { 'core:ui-row': { mum: { '@extends': card.id, '@of': '${mother.mother}' } } } })
    const mum = (await core.ui.element(withCard.id, 'core:ui-row')).element.children.find((child) => child.key === 'mum')
    expect(lines(mum as Element)).toEqual([`mum: ${card.id}`, '  text "Carla"', '  mail: text "carla@example.com"'])
    // a child with @of a relation that holds nothing is left out, and not reported
    const orphan = await data.create(employee.id, { first_name: 'Olga', '@to': { 'core:ui-row': { mum: { '@extends': card.id, '@of': '${mother}' } } } })
    const olga = (await core.ui.element(orphan.id, 'core:ui-row')).element
    expect([lines(olga), olga.left_out]).toEqual([['row', '  text "Olga"', '  flag "Status"'], []])
    // "core:ui-flag": null in the row of manager, which extends employee: the row without a flag
    expect(lines((await core.ui.element((await data.create(manager.id, { first_name: 'Max' })).id, 'core:ui-row')).element)).toEqual(['row', '  text "Max"'])
    // a definition without the flag, and a neuron that still sets its @severity: no flag, its @text is required
    const temp = await data.create(person.id, { '@name': 'temp' }, definition)
    const kept = await data.create(temp.id, { first_name: 'Tim', '@to': { 'core:ui-row': { 'core:ui-flag': { '@severity': 'danger' } } } })
    const tim = (await core.ui.element(kept.id, 'core:ui-row')).element
    expect([lines(tim), reports(tim)]).toEqual([['row', '  text "Tim"'], ['required DS-23.10 core:ui-flag.@text']])
    // "save" with no @extends anywhere: nothing for it, reported
    const saving = await data.create(temp.id, { first_name: 'Sam', '@to': { 'core:ui-row': { save: { '@text': 'Save' } } } })
    const sam = (await core.ui.element(saving.id, 'core:ui-row')).element
    expect([lines(sam), reports(sam)]).toEqual([['row', '  text "Sam"'], ['required DS-23.13 save.@extends']])
    // a person shows their spouse, who shows them: an error, at the second time
    const partner = await data.create(person.id, { '@fields': { spouse: { '@extends': person.id, '@nullable': true } } }, definition)
    const shows = await data.update(partner.id, partner.rev, { '@to': { 'core:ui-form': { spouse_card: { '@extends': 'core:ui-form', '@order': 9, '@of': '${spouse}' } } } })
    const marta = await data.create(shows.id, { first_name: 'Marta' })
    const jordi = await data.create(shows.id, { first_name: 'Jordi', spouse: marta.id })
    await data.update(marta.id, marta.rev, { spouse: jordi.id })
    const form = (await core.ui.element(marta.id)).element
    const second = form.children.find((child) => child.key === 'spouse_card')?.children.find((child) => child.key === 'spouse_card')
    expect([form.children.find((child) => child.key === 'spouse_card')?.ui, second?.ui, second?.error?.[0]?.rule, second?.error?.[0]?.values]).toEqual([
      'core:ui-form',
      null,
      'DS-13.7',
      { reason: 'cycle', key: 'core:ui-form' },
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
          'core:ui-row': {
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
    const row = (await core.ui.element((await data.create(thing.id, { name: 'Zoe' })).id, 'core:ui-row')).element
    // the text of core:neuron's row is a child too: entries of the chain add up (DS-23.13)
    expect(lines(row)).toEqual(['row', '  c: text "Zoe"', '  a: text "[Zoe]"', '  b: text "Hi Zoe"', '  text "Zoe"', '  d: text "ranked"'])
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
        'core:ui-row': {
          'core:ui-text': { '@text': '${name}', '@icon': 'star', inner: { '@extends': 'core:ui-text', '@text': 'x' } },
          'core:ui-flag': { '@order': 1, '@text': 'state', '@severity': '${status}' },
        },
      },
    })
    const row = (await core.ui.element(received.id, 'core:ui-row')).element
    // the generic element in place of the flag has no @order, so it comes by its key
    expect(lines(row)).toEqual(['row', '  core:ui-flag: generic not_an_option DS-21.7', '  text "Ada"'])
    expect(reports(row.children[1] as Element)).toEqual(['unknown_key DS-23.11 core:ui-text.@icon', 'unknown_key DS-23.11 core:ui-text.inner'])
    // a core name that this library does not define makes the neuron unresolved instead (DS-3.9)
    expect(row.children[0]?.error?.[0]?.at).toEqual(['core:ui-flag', '@severity'])
    // a local write is refused for an undeclared attribute, a child of an element that takes none, or a literal not valid for its attribute
    const write = async (to: unknown): Promise<string[]> => refused(data.create(kind.id, { name: 'Bo', status: 'ok', '@to': to }))
    expect(await write({ 'core:ui-row': { 'core:ui-text': { '@icon': 'star' } } })).toEqual(['unknown_key DS-23.11'])
    expect(await write({ 'core:ui-row': { 'core:ui-text': { inner: { '@extends': 'core:ui-text' } } } })).toEqual(['unknown_key DS-23.11'])
    expect(await write({ 'core:ui-row': { 'core:ui-text': { '@order': 'first' } } })).toEqual(['not_valid DS-21.17'])
    expect(await write({ 'core:ui-row': { 'core:ui-text': { '@order': '${status}', '@text': '${name}' } } })).toEqual(['written'])
    // a key whose UI definition is not in the copy is not checked, and changes no state (DS-16.2)
    expect(await write({ 'def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d99': { '@text': 1 } })).toEqual(['written'])
    expect(await write({ 'core:ui-row': 12 })).toEqual(['no_conversion DS-19.5'])
  })

  it('DS-23.3, DS-23.4: a custom UI sets attributes at its root and holds @children; a UI id is no representation', async () => {
    const { core, card, carla } = await office()
    const data = core.dataset
    expect(card.state).toBe('valid')
    expect(await refused(data.create('core:ui-row', { '@fields': { x: 'core:string' } }, definition))).toEqual(['not_allowed DS-23.3'])
    expect(await refused(data.create('core:ui-row', { '@to': { 'core:string': '@name' } }, definition))).toEqual(['not_allowed DS-23.3'])
    expect(await refused(data.create('core:ui-row', { '@fixed_children': {} }, definition))).toEqual(['not_allowed DS-23.3'])
    expect(await refused(data.create('core:ui-row', { '@unique': true }, definition))).toEqual(['not_allowed DS-20.8'])
    expect(await refused(data.create('core:ui-text', { '@icon': 'star' }, definition))).toEqual(['unknown_key DS-19.4'])
    const colored = await data.create('core:ui-text', { '@text': 'Hello ${core:string()}', '@color': 'accent' }, definition)
    const hello = (await core.ui.element({ kind: 'neuron', id: carla.id }, colored.id)).element
    expect([hello.ui, hello.attributes['@text'], hello.attributes['@color']]).toEqual([colored.id, 'Hello Carla', 'accent'])
    // the id of a UI definition is no representation (DS-16.14), and a path that reaches one elsewhere is an error
    expect(await data.represent(carla.id, 'core:ui-row')).toMatchObject({ ok: false, refusals: [{ rule: 'DS-16.14' }] })
    const reaching = await data.create(colored.id, { '@text': '${core:ui-row()}' }, definition)
    expect((await core.ui.element(carla.id, reaching.id)).element.error?.[0]?.rule).toBe('DS-16.14')
  })

  it('DS-23.5–23.7: an entry is attributes and children, a path to a UI definition, or null; children by UI or by name', async () => {
    const { core, person, ana, carla } = await office()
    const data = core.dataset
    // @extends in an entry gives an element of that UI definition, which implements the key
    const fluid = await data.create(person.id, { '@to': { 'core:ui-row': { '@extends': 'core:ui-row-fluid' } } }, definition)
    expect(lines((await core.ui.element((await data.create(fluid.id, { first_name: 'Fe' })).id, 'core:ui-row')).element)).toEqual(['row-fluid', '  text "Fe"'])
    // null removes every entry the chain gives under the key, so the thing is asked for core:ui (DS-23.13, DS-23.17)
    const removed = await data.create(person.id, { first_name: 'Nil', '@to': { 'core:ui-row': null } })
    expect((await core.ui.element(removed.id, 'core:ui-row')).element.ui).toBe('core:ui-form')
    // a path gives the element of its last segment, here the row of the mother
    const pathed = await data.create(person.id, { first_name: 'Pat', mother: ana.id, '@to': { 'core:ui-row': 'mother.core:ui-row()' } })
    expect(lines((await core.ui.element(pathed.id, 'core:ui-row')).element)).toEqual(['row', '  text "Ana"', '  flag "Status" danger'])
    // whose UI must implement the key
    const wrong = await data.create(person.id, { first_name: 'Wes', '@to': { 'core:ui-row': 'core:ui-text()' } })
    expect((await core.ui.element(wrong.id, 'core:ui-row')).element.error?.[0]?.rule).toBe('DS-23.6')
    // a key that is the id of no UI definition counts as a name, so without @extends it is left out, and reported (DS-23.7)
    const odd = await rawDocuments(core).get(carla.id)
    await rawDocuments(core).put({ ...odd, _id: carla.id, '@to': { 'core:ui-row': { 'core:string': { '@text': 'x' } } } })
    expect(reports((await core.ui.element(carla.id, 'core:ui-row')).element)).toEqual(['required DS-23.13 core:string.@extends'])
    // with @extends, it is a child like a named one
    await rawDocuments(core).put({ ...(await rawDocuments(core).get(carla.id)), _id: carla.id, '@to': { 'core:ui-row': { 'core:string': { '@extends': 'core:ui-text', '@text': 'x' } } } })
    expect(lines((await core.ui.element(carla.id, 'core:ui-row')).element)).toContain('  core:string: text "x"')
    // neither a name nor an id is left out, and reported
    await rawDocuments(core).put({ ...(await rawDocuments(core).get(carla.id)), _id: carla.id, '@to': { 'core:ui-row': { 'Odd-Key': { '@extends': 'core:ui-text', '@text': 'x' } } } })
    expect(reports((await core.ui.element(carla.id, 'core:ui-row')).element)).toEqual(['not_valid DS-23.7 Odd-Key'])
  })

  it('DS-23.20: a list shows its items a page at a time, each asked for @items_ui; it takes no other child', async () => {
    const { core, staff, employee } = await office()
    const data = core.dataset
    for (const name of ['Cy', 'Di', 'Ed']) await data.add(staff.id, (await data.create(employee.id, { first_name: name })).id)
    const list = (await core.ui.element(staff.id)).element
    expect(list.ui).toBe('core:ui-list')
    const first = await itemsOf(core, list, 2)
    expect(first.items.map((item) => lines(item.element)[1])).toEqual(['  text "Ana"', '  text "Luis"'])
    const next = await core.ui.items(list.items?.address as Address, { limit: 2, after: first.next as string })
    expect(next.items.map((item) => lines(item.element)[1])).toEqual(['  text "Cy"', '  text "Di"'])
    // an inline list: each item is a value, shown as its text
    const tags = await data.create('core:neuron', { '@fields': { tags: { '@extends': 'core:inline-list', '@items_extend': 'core:string', '@max_items': 5 } }, '@to': { 'core:ui': 'core:ui-list()', 'core:ui-list': { '@of': '${tags}' } } }, definition)
    const holder = await data.create(tags.id, { tags: ['red', 'green'] })
    expect((await itemsOf(core, (await core.ui.element(holder.id)).element)).items.map((item) => lines(item.element))).toEqual([['text "red"'], ['text "green"']])
    const inline = await core.ui.element({ kind: 'value', value: ['blue'], type: 'core:inline-list' }, 'core:ui-list')
    expect((await itemsOf(core, inline.element)).items.map((item) => lines(item.element))).toEqual([['text "blue"']])
    // a list takes no other child
    const extra = await data.create(employee.id, { first_name: 'Xi' })
    const raw = await rawDocuments(core).get(staff.id)
    await rawDocuments(core).put({ ...raw, _id: staff.id, '@to': { 'core:ui-list': { 'core:ui-text': { '@text': 'title' } } } })
    expect(reports((await core.ui.element(staff.id)).element)).toEqual(['unknown_key DS-23.11 core:ui-text'])
    expect(extra.state).toBe('valid')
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
    // the flag in an employee's core:ui-row adds no column: its core:ui-table-row is the empty one of core:neuron
    expect(rows.items.map((item) => lines(item.element))).toEqual([
      ['table-row', '  text "Ana"', '  mother: text "Ms. "'],
      ['table-row', '  text "Luis"', '  mother: text "none known"'],
      ['table-row', '  text "Rio"', '  mother: text "Ms. Gil"'],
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
    const form = (await core.ui.element(bea.id)).element
    expect(form.children.map((child) => [child.key, child.ui, child.label ?? null])).toEqual([
      ['born', 'core:ui-text-input', 'Born on'],
      ['first_name', 'core:ui-text-input', 'First Name'],
      ['last_name', 'core:ui-text-input', 'Last Name'],
      ['mother', 'core:ui-row', 'Mother'],
    ])
    // an inline field that holds null is still a thing: its value is null (DS-23.16)
    expect(form.children[0]?.thing).toEqual({ kind: 'value', value: null, type: 'core:date' })
    // these are its farthest layer, so an entry changes or removes each one by its name
    const trimmed = await data.create(labelled.id, { first_name: 'Ben', '@to': { 'core:ui-form': { last_name: null, born: { '@disabled': true } } } })
    const fields = (await core.ui.element(trimmed.id)).element.children
    expect(fields.map((child) => [child.key, child.attributes['@disabled']])).toEqual([
      ['born', true],
      ['first_name', false],
    ])
  })

  it('DS-23.29: a part has a budget of 10,000 steps, at most 16 children deep and 256 children at each level', async () => {
    const core = await fresh()
    const data = core.dataset
    const kind = await data.create('core:neuron', { '@fields': { a: 'core:string' } }, definition)
    // each part of a template is a step: 200 children of 60 parts each exceed the budget
    const heavy: Record<string, unknown> = {}
    for (let index = 0; index < 200; index += 1) heavy[`c${index}`] = { '@extends': 'core:ui-text', '@text': '${a}'.repeat(60) }
    const many = await data.create(kind.id, { a: 'x', '@to': { 'core:ui-row': heavy } })
    expect((await core.ui.element(many.id, 'core:ui-row')).element.error?.[0]).toMatchObject({ code: 'too_many_steps', rule: 'DS-23.29' })
    let deep: Record<string, unknown> = { '@extends': 'core:ui-text', '@text': 'bottom' }
    for (let level = 0; level < 17; level += 1) deep = { '@extends': 'core:ui-row', inner: deep }
    const nested = await data.create(kind.id, { a: 'x', '@to': { 'core:ui-row': { inner: deep } } })
    expect((await core.ui.element(nested.id, 'core:ui-row')).element.error?.[0]).toMatchObject({ code: 'too_deep', rule: 'DS-23.29' })
    const wide: Record<string, unknown> = {}
    for (let index = 0; index < 257; index += 1) wide[`c${index}`] = { '@extends': 'core:ui-text', '@text': 'x' }
    const broad = await data.create(kind.id, { a: 'x', '@to': { 'core:ui-row': wide } })
    expect((await core.ui.element(broad.id, 'core:ui-row')).element.error?.[0]?.rule).toBe('DS-23.29')
  })

  it('DS-23.30, T5: items are evaluated by themselves, each with its own budget; a UI that shows itself through a list is an error', async () => {
    const core = await fresh()
    const data = core.dataset
    const kind = await data.create('core:neuron', { '@fields': { a: 'core:string' }, '@to': { 'core:ui-row': { 'core:ui-text': { '@text': '${a}'.repeat(300) } } } }, definition)
    const list = await data.create('core:list', { '@items_extend': kind.id })
    // 40 items of about 600 steps each: more than one budget together, each within its own
    for (let index = 0; index < 40; index += 1) await data.add(list.id, (await data.create(kind.id, { a: 'y' })).id)
    const page = await itemsOf(core, (await core.ui.element(list.id)).element, 40)
    expect(page.items.map((item) => item.element.ui)).toEqual(Array.from({ length: 40 }, () => 'core:ui-row'))
    // a neuron whose UI is a list that holds the neuron itself, each item asked for core:ui
    const loop = await data.create('core:neuron', { '@fields': { items: 'core:list' }, '@to': { 'core:ui': 'core:ui-list()', 'core:ui-list': { '@of': '${items}', '@items_ui': 'core:ui' } } }, definition)
    const items = await data.create('core:list', {})
    const self = await data.create(loop.id, { items: items.id })
    await data.add(items.id, self.id)
    const again = await itemsOf(core, (await core.ui.element(self.id)).element)
    expect(again.items[0]?.element.error?.[0]).toMatchObject({ rule: 'DS-13.7', values: { reason: 'cycle', key: 'core:ui' } })
    // a UI that shows its own neuron directly
    const mirror = await data.create('core:neuron', { '@fields': { a: 'core:string' }, '@to': { 'core:ui-row': 'core:ui-row()' } }, definition)
    expect((await core.ui.element((await data.create(mirror.id, { a: 'm' })).id, 'core:ui-row')).element.error?.[0]?.rule).toBe('DS-13.7')
    // a chain of relations, each row showing the next: it stops at the depth of DS-23.29, and the core keeps serving
    const link = await data.create('core:neuron', { '@fields': { name: 'core:string' } }, definition)
    const linked = await data.update(link.id, link.rev, {
      '@fields': { name: 'core:string', next: { '@extends': link.id, '@nullable': true } },
      '@to': { 'core:ui-row': { 'core:ui-text': { '@text': '${name}' }, next: { '@extends': 'core:ui-row', '@of': '${next}' } } },
    })
    let previous: string | null = null
    for (let index = 0; index < 40; index += 1) previous = (await data.create(linked.id, { name: `n${index}`, ...(previous === null ? {} : { next: previous }) })).id
    expect((await core.ui.element(previous as string, 'core:ui-row')).element.error?.[0]?.rule).toBe('DS-23.29')
    expect((await data.read(previous as string))?.state).toBe('valid')
  })

  it('DS-23.30: more than 32 parts inside one another is an error', async () => {
    const core = await fresh()
    const data = core.dataset
    const box = await data.create('core:neuron', { '@fields': { items: { '@extends': 'core:list', '@nullable': true } }, '@to': { 'core:ui': 'core:ui-list()', 'core:ui-list': { '@of': '${items}', '@items_ui': 'core:ui' } } }, definition)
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
      element = page.items[0]?.element ?? element
      depth += 1
      if (page.items.length === 0) break
    }
    expect([depth, element.error?.[0]?.code, element.error?.[0]?.rule]).toEqual([33, 'too_deep', 'DS-23.30'])
  })

  it('DS-23.31–23.33: the app frame shows its header, menu and content; opening a neuron makes it the content', async () => {
    const { core, front, ana, luis } = await office()
    const data = core.dataset
    const menu = await data.create('core:list', {})
    await data.add(menu.id, ana.id)
    await data.add(menu.id, luis.id)
    const app = (await data.read(core.ui.appId)) as NeuronInstance
    await data.update(app.id, app.rev, { '@home': front.id, '@menu': menu.id, '@to': { 'core:string': { '@extends': 'core:to-string-template', '@expression': 'Office' } } })
    const frame = (await core.ui.app()).element
    expect(lines(frame)).toEqual(['app', '  header: row', '    text "Office"', '  menu: list', '  content: content'])
    const entries = await itemsOf(core, frame.children[1] as Element)
    expect(entries.items.map((item) => item.element.attributes['@click'])).toEqual([{ '@open': ana.id }, { '@open': luis.id }])
    const content = frame.children[2] as Element
    expect([content.thing, content.attributes['@ui']]).toEqual([{ kind: 'neuron', id: front.id }, 'core:ui'])
    const home = await core.ui.content(content.content as Address, null)
    expect(lines(home.element)).toEqual(['list'])
    const opened = await core.ui.content(content.content as Address, ana.id)
    expect(opened.element.ui).toBe('core:ui-form')
    // opening the app neuron leaves none open
    expect(lines((await core.ui.content(content.content as Address, core.ui.appId)).element)).toEqual(['list'])
    // the frame belongs to core:app: the app neuron does not hold it
    expect(Object.keys((await rawDocuments(core).get(core.ui.appId)) ?? {})).not.toContain('core:ui-app')
    expect(((await rawDocuments(core).get(core.ui.appId))?.['@to'] as Record<string, unknown>)['core:ui-app']).toBeUndefined()
    // without a home, the content still shows what is open (DS-23.32)
    const bare = (await data.read(core.ui.appId)) as NeuronInstance
    await data.update(bare.id, bare.rev, { '@home': null })
    const without = (await core.ui.app()).element.children.find((child) => child.key === 'content') as Element
    expect([without.thing, (await core.ui.content(without.content as Address, luis.id)).element.ui]).toEqual([null, 'core:ui-form'])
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
    await core.ui.element(orphan.id, 'core:ui-row')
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
    const kind = await data.create('core:neuron', { '@fields': { name: 'core:string', note: 'core:string' }, '@to': { 'core:string': 'name', 'core:ui-row': { 'core:ui-text': { '@text': '${name}' }, note: { '@extends': 'core:ui-flag', '@order': 1, '@text': 'note: ${note}' } } } }, definition)
    for (const payload of payloads) {
      const one = await data.create(kind.id, { name: payload, note: payload })
      const row = (await core.ui.element(one.id, 'core:ui-row')).element
      expect(row.children.map((child) => child.attributes['@text'])).toEqual([payload, `note: ${payload}`])
      expect((await core.ui.element(one.id)).element.children.map((child) => child.attributes['@value'])).toEqual([payload, payload])
    }
    // as a template in a definition, a payload is a path that does not parse, or literal text
    const literal = await data.create('core:neuron', { '@to': { 'core:ui-row': { 'core:ui-text': { '@text': '{{7*7}} <b>x()</b>' } } } }, definition)
    expect((await core.ui.element((await data.create(literal.id, {})).id, 'core:ui-row')).element.children[0]?.attributes['@text']).toBe('{{7*7}} <b>x()</b>')
    expect(await refused(data.create('core:neuron', { '@to': { 'core:ui-row': { 'core:ui-text': { '@text': '${constructor.constructor("x()")()}' } } } }, definition))).toEqual(['not_valid DS-16.19'])
    expect(ran).toBe(false)
    delete (globalThis as Record<string, unknown>)['x']
  })

  it('UI-4.1, UI-4.3, UI-4.4: elements are plain JSON with children in order, and say what they read so a core UI asks again', async () => {
    const { core, front, staff, ana, employee } = await office()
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
    expect((await itemsOf(core, part.element)).items.map((item) => lines(item.element)[1])).toEqual(['  text "Ana María"', '  text "Luis"', '  text "Nora"'])
  })
})
