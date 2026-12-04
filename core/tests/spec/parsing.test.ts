import { describe, expect, it } from 'vitest'
import { library } from '../../src/library/Library.js'
import type { Json, JsonObject, StoredNeuron } from '../../src/neurons/format.js'
import { REFUSAL_CODES } from '../../src/neurons/refusals.js'
import type { ConversionCode, ParserCode, PrimitiveCode } from '../../src/parsing/code.js'
import { PARSE_BUDGET, Primitives, type DefinitionSource } from '../../src/parsing/primitives.js'

/** The library with test primitives added, each with code that a test controls. */
function withTestPrimitives(definitions: StoredNeuron[], codes: Record<string, PrimitiveCode>): Primitives {
  const source: DefinitionSource = {
    storedForm: (id) => definitions.find((definition) => definition._id === id) ?? library.storedForm(id),
    code: (id) => codes[id] ?? library.code(id),
  }
  return new Primitives(source)
}

const textual = (id: string, parsers: ParserCode[], extra: Partial<PrimitiveCode> = {}, stored: JsonObject = {}) =>
  withTestPrimitives([{ _id: id, '@extends': 'core:string', ...stored }], { [id]: { parsers, ...extra } })

const parser = (name: string, run: ParserCode['run'], reads: string[] = []): ParserCode => ({ name, reads, rule: 'test', run })
const conversion = (key: string, run: ConversionCode['run'], returns?: string[]): ConversionCode =>
  returns === undefined ? { key, reads: [], rule: 'test', run } : { key, reads: [], rule: 'test', returns, run }

describe('DS-19.24, DS-19.25 callbacks', () => {
  it('a parser that calls no callback, calls a second one, or throws has rejected the value', () => {
    const cases: [string, ParserCode['run']][] = [
      ['no_callback', () => undefined],
      ['second_callback', ({ next }) => {
        next()
        next()
      }],
      ['threw', () => {
        throw new Error('broken parser')
      }],
    ]
    for (const [reason, run] of cases) {
      const primitives = textual('core:test-text', [parser('@broken', run)])
      expect(primitives.parse('x', 'core:test-text'), reason).toMatchObject({ ok: false, refusals: [{ code: 'not_valid', rule: 'DS-19.25', values: { reason } }] })
    }
  })

  it('a parser that returns a value without a callback has rejected it: its return value means nothing', () => {
    const primitives = textual('core:test-text', [parser('@returns', (() => 'y') as unknown as ParserCode['run'])])
    expect(primitives.parse('x', 'core:test-text')).toMatchObject({ ok: false, refusals: [{ values: { reason: 'no_callback' } }] })
  })

  it('next and accept without a value pass the input on; accept ends the pipeline', () => {
    const ran: string[] = []
    const primitives = textual('core:test-text', [
      parser('@first', ({ next }) => {
        ran.push('first')
        next()
      }),
      parser('@second', ({ input, accept }) => {
        ran.push('second')
        accept(`${input as string}!`)
      }),
      parser('@third', ({ next }) => {
        ran.push('third')
        next('never')
      }),
    ])
    // configuring checks the default against the pipeline: start counting after it
    primitives.configure('core:test-text')
    ran.length = 0
    expect(primitives.parse('x', 'core:test-text')).toEqual({ ok: true, value: 'x!' })
    expect(ran).toEqual(['first', 'second'])
  })

  it('reject ends the chain and the caller gets the refusal, with its code', () => {
    const primitives = textual('core:test-text', [parser('@no', ({ reject }) => reject('not_valid', { why: 'test' }))])
    expect(primitives.parse('x', 'core:test-text')).toMatchObject({ ok: false, refusals: [{ code: 'not_valid', values: { why: 'test', parser: '@no' } }] })
  })

  it('DS-19.13: null from a parser stops the pipeline and goes to core:null, which reads the default', () => {
    const primitives = textual('core:test-text', [parser('@nothing', ({ next }) => next(null))])
    expect(primitives.parse('x', { '@extends': 'core:test-text', '@nullable': true })).toEqual({ ok: true, value: null })
    expect(primitives.parse('x', 'core:test-text')).toMatchObject({ ok: false, refusals: [{ code: 'required' }] })
  })

  it('DS-19.28: a value passed on must have the JSON form of the primitive, even after accept', () => {
    const primitives = textual('core:test-text', [parser('@number', ({ accept }) => accept(12))])
    expect(primitives.parse('x', 'core:test-text')).toMatchObject({ ok: false, refusals: [{ code: 'wrong_form', rule: 'DS-19.28' }] })
  })

  it('DS-19.28: a result must fit the size bound', () => {
    const primitives = withTestPrimitives([{ _id: 'core:test-any', '@extends': 'core:primitive' }], {
      'core:test-any': { parsers: [parser('@grow', ({ next }) => next('x'.repeat(100_001)))] },
    })
    expect(primitives.parse('x', 'core:test-any')).toMatchObject({ ok: false, refusals: [{ code: 'too_long' }] })
  })

  it('DS-19.24: a parser gets the values of the parameters it reads, and nothing else', () => {
    let seen: Json | undefined
    const primitives = textual('core:test-text', [parser('@look', ({ args, next }) => {
      seen = { ...args } as Json
      next()
    }, ['@max'])])
    primitives.parse('x', { '@extends': 'core:test-text', '@max': 7, '@trim': true })
    expect(seen).toEqual({ '@max': 7 })
  })
})

describe('DS-19.22, DS-19.23 order and settings', () => {
  it('runs the parsers of every primitive in the chain, from core:primitive to the type', () => {
    const ran: string[] = []
    const log = (name: string) => parser(name, ({ next }) => {
      ran.push(name)
      next()
    })
    const primitives = withTestPrimitives(
      [
        { _id: 'core:test-outer', '@extends': 'core:primitive' },
        { _id: 'core:test-inner', '@extends': 'core:test-outer' },
      ],
      { 'core:test-outer': { form: (value) => typeof value === 'string', parsers: [log('@a'), log('@b')] }, 'core:test-inner': { parsers: [log('@c')] } },
    )
    expect(primitives.parse('x', 'core:test-inner').ok).toBe(true)
    expect(ran).toEqual(['@a', '@b', '@c'])
  })

  it('a parameter reads what the declaration sets, else the nearest root setting, else its own default; nearer may be looser', () => {
    const email = `${'a'.repeat(250)}@example.com`
    expect(library.parse(email, 'core:email')).toMatchObject({ ok: false, refusals: [{ code: 'too_long', values: { limit: 254 } }] })
    expect(library.parse(email, { '@extends': 'core:email', '@max': 300 })).toEqual({ ok: true, value: email })
    expect(library.parse('x'.repeat(101), 'core:def-name')).toMatchObject({ ok: false, refusals: [{ values: { limit: 100 } }] })
    expect(library.parse('x'.repeat(1000), 'core:string').ok).toBe(true)
  })
})

describe('DS-19.5–19.15 converting into a primitive', () => {
  it('takes the own form when its pipeline accepts it, and a key that matches directly otherwise', () => {
    expect(library.parse('12', 'core:number')).toEqual({ ok: true, value: 12 })
    expect(library.parse(12, 'core:string')).toEqual({ ok: true, value: '12' })
    expect(library.parse(true, 'core:string')).toEqual({ ok: true, value: 'true' })
  })

  it('refuses for the pipeline’s reasons when the own form ran it, and no_conversion when nothing reads the input', () => {
    expect(library.parse('abcd', { '@extends': 'core:string', '@max': 3 })).toMatchObject({ ok: false, refusals: [{ code: 'too_long' }] })
    expect(library.parse({ a: 1 }, 'core:number')).toMatchObject({ ok: false, refusals: [{ code: 'no_conversion', values: { form: 'object' } }] })
  })

  it('DS-19.8: of two keys that match, the one whose definition implements the other; else the first by id', () => {
    const picked: string[] = []
    const take = (key: string) => conversion(key, ({ next }) => {
      picked.push(key)
      next('taken')
    })
    const primitives = withTestPrimitives(
      [
        { _id: 'core:test-target', '@extends': 'core:primitive' },
        { _id: 'core:test-b', '@extends': 'core:string' },
        { _id: 'core:test-a', '@extends': 'core:string' },
      ],
      {
        'core:test-target': { form: (value) => value === 'taken', conversions: [take('core:test-b'), take('core:test-a'), take('core:string')] },
      },
    )
    expect(primitives.parse('x', 'core:test-target')).toEqual({ ok: true, value: 'taken' })
    // core:test-a and core:test-b both implement core:string, and neither the other: the first by id
    expect(picked).toEqual(['core:test-a'])
  })

  it('DS-19.12: a result re-enters through the key of the definition it returns, and each key runs once (DS-19.15)', () => {
    const primitives = withTestPrimitives([{ _id: 'core:test-loop', '@extends': 'core:primitive' }], {
      'core:test-loop': {
        form: (value) => typeof value === 'boolean',
        conversions: [
          conversion('core:string', ({ next }) => next(1), ['core:number']),
          conversion('core:number', ({ next }) => next('again'), ['core:string']),
        ],
      },
    })
    expect(primitives.parse('x', 'core:test-loop')).toMatchObject({ ok: false, refusals: [{ code: 'integrity', rule: 'DS-19.15' }] })
  })

  it('DS-19.12: a conversion that returns its own key, or a result that fits no entry, is an integrity error', () => {
    const own = withTestPrimitives([{ _id: 'core:test-own', '@extends': 'core:primitive' }], {
      'core:test-own': { form: (value) => typeof value === 'boolean', conversions: [conversion('core:string', ({ next }) => next('y'), ['core:string'])] },
    })
    expect(own.parse('x', 'core:test-own')).toMatchObject({ ok: false, refusals: [{ code: 'integrity' }] })
    const fits = withTestPrimitives([{ _id: 'core:test-fits', '@extends': 'core:primitive' }], {
      'core:test-fits': { form: (value) => typeof value === 'boolean', conversions: [conversion('core:string', ({ next }) => next('not a boolean'))] },
    })
    expect(fits.parse('x', 'core:test-fits')).toMatchObject({ ok: false, refusals: [{ code: 'integrity', rule: 'DS-19.14' }] })
  })

  it('DS-19.14: a conversion that rejects refuses the whole input, and core:null is not tried', () => {
    const primitives = withTestPrimitives([{ _id: 'core:test-reject', '@extends': 'core:primitive' }], {
      'core:test-reject': { form: (value) => typeof value === 'boolean', conversions: [conversion('core:string', ({ reject }) => reject('not_valid'), ['@self', 'core:null'])] },
    })
    expect(primitives.parse('x', { '@extends': 'core:test-reject', '@nullable': true })).toMatchObject({ ok: false, refusals: [{ code: 'not_valid' }] })
  })

  it('DS-19.26, DS-19.27: a conversion gets the field’s default and whether it is nullable, and no accept', () => {
    let seen: Json | undefined
    const primitives = withTestPrimitives([{ _id: 'core:test-seen', '@extends': 'core:primitive' }], {
      'core:test-seen': {
        form: (value) => typeof value === 'boolean',
        conversions: [conversion('core:string', (pipe) => {
          seen = { default: pipe.default ?? 'none', nullable: pipe.nullable, accept: 'accept' in pipe }
          pipe.next(true)
        })],
      },
    })
    primitives.parse('x', { '@extends': 'core:test-seen', '@default': false })
    expect(seen).toEqual({ default: false, nullable: false, accept: false })
  })

  it('DS-19.26: core:primitive reads null as the default when @use_default_on_null is true, and as null otherwise', () => {
    expect(library.parse(null, { '@extends': 'core:string', '@default': 'none', '@use_default_on_null': true })).toEqual({ ok: true, value: 'none' })
    expect(library.parse(null, { '@extends': 'core:string', '@nullable': true })).toEqual({ ok: true, value: null })
    expect(library.parse(null, 'core:string')).toMatchObject({ ok: false, refusals: [{ code: 'required' }] })
  })

  it('DS-19.3: an absent value is null, and an input that breaks DS-5.4 or DS-5.5 is refused', () => {
    expect(library.parse(undefined, { '@extends': 'core:string', '@nullable': true })).toEqual({ ok: true, value: null })
    expect(library.parse(JSON.parse('{"__proto__": 1}'), 'core:primitive')).toMatchObject({ ok: false, refusals: [{ rule: 'DS-5.5' }] })
    expect(library.parse(Number.NaN, 'core:number')).toMatchObject({ ok: false, refusals: [{ rule: 'DS-5.4' }] })
  })
})

describe('DS-19.17 the step budget', () => {
  it('refuses an input that runs out of 100,000 steps', () => {
    const many = Array.from({ length: 200 }, (_, index) => parser(`@step_${index}`, ({ next }) => next()))
    const primitives = textual('core:test-slow', many)
    const items = Array.from({ length: 1000 }, () => 'x')
    expect(primitives.parse(items, { '@extends': 'core:inline-list', '@items_extend': 'core:test-slow', '@max_items': 1000 })).toMatchObject({
      ok: false,
      refusals: [{ code: 'too_many_steps', values: { limit: PARSE_BUDGET } }],
    })
    expect(primitives.parse(items.slice(0, 10), { '@extends': 'core:inline-list', '@items_extend': 'core:test-slow', '@max_items': 1000 }).ok).toBe(true)
  })
})

describe('DS-14.8–14.15 declarations and stored values', () => {
  it('DS-14.9: a declaration with a key that is neither a declaration key nor a parameter is invalid', () => {
    expect(library.parse('x', { '@extends': 'core:string', max: 40 })).toMatchObject({ ok: false, refusals: [{ code: 'unknown_key', at: ['max'] }] })
  })

  it('DS-17.4: a parameter set to a value that is not valid for it makes the declaration invalid', () => {
    expect(library.parse('x', { '@extends': 'core:string', '@max': 'long' })).toMatchObject({ ok: false, refusals: [{ at: ['@max'] }] })
    expect(library.parse('x', { '@extends': 'core:string', '@max': 100_001 })).toMatchObject({ ok: false, refusals: [{ code: 'out_of_range', at: ['@max'] }] })
  })

  it('DS-21.3: a declaration that leaves @min greater than @max is invalid', () => {
    expect(library.parse('x', { '@extends': 'core:string', '@min': 5, '@max': 3 })).toMatchObject({ ok: false, refusals: [{ code: 'not_allowed', rule: 'DS-21.3' }] })
    expect(library.parse(1, { '@extends': 'core:number', '@min': 5, '@max': 3 })).toMatchObject({ ok: false, refusals: [{ rule: 'DS-21.3' }] })
  })

  it('DS-14.9, DS-14.11: a @default must be valid for its field', () => {
    expect(library.parse('x', { '@extends': 'core:string', '@max': 2, '@default': 'USA' })).toMatchObject({ ok: false, refusals: [{ code: 'too_long', at: ['@default'] }] })
  })

  it('DS-14.10, DS-14.11: a write may normalize, while a stored value is judged and never changed', () => {
    const declaration = { '@extends': 'core:string', '@nullable': true, '@max': 40 }
    const long = 'a very long nickname that goes past forty'
    expect(library.parse(long, declaration)).toMatchObject({ ok: false, refusals: [{ code: 'too_long' }] })
    expect(library.check(long, declaration).ok).toBe(false)
    expect(library.parse(long, { ...declaration, '@slice': 40 })).toEqual({ ok: true, value: long.slice(0, 40) })
    expect(library.check(' padded ', { '@extends': 'core:string', '@trim': true })).toMatchObject({ ok: false, refusals: [{ code: 'not_valid', rule: 'DS-14.11', values: { reason: 'changed_by_pipeline', becomes: 'padded' } }] })
    expect(library.check(12, 'core:string')).toMatchObject({ ok: false, refusals: [{ code: 'wrong_form' }] })
  })

  it('DS-14.12: a stored null is valid only where the declaration is nullable', () => {
    expect(library.check(null, { '@extends': 'core:string', '@nullable': true }).ok).toBe(true)
    expect(library.check(null, 'core:string')).toMatchObject({ ok: false, refusals: [{ code: 'required' }] })
  })

  it('DS-14.15, DS-8.16: a field with no default is required; a type default that does not fit the field is no default', () => {
    expect(library.configure('core:timestamp')).toMatchObject({ ok: true, value: { default: undefined } })
    expect(library.configure('core:email')).toMatchObject({ ok: true, value: { default: undefined } })
    // text, numbers and decimals have no default of their own: a field of one is required unless it says otherwise (DS-21.1)
    for (const type of ['core:string', 'core:number', 'core:integer', 'core:decimal']) expect(library.configure(type), type).toMatchObject({ ok: true, value: { default: undefined } })
    expect(library.configure({ '@extends': 'core:string', '@default': '' })).toMatchObject({ ok: true, value: { default: '' } })
    expect(library.configure('core:boolean')).toMatchObject({ ok: true, value: { default: false } })
    // the color's default does not fit these options, so it is none
    expect(library.configure('core:color')).toMatchObject({ ok: true, value: { default: '#808080' } })
    expect(library.configure({ '@extends': 'core:color', '@options': ['#000000'] })).toMatchObject({ ok: true, value: { default: undefined } })
    expect(library.configure({ '@extends': 'core:string', '@nullable': true })).toMatchObject({ ok: true, value: { default: null } })
  })
})

describe('DS-19.34 refusal codes', () => {
  it('are the codes the spec lists, never changing meaning', () => {
    expect([...REFUSAL_CODES]).toEqual([
      'wrong_form',
      'too_short',
      'too_long',
      'out_of_range',
      'not_an_option',
      'not_valid',
      'required',
      'unknown_key',
      'no_conversion',
      'missing_definition',
      'check_failed',
      'nothing_there',
      'unknown_function',
      'timed_out',
      'cancelled',
      'not_permitted',
      'unavailable',
      'needs_index',
      'missing_target',
      'too_deep',
      'too_many_steps',
      'behind',
      'not_allowed',
      'integrity',
    ])
  })
})
