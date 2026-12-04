import { describe, expect, it } from 'vitest'
import { library } from '../../src/library/Library.js'
import { POSITION, positionBetween } from '../../src/model/positions.js'

describe('DS-20.16 positions', () => {
  it('the §20 position table', () => {
    expect(positionBetween(null, null)).toBe('i')
    expect(positionBetween('i', null)).toBe('i0000001')
    expect(positionBetween('i0000001', null)).toBe('i0000002')
    expect(positionBetween(null, 'i')).toBe('hzzzzzzz')
    expect(positionBetween('a', 'c')).toBe('b')
    expect(positionBetween('a', 'b')).toBe('ai')
    expect(positionBetween('i', 'i0000001')).toBe('i0000000i')
  })

  it('at an end with no room of 8 characters, the middle one up to 1 or down to 0', () => {
    expect(positionBetween('zzzzzzzz', null)).toBe('zzzzzzzzi')
    expect(positionBetween(null, '00000001')).toBe('00000000i')
    // a long position at an end is cut back to 8 characters
    expect(positionBetween('i0000000i', null)).toBe('i0000001')
    expect(positionBetween(null, 'i0000000i')).toBe('i')
  })

  it('every position it gives is a core:position, and text order is number order', () => {
    const placed = ['i']
    for (let round = 0; round < 200; round += 1) {
      const index = round % placed.length
      const after = placed[index] ?? null
      const before = placed[index + 1] ?? null
      const position = positionBetween(after, before) as string
      expect(POSITION.test(position), position).toBe(true)
      if (after !== null) expect(position > after).toBe(true)
      if (before !== null) expect(position < before).toBe(true)
      placed.splice(index + 1, 0, position)
      expect(library.parse(position, 'core:position')).toEqual({ ok: true, value: position })
    }
  })

  it('a position that would be longer than 256 characters is not given', () => {
    const a = `${'0'.repeat(255)}1`
    const b = `${'0'.repeat(255)}2`
    expect(positionBetween(a, b)).toBeUndefined()
    expect(library.parse(`${'0'.repeat(256)}1`, 'core:position')).toMatchObject({ ok: false })
    expect(library.parse('i0', 'core:position')).toMatchObject({ ok: false })
  })
})
