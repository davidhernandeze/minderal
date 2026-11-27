import { describe, expect, it } from 'vitest'
import { isCoreName, isMemberName, parseDefName } from '../../src/neurons/names.js'

const parsed = (input: unknown): string | undefined => {
  const result = parseDefName(input)
  return result.ok ? result.value : undefined
}
const refusedWith = (input: unknown): string | undefined => {
  const result = parseDefName(input)
  return result.ok ? undefined : result.refusals[0]?.code
}

describe('DS-12.1 member names', () => {
  it('the §12 table', () => {
    for (const name of ['first_name', 'last_connection', 'a2b', 'ok']) expect(isMemberName(name), name).toBe(true)
    for (const name of ['First_Name', 'last-connection', '2fa', '_x', 'last__connection']) expect(isMemberName(name), name).toBe(false)
  })

  it('at most 64 characters, and neither constructor nor prototype (DS-5.5)', () => {
    expect(isMemberName('a'.repeat(64))).toBe(true)
    expect(isMemberName('a'.repeat(65))).toBe(false)
    expect(isMemberName('constructor')).toBe(false)
    expect(isMemberName('prototype')).toBe(false)
    for (const name of ['', 'a_', 'ñandu', 'a b', 'to_string']) expect(isMemberName(name), name).toBe(name === 'to_string')
  })

  it('DS-12.3: kebab-case belongs to core definition ids, never to names', () => {
    expect(isMemberName('ui-grid')).toBe(false)
  })
})

describe('DS-12.2 core names', () => {
  it('are `@` and a member name', () => {
    for (const name of ['@max', '@items_extend', '@remove_any_other_special_characters']) expect(isCoreName(name), name).toBe(true)
    for (const name of ['@', 'max', '@Max', '@_x', '@ui-grid', '@@max', '@constructor']) expect(isCoreName(name), name).toBe(false)
  })

  it('DS-5.8: an author name never starts with `@`, which marks what the core defines', () => {
    expect(isMemberName('@max')).toBe(false)
  })
})

describe('DS-20.6 definition names', () => {
  it('the §20 table', () => {
    expect(parsed('Mexican person')).toBe('Mexican person')
    expect(parsed('  Persona   física ')).toBe('Persona física')
    expect(parsed('Invoice <2026>: final')).toBe('Invoice 2026 final')
    expect(parsed('R&D (north) +1')).toBe('R&D (north) +1')
    expect(refusedWith('!!!')).toBe('not_valid')
  })

  it('is one line: every run of white space, line breaks included, is one space', () => {
    expect(parsed('first\r\nsecond\u2028third\tfourth fifth')).toBe('first second third fourth fifth')
  })

  it('keeps letters, marks and digits of any script, and removes what could read as an id, a template, a core key or markup', () => {
    expect(parsed('日本語の名前 ٣')).toBe('日本語の名前 ٣')
    expect(parsed('core:def ${x} @name <b> 🐈')).toBe('coredef x name b')
    expect(parsed('2026')).toBe('2026')
  })

  it('is normalized to NFC, and counts code points', () => {
    expect(parsed('Café')).toBe('Café')
    expect(parsed('é'.repeat(100))).toBe('é'.repeat(100))
    expect(parsed('\u{1F600}a'.repeat(100))).toBe('a'.repeat(100))
  })

  it('at most 100 characters', () => {
    expect(parsed('a'.repeat(100))).toBe('a'.repeat(100))
    expect(refusedWith('a'.repeat(101))).toBe('too_long')
    expect(parseDefName('a'.repeat(101))).toMatchObject({ ok: false, refusals: [{ code: 'too_long', rule: 'DS-20.6', values: { limit: 100 } }] })
  })

  it('needs a letter or a digit, and a string', () => {
    expect(refusedWith('- _ .')).toBe('not_valid')
    expect(refusedWith('')).toBe('not_valid')
    expect(refusedWith(42)).toBe('wrong_form')
  })

  it('gives itself when parsed again', () => {
    for (const input of ['  Persona   física ', 'Invoice <2026>: final', 'Café', 'R&D (north) +1']) {
      const once = parsed(input)
      expect(parsed(once), input).toBe(once)
    }
  })
})

describe('DS-21.2 Unicode 16.0', () => {
  it('this runtime knows the letters added in Unicode 16.0', () => {
    // U+1C89 CYRILLIC CAPITAL LETTER TJE and U+A7CB LATIN CAPITAL LETTER RAMS HORN are new in 16.0
    expect(/^\p{L}$/u.test('\u{1C89}')).toBe(true)
    expect(/^\p{L}$/u.test('\u{A7CB}')).toBe(true)
  })
})
