import { describe, expect, it } from 'vitest'
import { library } from '../../src/library/Library.js'
import type { Json, JsonObject } from '../../src/neurons/format.js'
import type { Declaration } from '../../src/parsing/primitives.js'

const parse = (input: unknown, declaration: Declaration) => library.parse(input, declaration)
const value = (input: unknown, declaration: Declaration): Json | undefined => {
  const result = parse(input, declaration)
  return result.ok ? result.value : undefined
}
const code = (input: unknown, declaration: Declaration): string | undefined => {
  const result = parse(input, declaration)
  return result.ok ? undefined : result.refusals[0]?.code
}
const declare = (type: string, settings: JsonObject = {}): JsonObject => ({ '@extends': type, ...settings })

describe('§21 examples', () => {
  const rows: [string, Declaration, unknown, Json | `refused ${string}`][] = [
    ['trim and slice', declare('core:string', { '@trim': true, '@slice': 3 }), ' ab c ', 'ab'],
    ['@max', declare('core:string', { '@max': 3 }), 'abcd', 'refused too_long'],
    ['two lines', 'core:string', 'one\ntwo', 'one two'],
    ['special characters', declare('core:string', { '@remove_any_other_special_characters': ['-'] }), 'a-b_c!', 'a-bc'],
    ['@min', declare('core:string', { '@min': 3 }), 'ab', 'refused too_short'],
    ['@options', declare('core:string', { '@options': ['MX', 'US'] }), 'mx', 'refused not_an_option'],
    ['a number as text', 'core:string', 12, '12'],
    ['email', 'core:email', ' Ana@Example.COM ', 'Ana@example.com'],
    ['email, 255 characters', 'core:email', `${'a'.repeat(243)}@example.com`, 'refused too_long'],
    ['email without @', 'core:email', 'ana', 'refused not_valid'],
    ['url', 'core:url', 'HTTPS://Example.com/A', 'https://example.com/A'],
    ['url without scheme', 'core:url', 'example.com', 'refused not_valid'],
    ['javascript: url', 'core:url', 'javascript:alert(1)', 'refused not_valid'],
    ['boolean from 0', 'core:boolean', 0, false],
    ['boolean from null', 'core:boolean', null, false],
    ['boolean from an absent value', 'core:boolean', undefined, false],
    ['boolean from 1', 'core:boolean', 1, true],
    ['boolean from ""', 'core:boolean', '', true],
    ['boolean from "false"', 'core:boolean', 'false', true],
    ['boolean from []', 'core:boolean', [], true],
    ['nullable boolean from null', declare('core:boolean', { '@nullable': true }), null, null],
    ['number from text', 'core:number', ' 12 ', 12],
    ['number from 1,200', 'core:number', '1,200', 'refused not_valid'],
    ['number from true', 'core:number', true, 'refused no_conversion'],
    ['integer from 12.5', 'core:integer', 12.5, 'refused not_valid'],
    ['integer from "12.5"', 'core:integer', '12.5', 'refused not_valid'],
    ['small integer', 'core:small-int', 40000, 'refused out_of_range'],
    ['decimal', 'core:decimal', '012.50', '12.5'],
    ['decimal from a number', 'core:decimal', 12.5, '12.5'],
    ['decimal with @decimals 2', declare('core:decimal', { '@decimals': 2 }), '0.125', 'refused too_long'],
    ['timestamp with an offset', 'core:timestamp', '2026-11-13 14:00-06:00', '2026-11-13T20:00:00.000Z'],
    ['timestamp without an offset', 'core:timestamp', '2026-11-13 20:00:00', 'refused not_valid'],
    ['a day that does not exist', 'core:date', '2026-02-30', 'refused not_valid'],
    ['a day of every year', 'core:year-date', '02-29', '02-29'],
    ['a day of no year', 'core:year-date', '02-30', 'refused not_valid'],
    ['a date as a day of every year', 'core:year-date', '1990-07-02', 'refused not_valid'],
    ['short color', 'core:color', '#ABC', '#aabbcc'],
    ['opaque color', 'core:color', '#aabbccff', '#aabbcc'],
    ['color by name', 'core:color', 'red', 'refused not_valid'],
    ['five digits', 'core:color', '#12345', 'refused not_valid'],
    ['theme variable', 'core:theme-color', '@accent', '@accent'],
    ['custom theme variable', 'core:theme-color', 'brand', 'brand'],
    ['a color as a theme variable', 'core:theme-color', '#ff0000', 'refused not_valid'],
    ['@Accent', 'core:theme-color', '@Accent', 'refused not_valid'],
    ['inline list of numbers', declare('core:inline-list', { '@items_extend': 'core:number', '@max_items': 3 }), ['1', 2], [1, 2]],
    ['too many items', declare('core:inline-list', { '@items_extend': 'core:number', '@max_items': 3 }), [1, 2, 3, 4], 'refused too_long'],
  ]
  for (const [name, declaration, input, expected] of rows) {
    it(`DS-21.6–21.23: ${name}`, () => {
      if (typeof expected === 'string' && expected.startsWith('refused ')) expect(code(input, declaration)).toBe(expected.slice('refused '.length))
      else expect(parse(input, declaration)).toEqual({ ok: true, value: expected })
    })
  }

  it('DS-14.11, DS-19.29: every result above parsed again gives itself, and is valid as stored', () => {
    for (const [name, declaration, input, expected] of rows) {
      if (typeof expected === 'string' && expected.startsWith('refused ')) continue
      expect(parse(expected, declaration), name).toEqual({ ok: true, value: expected })
      expect(library.check(expected, declaration).ok, name).toBe(true)
      void input
    }
  })
})

describe('DS-21.7 the order of core:string', () => {
  it('line breaks first: each one, CR LF counting as one, is a space or a line break', () => {
    expect(value('a\r\nb\rc\u2028d\u0085e', 'core:string')).toBe('a b c d e')
    expect(value('a\r\nb\rc\u2028d', declare('core:string', { '@multiline': true }))).toBe('a\nb\nc\nd')
  })

  it('keeps letters, marks, digits, spaces, line breaks and the listed characters', () => {
    expect(value('Café ñ 日本 ٣ a_b!', declare('core:string', { '@remove_any_other_special_characters': [] }))).toBe('Café ñ 日本 ٣ ab')
    expect(value('a\nb', declare('core:string', { '@multiline': true, '@remove_any_other_special_characters': [] }))).toBe('a\nb')
  })

  it('trims white space of any kind, and slices code points, trimming the end when @trim is set', () => {
    expect(value('   x 　', declare('core:string', { '@trim': true }))).toBe('x')
    expect(value('🐈🐈🐈🐈', declare('core:string', { '@slice': 2 }))).toBe('🐈🐈')
    expect(value('ab cd', declare('core:string', { '@slice': 3, '@trim': true }))).toBe('ab')
    expect(value('ab cd', declare('core:string', { '@slice': 3 }))).toBe('ab ')
  })

  it('counts characters as code points for @max and @min', () => {
    expect(value('🐈🐈🐈', declare('core:string', { '@max': 3 }))).toBe('🐈🐈🐈')
    expect(code('🐈🐈🐈🐈', declare('core:string', { '@max': 3 }))).toBe('too_long')
    expect(parse('abcd', declare('core:string', { '@max': 3 }))).toMatchObject({ ok: false, refusals: [{ code: 'too_long', rule: 'DS-21.7', values: { limit: 3, parser: '@max' } }] })
  })

  it('DS-21.3: refuses instead of changing a value to fit; only @slice shortens', () => {
    expect(code('a'.repeat(1001), 'core:string')).toBe('too_long')
    expect(value('a'.repeat(1001), declare('core:string', { '@slice': 1000 }))).toBe('a'.repeat(1000))
  })

  it('an option equals a value when every character is the same', () => {
    expect(value('MX', declare('core:string', { '@options': ['MX', 'US'] }))).toBe('MX')
    expect(code('Café', declare('core:string', { '@options': ['Café'] }))).toBe('not_an_option')
  })
})

describe('DS-21.9–21.14 texts with a form', () => {
  it('core:email follows the HTML standard, and writes the domain in lowercase', () => {
    expect(value('a.b+c@Sub.Example.ORG', 'core:email')).toBe('a.b+c@sub.example.org')
    for (const input of ['a@b@c', 'a b@c.d', '@example.com', 'a@-example.com', 'a@example.com.']) expect(code(input, 'core:email'), input).toBe('not_valid')
  })

  it('core:url takes http, https and mailto, with a host and no user information', () => {
    expect(value('http://Example.COM:8080/Path?q=1#Top', 'core:url')).toBe('http://example.com:8080/Path?q=1#Top')
    expect(value('MAILTO:Ana@Example.com', 'core:url')).toBe('mailto:Ana@example.com')
    expect(value('https://[2001:db8::1]/', 'core:url')).toBe('https://[2001:db8::1]/')
    for (const input of ['https://user@example.com/', 'https:///path', 'ftp://example.com', 'data:text/html,x', 'https://exa mple.com', 'mailto:nobody']) {
      expect(code(input, 'core:url'), input).toBe('not_valid')
    }
  })

  it('core:uppercase and core:lowercase apply the full case mapping, for no language', () => {
    expect(value('straße', 'core:uppercase')).toBe('STRASSE')
    expect(value('İSTANBUL', 'core:lowercase')).toBe('i̇stanbul')
  })

  it('core:json accepts JSON that follows DS-5.4 and DS-5.5, and writes it as RFC 8785 does', () => {
    expect(value('{ "b": [1, 2.50, 1e3], "a": "x", "é": null }', 'core:json')).toBe('{"a":"x","b":[1,2.5,1000],"é":null}')
    expect(code('{"a": 1, "a": 2}', 'core:json')).toBe('not_valid')
    expect(code('{"__proto__": {}}', 'core:json')).toBe('not_valid')
    expect(code('{"n": 9007199254740993}', 'core:json')).toBe('not_valid')
    expect(code('{a: 1}', 'core:json')).toBe('not_valid')
  })

  it('core:base64 accepts RFC 4648 §4 with padding', () => {
    expect(value('aGVsbG8=', 'core:base64')).toBe('aGVsbG8=')
    for (const input of ['aGVsbG8', 'aGVs bG8=', 'aGVsbG8_']) expect(code(input, 'core:base64'), input).toBe('not_valid')
  })

  it('core:time accepts HH:MM:SS from 00:00:00 to 23:59:59', () => {
    expect(value('23:59:59', 'core:time')).toBe('23:59:59')
    for (const input of ['24:00:00', '7:00:00', '12:00']) expect(code(input, 'core:time'), input).toBe('not_valid')
  })

  it('core:color takes 3, 4, 6 or 8 hexadecimal digits', () => {
    expect(value(' #ABCD ', 'core:color')).toBe('#aabbccdd')
    expect(value('#abcf', 'core:color')).toBe('#aabbcc')
    expect(code('rgb(0,0,0)', 'core:color')).toBe('not_valid')
  })

  it('DS-21.11, DS-21.12: a declaration that sets @slice on a type that is not cut is invalid', () => {
    for (const type of ['core:email', 'core:url', 'core:color', 'core:theme-color', 'core:def-id', 'core:position', 'core:member-path', 'core:json', 'core:base64', 'core:time']) {
      expect(library.parse('x', declare(type, { '@slice': 3 })), type).toMatchObject({ ok: false, refusals: [{ code: 'not_allowed', at: ['@slice'] }] })
    }
  })
})

describe('DS-21.15 booleans', () => {
  it('reads 0, -0 and 0.0 as false, and every other value as true', () => {
    for (const input of [0, -0, 0.0]) expect(value(input, 'core:boolean')).toBe(false)
    for (const input of [1, -1, 'no', {}, [0], 'true']) expect(value(input, 'core:boolean')).toBe(true)
  })

  it('reads null as the default when @use_default_on_null is true', () => {
    expect(value(null, declare('core:boolean', { '@default': true, '@use_default_on_null': true }))).toBe(true)
    expect(value(null, declare('core:boolean', { '@default': true }))).toBe(false)
    expect(value(null, declare('core:boolean', { '@nullable': true, '@default': true }))).toBe(null)
  })
})

describe('DS-21.16, DS-21.17 numbers', () => {
  it('a double from −(2⁵³−1) to 2⁵³−1, where -0 becomes 0', () => {
    expect(Object.is(value(-0, 'core:number'), 0)).toBe(true)
    expect(code(2 ** 53, 'core:number')).toBe('out_of_range')
    expect(value(0.1 + 0.2, 'core:number')).toBe(0.30000000000000004)
  })

  it('@min and @max are inclusive', () => {
    const declaration = declare('core:number', { '@min': 1, '@max': 3 })
    expect([1, 3].map((input) => value(input, declaration))).toEqual([1, 3])
    expect([0.5, 3.5].map((input) => code(input, declaration))).toEqual(['out_of_range', 'out_of_range'])
  })

  it('reads text as RFC 8259 writes a number, and nothing else', () => {
    expect(['12', '-0.5', '1e3', ' 7 '].map((input) => value(input, 'core:number'))).toEqual([12, -0.5, 1000, 7])
    for (const input of ['+5', '1,200', '.5', '0x10', 'NaN', '', '1e999']) expect(code(input, 'core:number'), input).toBeDefined()
  })

  it('core:string writes a number as ECMAScript does', () => {
    expect([2 ** 53 - 1, 0.000001, 1e-7, -0, 123.456].map((input) => value(input, 'core:string'))).toEqual(['9007199254740991', '0.000001', '1e-7', '0', '123.456'])
  })

  it('core:integer never rounds, and its kinds have their limits (DS-21.22)', () => {
    expect(value('12', 'core:integer')).toBe(12)
    expect(code(0, 'core:year')).toBe('out_of_range')
    expect(code(13, 'core:month')).toBe('out_of_range')
    expect(code(32, 'core:day')).toBe('out_of_range')
    expect(code(-1, 'core:count')).toBe('out_of_range')
    expect(value(-32768, 'core:small-int')).toBe(-32768)
  })
})

describe('DS-21.18 decimals', () => {
  it('has one spelling for each number', () => {
    const spellings: [string, string][] = [
      ['0', '0'],
      ['-0', '0'],
      ['-0.000', '0'],
      ['007', '7'],
      ['12.50', '12.5'],
      ['12.0', '12'],
      ['-012.340', '-12.34'],
      ['  3.10 ', '3.1'],
    ]
    for (const [input, expected] of spellings) expect(value(input, 'core:decimal'), input).toBe(expected)
    for (const input of ['1.', '.5', '+1', '1e3', '1,5', '']) expect(code(input, 'core:decimal'), input).toBe('not_valid')
  })

  it('holds at most 40 digits, and @decimals refuses, never rounds', () => {
    expect(value('9'.repeat(40), 'core:decimal')).toBe('9'.repeat(40))
    expect(code('9'.repeat(41), 'core:decimal')).toBe('too_long')
    expect(value('0.12', declare('core:decimal', { '@decimals': 2 }))).toBe('0.12')
  })

  it('compares @min and @max as numbers', () => {
    const declaration = declare('core:decimal', { '@min': '-1.5', '@max': '10' })
    expect(['-1.5', '9.99', '10.0'].map((input) => value(input, declaration))).toEqual(['-1.5', '9.99', '10'])
    expect(['-1.51', '10.01', '100'].map((input) => code(input, declaration))).toEqual(['out_of_range', 'out_of_range', 'out_of_range'])
  })

  it('reads a number from its text, with an exponent written out', () => {
    expect([1.5e-7, -2.5e-10, -2.5, 100].map((input) => value(input, 'core:decimal'))).toEqual(['0.00000015', '-0.00000000025', '-2.5', '100'])
  })
})

describe('DS-21.19–21.21 time', () => {
  it('accepts the forms of DS-21.19 and writes one', () => {
    const forms: [string, string][] = [
      ['2026-11-13T20:00:00.000Z', '2026-11-13T20:00:00.000Z'],
      ['2026-11-13t20:00z', '2026-11-13T20:00:00.000Z'],
      ['2026-11-13 20:00:05Z', '2026-11-13T20:00:05.000Z'],
      ['2026-11-13T20:00:05.1Z', '2026-11-13T20:00:05.100Z'],
      ['2026-11-13T20:00:05.123456Z', '2026-11-13T20:00:05.123Z'],
      ['2026-11-13T23:30:00+05:30', '2026-11-13T18:00:00.000Z'],
      ['2026-12-31T22:00:00-03:00', '2027-01-01T01:00:00.000Z'],
      ['2024-02-29T00:00:00Z', '2024-02-29T00:00:00.000Z'],
      ['0001-01-01T00:00:00Z', '0001-01-01T00:00:00.000Z'],
    ]
    for (const [input, expected] of forms) expect(value(input, 'core:timestamp'), input).toBe(expected)
  })

  it('refuses a moment that depends on the device, or does not exist', () => {
    for (const input of ['2026-11-13T20:00:00', '2025-02-29T00:00:00Z', '2026-11-13T24:00:00Z', '2026-11-13T20:00:60Z', '13/11/2026', '2026-11-13']) {
      expect(code(input, 'core:timestamp'), input).toBe('not_valid')
    }
    expect(code('0001-01-01T00:30:00+01:00', 'core:timestamp')).toBe('out_of_range')
  })

  it('core:date is a day with no time and no zone', () => {
    expect(value('2024-02-29', 'core:date')).toBe('2024-02-29')
    for (const input of ['2026-11-13T00:00:00Z', '2026-13-01', '0000-01-01', '2026-1-1']) expect(code(input, 'core:date'), input).toBe('not_valid')
  })

  it('DS-21.29: core:year-date is a month and a day with no year, February 29 too', () => {
    for (const input of ['01-01', '02-29', '07-02', '12-31']) expect(value(input, 'core:year-date'), input).toBe(input)
    for (const input of ['02-30', '04-31', '13-01', '00-10', '01-00', '7-2', '--07-02', '1990-07-02', '07-02T00:00']) expect(code(input, 'core:year-date'), input).toBe('not_valid')
    const declaration = declare('core:year-date', { '@min': '03-01', '@max': '05-31' })
    expect(value('04-15', declaration)).toBe('04-15')
    expect(code('02-28', declaration)).toBe('out_of_range')
  })

  it('@min and @max compare as text, which is time order', () => {
    const declaration = declare('core:date', { '@min': '2000-01-01', '@max': '2000-12-31' })
    expect(value('2000-06-15', declaration)).toBe('2000-06-15')
    expect(code('1999-12-31', declaration)).toBe('out_of_range')
  })
})

describe('DS-21.23, DS-21.24 inline lists and dictionaries', () => {
  const list = (settings: JsonObject = {}) => declare('core:inline-list', { '@max_items': 10, ...settings })

  it('keeps order and repeats, and refuses the whole value for one bad item', () => {
    expect(value(['b', 'a', 'b'], list({ '@items_extend': 'core:string' }))).toEqual(['b', 'a', 'b'])
    expect(parse([1, 'x', 3], list({ '@items_extend': 'core:number' }))).toMatchObject({ ok: false, refusals: [{ code: 'not_valid', at: [1] }] })
    expect(parse([1, null], list({ '@items_extend': 'core:number' }))).toMatchObject({ ok: false, refusals: [{ code: 'wrong_form', at: [1] }] })
  })

  it('DS-14.4: @max_items has no default, so a declaration that does not set it is refused', () => {
    expect(parse([], 'core:inline-list')).toMatchObject({ ok: false, refusals: [{ code: 'required', at: ['@max_items'] }] })
  })

  it('dictionary keys are 1 to 128 characters, never start with @, and are not forbidden keys', () => {
    const dictionary = declare('core:inline-dictionary', { '@max_items': 5, '@values_extend': 'core:number' })
    expect(value({ a: '1', b: 2 }, dictionary)).toEqual({ a: 1, b: 2 })
    expect(code({ '@a': 1 }, dictionary)).toBe('not_allowed')
    expect(code({ '': 1 }, dictionary)).toBe('too_short')
    expect(code({ ['k'.repeat(129)]: 1 }, dictionary)).toBe('too_long')
    expect(code(JSON.parse('{"__proto__": 1}'), dictionary)).toBe('not_allowed')
  })

  it('a value is at most 4 levels deep', () => {
    const nested = list({ '@items_extend': 'core:primitive' })
    expect(value([[[[1]]]], nested)).toEqual([[[[1]]]])
    expect(code([[[[[1]]]]], nested)).toBe('too_deep')
  })

  it('DS-21.25: an item type missing from the copy is a missing definition', () => {
    expect(parse([], list({ '@items_extend': 'core:nothing-here' }))).toMatchObject({ ok: false, refusals: [{ code: 'missing_definition' }] })
  })

  it('DS-20.11: a member path list repeats no path', () => {
    expect(code(['a', 'b', 'a'], 'core:member-path-list')).toBe('not_valid')
    expect(value(['a', 'b'], 'core:member-path-list')).toEqual(['a', 'b'])
  })
})

describe('DS-21.5 core:primitive', () => {
  it('holds any JSON value but null, at most 100,000 bytes and 4 levels deep, with no key starting with @', () => {
    expect(value({ a: [1, 'x'] }, 'core:primitive')).toEqual({ a: [1, 'x'] })
    expect(code('x'.repeat(100_001), 'core:primitive')).toBe('too_long')
    expect(code({ a: { '@b': 1 } }, 'core:primitive')).toBe('not_allowed')
    expect(code(null, 'core:primitive')).toBe('required')
  })
})

describe('DS-20.9, DS-20.16, DS-22.18 ids, positions and events', () => {
  it('each id type takes its forms', () => {
    const core = 'core:string'
    const def = 'def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d07'
    const data = 'data:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d07'
    const table: [string, string[], string[]][] = [
      ['core:neuron-id', [core, def, data], ['person']],
      ['core:def-id', [core, def], [data]],
      ['core:def-key', [core], [def, data]],
      ['core:def-neuron-id', [def], [core, data]],
      ['core:data-neuron-id', [data], [core, def]],
    ]
    for (const [type, accepted, refusedIds] of table) {
      for (const id of accepted) expect(value(id, type), `${type} ${id}`).toBe(id)
      for (const id of refusedIds) expect(code(id, type), `${type} ${id}`).toBe('not_valid')
    }
  })

  it('a position is 1 to 256 of 0-9 and a-z, not ending in 0', () => {
    for (const input of ['i', 'i0000001', 'hzzzzzzz']) expect(value(input, 'core:position')).toBe(input)
    expect(code('i0', 'core:position')).toBe('not_valid')
    expect(code('I', 'core:position')).toBe('not_valid')
    expect(code('', 'core:position')).toBe('too_short')
    expect(code('a'.repeat(257), 'core:position')).toBe('too_long')
  })

  it('an event type is a name or a core name, and a definition name parses as DS-20.6 says', () => {
    expect(value('renamed', 'core:neuron-log-event')).toBe('renamed')
    expect(value('@set', 'core:neuron-log-event')).toBe('@set')
    expect(code('Renamed', 'core:neuron-log-event')).toBe('not_valid')
    expect(value('  Persona   física ', 'core:def-name')).toBe('Persona física')
    expect(code('!!!', 'core:def-name')).toBe('not_valid')
  })
})

describe('DS-21.28 location', () => {
  const at = { lat: -12.046374, lng: -77.042793 }
  const reason = (input: unknown): unknown => {
    const result = parse(input, 'core:location')
    return result.ok ? undefined : result.refusals[0]?.values?.['reason']
  }

  it('takes two numbers, degrees, minutes and seconds, or a Google Maps link, and stores { lat, lng }, 6 decimals', () => {
    for (const input of ['-12.046374, -77.042793', '-12.046374 -77.042793', ' -12.0463740 ; -77.0427931234 ']) expect(value(input, 'core:location'), input).toEqual(at)
    expect(value(`12°02'46.9"S 77°02'34.1"W`, 'core:location')).toEqual({ lat: -12.046361, lng: -77.042806 })
    // the map's centre; a place's own point before it; what the address asks for
    expect(value('https://www.google.com/maps/@-12.0463,-77.0427,17z', 'core:location')).toEqual({ lat: -12.0463, lng: -77.0427 })
    expect(value('https://www.google.com/maps/place/Plaza+Mayor/@-12.04,-77.03,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d-12.046374!4d-77.042793', 'core:location')).toEqual(at)
    expect(value('https://www.google.com/maps/search/?api=1&query=-12.04,-77.03', 'core:location')).toEqual({ lat: -12.04, lng: -77.03 })
    expect(value('https://maps.google.com/?q=-12.04,-77.03', 'core:location')).toEqual({ lat: -12.04, lng: -77.03 })
    expect(value('https://www.google.com.pe/maps/@-12.1,-77.2,15z', 'core:location')).toEqual({ lat: -12.1, lng: -77.2 })
    // stored as it is, checked: latitude first, nothing more
    expect(value({ lng: -77.0427931, lat: -12.0463741 }, 'core:location')).toEqual(at)
    expect(JSON.stringify(value({ lng: 1, lat: 2 }, 'core:location'))).toBe('{"lat":2,"lng":1}')
  })

  it('refuses a short link, a link with no coordinates, a point out of range, and anything else, saying why', () => {
    expect(reason('https://maps.app.goo.gl/abc123')).toBe('short_link')
    expect(reason('https://goo.gl/maps/xyz')).toBe('short_link')
    expect(reason('https://www.google.com/maps?q=Lima')).toBe('no_coordinates')
    expect(reason('95, 10')).toBe('out_of_range')
    expect(reason({ lat: 0, lng: 181 })).toBe('out_of_range')
    for (const input of ['https://example.com/@-12,-77', 'hello', '']) expect(reason(input), input).toBe('not_a_location')
    expect(code({ lat: 1, lng: 2, name: 'x' }, 'core:location')).toBe('not_valid')
    expect(code({ lat: '1', lng: 2 }, 'core:location')).toBe('not_valid')
  })
})
