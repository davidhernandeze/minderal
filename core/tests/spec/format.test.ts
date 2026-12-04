import { describe, expect, it } from 'vitest'
import { checkJson, checkStoredNeuron, keyOwner, MAX_NEURON_BYTES } from '../../src/neurons/format.js'

const codes = (value: unknown): string[] => checkStoredNeuron(value).map((one) => `${one.code} ${one.rule} ${one.at.join('.')}`)

function nested(depth: number, inner: unknown): unknown {
  let value = inner
  for (let level = 1; level < depth; level += 1) value = { level: value }
  return value
}

describe('§5 examples', () => {
  it('DS-5.7: a storage id, a core-reserved key and an author key form a valid neuron', () => {
    expect(checkStoredNeuron({ _id: 'data:x', '@extends': 'core:neuron', first_name: 'Ada' })).toEqual([])
  })

  it('DS-5.7: `_extends` is not a storage key', () => {
    expect(codes({ _id: 'data:x', _extends: 'core:neuron' })).toEqual(['not_allowed DS-5.7 _extends'])
  })

  it('DS-5.5: `__proto__` at depth 2', () => {
    const neuron = JSON.parse('{ "_id": "data:x", "@extends": "core:neuron", "settings": { "__proto__": { "admin": true } } }')
    expect(codes(neuron)).toEqual(['not_allowed DS-5.5 settings.__proto__'])
  })

  it('DS-5.4: an integer outside ±(2⁵³−1)', () => {
    const neuron = JSON.parse('{ "_id": "data:x", "@extends": "core:neuron", "count": 9007199254740993 }')
    expect(codes(neuron)).toEqual(['out_of_range DS-5.4 count'])
    expect(checkStoredNeuron({ _id: 'x', count: Number.MAX_SAFE_INTEGER, low: -Number.MAX_SAFE_INTEGER, real: 1.5e300 / 1e300 })).toEqual([])
  })
})

describe('DS-5.4 JSON', () => {
  it('a stored neuron is a JSON object', () => {
    for (const value of [null, [], 'neuron', 3, true]) expect(codes(value)).toEqual(['wrong_form DS-5.4 '])
  })

  it('strings and keys are well-formed Unicode', () => {
    expect(codes({ _id: 'x', text: 'ok \u{1F408} 日本' })).toEqual([])
    expect(codes({ _id: 'x', text: 'broken \uD800' })).toEqual(['wrong_form DS-5.4 text'])
    expect(codes({ _id: 'x', ['\uDC00']: 1 })).toEqual(['wrong_form DS-5.4 \uDC00'])
  })

  it('holds only JSON values', () => {
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY, undefined, () => 1, new Date(0), new Map(), 1n, Symbol('x')]) {
      expect(codes({ _id: 'x', value }).map((line) => line.split(' ')[0])).toEqual(['wrong_form'])
    }
    const cyclic: Record<string, unknown> = { _id: 'x' }
    cyclic.self = cyclic
    expect(codes(cyclic)).toEqual(['wrong_form DS-5.4 self'])
  })

  it('accepts objects without a prototype, as library code builds them (DS-13.5)', () => {
    const bare = Object.assign(Object.create(null) as Record<string, unknown>, { _id: 'x', a: 1 })
    expect(checkStoredNeuron(bare)).toEqual([])
  })

  it('checks a value of any depth without running out of stack', () => {
    let value: unknown = 'bottom'
    for (let level = 0; level < 100_000; level += 1) value = [value]
    expect(checkJson(value)).toEqual([])
  })
})

describe('DS-5.5 forbidden keys (T3 on the format)', () => {
  for (const key of ['__proto__', 'constructor', 'prototype']) {
    for (const depth of [1, 2, 10]) {
      it(`refuses ${key} at depth ${depth}`, () => {
        const inner = JSON.parse(`{ "${key}": { "polluted": true } }`)
        // spreading defines `__proto__` as an own key, as JSON.parse does, rather than setting the prototype
        const neuron = depth === 1 ? { _id: 'x', ...inner } : { _id: 'x', value: nested(depth - 1, inner) }
        const refusals = checkStoredNeuron(neuron)
        expect(refusals).toHaveLength(1)
        expect(refusals[0]).toMatchObject({ code: 'not_allowed', rule: 'DS-5.5' })
        expect(refusals[0]?.at.at(-1)).toBe(key)
        expect(refusals[0]?.at).toHaveLength(depth)
        expect(({} as Record<string, unknown>).polluted).toBeUndefined()
      })
    }
  }
})

describe('DS-5.6 size', () => {
  const sized = (bytes: number, unit = 'a'): Record<string, unknown> => {
    const overhead = JSON.stringify({ _id: 'x', text: '' }).length
    const unitBytes = new TextEncoder().encode(unit).length
    return { _id: 'x', text: unit.repeat(Math.floor((bytes - overhead) / unitBytes)) }
  }

  it('accepts exactly 5,000,000 bytes and refuses one more', () => {
    expect(checkStoredNeuron(sized(MAX_NEURON_BYTES))).toEqual([])
    const over = { ...sized(MAX_NEURON_BYTES), more: '' }
    expect(checkStoredNeuron(over)).toMatchObject([{ code: 'too_long', rule: 'DS-5.6', values: { limit: MAX_NEURON_BYTES } }])
  })

  it('counts bytes of UTF-8, not characters', () => {
    const accents = sized(MAX_NEURON_BYTES + 2, 'é')
    expect((accents.text as string).length).toBeLessThan(MAX_NEURON_BYTES / 1.9)
    expect(checkStoredNeuron(accents)).toMatchObject([{ code: 'too_long', rule: 'DS-5.6' }])
  })
})

describe('DS-5.7, DS-5.8 key owners', () => {
  it('tells storage, core and author keys apart by their first character', () => {
    expect(['_id', '_rev', '@extends', '@fields', 'first_name', 'ñ'].map(keyOwner)).toEqual(['storage', 'storage', 'core', 'core', 'author', 'author'])
  })

  it('accepts the keys the storage manages, and refuses any other `_` key at the root only', () => {
    expect(codes({ _id: 'x', _rev: '1-a', _deleted: true, _attachments: {}, _conflicts: [] })).toEqual([])
    expect(codes({ _id: 'x', value: { _inner: 1 } })).toEqual([])
    expect(codes({ _id: 'x', _secret: 1, _rev: '1-a' })).toEqual(['not_allowed DS-5.7 _secret'])
  })

  it('DS-4.2: a neuron has its id under `_id`, as a string', () => {
    expect(codes({ '@extends': 'core:neuron' })).toEqual(['required DS-4.2 _id'])
    expect(codes({ _id: 7 })).toEqual(['wrong_form DS-4.2 _id'])
  })
})
