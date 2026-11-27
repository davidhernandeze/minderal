import { describe, expect, it } from 'vitest'
import { sha1 } from '../../src/util/sha1.js'

const hex = (bytes: Uint8Array): string => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text)

describe('sha1', () => {
  it('gives the FIPS 180 test vectors', () => {
    expect(hex(sha1(utf8('')))).toBe('da39a3ee5e6b4b0d3255bfef95601890afd80709')
    expect(hex(sha1(utf8('abc')))).toBe('a9993e364706816aba3e25717850c26c9cd0d89d')
    expect(hex(sha1(utf8('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')))).toBe('84983e441c3bd26ebaae4aa1f95129e5e54670f1')
    expect(hex(sha1(utf8('The quick brown fox jumps over the lazy dog')))).toBe('2fd4e1c67a2d28fced849ee1bb76e7391b93eb12')
    expect(hex(sha1(utf8('a'.repeat(1_000_000))))).toBe('34aa973cd4c4daa4f61eeb2bdbad27316534016f')
  })

  it('handles every length around a block boundary', () => {
    // 55, 56 and 64 bytes are where the length field moves to another block
    expect(hex(sha1(utf8('a'.repeat(55))))).toBe('c1c8bbdc22796e28c0e15163d20899b65621d65a')
    expect(hex(sha1(utf8('a'.repeat(56))))).toBe('c2db330f6083854c99d4b5bfb6e8f29f201be699')
    expect(hex(sha1(utf8('a'.repeat(64))))).toBe('0098ba824b5c16427bd7a1122a5a442a25ec644d')
  })
})
