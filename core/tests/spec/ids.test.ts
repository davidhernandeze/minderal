import { describe, expect, it } from 'vitest'
import { CORE_ID, DATASET_ID, generateId, idForm, isMalformed, listEntryId, logListId, roleOf, singletonId } from '../../src/neurons/ids.js'
import { uuidV5, uuidV7, uuidV7Time } from '../../src/neurons/uuid.js'

describe('§11 examples', () => {
  it("DS-11.4, DS-1.10: the app neuron's id is the UUIDv5 of core:app, the same on every copy", () => {
    expect(singletonId('core:app')).toBe('data:497ea57d-5866-5e37-934a-bd1f48a830c4')
  })

  it('DS-11.1, DS-11.3: a UUIDv7 as a core generates it is well-formed', () => {
    expect(idForm('def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d07')).toBe('def')
  })

  it('DS-11.1: uppercase, no hyphens, or a variant that is not RFC 9562 is malformed', () => {
    for (const id of ['data:01936F2A-7C4E-7B21-9D3F-5A8E2C1B4D07', 'def:01936f2a7c4e7b219d3f5a8e2c1b4d07', 'data:01936f2a-7c4e-7b21-cd3f-5a8e2c1b4d07']) {
      expect(idForm(id), id).toBeUndefined()
      expect(isMalformed(id), id).toBe(true)
    }
  })
})

describe('DS-11.2 validation', () => {
  it('accepts every uuid version DS-11.1 matches, and no other', () => {
    for (const version of '12345678') expect(idForm(`data:01936f2a-7c4e-${version}b21-9d3f-5a8e2c1b4d07`)).toBe('data')
    for (const version of '09f') expect(idForm(`data:01936f2a-7c4e-${version}b21-9d3f-5a8e2c1b4d07`)).toBeUndefined()
  })
})

describe('DS-11.3 generation', () => {
  it('generates a UUIDv7 that carries the creation time, read once (DS-20.2)', () => {
    const now = Date.UTC(2026, 10, 26, 12, 30, 15, 123)
    const { id, createdAt } = generateId('data', now)
    expect(id).toMatch(DATASET_ID)
    expect(id.slice(5, 20)).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7/)
    expect(uuidV7Time(id.slice(5))).toBe(now)
    expect(createdAt).toBe('2026-11-26T12:30:15.123Z')
    expect(generateId('def', now).id).toMatch(/^def:/)
  })

  it('gives copies that never talk different ids, even in the same millisecond', () => {
    const now = Date.now()
    const ids = new Set(Array.from({ length: 1000 }, () => generateId('data', now).id))
    expect(ids.size).toBe(1000)
  })

  it('lands later ids after earlier ones, so a range read on a prefix is roughly in creation order', () => {
    const earlier = generateId('def', Date.UTC(2026, 0, 1)).id
    const later = generateId('def', Date.UTC(2026, 0, 1, 0, 0, 0, 1)).id
    expect(earlier < later).toBe(true)
  })

  it('sets the version and the RFC 9562 variant whatever the random bits are', () => {
    expect(uuidV7(0, (bytes) => bytes.fill(0xff))).toBe('00000000-0000-7fff-bfff-ffffffffffff')
    expect(uuidV7(2 ** 48 - 1, (bytes) => bytes.fill(0))).toBe('ffffffff-ffff-7000-8000-000000000000')
    expect(() => uuidV7(2 ** 48)).toThrow(RangeError)
  })
})

describe('DS-11.4, DS-11.5 derivation', () => {
  it('derives a singleton id from its definition id', () => {
    expect(singletonId('def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d20')).toBe('data:482712ef-b518-55ab-b6a6-e7f87fa4f09a')
  })

  it('derives a list entry from its list and item, and a log list from its neuron (DS-22.4, DS-22.17)', () => {
    const list = 'data:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d07'
    const item = 'data:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d08'
    expect(listEntryId(list, item)).toBe('data:9a6046bf-df28-58d5-902e-3cb5e33099aa')
    expect(listEntryId(item, list)).not.toBe(listEntryId(list, item))
    expect(logListId(list)).toBe('data:c9be8405-a325-59b4-8427-46a758f67f33')
  })

  it('encodes the name as UTF-8, and gives well-formed ids of version 5', () => {
    expect(uuidV5('48686262-c541-4e38-8e7b-77de822f6088', 'def:ñandú')).toBe('128c4d52-7d28-524b-bedd-935f42398518')
    expect(singletonId('core:app')).toMatch(DATASET_ID)
    // the version is the first digit of the third group
    expect(singletonId('core:app').slice(5).split('-')[2]?.[0]).toBe('5')
  })
})

describe('DS-10.5 core definition ids', () => {
  it('are `core:` and a lowercase kebab-case key', () => {
    for (const id of ['core:neuron', 'core:ui-grid', 'core:def-key', 'core:a1-b2', 'core:to-string-template']) expect(id).toMatch(CORE_ID)
  })

  it('malformed keys', () => {
    for (const id of ['core:Neuron', 'core:neuron_id', 'core:-neuron', 'core:neuron-', 'core:1neuron', 'core:', 'core:ui--grid']) {
      expect(idForm(id), id).toBeUndefined()
      expect(isMalformed(id), id).toBe(true)
    }
  })
})

describe('DS-8.1, DS-8.2 an id says its role', () => {
  it('core and custom definitions are definitions; data neurons are data; never both', () => {
    expect(roleOf('core:string')).toBe('definition')
    expect(roleOf('def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d07')).toBe('definition')
    expect(roleOf('data:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d07')).toBe('data')
  })

  it('DS-8.4: an id of a form this library does not define has no role, and is not malformed', () => {
    for (const id of ['ref:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d07', 'neuron:seed-01', 'person']) {
      expect(roleOf(id), id).toBeUndefined()
      expect(isMalformed(id), id).toBe(false)
    }
  })
})
