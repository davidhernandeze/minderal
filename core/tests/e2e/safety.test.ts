import * as library from '@minderal/core'
import { createDataset, NeuronRefusedError, type Core, type JsonObject, type NeuronInstance } from '@minderal/core'
import { rawDocuments } from '@minderal/core/testing'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { freshHome, track } from '../support/datasets.js'

/**
 * The required tests of dataset.md DS-13.10, on every path a dataset value takes: an author's write, a write received
 * from another copy, resolving a definition, parsing an input, evaluating a template, query or function, and the
 * elements a core UI draws. The web renderer's half of T2 and T6 is in web/tests (renderer, themes).
 */

const definition = { as: 'definition' } as const
const PAYLOADS = ['"); x()//', '${constructor.constructor("x()")()}', '{{7*7}}', '<script>x()</script>', '<img src=x onerror=x()>', 'javascript:x()']
const FORBIDDEN = ['__proto__', 'constructor', 'prototype']
const NAMES = ['constructor', '__proto__', 'prototype', 'to_string', 'has_own_property']

async function fresh(): Promise<Core> {
  return track(await createDataset({ home: freshHome() }))
}

/** The refusals of a write or a read that throws them, or `['done']`. */
async function refused(work: Promise<unknown>): Promise<string[]> {
  try {
    await work
    return ['done']
  } catch (error) {
    if (!(error instanceof NeuronRefusedError)) throw error
    return error.refusals.map((one) => `${one.code} ${one.rule}`)
  }
}

/** `{ key: { polluted: true } }` with the key as an own property, nested to a depth. */
function poisoned(key: string, depth: number): JsonObject {
  let value = JSON.parse(`{ "${key}": { "polluted": true } }`) as JsonObject
  for (let level = 1; level < depth; level += 1) value = { inner: value }
  return value
}

// the sentinel x of T2: anything that ran it would set ran
let ran = false
beforeEach(() => {
  ran = false
  ;(globalThis as Record<string, unknown>)['x'] = () => {
    ran = true
  }
})
afterEach(() => {
  delete (globalThis as Record<string, unknown>)['x']
})

/** A person with a name, a note, tags and a mother, shown by name, with a form, a row and a search by name. */
async function people(core: Core) {
  const data = core.dataset
  const person = await data.create(
    'core:neuron',
    {
      '@name': 'person',
      '@fields': {
        name: 'core:string',
        note: { '@extends': 'core:string', '@nullable': true },
        tags: { '@extends': 'core:inline-dictionary', '@max_items': 10, '@values_extend': 'core:string' },
        mother: { '@extends': 'core:neuron', '@nullable': true },
      },
      '@indexed_by': ['name'],
      '@from': { 'core:string': { '@extends': 'core:parse-into-field', '@field': 'name' } },
      '@to': { 'core:string': { '@extends': 'core:to-string-template', '@expression': 'Person ${name}' }, 'core:ui-grid-row': { 'core:ui-text': { '@text': '${name}' }, note: { '@extends': 'core:ui-flag', '@order': 1, '@text': 'note: ${note}' } } },
      '@functions': {
        rename: { '@fields': { to: 'core:string' }, '@report': 'renamed to ${to}', '@steps': [{ '@extends': '@set()', '@values': { name: '${to}' } }, { '@extends': '@log()', '@message': 'now ${to}' }] },
        refuse: [{ '@extends': '@check()', '@that': { name: 'nobody' }, '@message': 'not ${name}' }],
      },
    },
    definition,
  )
  return { data, person }
}

describe('T2, injection (DS-13.10, DS-6.1, DS-6.2, DS-13.1)', () => {
  it('payloads in every string position of a neuron, written by an author, are kept and shown as their literal text', async () => {
    const core = await fresh()
    const { data, person } = await people(core)
    for (const payload of PAYLOADS) {
      const one = await data.create(person.id, { name: payload, note: payload, tags: { [payload]: payload } })
      expect(one.stored).toMatchObject({ name: payload, note: payload, tags: { [payload]: payload } })
      expect(one.text).toBe(`Person ${payload}`)
      expect(await data.evaluate(one.id, 'note')).toMatchObject({ ok: true, value: { kind: 'value', value: payload, type: 'core:string', origin: { neuron: one.id, field: 'note' } } })
      const row = (await core.ui.element(one.id, 'core:ui-grid-row')).element
      expect(row.children.map((child) => child.attributes['@text'])).toEqual([payload, `note: ${payload}`])
    }
    expect(ran).toBe(false)
  })

  it('payloads in a definition: its name, description, labels and options resolve and show as literal text', async () => {
    const core = await fresh()
    const data = core.dataset
    for (const payload of PAYLOADS) {
      const kind = await data.create(
        'core:neuron',
        { '@name': 'odd', '@description': payload, '@fields': { pick: { '@extends': 'core:string', '@label': payload, '@options': [payload, 'plain'] } } },
        definition,
      )
      const one = await data.create(kind.id, { pick: payload })
      expect(one.state).toBe('valid')
      const form = (await core.ui.element(one.id, 'core:ui-form')).element
      expect(form.children.find((child) => child.key === 'pick')).toMatchObject({ label: payload })
      expect((await data.read(kind.id))?.values['@description']).toEqual({ value: payload, from: 'stored' })
    }
    expect(ran).toBe(false)
  })

  it('payloads received from another copy are read as data, and shown as literal text', async () => {
    const core = await fresh()
    const { data, person } = await people(core)
    for (const [index, payload] of PAYLOADS.entries()) {
      const id = `data:0e0e0e0e-0e0e-4e0e-8e0e-0e0e0e0e0e0${index}`
      await rawDocuments(core).put({ _id: id, '@created_at': '2026-11-28T10:00:00.000Z', '@extends': person.id, name: payload, tags: { [payload]: payload } })
      const read = (await data.read(id)) as NeuronInstance
      expect([read.state, read.text]).toEqual(['valid', `Person ${payload}`])
      expect((await core.ui.element(id, 'core:ui-grid-row')).element.children[0]?.attributes['@text']).toBe(payload)
    }
    expect(ran).toBe(false)
  })

  it('payloads parsed as input become the value as written', async () => {
    const core = await fresh()
    const { data, person } = await people(core)
    const choice = await data.create('core:string', { '@options': ['yes', 'no'], '@from': { 'core:string': { '@extends': 'core:parse-values', '@values': PAYLOADS.map((payload) => ({ '@equals': payload, '@then': 'no' })) } } }, definition)
    for (const payload of PAYLOADS) {
      expect(await data.parse(payload, person.id)).toMatchObject({ name: payload })
      expect(await data.parse({ name: payload, tags: { [payload]: payload } }, person.id)).toEqual({ name: payload, tags: { [payload]: payload } })
      expect(await data.parse(payload, choice.id)).toBe('no')
    }
    expect(ran).toBe(false)
  })

  it('payloads in queries, functions, logs, reports and events are compared and written as literal text', async () => {
    const core = await fresh()
    const { data, person } = await people(core)
    for (const payload of PAYLOADS) {
      const one = await data.create(person.id, { name: 'someone' })
      const renamed = await data.run(one.id, 'rename', { to: payload })
      expect([renamed.ok, renamed.report], JSON.stringify(renamed.failed)).toEqual([true, `renamed to ${payload}`])
      expect((await data.read(one.id))?.stored['name']).toBe(payload)
      expect((await data.run(one.id, 'refuse')).failed?.refusals[0]?.values).toMatchObject({ message: `not ${payload}` })
      // a value in a query is a template (DS-25.7): a ${ in it is a path, and one that is no path is refused
      // each started when it is awaited, so a refusal is never left unhandled meanwhile
      const equal = () => data.query({ '@extends': 'core:query-table', '@from': person.id, '@where': { name: payload } })
      const starting = () => data.query({ '@extends': 'core:query-table', '@from': person.id, '@where': { name: { '@starts_with': payload } } })
      if (payload.includes('${')) {
        expect(await refused(equal())).toEqual(['not_valid DS-16.19'])
        expect(await refused(starting())).toEqual(['not_valid DS-16.19'])
        const escaped = payload.split('${').join('$${')
        expect((await data.query({ '@extends': 'core:query-table', '@from': person.id, '@where': { name: escaped } })).ids).toEqual([one.id])
      } else {
        expect((await equal()).ids).toEqual([one.id])
        expect((await starting()).ids).toEqual([one.id])
      }
      expect(await data.lookup(person.id, 'name', payload)).toEqual([one.id])
      // an event whose one unset input the core UI fills, as with what a person typed
      await data.update(one.id, (await data.read(one.id))!.rev, { name: 'again' })
      const event = await core.ui.run({ '@run': 'rename()', '@on': { kind: 'neuron', id: one.id }, '@fill': { kind: 'value', value: payload, type: 'core:string' } } as never)
      expect([event.ok, event.report, (await data.read(one.id))?.stored['name']]).toEqual([true, `renamed to ${payload}`, payload])
      await data.update(one.id, (await data.read(one.id))!.rev, { name: 'done' })
    }
    expect(ran).toBe(false)
  })
})

describe('T3, prototype pollution (DS-13.10, DS-5.5, DS-13.6)', () => {
  /** The own property names of Object.prototype, of the built-in prototypes, and of every prototype the library exports. */
  function prototypes(): Map<string, string> {
    const all = new Map<string, string>()
    const builtIn: [string, object][] = [
      ['Object', Object.prototype],
      ['Array', Array.prototype],
      ['Function', Function.prototype],
      ['String', String.prototype],
      ['Number', Number.prototype],
      ['Map', Map.prototype],
      ['Promise', Promise.prototype],
      ['Error', Error.prototype],
    ]
    for (const [name, one] of builtIn) all.set(name, Reflect.ownKeys(one).map(String).sort().join(','))
    for (const [name, exported] of Object.entries(library)) {
      if (typeof exported !== 'function' || typeof exported.prototype !== 'object' || exported.prototype === null) continue
      all.set(name, Reflect.ownKeys(exported.prototype as object).map(String).sort().join(','))
    }
    return all
  }

  it('each forbidden key, at depths 1, 2 and 10, through every entry point: refused, and no prototype changes', async () => {
    const before = prototypes()
    const core = await fresh()
    const { data, person } = await people(core)
    const ana = await data.create(person.id, { name: 'Ana' })
    for (const key of FORBIDDEN) {
      for (const depth of [1, 2, 10]) {
        const bad = poisoned(key, depth)
        const named = `${key} at depth ${depth}`
        const inField = { name: 'x', tags: bad } as JsonObject
        // an author's writes
        expect(await refused(data.create(person.id, depth === 1 ? { ...bad, name: 'x' } : inField)), named).toContain('not_allowed DS-5.5')
        expect(await refused(data.create('core:neuron', { '@fields': { a: 'core:string' }, '@to': { 'core:string': bad } }, definition)), named).toContain('not_allowed DS-5.5')
        expect(await refused(data.update(ana.id, (await data.read(ana.id))!.rev, depth === 1 ? bad : { tags: bad })), named).toContain('not_allowed DS-5.5')
        expect(await refused(data.impact(person.id, (await data.read(person.id))!.rev, { '@fields': bad })), named).toContain('not_allowed DS-5.5')
        // parsing and editing
        expect(await refused(data.parse(depth === 1 ? bad : inField, person.id)), named).toContain('not_allowed DS-5.5')
        const editing = data.draft(person.id)
        const edited = await editing.set('tags', bad)
        expect(edited.ok ? [] : edited.refusals.map((one) => one.rule), named).toContain('DS-5.5')
        // queries and lookups
        expect(await refused(data.query({ '@extends': 'core:query-table', '@from': person.id, '@where': bad })), named).toContain('not_allowed DS-5.5')
        expect(await refused(data.query({ '@extends': 'core:query-table', '@from': person.id, '@where': { name: bad } })), named).toContain('not_allowed DS-5.5')
        expect(await refused(data.lookup(person.id, 'name', bad)), named).toContain('not_allowed DS-5.5')
        // functions, steps and events
        const step = await data.runStep(ana.id, { '@extends': '@set()', '@values': depth === 1 ? bad : { tags: bad } })
        expect([step.ok, step.failed?.refusals[0]?.rule], named).toEqual([false, 'DS-5.5'])
        const inputs = await data.run(ana.id, 'rename', depth === 1 ? { ...bad, to: 'x' } : { to: bad })
        expect([inputs.ok, inputs.failed?.refusals[0]?.rule], named).toEqual([false, 'DS-5.5'])
        const event = await core.ui.run({ '@run': 'rename()', '@on': { kind: 'neuron', id: ana.id }, '@fill': { kind: 'value', value: bad, type: 'core:inline-dictionary' } } as never)
        expect([event.ok, event.failed?.refusals[0]?.rule], named).toEqual([false, 'DS-5.5'])
      }
    }
    expect((await data.read(ana.id))?.stored).toMatchObject({ name: 'Ana' })
    expect(Object.keys((await data.read(ana.id))!.stored)).not.toContain('polluted')
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined()
    expect(prototypes()).toEqual(before)
  })
})

describe('T4, member lookup (DS-13.10, DS-13.5)', () => {
  it('names a definition does not declare resolve to no member in every path, never to an inherited property', async () => {
    const core = await fresh()
    const { data, person } = await people(core)
    const ana = await data.create(person.id, { name: 'Ana' })
    for (const name of NAMES) {
      // paths evaluated at a neuron, and in the steps of a function
      expect((await data.evaluate(ana.id, name)).ok, name).toBe(false)
      expect((await data.runStep(ana.id, { '@extends': `${name}.@set()`, '@values': {} })).ok, name).toBe(false)
      expect((await data.runStep(ana.id, { '@extends': '@check()', '@that': JSON.parse(`{ "${name}": { "@not": null } }`), '@message': 'm' })).ok, name).toBe(false)
      // in a query, a candidate that has no such member never meets a condition on it, and is ordered by _id
      // the keys of DS-5.5 are refused as condition keys; other names meet nothing
      const meeting = data.query({ '@extends': 'core:query-table', '@from': person.id, '@where': JSON.parse(`{ "${name}": { "@not": null } }`) })
      if (FORBIDDEN.includes(name)) expect(await refused(meeting), name).toEqual(['not_allowed DS-5.5'])
      else expect((await meeting).ids, name).toEqual([])
      expect((await data.query({ '@extends': 'core:query-table', '@from': person.id, '@order_by': [name] })).ids, name).toEqual([ana.id])
      // written in a definition: an entry, a template or an index that reads it is refused (DS-16.7, DS-20.26)
      expect(await refused(data.create('core:neuron', { '@fields': { a: 'core:string' }, '@to': { 'core:string': { '@extends': 'core:to-string-template', '@expression': `\${${name}}` } } }, definition)), name).not.toEqual(['done'])
      expect(await refused(data.create('core:neuron', { '@fields': { a: 'core:string' }, '@indexed_by': [name] }, definition)), name).not.toEqual(['done'])
      // in a UI, shown as an error
      const shows = await data.create('core:neuron', { '@fields': { a: 'core:string' }, '@to': { 'core:ui-grid-row': { 'core:ui-text': { '@text': `\${${name}}` } } } }, definition)
      const row = (await core.ui.element((await data.create(shows.id, { a: 'x' })).id, 'core:ui-grid-row')).element
      expect(row.children[0]?.error ?? row.error, name).toBeTruthy()
    }
    expect(ran).toBe(false)
  })
})

describe('T5, termination (DS-13.10, DS-13.7–13.9)', () => {
  it('after evaluations that loop or run out of budget, the core keeps serving other reads and writes', async () => {
    const core = await fresh()
    const { data, person } = await people(core)
    const looping = await data.create('core:neuron', { '@fields': { a: 'core:string' }, '@to': { 'core:uppercase': 'core:lowercase()', 'core:lowercase': 'core:uppercase()' }, a: 'x' })
    expect((await data.represent(looping.id, 'core:uppercase')).ok).toBe(false)
    const self = await data.create('core:neuron', { '@fields': { a: 'core:string' }, '@functions': { again: ['again()'] }, a: 'x' })
    const again = await data.run(self.id, 'again')
    expect(again.failed?.refusals[0]).toMatchObject({ rule: 'DS-13.7', values: { reason: 'a function that reaches itself' } })
    const budget = await data.create('core:neuron', { '@fields': { a: 'core:string' }, '@to': { 'core:string': { '@extends': 'core:to-string-template', '@expression': '${a}'.repeat(2000) } }, a: 'x' })
    expect(budget.textError?.[0]).toMatchObject({ code: 'too_many_steps', rule: 'DS-16.9' })
    // none of them changed a neuron (DS-13.9), and the core goes on
    expect((await data.read(looping.id))?.rev).toBe(looping.rev)
    expect((await data.read(self.id))?.rev).toBe(self.rev)
    const ana = await data.create(person.id, { name: 'Ana' })
    expect((await data.read(ana.id))?.text).toBe('Person Ana')
  })
})

describe('DS-16.7: a local write of a neuron whose own entries are unusable is refused', () => {
  it('an entry that reads a field the neuron has not, or gives a field its key has not; one made unusable later is an error when evaluated', async () => {
    const core = await fresh()
    const { data, person } = await people(core)
    expect(await refused(data.create('core:neuron', { '@fields': { a: 'core:string' }, '@to': { 'core:string': 'nofield' } }, definition))).toEqual(['not_valid DS-16.7'])
    expect(await refused(data.create('core:neuron', { '@fields': { a: 'core:string' }, '@to': { 'core:string': { '@extends': 'core:to-string-template', '@expression': 'A ${b}' } } }, definition))).toEqual(['not_valid DS-16.7'])
    expect(await refused(data.create('core:neuron', { '@fields': { a: 'core:string' }, '@to': { [person.id]: { '@extends': 'core:to-fields', '@map': { nme: 'a' } } } }, definition))).not.toEqual(['done'])
    // a data neuron's own entries read its own fields too
    expect((await data.create('core:neuron', { '@fields': { a: 'core:string' }, '@to': { 'core:string': 'a' }, a: 'x' })).text).toBe('x')
    expect(await refused(data.create('core:neuron', { '@fields': { a: 'core:string' }, '@to': { 'core:string': 'b' }, a: 'x' }))).toEqual(['not_valid DS-16.7'])
    // an entry of a definition reads a field declared further up; removed there, it is an error when evaluated
    const base = await data.create('core:neuron', { '@fields': { a: 'core:string' } }, definition)
    const kind = await data.create(base.id, { '@to': { 'core:string': 'a' } }, definition)
    const one = await data.create(kind.id, { a: 'x' })
    expect(one.text).toBe('x')
    await data.update(base.id, base.rev, { '@fields': { b: { '@extends': 'core:string', '@nullable': true } } })
    expect((await data.represent(one.id)).ok).toBe(false)
  })
})

