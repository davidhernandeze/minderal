import type { Json } from '../../neurons/format.js'
import { idForm } from '../../neurons/ids.js'
import { isCoreName, isMemberName } from '../../neurons/names.js'
import { isTypeExpression } from '../../neurons/types.js'
import { refusal, type Refusal } from '../../neurons/refusals.js'
import type { PrimitiveCode } from '../../parsing/code.js'
import { isPlainObject, parser } from './helpers.js'

/**
 * The types of the keys that hold declarations (DS-20.10): `@fields`, `@to`, `@from` and `@functions`.
 * Their size is limited by DS-21.4 instead of DS-21.24, and their keys are names, ids or `@self`. What a
 * declaration means is judged with its definition's chain (§9); these check its form only.
 */

const isDefinitionId = (value: string): boolean => idForm(value) === 'core' || idForm(value) === 'def'
/** A type as a field declaration writes it: an id, `T[]` or `V<K>` (DS-14.8). */
const isType = (value: string): boolean => isTypeExpression(value)

function keysFollow(rule: string, accepts: (key: string) => boolean, what: string) {
  return (value: Json): Refusal | undefined => {
    const key = Object.keys(value as object).find((name) => !accepts(name))
    return key === undefined ? undefined : refusal('not_valid', rule, [key], { key, expected: what })
  }
}

const dictionary = (rule: string, accepts: (key: string) => boolean, what: string): PrimitiveCode => ({
  form: isPlainObject,
  bound: keysFollow(rule, accepts, what),
})

/**
 * A field declaration (DS-14.8): a type's id, or an object of `@` keys. One without `@extends` is an override,
 * or, under a key that is an id, the declaration of that type; the definition that holds it tells which (DS-14.13).
 */
function checkFieldDeclaration(value: Json): Refusal | undefined {
  if (typeof value === 'string') return isType(value) ? undefined : refusal('not_valid', 'DS-14.8', [], { type: 'core:field-declaration' })
  if (!isPlainObject(value)) return refusal('wrong_form', 'DS-14.8', [], { type: 'core:field-declaration' })
  for (const key of Object.keys(value)) {
    if (!isCoreName(key)) return refusal('unknown_key', 'DS-14.9', [key], { key })
  }
  const type = value['@extends']
  if (type === undefined) return undefined
  return typeof type === 'string' && isType(type) ? undefined : refusal('not_valid', 'DS-14.8', ['@extends'], { type: 'core:def-id' })
}

const declarationCode = (check: (value: Json) => Refusal | undefined, form: (value: Json) => boolean, name: string, rule: string): PrimitiveCode => ({
  form,
  parsers: [
    parser(name, [], rule, ({ input, next, reject }) => {
      const broken = check(input)
      if (broken === undefined) next()
      else reject(broken.code, { ...broken.values, at: broken.at })
    }),
  ],
  // a declaration nests as deep as it needs; DS-21.4 bounds how many there are, DS-5.6 the neuron
  bound: () => undefined,
})

const objectOrString = (value: Json): boolean => typeof value === 'string' || isPlainObject(value)
const anyDeclaration = (value: Json): boolean => typeof value === 'string' || Array.isArray(value) || isPlainObject(value)

export const declarationTypeCode: ReadonlyMap<string, PrimitiveCode> = new Map([
  // a field is keyed by a name, or by the id of its type (DS-12.5, DS-14.8)
  ['core:field-dictionary', dictionary('DS-20.10', (key) => isMemberName(key) || isCoreName(key) || isType(key), 'a field name or a type')],
  ['core:representation-dictionary', dictionary('DS-16.2', isDefinitionId, 'a core: or def: id')],
  ['core:from-dictionary', dictionary('DS-17.6', (key) => key === '@self' || isDefinitionId(key), '@self, or a core: or def: id')],
  ['core:function-dictionary', dictionary('DS-24.5', (key) => isMemberName(key) || isCoreName(key), 'a function name')],
  ['core:field-declaration', declarationCode(checkFieldDeclaration, objectOrString, '@field_declaration', 'DS-14.8')],
  ['core:representation-declaration', declarationCode(() => undefined, objectOrString, '@representation_declaration', 'DS-16.2')],
  ['core:from-declaration', declarationCode(() => undefined, anyDeclaration, '@from_declaration', 'DS-17.6')],
  ['core:function-declaration', declarationCode(() => undefined, anyDeclaration, '@function_declaration', 'DS-24.5')],
])
