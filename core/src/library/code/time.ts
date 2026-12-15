import type { PrimitiveCode } from '../../parsing/code.js'
import { compareCodePoints } from '../../util/unicode.js'
import { isString, parser } from './helpers.js'
import { checkBounds, rangeParsers } from './values.js'

/** Days since 1970-01-01 of a day of the proleptic Gregorian calendar (H. Hinnant's days_from_civil). */
function daysFromCivil(year: number, month: number, day: number): number {
  const y = month <= 2 ? year - 1 : year
  const era = Math.floor(y / 400)
  const yearOfEra = y - era * 400
  const dayOfYear = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1
  const dayOfEra = yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear
  return era * 146097 + dayOfEra - 719468
}

function civilFromDays(days: number): [number, number, number] {
  const z = days + 719468
  const era = Math.floor(z / 146097)
  const dayOfEra = z - era * 146097
  const yearOfEra = Math.floor((dayOfEra - Math.floor(dayOfEra / 1460) + Math.floor(dayOfEra / 36524) - Math.floor(dayOfEra / 146096)) / 365)
  const dayOfYear = dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100))
  const monthPart = Math.floor((5 * dayOfYear + 2) / 153)
  const day = dayOfYear - Math.floor((153 * monthPart + 2) / 5) + 1
  const month = monthPart + (monthPart < 10 ? 3 : -9)
  return [yearOfEra + era * 400 + (month <= 2 ? 1 : 0), month, day]
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28
  return [4, 6, 9, 11].includes(month) ? 30 : 31
}

const pad = (value: number, width = 2): string => String(value).padStart(width, '0')

function validDay(year: number, month: number, day: number): boolean {
  return year >= 1 && year <= 9999 && month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month)
}

const TIMESTAMP = /^([0-9]{4})-([0-9]{2})-([0-9]{2})[Tt ]([0-9]{2}):([0-9]{2})(?::([0-9]{2})(?:\.([0-9]+))?)?(?:([Zz])|([+-])([0-9]{2}):([0-9]{2}))$/

/**
 * A moment as `core:timestamp` stores it (DS-21.19): `YYYY-MM-DDTHH:MM:SS.mmmZ` in UTC, from the forms it
 * accepts. `out_of_range` when converting an offset leaves years 0001 to 9999; undefined when it is not one.
 */
export function normalizeTimestamp(text: string): string | 'out_of_range' | undefined {
  const match = TIMESTAMP.exec(text)
  if (match === null) return undefined
  const [, y = '', mo = '', d = '', h = '', mi = '', s = '00', fraction = '', , sign, offsetHours = '00', offsetMinutes = '00'] = match
  const year = Number(y)
  const month = Number(mo)
  const day = Number(d)
  const hour = Number(h)
  const minute = Number(mi)
  const second = Number(s)
  if (!validDay(year, month, day) || hour > 23 || minute > 59 || second > 59) return undefined
  if (Number(offsetHours) > 23 || Number(offsetMinutes) > 59) return undefined
  const milliseconds = fraction.slice(0, 3).padEnd(3, '0')
  let minutes = daysFromCivil(year, month, day) * 1440 + hour * 60 + minute
  if (sign !== undefined) minutes -= (sign === '-' ? -1 : 1) * (Number(offsetHours) * 60 + Number(offsetMinutes))
  const days = Math.floor(minutes / 1440)
  const inDay = minutes - days * 1440
  const [utcYear, utcMonth, utcDay] = civilFromDays(days)
  if (utcYear < 1 || utcYear > 9999) return 'out_of_range'
  return `${pad(utcYear, 4)}-${pad(utcMonth)}-${pad(utcDay)}T${pad(Math.floor(inDay / 60))}:${pad(inDay % 60)}:${pad(second)}.${milliseconds}Z`
}

const DATE = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/

export function isDate(text: string): boolean {
  const match = DATE.exec(text)
  return match !== null && validDay(Number(match[1]), Number(match[2]), Number(match[3]))
}

const YEAR_DATE = /^([0-9]{2})-([0-9]{2})$/

/** DS-21.29: `MM-DD`, a day that some year has, February 29 too. */
export function isYearDate(text: string): boolean {
  const match = YEAR_DATE.exec(text)
  return match !== null && validDay(2000, Number(match[1]), Number(match[2]))
}

const compareText = (a: unknown, b: unknown): number => compareCodePoints(a as string, b as string)

const timestampCode: PrimitiveCode = {
  form: isString,
  parsers: [
    parser('@timestamp', [], 'DS-21.19', ({ input, next, reject }) => {
      const moment = normalizeTimestamp(input as string)
      if (moment === undefined) reject('not_valid', { type: 'core:timestamp' })
      else if (moment === 'out_of_range') reject('out_of_range', { min: '0001-01-01T00:00:00.000Z', max: '9999-12-31T23:59:59.999Z' })
      else next(moment)
    }),
    ...rangeParsers('DS-21.21', compareText),
  ],
  checkArgs: checkBounds('DS-21.3', compareText),
}

const dateCode: PrimitiveCode = {
  form: isString,
  parsers: [
    parser('@date', [], 'DS-21.20', ({ input, next, reject }) => (isDate(input as string) ? next() : reject('not_valid', { type: 'core:date' }))),
    ...rangeParsers('DS-21.21', compareText),
  ],
  checkArgs: checkBounds('DS-21.3', compareText),
}

const yearDateCode: PrimitiveCode = {
  form: isString,
  parsers: [
    parser('@year_date', [], 'DS-21.29', ({ input, next, reject }) => (isYearDate(input as string) ? next() : reject('not_valid', { type: 'core:year-date' }))),
    ...rangeParsers('DS-21.21', compareText),
  ],
  checkArgs: checkBounds('DS-21.3', compareText),
}

export const timeCode: ReadonlyMap<string, PrimitiveCode> = new Map([
  ['core:timestamp', timestampCode],
  ['core:date', dateCode],
  ['core:year-date', yearDateCode],
])
