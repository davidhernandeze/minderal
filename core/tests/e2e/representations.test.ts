import { createDataset, labelOf, type Core, type JsonObject, type NeuronInstance } from '@minderal/core'
import { describe, expect, it } from 'vitest'
import { freshHome, track } from '../support/datasets.js'

/** The §16 example: person, with a description that is a type of its own, and three generations. */
async function family(): Promise<{ core: Core; person: NeuronInstance; description: string; david: NeuronInstance; ana: NeuronInstance; rosa: NeuronInstance }> {
  const core = track(await createDataset({ home: freshHome() }))
  const description = await core.dataset.create('core:string', { '@name': 'Description', '@description': 'One sentence about a neuron, for a card or a search result.' }, { as: 'definition' })
  const draft = await core.dataset.create('core:neuron', { '@name': 'person' }, { as: 'definition' })
  const person = await core.dataset.update(draft.id, draft.rev, {
    '@fields': {
      first_name: 'core:string',
      last_name: 'core:string',
      mail: { '@extends': 'core:email', '@nullable': true },
      born_at: { '@extends': 'core:timestamp', '@label': 'Birthday' },
      mother: { '@extends': draft.id, '@nullable': true },
      tags: { '@extends': 'core:inline-list', '@items_extend': 'core:string', '@max_items': 10 },
    },
    '@to': {
      'core:string': { '@extends': 'core:to-string-template', '@expression': '${first_name} ${last_name}' },
      'core:email': 'mail',
      [description.id]: { '@extends': 'core:to-string-template', '@expression': '${core:string()}, born ${born_at.core:year()}, mother: ${mother}' },
    },
  })
  const rosa = await core.dataset.create(person.id, { first_name: 'Rosa', last_name: 'Ruiz', born_at: '1935-01-01T00:00:00Z' })
  const ana = await core.dataset.create(person.id, { first_name: 'Ana', last_name: 'López', born_at: '1962-04-18T00:00:00Z', mail: 'ana@example.com', mother: rosa.id })
  const david = await core.dataset.create(person.id, { first_name: 'David', last_name: 'Hdz', born_at: '1990-07-02T10:00:00Z', mother: ana.id, tags: ['a', 'b'] })
  return { core, person, description: description.id, david, ana, rosa }
}

const value = (evaluation: Awaited<ReturnType<Core['dataset']['evaluate']>>): unknown => {
  if (!evaluation.ok) return `error ${evaluation.refusals[0]?.code} ${evaluation.refusals[0]?.rule}`
  const result = evaluation.value
  if (result === null) return null
  return result.kind === 'value' ? result.value : `neuron ${result.text}`
}

describe('§16 examples', () => {
  it('the §16 table: paths and representations of David', async () => {
    const { core, david, description } = await family()
    const at = async (path: string) => value(await core.dataset.evaluate(david.id, path))
    expect(await at('core:string()')).toBe('David Hdz')
    expect(await at(`${description}()`)).toBe('David Hdz, born 1990, mother: Ana López')
    expect(await at('core:email()')).toBe(null)
    expect(await at('core:url()')).toBe('error not_valid DS-16.15')
    expect(await at('mother.core:email()')).toBe('ana@example.com')
    expect(await at('mother.core:email().core:url()')).toBe('mailto:ana@example.com')
    expect(await at(`mother.mother.${description}()`)).toBe('Rosa Ruiz, born 1935, mother: ')
  })

  it('DS-16.10, DS-18.1: a neuron instance gives its text; one without a text of its own shows its id (DS-16.11)', async () => {
    const { core, david } = await family()
    expect(david.text).toBe('David Hdz')
    const plain = await core.dataset.create('core:neuron', { '@fields': { note: 'core:string' }, note: 'x' })
    expect(plain.text).toBe(plain.id)
  })

  it('DS-16.5, DS-16.11: a definition shows its @name, or its id, never its implementations’ text', async () => {
    const { core, person } = await family()
    expect((await core.dataset.read(person.id))?.text).toBe('person')
    expect(value(await core.dataset.represent(person.id, 'core:def-name'))).toBe('person')
  })

  it('DS-16.4, DS-9.6: a data neuron’s own @to comes before its chain’s', async () => {
    const { core, david } = await family()
    const own = await core.dataset.update(david.id, david.rev, { '@to': { 'core:string': { '@extends': 'core:to-string-template', '@expression': '${last_name}, ${first_name}' } } })
    expect(own.text).toBe('Hdz, David')
  })

  it('DS-16.6, DS-16.19: in a primitive’s @to, paths are input paths, and $${ is a literal ${', async () => {
    const core = track(await createDataset({ home: freshHome() }))
    const price = await core.dataset.create('core:decimal', { '@name': 'Price', '@decimals': 2, '@to': { 'core:string': { '@extends': 'core:to-string-template', '@expression': '$ ${@}' } } }, { as: 'definition' })
    const item = await core.dataset.create('core:neuron', {
      '@fields': { amount: price.id, label: 'core:string' },
      '@to': { 'core:string': { '@extends': 'core:to-string-template', '@expression': 'Price: $${amount} is ${amount}' } },
      amount: '12.50',
      label: 'x',
    })
    expect(item.text).toBe('Price: ${amount} is $ 12.5')
  })

  it('DS-16.19: an @expression whose ${ does not close is not a valid value, and a write holding it is refused', async () => {
    const core = track(await createDataset({ home: freshHome() }))
    await expect(
      core.dataset.create('core:neuron', { '@fields': { first_name: 'core:string' }, '@to': { 'core:string': { '@extends': 'core:to-string-template', '@expression': 'Hello ${first_name' } } }, { as: 'definition' }),
    ).rejects.toMatchObject({ refusals: [{ code: 'not_valid', at: ['@to', 'core:string', '@expression'] }] })
  })

  it('DS-16.17: after a value comes an id, and a name that is no member is an error', async () => {
    const { core, david } = await family()
    expect(value(await core.dataset.evaluate(david.id, 'mother.first_name.last_name'))).toBe('error not_valid DS-16.17')
    expect(value(await core.dataset.evaluate(david.id, 'nickname'))).toBe('error unknown_key DS-16.17')
    expect(value(await core.dataset.evaluate(david.id, 'mother'))).toBe('neuron Ana López')
  })

  it('DS-16.13, DS-17.19: a value that is not of the key’s type is parsed into it; core:string reads a neuron as its text', async () => {
    const { core, person, david } = await family()
    await core.dataset.update(person.id, (await core.dataset.read(person.id))!.rev, {
      '@to': { ...(person.stored['@to'] as JsonObject), 'core:email': 'first_name', 'core:uppercase': 'mother' },
    })
    expect(value(await core.dataset.evaluate(david.id, 'core:email()'))).toBe('error not_valid DS-21.9')
    expect(value(await core.dataset.evaluate(david.id, 'core:uppercase()'))).toBe('ANA LÓPEZ')
  })

  it('DS-16.13: a text of 5,000 characters in three lines is kept as it is', async () => {
    const core = track(await createDataset({ home: freshHome() }))
    const long = `${'a'.repeat(2000)}\n${'b'.repeat(2000)}\n${'c'.repeat(998)}`
    const neuron = await core.dataset.create('core:neuron', {
      '@fields': { body: { '@extends': 'core:string', '@multiline': true, '@max': 6000 } },
      '@to': { 'core:string': 'body' },
      body: long,
    })
    expect(neuron.text).toBe(long)
  })

  it('DS-16.20, DS-16.21: every member has a label', async () => {
    const { person } = await family()
    const fields = person.stored['@fields'] as JsonObject
    expect(labelOf('first_name', fields.first_name)).toBe('First Name')
    expect(labelOf('born_at', fields.born_at)).toBe('Birthday')
    expect(labelOf('@items_extend')).toBe('Items Extend')
  })

  it('DS-16.2: a key whose definition has not arrived is an error to evaluate, and leaves the neuron valid', async () => {
    const { core, david } = await family()
    const later = 'def:0d0d0d0d-0d0d-4d0d-8d0d-0d0d0d0d0d0d'
    const updated = await core.dataset.update(david.id, david.rev, { '@to': { [later]: 'first_name' } })
    expect(updated.state).toBe('valid')
    expect(value(await core.dataset.represent(david.id, later))).toBe('error missing_definition DS-16.13')
  })

  it('DS-16.2: an entry of @to is a path or a conversion of @to', async () => {
    const core = track(await createDataset({ home: freshHome() }))
    const write = async (to: JsonObject) => core.dataset.create('core:neuron', { '@fields': { name: 'core:string' }, '@to': to }, { as: 'definition' })
    // a number is no declaration of @to at all: the type of @to refuses it (DS-20.10)
    await expect(write({ 'core:string': 42 })).rejects.toMatchObject({ refusals: [{ code: 'no_conversion', at: ['@to', 'core:string'] }] })
    await expect(write({ 'core:null': 'name' })).rejects.toMatchObject({ refusals: [{ rule: 'DS-16.2' }] })
    await expect(write({ 'core:string': { '@extends': 'core:to-string-template', '@expression': '${name}', '@returns': ['@self'] } })).rejects.toMatchObject({ refusals: [{ rule: 'DS-16.2' }] })
    await expect(write({ 'core:string': 'name..x' })).rejects.toMatchObject({ refusals: [{ rule: 'DS-16.2' }] })
    expect((await write({ 'core:string': 'name' })).state).toBe('valid')
  })
})

describe('§21 representations of primitives (DS-21.26)', () => {
  it('the §21 path table', async () => {
    const { core, david } = await family()
    const at = async (path: string) => value(await core.dataset.evaluate(david.id, path))
    expect(await at('born_at.core:year()')).toBe(1990)
    expect(await at('born_at.core:date()')).toBe('1990-07-02')
    // DS-21.29: a date's day of every year
    expect(await at('born_at.core:date().core:year-date()')).toBe('07-02')
    expect(await at('born_at.core:time()')).toBe('10:00:00')
    expect(await at('born_at')).toBe('1990-07-02T10:00:00.000Z')
    expect(await at('tags.core:string()')).toBe('a, b')
    expect(await at('tags[-1].core:uppercase()')).toBe('B')
    expect(await at('tags[0]')).toBe('a')
    expect(await at('tags[5]')).toBe(null)
    expect(await at('tags.core:count()')).toBe(2)
    expect(await at('core:def-name()')).toBe('person')
    expect(await at('core:def-id()')).toBe(david.extends)
    expect(await at('core:neuron-id()')).toBe(david.id)
    expect(await at('first_name.core:base64()')).toBe('RGF2aWQ=')
    expect(await at('first_name.core:json()')).toBe('"David"')
    expect(await at('first_name[0]')).toBe('error not_valid DS-16.17')
  })

  it('DS-16.12: the text of numbers, booleans, lists and dictionaries', async () => {
    const core = track(await createDataset({ home: freshHome() }))
    const neuron = await core.dataset.create('core:neuron', {
      '@fields': {
        count: 'core:number',
        flag: 'core:boolean',
        settings: { '@extends': 'core:inline-dictionary', '@max_items': 5 },
      },
      count: 1.5,
      flag: true,
      settings: { b: 1, a: 'x' },
    })
    const at = async (path: string) => value(await core.dataset.evaluate(neuron.id, path))
    expect(await at('count.core:string()')).toBe('1.5')
    expect(await at('flag.core:string()')).toBe('true')
    expect(await at('settings.core:string()')).toBe('{"a":"x","b":1}')
    expect(await at('settings["a"]')).toBe('x')
    expect(await at('settings["c"]')).toBe(null)
  })
})

describe('§12, §15 relations', () => {
  it('DS-12.9, DS-12.10: a relation to a deleted neuron dangles, reads as empty, and works again on restore', async () => {
    const { core, david, ana } = await family()
    const gone = (await core.dataset.delete(ana.id, (await core.dataset.read(ana.id))!.rev)) as NeuronInstance
    const read = await core.dataset.read(david.id)
    expect(read).toMatchObject({ state: 'valid', dangling: ['mother'] })
    expect(value(await core.dataset.evaluate(david.id, 'mother.last_name'))).toBe(null)
    await core.dataset.restore(ana.id, gone.rev)
    expect((await core.dataset.read(david.id))?.dangling).toEqual([])
  })

  it('DS-15.8: every neuron that holds an id in a relation, even when that neuron is deleted; deleted holders are left out', async () => {
    const { core, david, ana } = await family()
    expect(await core.dataset.referrers(ana.id)).toEqual([{ id: david.id, fields: ['mother'] }])
    await core.dataset.delete(ana.id, (await core.dataset.read(ana.id))!.rev)
    expect(await core.dataset.referrers(ana.id)).toEqual([{ id: david.id, fields: ['mother'] }])
    await core.dataset.delete(david.id, (await core.dataset.read(david.id))!.rev)
    expect(await core.dataset.referrers(ana.id)).toEqual([])
  })

  it('DS-12.9: a target that no longer implements the declared definition dangles', async () => {
    const { core, david, ana } = await family()
    await core.dataset.update(ana.id, (await core.dataset.read(ana.id))!.rev, { '@extends': 'core:neuron', '@fields': { first_name: 'core:string', last_name: 'core:string', born_at: 'core:timestamp', mail: 'core:email', mother: 'core:neuron' } })
    expect((await core.dataset.read(david.id))?.dangling).toEqual(['mother'])
  })
})

describe('§13 code safety in representations', () => {
  it('T2 on templates: a value that looks like code shows as its literal text, and runs nothing', async () => {
    const core = track(await createDataset({ home: freshHome() }))
    const payloads = ['"); x()//', '${constructor.constructor("x()")()}', '{{7*7}}', '<script>x()</script>', '<img src=x onerror=x()>', 'javascript:x()']
    let ran = false
    ;(globalThis as Record<string, unknown>).x = () => (ran = true)
    try {
      for (const payload of payloads) {
        const neuron = await core.dataset.create('core:neuron', {
          '@fields': { name: 'core:string' },
          '@to': { 'core:string': { '@extends': 'core:to-string-template', '@expression': 'Name: ${name}' } },
          name: payload,
        })
        expect(neuron.text).toBe(`Name: ${payload}`)
      }
    } finally {
      delete (globalThis as Record<string, unknown>).x
    }
    expect(ran).toBe(false)
  })

  it('T4, DS-13.5: references to names the definition does not declare resolve to no member, never to an inherited property', async () => {
    const { core, david } = await family()
    for (const name of ['constructor', '__proto__', 'prototype', 'to_string', 'has_own_property']) {
      const evaluated = await core.dataset.evaluate(david.id, name)
      expect(evaluated.ok, name).toBe(false)
    }
  })

  it('T5, DS-13.7–13.9, DS-16.1: a representation that reaches itself, or two that reach each other, is an error, and is never stored', async () => {
    const core = track(await createDataset({ home: freshHome() }))
    const looping = await core.dataset.create('core:neuron', {
      '@fields': { name: 'core:string' },
      '@to': {
        'core:string': { '@extends': 'core:to-string-template', '@expression': '${core:string()}' },
        'core:uppercase': 'core:lowercase()',
        'core:lowercase': 'core:uppercase()',
      },
      name: 'x',
    })
    expect(looping.text).toBe(null)
    expect(looping.textError).toMatchObject([{ rule: 'DS-13.7' }])
    expect(value(await core.dataset.represent(looping.id, 'core:uppercase'))).toBe('error not_valid DS-13.7')
    expect((await core.dataset.read(looping.id))?.rev).toBe(looping.rev)
  })

  it('T5: a person shown by its description, whose description uses its text, is an error at the second time (§16 example)', async () => {
    const { core, person, description, david } = await family()
    const to = person.stored['@to'] as JsonObject
    await core.dataset.update(person.id, (await core.dataset.read(person.id))!.rev, { '@to': { ...to, 'core:string': `${description}()` } })
    expect(value(await core.dataset.represent(david.id, 'core:string'))).toBe('error not_valid DS-13.7')
  })
})
