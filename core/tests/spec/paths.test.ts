import { describe, expect, it } from 'vitest'
import type { StoredDocument } from '../../src/dataset/Documents.js'
import { library } from '../../src/library/Library.js'
import { labelOf, parseInputPath, parseMemberPath, parseTemplate } from '../../src/model/paths.js'
import { Budget, Reading } from '../../src/model/represent.js'

describe('DS-16.16 member paths, walked by their grammar (DS-13.4)', () => {
  it('segments of names, core names and ids, each with a call when it computes, and indexes', () => {
    expect(parseMemberPath('mother.mother.def:5c10aa7e-2b94-4f0d-8c3e-7d1f60b2a911')).toMatchObject({
      ok: true,
      value: [
        { kind: 'name', name: 'mother', indexes: [] },
        { kind: 'name', name: 'mother', indexes: [] },
        { kind: 'id', name: 'def:5c10aa7e-2b94-4f0d-8c3e-7d1f60b2a911', indexes: [] },
      ],
    })
    // an id without a call reads a field keyed by it; with one, it converts (DS-16.17)
    expect(parseMemberPath('mother.core:email()')).toMatchObject({ ok: true, value: [{ kind: 'name', name: 'mother' }, { kind: 'id', name: 'core:email', call: [] }] })
    expect(parseMemberPath('person_list[-1].first_name')).toMatchObject({ ok: true, value: [{ name: 'person_list', indexes: [-1] }, { name: 'first_name' }] })
    expect(parseMemberPath('settings["a.b]c"].core:uppercase()')).toMatchObject({ ok: true, value: [{ name: 'settings', indexes: ['a.b]c'] }, { kind: 'id', name: 'core:uppercase', call: [] }] })
    expect(parseMemberPath('@created_at.core:year()')).toMatchObject({ ok: true, value: [{ kind: 'core-name', name: '@created_at' }, { kind: 'id', call: [] }] })
    expect(parseMemberPath('tasks.core:count()[0]')).toMatchObject({ ok: true, value: [{ name: 'tasks' }, { name: 'core:count', call: [], indexes: [0] }] })
    // @ alone is the thing the path starts at
    expect(parseMemberPath('@')).toEqual({ ok: true, value: [] })
  })

  it('a call holds named arguments: JSON literals, or paths from where the path starts', () => {
    expect(parseMemberPath('core:ui-grid-row(width: 8, height: null)')).toMatchObject({
      ok: true,
      value: [{ kind: 'id', name: 'core:ui-grid-row', call: [{ name: 'width', value: { kind: 'literal', value: 8 } }, { name: 'height', value: { kind: 'literal', value: null } }] }],
    })
    expect(parseMemberPath('core:x( a:37.5 ,b : "x, y)" , c: true, d: mother.core:email(), e: -2 )')).toMatchObject({
      ok: true,
      value: [
        {
          call: [
            { name: 'a', value: { kind: 'literal', value: 37.5 } },
            { name: 'b', value: { kind: 'literal', value: 'x, y)' } },
            { name: 'c', value: { kind: 'literal', value: true } },
            { name: 'd', value: { kind: 'path', path: 'mother.core:email()' } },
            { name: 'e', value: { kind: 'literal', value: -2 } },
          ],
        },
      ],
    })
  })

  it('refuses anything else', () => {
    for (const path of ['', 'a..b', 'First', 'a[01]', 'a[1.5]', 'a["x]', 'a[x]', 'constructor', 'core:Neuron', 'a.', 'data:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d07', 'core:x(', 'core:x(a)', 'core:x(a: 1, a: 2)', 'core:x(a: 1 + 1)', 'core:x(A: 1)', 'core:x(a: 1,)', '@.x', 'a b', 'core:x()()']) {
      expect(parseMemberPath(path).ok, path).toBe(false)
    }
  })

  it('DS-20.11: core:member-path takes a member path', () => {
    expect(library.parse('mother.core:email()', 'core:member-path')).toEqual({ ok: true, value: 'mother.core:email()' })
    expect(library.parse('mother..x', 'core:member-path')).toMatchObject({ ok: false, refusals: [{ code: 'not_valid' }] })
  })
})

describe('DS-17.23 input paths', () => {
  it('@ alone or with ids, each called, and keys and indexes into a JSON value', () => {
    expect(parseInputPath('@')).toEqual({ ok: true, value: { input: true, steps: [] } })
    expect(parseInputPath('@.core:year()')).toEqual({ ok: true, value: { input: true, steps: [{ kind: 'id', id: 'core:year', call: [] }] } })
    expect(parseInputPath('contact.mail')).toEqual({ ok: true, value: { input: false, steps: [{ kind: 'key', key: 'contact' }, { kind: 'key', key: 'mail' }] } })
    expect(parseInputPath('["Content-Type"]')).toMatchObject({ ok: true, value: { steps: [{ kind: 'key', key: 'Content-Type' }] } })
    expect(parseInputPath('items[2].firstName')).toMatchObject({ ok: true, value: { steps: [{ key: 'items' }, { index: 2 }, { key: 'firstName' }] } })
    // an id converts, so it is always called (DS-16.16)
    for (const path of ['[0]', 'a[-1]', '@.x', '@x', '@input', '@created_at', '1a', '@.core:year', 'a(x: 1)']) expect(parseInputPath(path).ok, path).toBe(false)
  })
})

describe('DS-16.19 string templates', () => {
  it('literal text, ${path}, and $${ for a literal ${', () => {
    expect(parseTemplate('${first_name} ${last_name}')).toEqual({
      ok: true,
      value: [
        { kind: 'path', path: 'first_name' },
        { kind: 'text', text: ' ' },
        { kind: 'path', path: 'last_name' },
      ],
    })
    expect(parseTemplate('Price: $${amount}')).toEqual({ ok: true, value: [{ kind: 'text', text: 'Price: ${amount}' }] })
    expect(parseTemplate('${settings["}"]}!')).toEqual({ ok: true, value: [{ kind: 'path', path: 'settings["}"]' }, { kind: 'text', text: '!' }] })
  })

  it('a ${ with no closing }, or whose content is not a path, is not valid', () => {
    for (const template of ['Hello ${first_name', '${}', '${first name}', '${1 + 1}']) expect(parseTemplate(template).ok, template).toBe(false)
    expect(library.parse('Hello ${first_name', 'core:string-template')).toMatchObject({ ok: false, refusals: [{ code: 'not_valid' }] })
  })
})

describe('DS-16.20 labels', () => {
  it('from @label, or from the name', () => {
    expect(labelOf('first_name')).toBe('First Name')
    expect(labelOf('born_at', { '@extends': 'core:timestamp', '@label': 'Birthday' })).toBe('Birthday')
    expect(labelOf('born_at', 'core:timestamp')).toBe('Born At')
    expect(labelOf('@max_items')).toBe('Max Items')
  })
})

describe('T5, DS-13.7, DS-13.8: evaluations end within their budget', () => {
  const PERSON = 'def:9a1e0c44-2f7b-4d8e-b3a6-61c0e5d9f2b7'
  const id = (index: number) => `data:${index.toString(16).padStart(8, '0')}-0000-4000-8000-000000000000`

  /** A chain of people, each the mother of the next, whose text reads through all of them. */
  function chain(length: number): Map<string, StoredDocument> {
    const copy = new Map<string, StoredDocument>()
    copy.set(PERSON, {
      _id: PERSON,
      _rev: '1-a',
      '@created_at': '2026-11-13T20:00:00.000Z',
      '@fields': { name: 'core:string', mother: { '@extends': PERSON, '@nullable': true } },
      '@to': { 'core:string': { '@extends': 'core:to-string-template', '@expression': '${name} of ${mother}' } },
    })
    for (let index = 0; index < length; index += 1) {
      const neuron: StoredDocument = { _id: id(index), _rev: '1-a', '@created_at': '2026-11-13T20:00:00.000Z', '@extends': PERSON, name: `p${index}` }
      if (index + 1 < length) (neuron as Record<string, unknown>).mother = id(index + 1)
      copy.set(neuron._id, neuron)
    }
    return copy
  }

  it('a relation chain 100,000 neurons long gives an error within its budget, and the reading keeps serving', async () => {
    const copy = chain(100_000)
    const reading = await Reading.start(async (wanted) => copy.get(wanted))
    const first = await reading.neuron(id(0))
    const text = await reading.text(first ?? null)
    expect(text).toMatchObject({ ok: false, refusals: [{ code: 'too_many_steps', rule: 'DS-16.9', values: { limit: 1000 } }] })
    const short = chain(3)
    const other = await Reading.start(async (wanted) => short.get(wanted))
    expect(await other.text((await other.neuron(id(0))) ?? null)).toEqual({ ok: true, value: 'p0 of p1 of p2 of ' })
  })

  it('a path that reaches a function name is an error (DS-16.18)', async () => {
    const copy = chain(1)
    const person = copy.get(PERSON) as Record<string, unknown>
    person['@functions'] = { orphan: { '@extends': '@set' } }
    const reading = await Reading.start(async (wanted) => copy.get(wanted))
    const first = await reading.neuron(id(0))
    expect(await reading.path(first!, 'orphan', new Budget())).toMatchObject({ ok: false, refusals: [{ rule: 'DS-16.18' }] })
  })

  it('DS-16.8: a representation depends on the neuron and what its paths reach, the same every time', async () => {
    const copy = chain(4)
    const texts = await Promise.all([1, 2].map(async () => {
      const reading = await Reading.start(async (wanted) => copy.get(wanted))
      return reading.text((await reading.neuron(id(0))) ?? null)
    }))
    expect(texts[0]).toEqual(texts[1])
  })
})
