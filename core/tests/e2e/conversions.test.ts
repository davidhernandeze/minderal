import { createDataset, NeuronRefusedError, type Core, type NeuronInstance } from '@minderal/core'
import { describe, expect, it } from 'vitest'
import { freshHome, track } from '../support/datasets.js'

/**
 * Conversions and parsing (dataset.md §17, §19): definitions read foreign inputs through `@from`, in as many steps
 * as their keys declare, and every result runs the definition's `@self`.
 */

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

/** A parsing as the report gives it: the result, or the first refusal's code and rule; and the keys it went through. */
async function parsed(core: Core, input: unknown, into: string, kind?: string): Promise<{ result: unknown; passed: readonly string[] }> {
  const report = await core.dataset.parseReport(input, into, kind === undefined ? {} : { kind })
  if (!report.ok) return { result: `refused ${report.refusals.map((one) => `${one.code} ${one.rule}`).join(', ')}`, passed: report.passed }
  return { result: report.value, passed: report.passed }
}

/** §17's crm_contact and person, and a business_card read from a picture (a custom primitive) or its JSON. */
async function people() {
  const core = await fresh()
  const data = core.dataset
  const crm = await data.create(
    'core:neuron',
    {
      '@name': 'crm_contact',
      '@fields': { name: 'core:string', email: { '@extends': 'core:string', '@nullable': true }, crm_id: 'core:string' },
      '@from': {
        'core:inline-dictionary': {
          '@extends': 'core:parse-map',
          '@map': { name: { '@extends': 'core:to-string-template', '@expression': '${firstName} ${lastName}' }, email: 'contact.mail', crm_id: 'id' },
        },
      },
    },
    definition,
  )
  // a picture is long: a name is not one
  const image = await data.create('core:string', { '@name': 'image', '@min': 12, '@max': 100000 }, definition)
  const card = await data.create(
    'core:neuron',
    {
      '@name': 'business_card',
      '@fields': { name: 'core:string', email: { '@extends': 'core:string', '@nullable': true } },
      '@from': {
        [image.id]: { '@extends': 'core:parse-map', '@map': { name: { '@extends': 'core:to-string-template', '@expression': 'Read from ${@}' } } },
        'core:inline-dictionary': { '@extends': 'core:parse-map', '@map': { name: 'holder', email: 'mail' } },
      },
    },
    definition,
  )
  const person = await data.create(
    'core:neuron',
    {
      '@name': 'person',
      '@fields': { name: 'core:string', email: { '@extends': 'core:string', '@nullable': true } },
      '@to': { 'core:string': 'name' },
      '@from': {
        'core:string': { '@extends': 'core:parse-into-field', '@field': 'name' },
        'core:inline-dictionary': {
          '@extends': 'core:parse-switch',
          '@cases': [
            { '@has': ['firstName', 'id'], '@then': crm.id },
            { '@if': { type: 'card' }, '@then': card.id },
          ],
          '@returns': [crm.id, card.id],
        },
        [image.id]: [card.id],
        [crm.id]: {},
        [card.id]: {},
      },
    },
    definition,
  )
  return { core, data, crm, card, image, person }
}

describe('§19 examples: the inputs of person', () => {
  it('DS-19.5–19.12, DS-17.16–17.21: a string, its own form, CRM JSON, a card, a picture; refused for no case, a number and null', async () => {
    const { core, crm, card, image, person } = await people()
    for (const one of [crm, card, image, person]) expect(one.state).toBe('valid')
    expect(await parsed(core, 'David', person.id)).toEqual({ result: { name: 'David' }, passed: ['core:string'] })
    expect(await parsed(core, { name: 'David' }, person.id)).toEqual({ result: { name: 'David' }, passed: [] })
    expect((await parsed(core, { nme: 'David' }, person.id)).result).toBe('refused not_valid DS-17.13')
    // re-enters as crm_contact, whose own conversion maps the JSON; crm_id is left out (DS-17.17)
    expect(await parsed(core, { firstName: 'David', id: '7' }, person.id)).toEqual({ result: { name: 'David ', email: null }, passed: ['core:inline-dictionary', 'core:inline-dictionary', crm.id] })
    // a picture, and the JSON of a card, re-enter as business_card
    expect((await parsed(core, 'image-bytes-0001', person.id)).result).toEqual({ name: 'Read from image-bytes-0001' })
    expect((await parsed(core, { type: 'card', holder: 'Ana', mail: 'ana@example.com' }, person.id)).result).toEqual({ name: 'Ana', email: 'ana@example.com' })
    // a card's JSON, naming the kind business_card
    expect((await parsed(core, { holder: 'Bo' }, person.id, card.id)).result).toEqual({ name: 'Bo', email: null })
    expect((await parsed(core, 25, person.id)).result).toBe('refused no_conversion DS-19.5')
    expect((await parsed(core, null, person.id)).result).toBe('refused no_conversion DS-19.5')
  })

  it('DS-19.6: a stored crm_contact is read by its key; a stored lead, which person has no key for, by the @to of lead', async () => {
    const { core, data, crm, person } = await people()
    const contact = await data.create(crm.id, { name: 'Eve', email: 'eve@example.com', crm_id: '9' })
    const thing = (await data.read(contact.id))!
    // a neuron instance as the input of parsing
    expect((await core.dataset.parseReport(thing, person.id)).ok).toBe(true)
    const viaKey = await core.dataset.parseReport(thing, person.id)
    expect(viaKey.ok && [viaKey.value, viaKey.passed]).toEqual([{ name: 'Eve', email: 'eve@example.com' }, [crm.id]])
    const lead = await data.create('core:neuron', { '@name': 'lead', '@fields': { title: 'core:string' }, '@to': { [person.id]: { '@extends': 'core:parse-map', '@map': { name: 'title' } } } }, definition)
    const one = await data.create(lead.id, { title: 'Big lead' })
    const viaTo = await core.dataset.parseReport((await data.read(one.id))!, person.id)
    expect(viaTo.ok && viaTo.value).toEqual({ name: 'Big lead' })
    // DS-16.13: converting the lead to person gives a draft, read as a theoretical neuron
    expect(await data.evaluate(one.id, `${person.id}().name`)).toMatchObject({ ok: true, value: { value: 'Big lead' } })
  })

  it('DS-17.12, DS-19.12, DS-17.30, DS-19.18: employee re-enters through empty_employee and string, and every way ends in @self', async () => {
    const core = await fresh()
    const data = core.dataset
    const empty = await data.create('core:neuron', { '@name': 'empty_employee', '@fields': { name: 'core:string' } }, definition)
    const employee = await data.create(
      'core:neuron',
      {
        '@name': 'employee',
        '@fields': { name: 'core:string', status: { '@extends': 'core:string', '@default': 'new' } },
        '@from': {
          'core:string': { '@extends': 'core:parse-into-field', '@field': 'name', '@returns': [empty.id] },
          'core:inline-dictionary': { '@extends': 'core:parse-value', '@value': 'label', '@returns': ['core:string'] },
          [empty.id]: {},
          '@self': [{ '@extends': 'core:parse-when', '@if': { status: 'new' }, '@then': { name: { '@max': 40 } } }],
        },
      },
      definition,
    )
    expect(employee.state).toBe('valid')
    expect(await parsed(core, 'Ana', employee.id)).toEqual({ result: { name: 'Ana' }, passed: ['core:string', empty.id] })
    expect(await parsed(core, { label: 'Ana' }, employee.id)).toEqual({ result: { name: 'Ana' }, passed: ['core:inline-dictionary', 'core:string', empty.id] })
    const stored = await data.create(empty.id, { name: 'Bo' })
    const fromStored = await data.parseReport((await data.read(stored.id))!, employee.id)
    expect(fromStored.ok && [fromStored.value, fromStored.passed]).toEqual([{ name: 'Bo' }, [empty.id]])
    // @self runs whichever way: with status new, a long name is refused (DS-17.30)
    expect((await parsed(core, 'A'.repeat(41), employee.id)).result).toBe('refused too_long DS-21.7')
    expect((await parsed(core, { name: 'A'.repeat(41), status: 'old' }, employee.id)).result).toEqual({ name: 'A'.repeat(41), status: 'old' })
    // a write reads a string too, and stores the employee it gives
    const ana = await data.create(employee.id, 'Ana')
    expect([ana.state, ana.stored['name'], ana.values['status']?.value]).toEqual(['valid', 'Ana', 'new'])
  })

  it('DS-19.15, DS-17.13, DS-19.13: an email becomes a url and then a link; "hello" fits nothing and core:null gives the link from nowhere', async () => {
    const core = await fresh()
    const link = await core.dataset.create(
      'core:neuron',
      {
        '@name': 'link',
        '@fields': { url: 'core:url' },
        '@from': {
          'core:string': ['core:url', 'core:email', 'core:null'],
          'core:email': { '@extends': 'core:to-string-template', '@expression': 'mailto:${@}', '@returns': ['core:url'] },
          'core:url': { '@extends': 'core:parse-into-field', '@field': 'url' },
          'core:null': { '@extends': 'core:parse-values', '@values': [{ '@equals': null, '@then': { url: 'https://example.com' } }] },
        },
      },
      definition,
    )
    expect(link.state).toBe('valid')
    expect(await parsed(core, 'ana@example.com', link.id)).toEqual({ result: { url: 'mailto:ana@example.com' }, passed: ['core:email', 'core:url'] })
    expect(await parsed(core, 'hello', link.id)).toEqual({ result: { url: 'https://example.com' }, passed: ['core:string', 'core:null'] })
    expect(await parsed(core, null, link.id)).toEqual({ result: { url: 'https://example.com' }, passed: ['core:null'] })
  })

  it('DS-17.30, DS-17.28: a measure with b true keeps a under 100; a stored one that breaks it is invalid', async () => {
    const core = await fresh()
    const measure = await core.dataset.create('core:neuron', { '@name': 'measure', '@fields': { a: 'core:number', b: 'core:boolean' }, '@from': { '@self': [{ '@extends': 'core:parse-when', '@if': { b: true }, '@then': { a: { '@max': 100 } } }] } }, definition)
    expect(measure.state).toBe('valid')
    expect(await refused(core.dataset.create(measure.id, { a: 150, b: true }))).toEqual(['out_of_range DS-21.16 a'])
    expect((await core.dataset.create(measure.id, { a: 150, b: false })).state).toBe('valid')
    // a stored one that breaks the entry of its definition
    await core.dataset.writeTemplate([{ _id: 'data:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d99', '@extends': measure.id, '@created_at': '2025-01-01T00:00:00.000Z', a: 150, b: true } as { _id: string }])
    const stored = (await core.dataset.read('data:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d99'))!
    expect([stored.state, stored.broken.map((one) => `${one.code} ${one.at.join('.')}`)]).toEqual(['invalid', ['out_of_range a']])
    // its entries are checked against its shape (DS-17.30)
    expect(await refused(core.dataset.create('core:neuron', { '@fields': { a: 'core:number' }, '@from': { '@self': [{ '@extends': 'core:parse-when', '@if': { c: true }, '@then': { a: { '@max': 1 } } }] } }, definition))).toEqual(['not_valid DS-17.30 @from.@self.0.@if.c'])
    expect(await refused(core.dataset.create('core:neuron', { '@fields': { a: 'core:number' }, '@from': { '@self': [{ '@extends': 'core:parse-when', '@if': { a: 1 }, '@then': { a: { '@trim': true } } }] } }, definition))).toEqual(['unknown_key DS-14.9 @from.@self.0.@then.a.@trim'])
  })
})

describe('§17 also to cover: what makes a conversion invalid or unusable', () => {
  it('DS-17.24: a field renamed in a parent leaves the child valid, and the conversion naming it an integrity error', async () => {
    const core = await fresh()
    const data = core.dataset
    const base = await data.create('core:neuron', { '@name': 'base', '@fields': { name: 'core:string' } }, definition)
    const person = await data.create(base.id, { '@name': 'person', '@from': { 'core:string': { '@extends': 'core:parse-into-field', '@field': 'name' } } }, definition)
    expect(await parsed(core, 'Ana', person.id)).toMatchObject({ result: { name: 'Ana' } })
    await data.update(base.id, base.rev, { '@fields': { full_name: 'core:string' } })
    expect((await data.read(person.id))?.state).toBe('valid')
    expect((await parsed(core, 'Ana', person.id)).result).toBe('refused integrity DS-17.24')
    // a local write of the definition with its own conversion unusable is refused
    const fresh2 = (await data.read(person.id))!
    expect(await refused(data.update(person.id, fresh2.rev, { '@description': 'x' }))).toEqual(['not_valid DS-17.24 @from.core:string'])
  })

  it('DS-17.8, DS-17.24, DS-19.15, DS-17.23, DS-17.7: a nearer key wins; returning a definition with no key or its own key is refused; two keys returning each other is an integrity error', async () => {
    const core = await fresh()
    const data = core.dataset
    const person = await data.create('core:neuron', { '@name': 'person', '@fields': { name: 'core:string', note: { '@extends': 'core:string', '@nullable': true } }, '@from': { 'core:string': { '@extends': 'core:parse-into-field', '@field': 'name' } } }, definition)
    const vip = await data.create(person.id, { '@name': 'vip', '@from': { 'core:string': { '@extends': 'core:parse-into-field', '@field': 'note', '@returns': ['@self'] } } }, definition)
    // its own key wins (DS-17.8): it fills note alone, and name, which has no default, is required
    expect((await parsed(core, 'Ana', vip.id)).result).toBe('refused required DS-14.15')
    expect(await refused(data.create('core:neuron', { '@fields': { name: 'core:string' }, '@from': { 'core:string': { '@extends': 'core:parse-into-field', '@field': 'name', '@returns': ['core:email'] } } }, definition))).toEqual(['not_valid DS-17.24 @from.core:string'])
    expect(await refused(data.create('core:neuron', { '@fields': { name: 'core:string' }, '@from': { 'core:string': ['core:string'] } }, definition))).toEqual(['not_valid DS-17.24 @from.core:string'])
    // two keys that return each other: each is usable, and running them is an integrity error
    const loop = await data.create('core:neuron', { '@fields': { name: 'core:string' }, '@from': { 'core:string': ['core:email'], 'core:email': ['core:string'] } }, definition)
    expect(loop.state).toBe('valid')
    expect((await parsed(core, 'ana@example.com', loop.id)).result).toBe('refused integrity DS-19.15')
    // a path ["Content-Type"] reads a key that is no name
    const header = await data.create('core:neuron', { '@fields': { type: 'core:string' }, '@from': { 'core:inline-dictionary': { '@extends': 'core:parse-map', '@map': { type: '["Content-Type"]' } } } }, definition)
    expect((await parsed(core, { 'Content-Type': 'text/plain' }, header.id)).result).toEqual({ type: 'text/plain' })
    // a data neuron holds no @from
    expect(await refused(data.create(person.id, { name: 'Ana', '@from': {} }))).toEqual(['not_allowed DS-17.7 @from'])
    // a custom primitive holds no @self, and a conversion is written as DS-17.11 says
    expect(await refused(data.create('core:string', { '@from': { '@self': [] } }, definition))).toEqual(['not_allowed DS-17.7 @from.@self'])
    expect(await refused(data.create('core:neuron', { '@fields': { name: 'core:string' }, '@from': { 'core:string': { '@extends': 'core:parse-into-field', '@field': 'name', '@max': 1 } } }, definition))).toEqual(['unknown_key DS-17.11 @from.core:string.@max'])
  })
})

describe('§19 also to cover', () => {
  async function definitions(core: Core, fields: object, from: object): Promise<NeuronInstance> {
    return core.dataset.create('core:neuron', { '@fields': fields, '@from': from }, definition)
  }

  it('DS-19.32, DS-19.33, DS-19.3: neuron parsers that undo each other are refused; three bad fields give three refusals; JSON with __proto__ is refused', async () => {
    const core = await fresh()
    const flip = await definitions(core, { a: { '@extends': 'core:string', '@max': 10 }, b: 'core:boolean' }, {
      '@self': [
        { '@extends': 'core:parse-when', '@if': { a: 'ab' }, '@then': { a: { '@slice': 1 } } },
        { '@extends': 'core:parse-when', '@if': { b: true }, '@then': { a: { '@slice': 2 } } },
      ],
    })
    expect((await parsed(core, { a: 'abc', b: true }, flip.id)).result).toBe('refused not_valid DS-19.32')
    const three = await definitions(core, { a: 'core:number', b: 'core:email', c: { '@extends': 'core:string', '@max': 2 } }, {})
    expect(await refused(core.dataset.create(three.id, { a: 'x', b: 'not an email', c: 'long' }))).toHaveLength(3)
    expect((await parsed(core, JSON.parse('{"__proto__": 1}'), three.id)).result).toMatch(/^refused not_allowed DS-5\.5/)
  })

  it('DS-19.13, DS-19.8, DS-19.14: core:null gives null to @self; two unrelated keys take the first by id; a result that fits no entry, and a reject with core:null in @returns, refuse', async () => {
    const core = await fresh()
    const nothing = await core.dataset.create('core:string', { '@name': 'maybe', '@from': { 'core:null': ['@self'] } }, definition)
    expect(await parsed(core, null, nothing.id)).toEqual({ result: null, passed: ['core:null'] })
    const a = await core.dataset.create('core:string', { '@name': 'a' }, definition)
    const b = await core.dataset.create('core:string', { '@name': 'b' }, definition)
    const first = [a.id, b.id].sort()[0] as string
    const either = await definitions(core, { from: 'core:string' }, { [a.id]: { '@extends': 'core:parse-into-field', '@field': 'from' }, [b.id]: { '@extends': 'core:parse-into-field', '@field': 'from' } })
    expect((await parsed(core, 'x', either.id)).passed).toEqual([first])
    const misfit = await definitions(core, { e: 'core:email' }, { 'core:string': { '@extends': 'core:parse-unchanged', '@returns': ['core:email'] }, 'core:email': { '@extends': 'core:parse-into-field', '@field': 'e' } })
    expect((await parsed(core, 'not a number', misfit.id)).result).toBe('refused integrity DS-19.14')
    const strict = await core.dataset.create('core:string', { '@name': 'strict', '@options': ['a'], '@from': { 'core:string': { '@extends': 'core:parse-values', '@values': [{ '@equals': 'A', '@then': 'b' }], '@returns': ['@self', 'core:null'] }, 'core:null': ['@self'] } }, definition)
    expect((await parsed(core, 'A', strict.id)).result).toBe('refused not_an_option DS-21.7')
  })

  it('DS-19.21, DS-19.9: a key whose definition has not arrived leaves the own form and refuses the rest; a named kind is read as the kind, though its JSON has the target\'s own form', async () => {
    const core = await fresh()
    const missing = 'def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d77'
    const waiting = await definitions(core, { name: 'core:string' }, { [missing]: {}, 'core:string': { '@extends': 'core:parse-into-field', '@field': 'name' } })
    expect(waiting.state).toBe('valid')
    expect((await parsed(core, { name: 'Ana' }, waiting.id)).result).toEqual({ name: 'Ana' })
    expect((await parsed(core, 'Ana', waiting.id)).result).toBe('refused missing_definition DS-19.21')
    const other = await core.dataset.create('core:neuron', { '@name': 'other', '@fields': { name: 'core:string' } }, definition)
    const target = await definitions(core, { name: 'core:string' }, { [other.id]: { '@extends': 'core:parse-map', '@map': { name: { '@extends': 'core:to-string-template', '@expression': 'from ${name}' } } } })
    expect((await parsed(core, { name: 'Ana' }, target.id)).result).toEqual({ name: 'Ana' })
    expect((await parsed(core, { name: 'Ana' }, target.id, other.id)).result).toEqual({ name: 'from Ana' })
  })

  it('DS-22.13: a neuron that requires a list, saved without one, gets one of its own', async () => {
    const core = await fresh()
    const team = await core.dataset.create('core:neuron', { '@fields': { members: 'core:list' } }, definition)
    const report = await core.dataset.parseReport({}, team.id)
    expect(report.ok && [report.value, report.holdsDrafts]).toEqual([{ members: {} }, true])
    const editing = core.dataset.draft(team.id)
    const saved = await editing.save()
    expect((await core.dataset.read(saved.stored['members'] as string))?.chain).toContain('core:list')
  })
})

describe('conversion kinds and neuron parsers', () => {
  it('DS-17.10, DS-17.14, DS-17.15: kind ids start with core:parse- or core:to-; parse-unchanged gives its input; @null_when gives null and needs a core:null key', async () => {
    const core = await fresh()
    const kinds = core.library.ids().filter((id) => core.library.chain(id).includes('core:conversion') || core.library.chain(id).includes('core:neuron-parser'))
    for (const id of core.library.ids()) {
      const named = id.startsWith('core:parse-') || id.startsWith('core:to-')
      expect(named, id).toBe(kinds.includes(id) && id !== 'core:conversion' && id !== 'core:neuron-parser')
    }
    const plain = await core.dataset.create('core:neuron', { '@fields': { name: 'core:string' }, '@from': { 'core:inline-dictionary': ['@self'] } }, definition)
    expect((await parsed(core, { name: 'Ana' }, plain.id)).result).toEqual({ name: 'Ana' })
    const tag = await core.dataset.create('core:string', { '@name': 'tag', '@from': { 'core:number': { '@extends': 'core:parse-unchanged', '@null_when': [0] }, 'core:null': { '@extends': 'core:parse-values', '@values': [{ '@equals': null, '@then': 'none' }] } } }, definition)
    expect(await parsed(core, 0, tag.id)).toEqual({ result: 'none', passed: ['core:number', 'core:null'] })
    expect(await refused(core.dataset.create('core:neuron', { '@fields': { name: 'core:string' }, '@from': { 'core:string': { '@extends': 'core:parse-into-field', '@field': 'name', '@null_when': [''] } } }, definition))).toEqual(['not_valid DS-17.24 @from.core:string'])
  })

  it('DS-17.25, DS-17.26, DS-17.27, DS-19.30, DS-19.31: entries extend a neuron parser kind, add up along the chain from the base, and an update reads the values the input does not hold', async () => {
    const core = await fresh()
    const data = core.dataset
    expect(await refused(data.create('core:neuron', { '@fields': { a: 'core:string' }, '@from': { '@self': [{ '@extends': 'core:parse-values', '@values': [{ '@equals': 1, '@then': 2 }] }] } }, definition))).toEqual(['not_valid DS-17.25 @from.@self.0.@extends'])
    expect(await refused(data.create('core:neuron', { '@fields': { a: 'core:string' }, '@from': { '@self': ['core:parse-when'] } }, definition))).toEqual(['not_valid DS-17.26 @from.@self.0'])
    const base = await data.create('core:neuron', { '@fields': { a: { '@extends': 'core:string', '@max': 20 }, short: 'core:boolean' }, '@from': { '@self': [{ '@extends': 'core:parse-when', '@if': { short: true }, '@then': { a: { '@max': 5 } } }] } }, definition)
    // a sub-definition adds an entry, and the base's still applies (DS-17.27); the base's runs first (DS-19.30)
    const child = await data.create(base.id, { '@from': { '@self': [{ '@extends': 'core:parse-when', '@if': { short: false }, '@then': { a: { '@slice': 3 } } }] } }, definition)
    expect((await parsed(core, { a: 'abcdefgh', short: true }, child.id)).result).toBe('refused too_long DS-21.7')
    expect((await parsed(core, { a: 'abcdefgh', short: false }, child.id)).result).toEqual({ a: 'abc', short: false })
    // an update: a field the input does not hold reads the neuron's value (DS-19.30)
    const one = await data.create(base.id, { a: 'abcdefgh', short: false })
    expect(await refused(data.update(one.id, one.rev, { short: true }))).toEqual(['too_long DS-21.7 a'])
  })

  it('DS-17.29: a neuron parser reads the values of its own neuron: a relation is compared by its id, never read', async () => {
    const core = await fresh()
    const data = core.dataset
    const person = await data.create('core:neuron', { '@name': 'person', '@fields': { name: 'core:string' } }, definition)
    const ana = await data.create(person.id, { name: 'Ana' })
    const task = await data.create('core:neuron', { '@fields': { owner: { '@extends': person.id, '@nullable': true }, note: 'core:string' }, '@from': { '@self': [{ '@extends': 'core:parse-when', '@if': { owner: ana.id }, '@then': { note: { '@max': 3 } } }] } }, definition)
    expect(await refused(data.create(task.id, { owner: ana.id, note: 'long note' }))).toEqual(['too_long DS-21.7 note'])
    expect((await data.create(task.id, { owner: null, note: 'long note' })).state).toBe('valid')
  })

  it('DS-19.16: parsing more than 8 definitions deep, through relations, is refused', async () => {
    const core = await fresh()
    const data = core.dataset
    let next = await data.create('core:neuron', { '@fields': { name: 'core:string' }, '@from': { 'core:string': { '@extends': 'core:parse-into-field', '@field': 'name' } } }, definition)
    const chain: NeuronInstance[] = [next]
    for (let index = 0; index < 8; index += 1) {
      next = await data.create('core:neuron', { '@fields': { next: next.id }, '@from': { 'core:string': { '@extends': 'core:parse-into-field', '@field': 'next' } } }, definition)
      chain.push(next)
    }
    // eight deep is parsed, nine is not
    expect((await data.parseReport('x', (chain[7] as NeuronInstance).id)).ok).toBe(true)
    expect((await parsed(core, 'x', (chain[8] as NeuronInstance).id)).result).toBe('refused too_deep DS-19.16')
  })
})
