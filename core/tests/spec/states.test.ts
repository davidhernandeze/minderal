import { describe, expect, it } from 'vitest'
import { Library, library } from '../../src/library/Library.js'
import { Judge, type Judgment } from '../../src/model/judge.js'
import { Snapshot } from '../../src/model/Snapshot.js'
import type { Json, JsonObject, StoredNeuron } from '../../src/neurons/format.js'

const CREATED = '2026-11-13T20:00:00.000Z'
const PERSON = 'def:9a1e0c44-2f7b-4d8e-b3a6-61c0e5d9f2b7'
const EMPLOYEE = 'def:c3d70b18-5a2e-4f1c-9d3b-2e6f8a1c4b90'
const MEXICAN = 'def:7c31aa02-1b3c-4d5e-8f60-718293a4b5c6'
const SHORT_TEXT = 'def:4d02bb13-2c4d-4e5f-9a71-8293a4b5c6d7'
const DAVID = 'data:3f6c2a9e-8b1d-4c57-9e0a-5d2b7f41c8a6'
const ANA = 'data:3c1d0e2f-4a5b-4c6d-8e7f-901a2b3c4d5e'
const FRIEND = 'data:5e7a1b2c-3d4e-4f5a-9b6c-7d8e9f0a1b2c'
const LIST = 'data:4c5d6e7f-8091-4a2b-8c3d-4e5f60718293'

const neuron = (fields: JsonObject): StoredNeuron => ({ '@created_at': CREATED, ...fields }) as unknown as StoredNeuron

const person = neuron({
  _id: PERSON,
  '@name': 'person',
  '@fields': { first_name: 'core:string', last_name: { '@extends': 'core:string', '@default': '' }, mother: { '@extends': PERSON, '@nullable': true } },
})
const david = neuron({ _id: DAVID, '@extends': PERSON, first_name: 'David' })

/** Judges one neuron against a copy made of the given neurons. */
async function judged(id: string, copy: StoredNeuron[]): Promise<Judgment> {
  const byId = new Map(copy.map((document) => [document._id, document]))
  const document = byId.get(id) as StoredNeuron
  const snapshot = await Snapshot.gather(async (wanted) => byId.get(wanted), [document])
  return new Judge(snapshot).judge(document)
}

const stateOf = async (id: string, copy: StoredNeuron[]): Promise<string> => (await judged(id, copy)).state
const rulesOf = async (id: string, copy: StoredNeuron[]): Promise<string[]> => (await judged(id, copy)).broken.map((one) => one.rule)

describe('§8 examples', () => {
  it('DS-8.22, DS-8.9: a self-evolved data neuron declares its own fields', async () => {
    const self = neuron({ _id: DAVID, '@extends': 'core:neuron', '@fields': { first_name: 'core:string' }, first_name: 'David' })
    expect(await stateOf(DAVID, [self])).toBe('valid')
    const { '@extends': _extends, ...withoutExtends } = self
    // a neuron that holds no @extends extends core:neuron (DS-10.8)
    expect(await stateOf(DAVID, [withoutExtends as StoredNeuron])).toBe('valid')
  })

  it('DS-8.9, DS-8.10, DS-8.16: a definition’s fields apply to its implementations, which read defaults they do not store', async () => {
    expect(await stateOf(PERSON, [person])).toBe('valid')
    const read = await judged(DAVID, [person, david])
    expect(read.state).toBe('valid')
    expect(read.values.get('last_name')).toEqual({ value: '', from: 'default' })
    expect(read.values.get('first_name')).toEqual({ value: 'David', from: 'stored' })
    expect(read.values.get('mother')).toEqual({ value: null, from: 'default' })
  })

  it('DS-8.5: no neuron extends a data neuron', async () => {
    const extending = neuron({ _id: 'data:7b2d0000-1111-4222-8333-444455556666', '@extends': DAVID })
    expect(await rulesOf(extending._id, [person, david, extending])).toContain('DS-8.5')
  })

  it('DS-8.12: a definition holds no author keys at its root, and a data neuron only fields of its shape', async () => {
    expect(await rulesOf(PERSON, [{ ...person, first_name: 'David' } as StoredNeuron])).toContain('DS-8.12')
    expect(await rulesOf(DAVID, [person, { ...david, best_friend: FRIEND } as StoredNeuron])).toContain('DS-8.12')
  })

  it('DS-8.11: no neuron declares a field its chain declares', async () => {
    const redeclared = { ...david, '@fields': { first_name: 'core:string' } } as StoredNeuron
    expect(await rulesOf(DAVID, [person, redeclared])).toContain('DS-8.11')
    const employee = neuron({ _id: EMPLOYEE, '@extends': PERSON, '@fields': { mother: PERSON } })
    expect(await rulesOf(EMPLOYEE, [person, employee])).toContain('DS-8.11')
  })

  it('DS-8.18: a stricter definition makes its implementations invalid, and a new field with a default keeps them valid', async () => {
    const stricter = { ...person, '@fields': { ...(person['@fields'] as JsonObject), first_name: { '@extends': 'core:string', '@max': 3 } } } as StoredNeuron
    expect(await stateOf(DAVID, [stricter, david])).toBe('invalid')
    const grown = { ...person, '@fields': { ...(person['@fields'] as JsonObject), nickname: { '@extends': 'core:string', '@default': 'Dave' } } } as StoredNeuron
    expect((await judged(DAVID, [grown, david])).values.get('nickname')).toEqual({ value: 'Dave', from: 'default' })
  })

  it('DS-8.4: a stored neuron whose id has a form this library does not define is unresolved', async () => {
    const foreign = neuron({ _id: 'ref:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d07' })
    expect(await judged(foreign._id, [foreign])).toMatchObject({ state: 'unresolved', missing: [{ id: foreign._id, reason: 'core' }] })
    const core = neuron({ _id: 'core:person' })
    expect(await rulesOf(core._id, [core])).toContain('DS-8.4')
  })

  it('DS-8.7: a key a neuron may not hold makes it invalid, such as @name on a data neuron', async () => {
    expect(await rulesOf(DAVID, [person, { ...david, '@name': 'David' } as StoredNeuron])).toContain('DS-8.7')
  })

  it('DS-8.13: no data neuron implements an inline definition', async () => {
    const text = neuron({ _id: DAVID, '@extends': 'core:string' })
    expect(await rulesOf(DAVID, [text])).toContain('DS-8.13')
  })

  it('DS-8.17, DS-14.15: @created_at is required, and so is a field with no default', async () => {
    const { '@created_at': _created, ...uncreated } = david
    expect(await rulesOf(DAVID, [person, uncreated as StoredNeuron])).toEqual(['DS-14.15'])
    const dated = { ...person, '@fields': { ...(person['@fields'] as JsonObject), born_at: 'core:timestamp' } } as StoredNeuron
    expect(await judged(DAVID, [dated, david])).toMatchObject({ state: 'invalid', broken: [{ code: 'required', at: ['born_at'] }] })
  })
})

describe('§9 resolved definitions', () => {
  const employeeWithText = neuron({
    _id: EMPLOYEE,
    '@extends': PERSON,
    '@name': 'employee',
    '@fields': { badge: 'core:string' },
    '@to': { 'core:string': { '@extends': 'core:to-string-template', '@expression': '${last_name}, ${first_name}' } },
  })

  it('DS-9.1, DS-9.6: a resolved definition holds the shape of its chain, and the nearest entry of @to wins', async () => {
    const withText = { ...person, '@to': { 'core:string': '${first_name}' } } as StoredNeuron
    const employee = employeeWithText
    const snapshot = await Snapshot.gather(async (id) => ({ [PERSON]: withText, [EMPLOYEE]: employee })[id], [employee])
    const resolved = new Judge(snapshot).resolve(EMPLOYEE)
    expect([...(resolved?.fields.keys() ?? [])].filter((name) => !name.startsWith('@'))).toEqual(['first_name', 'last_name', 'mother', 'badge'])
    expect(resolved?.chain).toEqual([EMPLOYEE, PERSON, 'core:neuron'])
    expect(resolved?.to.get('core:string')).toEqual(employee['@to'] && (employee['@to'] as JsonObject)['core:string'])
  })

  it('DS-9.8: a definition that breaks a rule is invalid, and so is every neuron whose chain holds it', async () => {
    const { '@to': _to, ...employee } = employeeWithText
    const broken = { ...person, '@fields': { ...(person['@fields'] as JsonObject), badge: 'core:string' } } as StoredNeuron
    expect(await rulesOf(EMPLOYEE, [broken, employee])).toContain('DS-8.11')
    const luis = neuron({ _id: DAVID, '@extends': EMPLOYEE, first_name: 'Luis', badge: 'L-042' })
    expect(await rulesOf(DAVID, [broken, employee, luis])).toEqual(['DS-9.8'])
  })

  it('DS-9.9: a chain with a missing definition and an invalid one is unresolved', async () => {
    const { '@to': _to, ...employee } = employeeWithText
    const orphan = { ...employee, '@extends': 'def:0a0a0a0a-0a0a-4a0a-8a0a-0a0a0a0a0a0a', first_name: 'x' } as StoredNeuron
    const luis = neuron({ _id: DAVID, '@extends': EMPLOYEE })
    expect(await judged(DAVID, [orphan, luis])).toMatchObject({ state: 'unresolved', missing: [{ id: 'def:0a0a0a0a-0a0a-4a0a-8a0a-0a0a0a0a0a0a', reason: 'absent' }] })
  })

  it('DS-9.3, DS-3.7: each reading reflects the definitions in the copy at that moment, and nothing else', async () => {
    const copy = new Map<string, StoredNeuron>([
      [PERSON, person],
      [DAVID, david],
    ])
    const read = async () => new Judge(await Snapshot.gather(async (id) => copy.get(id), [david])).judge(david).state
    expect(await read()).toBe('valid')
    copy.set(PERSON, { ...person, '@fields': { ...(person['@fields'] as JsonObject), first_name: { '@extends': 'core:string', '@max': 2 } } } as StoredNeuron)
    expect(await read()).toBe('invalid')
  })

  it('DS-9.5, DS-9.7: functions are never redeclared, and fields and functions share one namespace', async () => {
    const { '@to': _to, ...employee } = employeeWithText
    const withFunction = { ...person, '@functions': { orphan: { '@extends': '@set' } } } as StoredNeuron
    const redeclaring = { ...employee, '@functions': { orphan: { '@extends': '@set' } } } as StoredNeuron
    expect(await rulesOf(EMPLOYEE, [withFunction, redeclaring])).toContain('DS-9.5')
    const clash = { ...employee, '@functions': { first_name: { '@extends': '@set' } } } as StoredNeuron
    expect(await rulesOf(EMPLOYEE, [person, clash])).toContain('DS-9.7')
  })
})

describe('§10 core definitions', () => {
  it('DS-10.3: every core definition resolved from its stored form equals the one the library ships', async () => {
    const fromStoredForms = new Library(library.ids().map((id) => JSON.parse(JSON.stringify(library.storedForm(id))) as StoredNeuron))
    const shipped = new Judge(await Snapshot.gather(async () => undefined, []))
    const resolvedAgain = new Judge(await Snapshot.gather(async () => undefined, [], fromStoredForms))
    for (const id of library.ids()) {
      const a = shipped.resolve(id)
      const b = resolvedAgain.resolve(id)
      expect(b, id).toBeDefined()
      expect(JSON.stringify({ ...b, fields: [...(b?.fields ?? [])], to: [...(b?.to ?? [])] }), id).toBe(
        JSON.stringify({ ...a, fields: [...(a?.fields ?? [])], to: [...(a?.to ?? [])] }),
      )
    }
  })

  it('DS-10.3: core definitions follow DS-8.11, DS-9.5 and DS-9.7 like any custom one', async () => {
    const snapshot = await Snapshot.gather(async () => undefined, [])
    const judge = new Judge(snapshot)
    for (const id of library.ids()) expect(judge.resolve(id), id).toBeDefined()
  })

  it('DS-10.9: only core:neuron extends itself', async () => {
    const looping = neuron({ _id: PERSON, '@extends': PERSON })
    expect(await rulesOf(PERSON, [looping])).toContain('DS-8.20')
  })
})

describe('§12 names and relations', () => {
  it('DS-12.6, DS-12.7: a relation holds one data: id, declared like any field', async () => {
    const withFriend = { ...david, '@fields': { best_friend: 'core:neuron' }, mother: ANA, best_friend: FRIEND } as StoredNeuron
    expect(await stateOf(DAVID, [person, withFriend])).toBe('valid')
    expect(await rulesOf(DAVID, [person, { ...david, mother: PERSON } as StoredNeuron])).toContain('DS-12.7')
  })

  it('DS-12.1: a declared name is snake_case', async () => {
    const badNames = { ...person, '@fields': { 'First-Name': 'core:string' } } as StoredNeuron
    expect(await stateOf(PERSON, [badNames])).toBe('invalid')
  })

  it('DS-12.9: a relation to a neuron missing from the copy does not change the state of the neuron holding it', async () => {
    expect(await stateOf(DAVID, [person, { ...david, mother: ANA } as StoredNeuron])).toBe('valid')
  })
})

describe('§14 examples', () => {
  const declared = neuron({
    _id: PERSON,
    '@name': 'person',
    '@fields': {
      first_name: 'core:string',
      nickname: { '@extends': 'core:string', '@nullable': true, '@max': 40 },
      country: { '@extends': 'core:string', '@default': 'MX', '@max': 2 },
      tags: { '@extends': 'core:inline-list', '@items_extend': 'core:string', '@max_items': 10 },
    },
  })

  it('DS-14.8: shorthand and full declarations', async () => {
    expect(await stateOf(PERSON, [declared])).toBe('valid')
  })

  it('DS-14.6: a custom primitive only sets parameters and @default, and declares no fields', async () => {
    expect(await stateOf(SHORT_TEXT, [neuron({ _id: SHORT_TEXT, '@extends': 'core:string', '@name': 'short text', '@max': 254 })])).toBe('valid')
    expect(await stateOf(SHORT_TEXT, [neuron({ _id: SHORT_TEXT, '@extends': 'core:string', '@name': 'country', '@max': 2, '@default': 'MX' })])).toBe('valid')
    expect(await stateOf(SHORT_TEXT, [neuron({ _id: SHORT_TEXT, '@extends': 'core:string', '@fields': { '@max': { '@default': 2 } } })])).toBe('invalid')
    expect(await stateOf(SHORT_TEXT, [neuron({ _id: SHORT_TEXT, '@extends': 'core:string', '@fields': { domain: 'core:string' } })])).toBe('invalid')
    expect(await rulesOf(SHORT_TEXT, [neuron({ _id: SHORT_TEXT, '@extends': 'core:string', '@max': 'long' })])).toEqual(['DS-14.11'])
    expect(await stateOf(SHORT_TEXT, [neuron({ _id: SHORT_TEXT, '@extends': 'core:string', '@max': 2, '@default': 'USA' })])).toBe('invalid')
  })

  it('DS-14.6, DS-8.14, DS-9.4: a field typed by a custom primitive takes its settings, used as a core one is', async () => {
    const country = neuron({ _id: SHORT_TEXT, '@extends': 'core:string', '@max': 2, '@default': 'MX' })
    const withCountry = { ...person, '@fields': { ...(person['@fields'] as JsonObject), country: SHORT_TEXT } } as StoredNeuron
    expect((await judged(DAVID, [country, withCountry, david])).values.get('country')).toEqual({ value: 'MX', from: 'default' })
    expect(await stateOf(DAVID, [country, withCountry, { ...david, country: 'USA' } as StoredNeuron])).toBe('invalid')
  })

  it('DS-14.9: a declaration with a key that is not a declaration key or parameter is invalid', async () => {
    const bad = { ...person, '@fields': { first_name: { '@extends': 'core:string', '@maxx': 40 } } } as StoredNeuron
    // @maxx is no key this library defines: unresolved, since a newer library may (DS-3.9)
    expect(await stateOf(PERSON, [bad])).toBe('unresolved')
    const known = { ...person, '@fields': { first_name: { '@extends': 'core:string', '@decimals': 2 } } } as StoredNeuron
    expect(await stateOf(PERSON, [known])).toBe('invalid')
  })

  it('DS-14.13: an override gives an inherited field a new default, and nothing else', async () => {
    const mexican = neuron({ _id: MEXICAN, '@extends': PERSON, '@name': 'mexican_person', '@fields': { first_name: { '@default': 'Juan' } } })
    expect(await stateOf(MEXICAN, [person, mexican])).toBe('valid')
    const juan = neuron({ _id: DAVID, '@extends': MEXICAN })
    expect((await judged(DAVID, [person, mexican, juan])).values.get('first_name')).toEqual({ value: 'Juan', from: 'default' })
    expect(await rulesOf(MEXICAN, [person, { ...mexican, '@fields': { first_name: { '@default': 'Juan', '@max': 20 } } } as StoredNeuron])).toContain('DS-8.11')
    expect(await stateOf(MEXICAN, [person, { ...mexican, '@fields': { frist_name: { '@default': 'Juan' } } } as StoredNeuron])).toBe('invalid')
    const american = { ...mexican, '@fields': { country: { '@default': 'USA' } } } as StoredNeuron
    expect(await stateOf(MEXICAN, [declared, american])).toBe('invalid')
    expect(await rulesOf(MEXICAN, [person, { ...mexican, '@fields': { mother: { '@default': null } } } as StoredNeuron])).toContain('DS-14.13')
  })

  it('DS-14.11, DS-14.12: a stored value is judged by its declaration, and null only where nullable', async () => {
    expect(await stateOf(DAVID, [declared, { ...david, nickname: 'a very long nickname that goes past forty' } as StoredNeuron])).toBe('invalid')
    expect(await stateOf(DAVID, [declared, { ...david, nickname: null } as StoredNeuron])).toBe('valid')
    expect(await stateOf(DAVID, [declared, { ...david, first_name: null } as StoredNeuron])).toBe('invalid')
  })

  it('DS-14.15: a string with @options and no default of its own is required', async () => {
    const position = { ...person, '@fields': { position: { '@extends': 'core:string', '@options': ['engineer', 'designer'] } } } as StoredNeuron
    expect(await judged(DAVID, [position, neuron({ _id: DAVID, '@extends': PERSON })])).toMatchObject({ state: 'invalid', broken: [{ code: 'required' }] })
  })

  it('DS-14.25: when a field’s type is missing, its value is judged by its form', async () => {
    const MISSING = 'def:0b0b0b0b-0b0b-4b0b-8b0b-0b0b0b0b0b0b'
    const withMissingType = { ...person, '@fields': { boss: MISSING, note: { '@extends': MISSING, '@nullable': true } } } as StoredNeuron
    expect(await stateOf(DAVID, [withMissingType, neuron({ _id: DAVID, '@extends': PERSON, boss: ANA })])).toBe('valid')
    expect(await stateOf(DAVID, [withMissingType, neuron({ _id: DAVID, '@extends': PERSON, boss: 'text' })])).toBe('unresolved')
    expect(await stateOf(DAVID, [withMissingType, neuron({ _id: DAVID, '@extends': PERSON, boss: null })])).toBe('invalid')
  })

  it('DS-21.25, DS-14.24: an inline list whose item type is missing makes its neuron unresolved', async () => {
    const MISSING = 'def:0c0c0c0c-0c0c-4c0c-8c0c-0c0c0c0c0c0c'
    const tagged = { ...person, '@fields': { tags: { '@extends': 'core:inline-list', '@items_extend': MISSING, '@max_items': 3 } } } as StoredNeuron
    expect(await stateOf(DAVID, [tagged, neuron({ _id: DAVID, '@extends': PERSON, tags: ['a'] })])).toBe('unresolved')
  })
})

describe('§15 declaring relations', () => {
  it('DS-15.5, DS-15.6: a relation that is not nullable must hold an id; a nullable one may be empty', async () => {
    const withEmployer = { ...person, '@fields': { mother: { '@extends': PERSON, '@nullable': true }, employer: PERSON } } as StoredNeuron
    expect(await judged(DAVID, [withEmployer, neuron({ _id: DAVID, '@extends': PERSON, mother: null })])).toMatchObject({
      state: 'invalid',
      broken: [{ code: 'required', rule: 'DS-15.5', at: ['employer'] }],
    })
  })

  it('DS-15.1–15.3: target conditions are core-reserved fields of the target, and a relation has no default', async () => {
    const lists = (declaration: Json) => neuron({ _id: EMPLOYEE, '@fields': { person_list: declaration } })
    expect(await stateOf(EMPLOYEE, [person, lists({ '@extends': 'core:list', '@items_extend': PERSON })])).toBe('valid')
    expect(await rulesOf(EMPLOYEE, [person, lists({ '@extends': 'core:list', '@max': 10 })])).toContain('DS-15.3')
    expect(await rulesOf(EMPLOYEE, [person, lists({ '@extends': PERSON, '@default': ANA })])).toContain('DS-15.1')
  })

  it('DS-14.2, DS-15.4: a type is a primitive or not inline; core:def and core:null are no types', async () => {
    for (const type of ['core:inline', 'core:def', 'core:null']) {
      expect(await stateOf(EMPLOYEE, [neuron({ _id: EMPLOYEE, '@fields': { shape: type } })]), type).toBe('invalid')
    }
  })
})

describe('§3 states', () => {
  it('DS-8.15: a neuron is valid when its core keys follow their declarations and every value its field', async () => {
    expect(await stateOf(DAVID, [person, david])).toBe('valid')
    expect(await rulesOf(DAVID, [person, { ...david, '@extends': 42 } as unknown as StoredNeuron])).not.toEqual([])
  })

  it('DS-15.7: core relations such as @parent are stored at the root under their names', async () => {
    expect(await stateOf(DAVID, [person, { ...david, '@parent': ANA } as StoredNeuron])).toBe('valid')
    expect(await rulesOf(DAVID, [person, { ...david, '@parent': 'Ana' } as StoredNeuron])).toEqual(['DS-12.7'])
  })

  it('DS-20.7: a description is plain text, never read as an instruction', async () => {
    const described = { ...person, '@description': 'Shows ${first_name}; <b>never</b> run' } as StoredNeuron
    expect(await stateOf(PERSON, [described])).toBe('valid')
    expect(await stateOf(PERSON, [{ ...person, '@description': 'x'.repeat(1001) } as StoredNeuron])).toBe('invalid')
  })

  it('DS-4.1, DS-4.4: a structure nested in a neuron is a value of one of its fields, never a neuron', async () => {
    const nested = neuron({
      _id: DAVID,
      '@fields': { settings: { '@extends': 'core:inline-dictionary', '@max_items': 5 } },
      settings: { _id: 'data:00000000-0000-4000-8000-000000000000', colour: 'blue' },
    })
    const read = await judged(DAVID, [nested])
    expect(read.state).toBe('valid')
    expect(read.values.get('settings')?.value).toEqual({ _id: 'data:00000000-0000-4000-8000-000000000000', colour: 'blue' })
  })

  it('DS-3.9, DS-5.8: a core-reserved key this library does not define makes a neuron unresolved', async () => {
    expect(await judged(DAVID, [person, { ...david, '@mood': 'happy' } as StoredNeuron])).toMatchObject({ state: 'unresolved', missing: [{ id: '@mood', reason: 'core' }] })
  })

  it('DS-3.9, DS-3.16: a missing core definition, a deleted one, and one absent from the copy each say why', async () => {
    const onCore = neuron({ _id: DAVID, '@extends': 'core:person' })
    expect(await judged(DAVID, [onCore])).toMatchObject({ state: 'unresolved', missing: [{ id: 'core:person', reason: 'core' }] })
    expect(await judged(DAVID, [{ ...person, '@deleted_at': CREATED } as StoredNeuron, david])).toMatchObject({ missing: [{ id: PERSON, reason: 'deleted' }] })
    expect(await judged(DAVID, [david])).toMatchObject({ missing: [{ id: PERSON, reason: 'absent' }] })
  })

  it('DS-3.15: an unresolved neuron reads nothing but its missing definitions', async () => {
    expect(await judged(DAVID, [david])).toMatchObject({ state: 'unresolved', values: new Map() })
  })

  it('DS-2.3: no definition extends a singleton definition', async () => {
    const singleton = { ...person, '@unique': true } as StoredNeuron
    expect(await rulesOf(EMPLOYEE, [singleton, neuron({ _id: EMPLOYEE, '@extends': PERSON })])).toContain('DS-2.3')
  })

  it('DS-20.8: an inline definition is never @unique', async () => {
    expect(await rulesOf(SHORT_TEXT, [neuron({ _id: SHORT_TEXT, '@extends': 'core:string', '@unique': true })])).toContain('DS-20.8')
  })

  it('DS-13.6, T3 on reading: a received neuron with a forbidden key is invalid, and pollutes nothing', async () => {
    for (const depth of [1, 2, 10]) {
      let value: Json = JSON.parse('{ "__proto__": { "polluted": true } }') as Json
      for (let level = 1; level < depth; level += 1) value = { inner: value }
      const poisoned = depth === 1 ? ({ ...david, ...(value as JsonObject) } as StoredNeuron) : ({ ...david, first_name: value } as unknown as StoredNeuron)
      expect(await stateOf(DAVID, [person, poisoned]), String(depth)).toBe('invalid')
      expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    }
  })
})
