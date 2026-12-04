import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'

/** RFC 4648 base32, lowercase, without padding. */
const BASE32 = 'abcdefghijklmnopqrstuvwxyz234567'

function base32(bytes: Uint8Array): string {
  let bits = 0
  let value = 0
  let out = ''
  for (const byte of bytes) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31]
  return out
}

/** CLI-2.1: 128 random bits, as 26 lowercase base32 characters. */
export function orchestratorId(): string {
  return base32(new Uint8Array(randomBytes(16)))
}

export const ORCHESTRATOR_ID = /^[a-z2-7]{26}$/

/** CLI-4.1: 32 random bytes, in base64url. */
export function newToken(): string {
  return randomBytes(32).toString('base64url')
}

/** CLI-4.1: a token is kept only as its SHA-256. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

/** Whether a token is the one a hash was made from, in constant time. */
export function matches(token: string, hash: string): boolean {
  const given = new Uint8Array(Buffer.from(hashToken(token), 'hex'))
  const kept = new Uint8Array(Buffer.from(hash, 'hex'))
  return given.length === kept.length && timingSafeEqual(given, kept)
}

/** The token a request carries in `Authorization: Bearer <token>`, if any. */
export function bearer(header: string | undefined): string | undefined {
  const match = /^Bearer ([A-Za-z0-9_-]{16,})$/.exec(header ?? '')
  return match?.[1]
}
