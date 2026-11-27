import { sha1 } from '../util/sha1.js'

/** RFC 9562 UUIDs in the lowercase 8-4-4-4-12 layout that DS-11.1 requires. */

const encoder = new TextEncoder()

/** UUIDv7 (RFC 9562 §5.7): 48 bits of Unix time in milliseconds, then 74 random bits. */
export function uuidV7(milliseconds: number, random: (bytes: Uint8Array<ArrayBuffer>) => void = fillRandom): string {
  if (!Number.isSafeInteger(milliseconds) || milliseconds < 0 || milliseconds >= 2 ** 48) {
    throw new RangeError(`A UUIDv7 needs a time from 0 to 2^48 − 1 milliseconds, not ${milliseconds}`)
  }
  const bytes = new Uint8Array(16)
  random(bytes)
  let time = milliseconds
  for (let index = 5; index >= 0; index -= 1) {
    bytes[index] = time % 256
    time = Math.floor(time / 256)
  }
  bytes[6] = 0x70 | ((bytes[6] ?? 0) & 0x0f)
  bytes[8] = 0x80 | ((bytes[8] ?? 0) & 0x3f)
  return format(bytes)
}

/** UUIDv5 (RFC 9562 §5.5): SHA-1 of the namespace's 16 bytes followed by the name in UTF-8. */
export function uuidV5(namespace: string, name: string): string {
  const space = parse(namespace)
  const encoded = encoder.encode(name)
  const input = new Uint8Array(16 + encoded.length)
  input.set(space)
  input.set(encoded, 16)
  const bytes = sha1(input).slice(0, 16)
  bytes[6] = 0x50 | ((bytes[6] ?? 0) & 0x0f)
  bytes[8] = 0x80 | ((bytes[8] ?? 0) & 0x3f)
  return format(bytes)
}

/** The time a UUIDv7 carries, in milliseconds. */
export function uuidV7Time(uuid: string): number {
  return Number.parseInt(uuid.slice(0, 8) + uuid.slice(9, 13), 16)
}

function fillRandom(bytes: Uint8Array<ArrayBuffer>): void {
  globalThis.crypto.getRandomValues(bytes)
}

function parse(uuid: string): Uint8Array {
  const hex = uuid.replaceAll('-', '')
  if (!/^[0-9a-f]{32}$/.test(hex)) throw new TypeError(`Not a UUID: ${uuid}`)
  const bytes = new Uint8Array(16)
  for (let index = 0; index < 16; index += 1) bytes[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16)
  return bytes
}

function format(bytes: Uint8Array): string {
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}
