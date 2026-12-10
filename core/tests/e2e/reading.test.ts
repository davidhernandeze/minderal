import { createDataset, NeuronRefusedError, type Core, type Element } from '@minderal/core'
import { describe, expect, it } from 'vitest'
import { freshHome, track } from '../support/datasets.js'

/**
 * Reading and computing (dataset.md DS-16.16–16.18): a segment without `()` reads what is stored, one with `()`
 * computes. A field MAY be keyed by the id of its type (DS-12.5, DS-14.8).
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
    return error.refusals.map((one) => `${one.code} ${one.rule} ${one.at.join('.')}`)
  }
}

const value = (evaluation: Awaited<ReturnType<Core['dataset']['evaluate']>>): unknown => {
  if (!evaluation.ok) return `error ${evaluation.refusals[0]?.code} ${evaluation.refusals[0]?.rule}${typeof evaluation.refusals[0]?.values['reason'] === 'string' ? ` ${evaluation.refusals[0]?.values['reason']}` : ''}`
  const result = evaluation.value
  if (result === null) return null
  return result.kind === 'value' ? result.value : `neuron ${result.text}`
}

/** The note of the design: its text is a field keyed `core:string`, and the text it gives itself says if it is done. */
async function notes() {
  const core = await fresh()
  const note = await core.dataset.create(
    'core:neuron',
    {
      '@name': 'note',
      '@fields': { 'core:string': {}, done: { '@extends': 'core:boolean', '@default': false } },
      '@to': { 'core:string': { '@extends': 'core:to-string-template', '@expression': '${core:string} (done: ${done.core:string()})' } },
    },
    definition,
  )
  const milk = await core.dataset.create(note.id, { 'core:string': 'buy milk', done: true })
  return { core, note, milk }
}

describe('DS-12.5, DS-14.8: fields keyed by the id of their type', () => {
  it('a key that is an id declares the field of that type; its value is stored under the id, and read without ()', async () => {
    const { core, note, milk } = await notes()
    expect(milk.state).toBe('valid')
    expect((await core.dataset.read(milk.id))?.stored['core:string']).toBe('buy milk')
    // reading is the stored value; computing is the text the note gives itself, which a list shows (DS-16.10)
    expect(value(await core.dataset.evaluate(milk.id, 'core:string'))).toBe('buy milk')
    expect(value(await core.dataset.evaluate(milk.id, 'core:string()'))).toBe('buy milk (done: true)')
    expect(milk.text).toBe('buy milk (done: true)')
    // the field is parsed as any field of its type
    expect(await refused(core.dataset.create(note.id, { 'core:string': { text: 'x' } }))).toEqual(['no_conversion DS-19.5 core:string'])
    expect((await core.dataset.read(note.id))?.state).toBe('valid')
  })

  it('its declaration holds the type\'s @ keys and no other @extends; an inherited one is overridden by @default alone; a key that is no id is a name', async () => {
    const core = await fresh()
    const data = core.dataset
    const base = await data.create('core:neuron', { '@fields': { 'core:string': { '@max': 5 } } }, definition)
    expect(await refused(data.create(base.id, { 'core:string': 'longer than five' }))).toEqual(['too_long DS-21.7 core:string'])
    const child = await data.create(base.id, { '@fields': { 'core:string': { '@default': 'hi' } } }, definition)
    expect(value(await data.evaluate((await data.create(child.id, {})).id, 'core:string'))).toBe('hi')
    expect(await refused(data.create('core:neuron', { '@fields': { 'core:string': { '@extends': 'core:email' } } }, definition))).toEqual(['not_valid DS-14.8 @fields.core:string.@extends'])
    expect(await refused(data.create(base.id, { '@fields': { 'core:string': { '@max': 9 } } }, definition))).toEqual(['not_allowed DS-8.11 @fields.core:string'])
    // a name with no @extends and no inherited field is an override of nothing (DS-14.13)
    expect(await refused(data.create('core:neuron', { '@fields': { name: {} } }, definition))).toEqual(['not_valid DS-14.13 @fields.name'])
    // a relation keyed by the id of its target's definition
    const person = await data.create('core:neuron', { '@name': 'person', '@fields': { first_name: 'core:string' }, '@to': { 'core:string': 'first_name' } }, definition)
    const ticket = await data.create('core:neuron', { '@fields': { [person.id]: { '@nullable': true } } }, definition)
    const ana = await data.create(person.id, { first_name: 'Ana' })
    const one = await data.create(ticket.id, { [person.id]: ana.id })
    expect(value(await data.evaluate(one.id, `${person.id}.first_name`))).toBe('Ana')
  })

  it('DS-23.28, DS-16.20, DS-23.7: a form has a child keyed by the id, labelled by the text of its definition', async () => {
    const core = await fresh()
    const data = core.dataset
    const description = await data.create('core:string', { '@name': 'Description' }, definition)
    const card = await data.create('core:neuron', { '@fields': { [description.id]: {}, 'core:email': { '@nullable': true } } }, definition)
    const one = await data.create(card.id, { [description.id]: 'A card', 'core:email': 'a@example.com' })
    const form = (await core.ui.element(one.id, 'core:ui-form')).element
    expect(form.children.map((child: Element) => [child.key, child.label, child.ui, child.attributes['@value']])).toEqual(
      [
        [description.id, 'Description', 'core:ui-text-input', 'A card'],
        ['core:email', 'core:email', 'core:ui-text-input', 'a@example.com'],
      ].sort((a, b) => ((a[0] as string) < (b[0] as string) ? -1 : 1)),
    )
  })
})

describe('DS-16.16–16.18: a segment reads, unless a call says it computes', () => {
  it('a call on an id converts; on a field it is an error; a function is called only in a step; after a value comes a call', async () => {
    const { core, milk, note } = await notes()
    const data = core.dataset
    expect(value(await data.evaluate(milk.id, 'done.core:string()'))).toBe('true')
    expect(value(await data.evaluate(milk.id, 'done()'))).toBe('error not_valid DS-16.17 a field is read without ()')
    expect(value(await data.evaluate(milk.id, 'done.core:string'))).toBe('error not_valid DS-16.17 a value has no members: convert it with ()')
    expect(value(await data.evaluate(milk.id, 'core:email'))).toBe('error unknown_key DS-16.17')
    // a conversion that declares no inputs takes no arguments
    expect(value(await data.evaluate(milk.id, 'core:string(width: 3)'))).toBe('error unknown_key DS-16.17 takes no such input')
    await data.update(note.id, (await data.read(note.id))!.rev, { '@functions': { finish: { '@extends': '@set()' } } })
    expect(value(await data.evaluate(milk.id, 'finish()'))).toBe('error not_valid DS-16.18 a function runs in a step')
    expect(value(await data.evaluate(milk.id, 'finish'))).toBe('error not_valid DS-16.18')
    // a string takes no number index, so core:string[0] reads the field core:string[], which the note has not
    expect(value(await data.evaluate(milk.id, 'core:string[0]'))).toBe('error unknown_key DS-16.17')
    // @ alone is the thing the path starts at
    expect(value(await data.evaluate(milk.id, '@'))).toBe('neuron buy milk (done: true)')
  })

  it('DS-17.23, DS-16.2: in an input path every id is called; an entry that converts without () is refused', async () => {
    const core = await fresh()
    expect(await refused(core.dataset.create('core:decimal', { '@name': 'Price', '@to': { 'core:string': '@.core:string' } }, definition))).toEqual(['not_valid DS-16.2 @to.core:string'])
    const price = await core.dataset.create('core:decimal', { '@name': 'Price', '@to': { 'core:uppercase': '@.core:string()' } }, definition)
    expect(price.state).toBe('valid')
  })
})

describe('DS-14.8, DS-21.23: type expressions, T[] and V<K>, as a field\'s type and as its key', () => {
  async function people() {
    const core = await fresh()
    const data = core.dataset
    const person = await data.create('core:neuron', { '@name': 'Person', '@fields': { first_name: 'core:string' }, '@to': { 'core:string': 'first_name' } }, definition)
    const ana = await data.create(person.id, { first_name: 'Ana' })
    return { core, data, person, ana }
  }

  it('T[] of an inline type is an inline list: as a key, as a type, with @max_items as any inline list needs', async () => {
    const { data } = await people()
    const card = await data.create('core:neuron', { '@fields': { 'core:string[]': { '@max_items': 3 }, tags: { '@extends': 'core:email[]', '@max_items': 2 } } }, definition)
    const one = await data.create(card.id, { 'core:string[]': ['a', 'b'], tags: ['ana@example.com'] })
    expect(one.state).toBe('valid')
    expect(value(await data.evaluate(one.id, 'core:string[]'))).toEqual(['a', 'b'])
    expect(value(await data.evaluate(one.id, 'core:string[][1]'))).toBe('b')
    expect(value(await data.evaluate(one.id, 'core:string[][0].core:uppercase()'))).toBe('A')
    expect(value(await data.evaluate(one.id, 'tags[0]'))).toBe('ana@example.com')
    expect(await refused(data.create(card.id, { 'core:string[]': ['a', 'b', 'c', 'd'] }))).toEqual(['too_long DS-21.23 core:string[]'])
    expect((await refused(data.create(card.id, { tags: ['not an email'] })))[0]).toMatch(/^not_valid DS-21\.\d+ tags\.0$/)
    // @max_items has no default (DS-21.23), so a list written as a type alone is refused
    expect(await refused(data.create('core:neuron', { '@fields': { names: 'core:string[]' } }, definition))).toEqual(['required DS-14.15 @fields.names.@max_items'])
    // a field keyed by a type is read, never called
    expect(value(await data.evaluate(one.id, 'core:string[]()'))).toMatch(/^error not_valid DS-16.16/)
  })

  it('T[] of a definition that is not inline is one relation, to a list whose items implement it (DS-12.7, §22)', async () => {
    const { core, data, person, ana } = await people()
    const team = await data.create('core:neuron', { '@fields': { [`${person.id}[]`]: { '@nullable': true }, crew: `${person.id}[]` } }, definition)
    const list = await data.create('core:list', { '@items_extend': person.id })
    await data.add(list.id, ana.id)
    const one = await data.create(team.id, { [`${person.id}[]`]: list.id, crew: list.id })
    expect(one.state).toBe('valid')
    expect(value(await data.evaluate(one.id, `${person.id}[][0]`))).toBe('neuron Ana')
    expect(value(await data.evaluate(one.id, `${person.id}[].core:count()`))).toBe(1)
    expect(value(await data.evaluate(one.id, 'crew[0].first_name'))).toBe('Ana')
    // it holds one id: never an array of them, and a list of other items does not meet it
    expect((await refused(data.create(team.id, { [`${person.id}[]`]: [ana.id] })))[0]).toMatch(/^wrong_form /)
    const tasks = await data.create('core:list', {})
    expect((await refused(data.create(team.id, { crew: tasks.id })))[0]).toMatch(/DS-12\.8 crew$/)
    // in a form it is the list's items, and below them a picker of what it holds, which adds one (DS-26.21, DS-23.62),
    // labelled by the text of its type
    const form = (await core.ui.element(one.id, 'core:ui-form')).element
    expect(form.children.map((child) => [child.key, child.label, child.ui, child.children.map((part) => [part.key, part.children[0]?.ui])])).toEqual([
      ['crew', 'Crew', 'core:ui-grid', [['items', 'core:ui-grid-list'], ['add', 'core:ui-neuron-picker']]],
      [`${person.id}[]`, 'Person[]', 'core:ui-grid', [['items', 'core:ui-grid-list'], ['add', 'core:ui-neuron-picker']]],
    ].sort((a, b) => ((a[0] as string) < (b[0] as string) ? -1 : 1)))
  })

  it('DS-16.17: T[n] reads T[][n] when a T takes no number index, whatever other fields the shape holds', async () => {
    const { data, person, ana } = await people()
    const tags = await data.create('core:inline-list', { '@name': 'Tags', '@items_extend': 'core:string', '@max_items': 3 }, definition)
    const card = await data.create(
      'core:neuron',
      {
        '@fields': {
          'core:string': {},
          'core:string[]': { '@max_items': 3 },
          [person.id]: { '@nullable': true },
          [`${person.id}[]`]: { '@nullable': true },
          [tags.id]: {},
          'core:number<core:string>': { '@max_items': 3 },
        },
      },
      definition,
    )
    const list = await data.create('core:list', { '@items_extend': person.id })
    const bo = await data.create(person.id, { first_name: 'Bo' })
    await data.add(list.id, ana.id)
    const one = await data.create(card.id, {
      'core:string': 'title',
      'core:string[]': ['a', 'b'],
      [person.id]: bo.id,
      [`${person.id}[]`]: list.id,
      [tags.id]: ['x', 'y'],
      'core:number<core:string>': { a: 1 },
    })
    expect(one.state).toBe('valid')
    // the single field and the list sit side by side: an index can only mean the list
    expect(value(await data.evaluate(one.id, 'core:string'))).toBe('title')
    expect(value(await data.evaluate(one.id, 'core:string[1]'))).toBe('b')
    expect(value(await data.evaluate(one.id, 'core:string[][1]'))).toBe('b')
    expect(value(await data.evaluate(one.id, 'core:string[-1].core:uppercase()'))).toBe('B')
    expect(value(await data.evaluate(one.id, `${person.id}.first_name`))).toBe('Bo')
    expect(value(await data.evaluate(one.id, `${person.id}[0].first_name`))).toBe('Ana')
    // a T that takes a number index keeps its own meaning: item 0 of the field T
    expect(value(await data.evaluate(one.id, `${tags.id}[0]`))).toBe('x')
    // a key index has no shorthand: which dictionary of V it means would depend on K
    expect(value(await data.evaluate(one.id, 'core:number<core:string>["a"]'))).toBe(1)
    expect(value(await data.evaluate(one.id, 'core:number["a"]'))).toBe('error unknown_key DS-16.17')
  })

  it('V<K> is an inline dictionary of V, each key a value of K as written; a dictionary of neurons has no form yet', async () => {
    const { data, person } = await people()
    const scores = await data.create('core:neuron', { '@fields': { 'core:number<core:email>': { '@max_items': 5 } } }, definition)
    const one = await data.create(scores.id, { 'core:number<core:email>': { 'ana@example.com': 3 } })
    expect(value(await data.evaluate(one.id, 'core:number<core:email>["ana@example.com"]'))).toBe(3)
    expect((await refused(data.create(scores.id, { 'core:number<core:email>': { 'not an email': 3 } })))[0]).toMatch(/^not_valid DS-21\.\d+ core:number<core:email>$/)
    // keys are text: K implements core:string; V is inline; T is a primitive or a definition that is not inline
    expect(await refused(data.create('core:neuron', { '@fields': { 'core:string<core:number>': { '@max_items': 5 } } }, definition))).toEqual(['not_valid DS-21.23 @fields.core:string<core:number>.@keys_extend'])
    expect(await refused(data.create('core:neuron', { '@fields': { [`${person.id}<core:string>`]: { '@max_items': 5 } } }, definition))).toEqual([`not_valid DS-14.8 @fields.${person.id}<core:string>.@extends`])
    expect(await refused(data.create('core:neuron', { '@fields': { 'core:area-threshold[]': { '@max_items': 5 } } }, definition))).toEqual(['not_valid DS-14.8 @fields.core:area-threshold[].@extends'])
    expect(await refused(data.create('core:neuron', { '@fields': { list: { '@extends': 'core:string[]', '@items_extend': 'core:number', '@max_items': 1 } } }, definition))).toEqual(['not_valid DS-14.8 @fields.list.@extends'])
  })
})
