import { refusal, type Refusal } from './refusals.js'

/** A member name that authors declare (DS-12.1): lowercase ASCII snake_case. */
export const MEMBER_NAME = /^[a-z][a-z0-9]*(_[a-z0-9]+)*$/

const RESERVED_NAMES = new Set(['constructor', 'prototype'])

/** A member name that authors declare (DS-12.1): snake_case, at most 64 characters, not `constructor` or `prototype`. */
export function isMemberName(name: string): boolean {
  return name.length <= 64 && MEMBER_NAME.test(name) && !RESERVED_NAMES.has(name)
}

/** A core-reserved key: `@` followed by a member name (DS-12.2). */
export function isCoreName(name: string): boolean {
  return name.startsWith('@') && isMemberName(name.slice(1))
}

export type Parsed<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly refusals: readonly Refusal[] }

const WHITE_SPACE = /\p{White_Space}+/gu
const NOT_ALLOWED = /[^\p{L}\p{M}\p{Nd} \-_.,'&()/+]/gu
const LETTER_OR_DIGIT = /[\p{L}\p{Nd}]/u

/** The most characters a definition's `@name` has (DS-20.6). */
export const DEF_NAME_MAX = 100

/**
 * Parses a string into `core:def-name` (DS-20.6): one line of letters, marks, digits, spaces and a few
 * signs, normalized to NFC, at most 100 characters, with at least one letter or digit.
 */
export function parseDefName(input: unknown): Parsed<string> {
  if (typeof input !== 'string') return refused(refusal('wrong_form', 'DS-20.6', [], { type: 'core:def-name' }))
  const name = input
    .replace(WHITE_SPACE, ' ')
    .replace(NOT_ALLOWED, '')
    .replace(/ +/g, ' ')
    .replace(/^ | $/g, '')
    .normalize('NFC')
  if ([...name].length > DEF_NAME_MAX) return refused(refusal('too_long', 'DS-20.6', [], { limit: DEF_NAME_MAX }))
  if (!LETTER_OR_DIGIT.test(name)) return refused(refusal('not_valid', 'DS-20.6', [], { type: 'core:def-name' }))
  return { ok: true, value: name }
}

function refused(one: Refusal): Parsed<never> {
  return { ok: false, refusals: [one] }
}
