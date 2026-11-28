/**
 * Exact arithmetic on decimals written as text (dataset.md DS-21.18, DS-25.17): a sum keeps every digit, and an
 * average keeps up to 20 decimals, rounded half to even.
 */

interface Scaled {
  readonly units: bigint
  readonly scale: number
}

const DECIMAL = /^(-?)(\d+)(?:\.(\d+))?$/

/** A decimal's digits as a whole number and how many of them are decimals; undefined for other text. */
export function parseDecimal(text: string): Scaled | undefined {
  const match = DECIMAL.exec(text)
  if (match === null) return undefined
  const decimals = match[3] ?? ''
  const units = BigInt(`${match[2] as string}${decimals}`)
  return { units: match[1] === '-' ? -units : units, scale: decimals.length }
}

function align(a: Scaled, scale: number): bigint {
  return a.units * 10n ** BigInt(scale - a.scale)
}

/** The decimal text of a scaled number, without trailing zeros after the point. */
export function formatDecimal(value: Scaled): string {
  const negative = value.units < 0n
  const digits = (negative ? -value.units : value.units).toString().padStart(value.scale + 1, '0')
  let whole = digits.slice(0, digits.length - value.scale)
  let fraction = value.scale > 0 ? digits.slice(digits.length - value.scale) : ''
  fraction = fraction.replace(/0+$/, '')
  if (whole === '') whole = '0'
  const text = fraction === '' ? whole : `${whole}.${fraction}`
  return negative && /[1-9]/.test(text) ? `-${text}` : text
}

/** The exact sum of decimals. */
export function sumDecimals(values: readonly Scaled[]): Scaled {
  const scale = Math.max(0, ...values.map((one) => one.scale))
  return { units: values.reduce((total, one) => total + align(one, scale), 0n), scale }
}

/** A sum divided by a count, with `decimals` decimals, rounded half to even. */
export function divideDecimal(sum: Scaled, count: number, decimals = 20): Scaled {
  // the quotient is sum.units / 10^scale / count; scaled by 10^decimals and rounded
  const numerator = sum.units * 10n ** BigInt(decimals)
  const divisor = 10n ** BigInt(sum.scale) * BigInt(count)
  let quotient = numerator / divisor
  const remainder = numerator % divisor
  const twice = 2n * (remainder < 0n ? -remainder : remainder)
  if (twice > divisor || (twice === divisor && quotient % 2n !== 0n)) quotient += numerator < 0n ? -1n : 1n
  return { units: quotient, scale: decimals }
}

/** A number as an exact decimal: its shortest text. */
export function decimalOf(value: number): Scaled | undefined {
  if (!Number.isFinite(value)) return undefined
  const text = String(value)
  if (/e/i.test(text)) return parseDecimal(value.toFixed(20).replace(/0+$/, '').replace(/\.$/, ''))
  return parseDecimal(text)
}
