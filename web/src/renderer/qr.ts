/**
 * A QR code of a text (ISO/IEC 18004), for a join link to show and scan (core-ui.md UI-7.3): its bytes in UTF-8, byte
 * mode, error correction level M, the smallest version it fits in, and the mask of least penalty. `modules[y][x]` is
 * true where a module is dark.
 */

/** Error correction codewords per block and the number of blocks, of level M, by version (index 0 unused). */
const ECC_PER_BLOCK = [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28]
const BLOCKS = [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49]
/** Level M in the format bits. */
const LEVEL_M = 0

export interface QrCode {
  readonly size: number
  readonly modules: readonly (readonly boolean[])[]
}

export function qrCode(text: string): QrCode {
  const bytes = [...new TextEncoder().encode(text)]
  let version = 1
  for (; version <= 40; version += 1) if (4 + countBits(version) + 8 * bytes.length <= dataCodewords(version) * 8) break
  if (version > 40) throw new RangeError('Too long for a QR code')
  // the data: byte mode, its length, its bytes, a terminator, and padding to the capacity
  const bits: number[] = []
  const push = (value: number, length: number): void => {
    for (let i = length - 1; i >= 0; i -= 1) bits.push((value >>> i) & 1)
  }
  push(0b0100, 4)
  push(bytes.length, countBits(version))
  for (const byte of bytes) push(byte, 8)
  const capacity = dataCodewords(version) * 8
  push(0, Math.min(4, capacity - bits.length))
  push(0, (8 - (bits.length % 8)) % 8)
  for (let pad = 0xec; bits.length < capacity; pad ^= 0xec ^ 0x11) push(pad, 8)
  const data: number[] = []
  for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((byte, bit) => (byte << 1) | bit, 0))
  const codewords = withErrorCorrection(version, data)

  const size = version * 4 + 17
  const modules = Array.from({ length: size }, () => Array<boolean>(size).fill(false))
  const fixed = Array.from({ length: size }, () => Array<boolean>(size).fill(false))
  const set = (x: number, y: number, dark: boolean): void => {
    modules[y]![x] = dark
    fixed[y]![x] = true
  }
  drawPatterns(version, size, set)
  drawFormat(0, size, set)
  drawVersion(version, size, set)
  drawCodewords(codewords, size, modules, fixed)
  // the mask of least penalty
  let best = 0
  let least = Infinity
  for (let mask = 0; mask < 8; mask += 1) {
    applyMask(mask, size, modules, fixed)
    drawFormat(mask, size, set)
    const score = penalty(size, modules)
    if (score < least) {
      least = score
      best = mask
    }
    applyMask(mask, size, modules, fixed)
  }
  applyMask(best, size, modules, fixed)
  drawFormat(best, size, set)
  return { size, modules }
}

/** Bits of the character count in byte mode. */
const countBits = (version: number): number => (version <= 9 ? 8 : 16)

function rawModules(version: number): number {
  let result = (16 * version + 128) * version + 64
  if (version >= 2) {
    const align = Math.floor(version / 7) + 2
    result -= (25 * align - 10) * align - 55
    if (version >= 7) result -= 36
  }
  return result
}

const dataCodewords = (version: number): number => Math.floor(rawModules(version) / 8) - ECC_PER_BLOCK[version]! * BLOCKS[version]!

/** The data split in blocks, each with its Reed-Solomon codewords, interleaved. */
function withErrorCorrection(version: number, data: readonly number[]): number[] {
  const blocks = BLOCKS[version]!
  const eccLength = ECC_PER_BLOCK[version]!
  const raw = Math.floor(rawModules(version) / 8)
  const short = blocks - (raw % blocks)
  const shortLength = Math.floor(raw / blocks)
  const divisor = rsDivisor(eccLength)
  const all: number[][] = []
  for (let i = 0, k = 0; i < blocks; i += 1) {
    const block = data.slice(k, k + shortLength - eccLength + (i < short ? 0 : 1))
    k += block.length
    const ecc = rsRemainder(block, divisor)
    if (i < short) block.push(0)
    all.push([...block, ...ecc])
  }
  const result: number[] = []
  for (let i = 0; i < all[0]!.length; i += 1) {
    all.forEach((block, j) => {
      if (i !== shortLength - eccLength || j >= short) result.push(block[i]!)
    })
  }
  return result
}

function multiply(x: number, y: number): number {
  let z = 0
  for (let i = 7; i >= 0; i -= 1) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d)
    z ^= ((y >>> i) & 1) * x
  }
  return z
}

function rsDivisor(degree: number): number[] {
  const result = Array<number>(degree).fill(0)
  result[degree - 1] = 1
  let root = 1
  for (let i = 0; i < degree; i += 1) {
    for (let j = 0; j < degree; j += 1) {
      result[j] = multiply(result[j]!, root)
      if (j + 1 < degree) result[j]! ^= result[j + 1]!
    }
    root = multiply(root, 0x02)
  }
  return result
}

function rsRemainder(data: readonly number[], divisor: readonly number[]): number[] {
  const result = Array<number>(divisor.length).fill(0)
  for (const byte of data) {
    const factor = byte ^ result.shift()!
    result.push(0)
    divisor.forEach((coefficient, i) => {
      result[i]! ^= multiply(coefficient, factor)
    })
  }
  return result
}

function alignmentPositions(version: number, size: number): number[] {
  if (version === 1) return []
  const count = Math.floor(version / 7) + 2
  const step = version === 32 ? 26 : Math.ceil((version * 4 + 4) / (count * 2 - 2)) * 2
  const result = [6]
  for (let position = size - 7; result.length < count; position -= step) result.splice(1, 0, position)
  return result
}

type Set = (x: number, y: number, dark: boolean) => void

/** The timing lines, the three finders and their separators, and the alignment patterns. */
function drawPatterns(version: number, size: number, set: Set): void {
  for (let i = 0; i < size; i += 1) {
    set(6, i, i % 2 === 0)
    set(i, 6, i % 2 === 0)
  }
  for (const [cx, cy] of [
    [3, 3],
    [size - 4, 3],
    [3, size - 4],
  ] as const) {
    for (let dy = -4; dy <= 4; dy += 1) {
      for (let dx = -4; dx <= 4; dx += 1) {
        const x = cx + dx
        const y = cy + dy
        const distance = Math.max(Math.abs(dx), Math.abs(dy))
        if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, distance !== 2 && distance !== 4)
      }
    }
  }
  const positions = alignmentPositions(version, size)
  const last = positions.length - 1
  positions.forEach((y, i) => {
    positions.forEach((x, j) => {
      if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return
      for (let dy = -2; dy <= 2; dy += 1) for (let dx = -2; dx <= 2; dx += 1) set(x + dx, y + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1)
    })
  })
}

const bit = (value: number, i: number): boolean => ((value >>> i) & 1) !== 0

/** The level and the mask, twice, and the dark module. */
function drawFormat(mask: number, size: number, set: Set): void {
  const data = (LEVEL_M << 3) | mask
  let remainder = data
  for (let i = 0; i < 10; i += 1) remainder = (remainder << 1) ^ ((remainder >>> 9) * 0x537)
  const bits = ((data << 10) | remainder) ^ 0x5412
  for (let i = 0; i <= 5; i += 1) set(8, i, bit(bits, i))
  set(8, 7, bit(bits, 6))
  set(8, 8, bit(bits, 7))
  set(7, 8, bit(bits, 8))
  for (let i = 9; i < 15; i += 1) set(14 - i, 8, bit(bits, i))
  for (let i = 0; i < 8; i += 1) set(size - 1 - i, 8, bit(bits, i))
  for (let i = 8; i < 15; i += 1) set(8, size - 15 + i, bit(bits, i))
  set(8, size - 8, true)
}

/** From version 7, the version, twice. */
function drawVersion(version: number, size: number, set: Set): void {
  if (version < 7) return
  let remainder = version
  for (let i = 0; i < 12; i += 1) remainder = (remainder << 1) ^ ((remainder >>> 11) * 0x1f25)
  const bits = (version << 12) | remainder
  for (let i = 0; i < 18; i += 1) {
    const a = size - 11 + (i % 3)
    const b = Math.floor(i / 3)
    set(a, b, bit(bits, i))
    set(b, a, bit(bits, i))
  }
}

/** The codewords in the zigzag of two columns, up and down, from the bottom right, around what is fixed. */
function drawCodewords(codewords: readonly number[], size: number, modules: boolean[][], fixed: readonly (readonly boolean[])[]): void {
  let i = 0
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5
    for (let vertical = 0; vertical < size; vertical += 1) {
      for (let j = 0; j < 2; j += 1) {
        const x = right - j
        const upward = ((right + 1) & 2) === 0
        const y = upward ? size - 1 - vertical : vertical
        if (!fixed[y]![x] && i < codewords.length * 8) {
          modules[y]![x] = bit(codewords[i >>> 3]!, 7 - (i & 7))
          i += 1
        }
      }
    }
  }
}

function applyMask(mask: number, size: number, modules: boolean[][], fixed: readonly (readonly boolean[])[]): void {
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (fixed[y]![x]) continue
      const invert = [
        (x + y) % 2 === 0,
        y % 2 === 0,
        x % 3 === 0,
        (x + y) % 3 === 0,
        (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
        ((x * y) % 2) + ((x * y) % 3) === 0,
        (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
        (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
      ][mask]!
      if (invert) modules[y]![x] = !modules[y]![x]
    }
  }
}

/** How hard a code is to scan: runs of five or more alike, blocks of two by two alike, and how far from half dark. */
function penalty(size: number, modules: readonly (readonly boolean[])[]): number {
  let result = 0
  const at = (x: number, y: number, rows: boolean): boolean => (rows ? modules[y]![x]! : modules[x]![y]!)
  for (const rows of [true, false]) {
    for (let y = 0; y < size; y += 1) {
      let run = 1
      for (let x = 1; x <= size; x += 1) {
        if (x < size && at(x, y, rows) === at(x - 1, y, rows)) run += 1
        else {
          if (run >= 5) result += run - 2
          run = 1
        }
      }
    }
  }
  let dark = 0
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (modules[y]![x]) dark += 1
      if (x + 1 < size && y + 1 < size) {
        const color = modules[y]![x]
        if (modules[y]![x + 1] === color && modules[y + 1]![x] === color && modules[y + 1]![x + 1] === color) result += 3
      }
    }
  }
  result += Math.floor(Math.abs(dark * 20 - size * size * 10) / (size * size)) * 10
  return result
}
