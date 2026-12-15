import { describe, expect, it } from 'vitest'
import { library } from '../../src/library/Library.js'
import { checkStoredNeuron, type Json } from '../../src/neurons/format.js'
import { CORE_ID } from '../../src/neurons/ids.js'

const ids = library.ids()
const stored = (id: string) => {
  const form = library.storedForm(id)
  if (form === undefined) throw new Error(`${id} is not in the library`)
  return form
}

function strings(value: Json): string[] {
  if (typeof value === 'string') return [value]
  if (value === null || typeof value !== 'object') return []
  return Object.values(value).flatMap((child) => strings(child as Json))
}

describe('§10 the library', () => {
  it('DS-10.5: every core definition id is `core:` and a kebab-case key', () => {
    expect(ids.length).toBeGreaterThan(40)
    for (const id of ids) expect(id).toMatch(CORE_ID)
  })

  it('DS-5.1, DS-5.2, DS-5.3: each returns its data in stored form, as JSON that follows §5 like any neuron', () => {
    for (const id of ids) {
      const form = stored(id)
      expect(form._id).toBe(id)
      expect(JSON.parse(JSON.stringify(form))).toEqual(form)
      expect(checkStoredNeuron(form), id).toEqual([])
    }
  })

  it('DS-10.2: never changes within a version', () => {
    const form = stored('core:color')
    expect(Object.isFrozen(form)).toBe(true)
    expect(Object.isFrozen(stored('core:string')['@fields'])).toBe(true)
    expect(() => {
      ;(form as unknown as Record<string, unknown>)['@default'] = 'changed'
    }).toThrow(TypeError)
    expect(library.storedForm('core:color')?.['@default']).toBe('#808080')
  })

  it('DS-10.4, DS-10.6: every definition a core definition extends or references is a core definition, named by its id', () => {
    for (const id of ids) {
      // every core name a string holds: a definition, a key by type (`core:tab-id[]`), a call (DS-23.6), a path
      for (const value of strings(stored(id))) {
        for (const named of value.match(/core:[a-z0-9-]+/g) ?? []) expect(library.has(named), `${id} names ${named} in ${value}`).toBe(true)
      }
    }
  })

  it('DS-10.9: core:neuron holds no @extends and extends itself; no other definition does', () => {
    expect(stored('core:neuron')).not.toHaveProperty('@extends')
    expect(library.chain('core:neuron')).toEqual(['core:neuron'])
    for (const id of ids) if (id !== 'core:neuron') expect(stored(id)['@extends'], id).not.toBe(id)
  })

  it('DS-10.8: a definition that holds no @extends extends core:neuron', () => {
    for (const id of ['core:def', 'core:inline', 'core:list', 'core:list-entry', 'core:neuron-log']) {
      expect(stored(id), id).not.toHaveProperty('@extends')
      expect(library.extendsOf(id), id).toBe('core:neuron')
    }
  })

  it('DS-10.10, DS-8.5, DS-8.6: every chain ends at core:neuron, and names definitions only', () => {
    for (const id of ids) {
      const chain = library.chain(id)
      expect(chain.at(-1), id).toBe('core:neuron')
      expect(new Set(chain).size).toBe(chain.length)
    }
    expect(library.chain('core:small-int')).toEqual(['core:small-int', 'core:integer', 'core:number', 'core:primitive', 'core:inline', 'core:neuron'])
  })

  it('DS-8.8: no neuron extends core:def', () => {
    for (const id of ids) if (id !== 'core:def') expect(library.chain(id), id).not.toContain('core:def')
  })

  it('DS-16.11, DS-28.1, DS-28.3, DS-27.10: core definitions hold no @name, so each shows by its id, but the widgets, which a picker finds by name, and the cluster, which has no text of its own', () => {
    const widgets = ['core:widget', 'core:widget-preset', 'core:widget-note', 'core:widget-task', 'core:widget-checklist', 'core:widget-folder', 'core:widget-markdown', 'core:widget-favorites', 'core:widget-readonly', 'core:widget-graph', 'core:cluster']
    for (const id of ids) if (!widgets.includes(id)) expect(stored(id), id).not.toHaveProperty('@name')
    for (const id of widgets) expect(stored(id), id).toHaveProperty('@name')
  })
})

describe('§20 keys of a neuron', () => {
  it('DS-20.1: core:neuron declares the keys every neuron may hold, as the §20 example shows', () => {
    const neuron = stored('core:neuron')
    expect(neuron['@fields']).toEqual({
      '@extends': { '@extends': 'core:def-id', '@default': 'core:neuron' },
      '@fields': { '@extends': 'core:field-dictionary', '@nullable': true },
      '@to': { '@extends': 'core:representation-dictionary', '@nullable': true },
      '@functions': { '@extends': 'core:function-dictionary', '@nullable': true },
      '@indexed_by': { '@extends': 'core:member-path-list', '@nullable': true },
      '@created_at': 'core:timestamp',
      '@deleted_at': { '@extends': 'core:timestamp', '@nullable': true },
      '@parent': { '@extends': 'core:neuron', '@nullable': true },
      '@position': { '@extends': 'core:position', '@nullable': true },
      '@logs': { '@extends': 'core:log-list', '@nullable': true },
      '@created_by': { '@extends': 'core:author-id', '@nullable': true },
      '@updated_by': { '@extends': 'core:author-id', '@nullable': true },
    })
    // DS-25.11
    expect(neuron['@indexed_by']).toEqual(['@created_at'])
  })

  it('DS-20.5, DS-16.3: core:def in stored form is the §20 example, with its code-given entries of @to as @reads', () => {
    const { '@to': to, ...rest } = stored('core:def')
    expect(to).toEqual({ 'core:string': { '@reads': [] }, 'core:def-name': { '@reads': [] } })
    expect(rest).toEqual({
      _id: 'core:def',
      '@indexed_by': ['@name'],
      '@fields': {
        '@name': { '@extends': 'core:def-name', '@nullable': true },
        '@description': { '@extends': 'core:string', '@nullable': true, '@max': 1000, '@multiline': true },
        '@unique': { '@extends': 'core:boolean', '@default': false },
        '@from': { '@extends': 'core:from-dictionary', '@nullable': true },
        '@written_by_roles': { '@extends': 'core:inline-list', '@items_extend': 'core:member-name', '@max_items': 64, '@nullable': true },
        '@log_updates': { '@extends': 'core:boolean', '@default': false },
      },
    })
  })

  it('DS-20.9: the id types', () => {
    expect(library.chain('core:def-key').slice(0, 4)).toEqual(['core:def-key', 'core:def-id', 'core:neuron-id', 'core:string'])
    expect(library.chain('core:def-neuron-id').slice(0, 3)).toEqual(['core:def-neuron-id', 'core:def-id', 'core:neuron-id'])
    expect(library.chain('core:data-neuron-id').slice(0, 2)).toEqual(['core:data-neuron-id', 'core:neuron-id'])
  })

  it('DS-20.10, DS-21.4: the dictionaries that hold declarations, and their limits', () => {
    const expected = {
      'core:field-dictionary': ['core:field-declaration', 256],
      'core:representation-dictionary': ['core:representation-declaration', 64],
      'core:from-dictionary': ['core:from-declaration', 64],
      'core:function-dictionary': ['core:function-declaration', 256],
    }
    for (const [id, [values, max]] of Object.entries(expected)) {
      expect(stored(id)).toMatchObject({ '@extends': 'core:inline-dictionary', '@values_extend': values, '@max_items': max })
      expect(library.chain(values as string)).toContain('core:primitive')
    }
  })

  it('DS-20.11: member paths, at most 32 in @indexed_by (DS-21.4)', () => {
    expect(stored('core:member-path')['@extends']).toBe('core:string')
    expect(stored('core:member-path-list')).toMatchObject({ '@extends': 'core:inline-list', '@items_extend': 'core:member-path', '@max_items': 32 })
  })
})

describe('§21 core primitives', () => {
  it('DS-21.1: the table of primitives, what they extend, and their defaults; text, numbers and decimals have none', () => {
    const table: [string, string, Json | undefined][] = [
      ['core:primitive', 'core:inline', undefined],
      ['core:string', 'core:primitive', undefined],
      ['core:email', 'core:string', undefined],
      ['core:url', 'core:string', undefined],
      ['core:boolean', 'core:primitive', false],
      ['core:number', 'core:primitive', undefined],
      ['core:integer', 'core:number', undefined],
      ['core:small-int', 'core:integer', undefined],
      ['core:decimal', 'core:primitive', undefined],
      ['core:timestamp', 'core:primitive', undefined],
      ['core:date', 'core:primitive', undefined],
      ['core:year-date', 'core:primitive', undefined],
      ['core:inline-list', 'core:primitive', []],
      ['core:inline-dictionary', 'core:primitive', {}],
      ['core:uppercase', 'core:string', undefined],
      ['core:lowercase', 'core:string', undefined],
      ['core:json', 'core:string', undefined],
      ['core:base64', 'core:string', undefined],
      ['core:time', 'core:string', undefined],
      ['core:year', 'core:integer', undefined],
      ['core:month', 'core:integer', undefined],
      ['core:day', 'core:integer', undefined],
      ['core:count', 'core:integer', undefined],
      ['core:color', 'core:string', '#808080'],
      ['core:theme-color', 'core:string', undefined],
      ['core:null', 'core:primitive', undefined],
    ]
    for (const [id, parent, fallback] of table) {
      expect(stored(id)['@extends'], id).toBe(parent)
      expect(stored(id)['@default'], id).toEqual(fallback)
    }
  })

  it('DS-8.13: core:primitive is inline', () => {
    expect(library.chain('core:primitive')).toEqual(['core:primitive', 'core:inline', 'core:neuron'])
  })

  it('DS-21.5, DS-29.1: core:primitive has @use_default_on_null, @local and @device_wide, all false', () => {
    expect(stored('core:primitive')['@fields']).toEqual({
      '@use_default_on_null': { '@extends': 'core:boolean', '@default': false },
      '@local': { '@extends': 'core:boolean', '@default': false },
      '@device_wide': { '@extends': 'core:boolean', '@default': false },
    })
  })

  it('DS-21.6: the parameters of core:string', () => {
    const fields = stored('core:string')['@fields'] as Record<string, Record<string, Json>>
    expect(Object.keys(fields).sort()).toEqual(['@max', '@min', '@multiline', '@options', '@remove_any_other_special_characters', '@slice', '@trim'])
    expect(fields['@max']).toEqual({ '@extends': 'core:integer', '@default': 1000, '@min': 0, '@max': 100000, '@nullable': true })
    expect(fields['@slice']).toEqual({ '@extends': 'core:integer', '@nullable': true, '@min': 0 })
  })

  it('DS-21.6: @max null is no limit but the size of the neuron', () => {
    const long = 'a'.repeat(150000)
    expect(library.parse(long, { '@extends': 'core:string', '@max': null })).toEqual({ ok: true, value: long })
    expect(library.parse('a'.repeat(1001), 'core:string')).toMatchObject({ ok: false, refusals: [{ code: 'too_long', values: { limit: 1000 } }] })
  })

  it('DS-21.9–21.13: what email, url, the long texts and color set', () => {
    expect(stored('core:email')).toMatchObject({ '@trim': true, '@max': 254 })
    expect(stored('core:url')).toMatchObject({ '@trim': true, '@max': 2000 })
    for (const id of ['core:uppercase', 'core:lowercase', 'core:json', 'core:base64']) expect(stored(id)).toMatchObject({ '@multiline': true, '@max': 100000 })
    expect(stored('core:color')).toMatchObject({ '@trim': true })
    expect(stored('core:def-name')).toMatchObject({ '@max': 100 })
  })

  it('DS-21.16, DS-21.22: the limits of integers', () => {
    expect(stored('core:small-int')).toMatchObject({ '@min': -32768, '@max': 32767 })
    expect(stored('core:year')).toMatchObject({ '@min': 1, '@max': 9999 })
    expect(stored('core:month')).toMatchObject({ '@min': 1, '@max': 12 })
    expect(stored('core:day')).toMatchObject({ '@min': 1, '@max': 31 })
    expect(stored('core:count')).toMatchObject({ '@min': 0 })
  })

  it('DS-14.4, DS-21.23: an inline list or dictionary has @max_items with no default, so every declaration sets it', () => {
    for (const id of ['core:inline-list', 'core:inline-dictionary']) {
      const fields = stored(id)['@fields'] as Record<string, Record<string, Json>>
      expect(fields['@max_items']).toEqual({ '@extends': 'core:integer', '@min': 0, '@max': 1000 })
    }
  })

  it('DS-20.16: a position takes 1 to 256 characters', () => {
    expect(stored('core:position')).toMatchObject({ '@extends': 'core:string', '@min': 1, '@max': 256 })
  })
})

describe('§22 lists', () => {
  it('DS-22.1: the core definitions of lists', () => {
    expect(stored('core:list')['@fields']).toEqual({
      '@items_extend': { '@extends': 'core:def-id', '@default': 'core:neuron' },
      '@max_items': { '@extends': 'core:integer', '@nullable': true, '@min': 0 },
    })
    expect(stored('core:list-entry')['@fields']).toEqual({ '@item': 'core:neuron' })
    expect(stored('core:log-list')).toMatchObject({ '@extends': 'core:list', '@fields': { '@items_extend': { '@default': 'core:neuron-log' } } })
  })

  it('DS-22.18, DS-27.9: a log entry has an event type, a message, and the user who triggered it', () => {
    expect(stored('core:neuron-log')['@fields']).toEqual({
      '@event_type': 'core:neuron-log-event',
      '@message': { '@extends': 'core:string', '@max': 299 },
      '@triggered_by': { '@extends': 'core:user', '@nullable': true },
    })
  })
})
