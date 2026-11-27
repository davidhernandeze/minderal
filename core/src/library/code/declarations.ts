import type { Json } from '../../neurons/format.js'
import { idForm } from '../../neurons/ids.js'
import { isCoreName, isMemberName } from '../../neurons/names.js'
import { refusal, type Refusal } from '../../neurons/refusals.js'
import type { PrimitiveCode } from '../../parsing/code.js'
import { isPlainObject, parser } from './helpers.js'

/**
 * The types of the keys that hold declarations (DS-20.10): `@fields`, `@to`, `@from` and `@functions`.
 * Their size is limited by DS-21.4 instead of DS-21.24, and their keys are names, ids or `@self`. What a
 * declaration means is judged with its definition's chain (§9); these check its form only.
 */

const isDefinitionId = (value: string): boolean => idForm(value) === 'core' || idForm(value) === 'def'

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

/** A field declaration (DS-14.8): a type's id, or an object of `@` keys; one without `@extends` is an override. */
function checkFieldDeclaration(value: Json): Refusal | undefined {
  if (typeof value === 'string') return isDefinitionId(value) ? undefined : refusal('not_valid', 'DS-14.8', [], { type: 'core:field-declaration' })
  if (!isPlainObject(value)) return refusal('wrong_form', 'DS-14.8', [], { type: 'core:field-declaration' })
  for (const key of Object.keys(value)) {
    if (!isCoreName(key)) return refusal('unknown_key', 'DS-14.9', [key], { key })
  }
  const type = value['@extends']
  if (type === undefined) {
    // an object without @extends is always an override, and holds @default alone (DS-14.13)
    const extra = Object.keys(value).find((key) => key !== '@default')
    if (extra !== undefined || !Object.hasOwn(value, '@default')) return refusal('not_valid', 'DS-14.13', extra === undefined ? [] : [extra], { reason: 'override' })
    return undefined
  }
  return typeof type === 'string' && isDefinitionId(type) ? undefined : refusal('not_valid', 'DS-14.8', ['@extends'], { type: 'core:def-id' })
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
  ['core:field-dictionary', dictionary('DS-20.10', (key) => isMemberName(key) || isCoreName(key), 'a field name')],
  ['core:representation-dictionary', dictionary('DS-16.2', isDefinitionId, 'a core: or def: id')],
  ['core:from-dictionary', dictionary('DS-17.6', (key) => key === '@self' || isDefinitionId(key), '@self, or a core: or def: id')],
  ['core:function-dictionary', dictionary('DS-24.5', (key) => isMemberName(key) || isCoreName(key), 'a function name')],
  ['core:field-declaration', declarationCode(checkFieldDeclaration, objectOrString, '@field_declaration', 'DS-14.8')],
  ['core:representation-declaration', declarationCode(() => undefined, objectOrString, '@representation_declaration', 'DS-16.2')],
  ['core:from-declaration', declarationCode(() => undefined, anyDeclaration, '@from_declaration', 'DS-17.6')],
  ['core:function-declaration', declarationCode(() => undefined, anyDeclaration, '@function_declaration', 'DS-24.5')],
])
