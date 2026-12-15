import { describe, expect, it } from 'vitest'
import { library } from '../../src/library/Library.js'
import type { Json, JsonObject } from '../../src/neurons/format.js'
import { isCoreName } from '../../src/neurons/names.js'
import type { Declaration } from '../../src/parsing/primitives.js'

const primitives = library.ids().filter((id) => library.chain(id).includes('core:primitive'))
const stored = (id: string) => library.storedForm(id) as JsonObject
const fieldsOf = (id: string) => (stored(id)['@fields'] ?? {}) as Record<string, Json>

describe('DS-17.1–17.9 parsers in the library', () => {
  it('DS-17.1: only core definitions have parsers, and only primitives among them so far', () => {
    for (const id of library.ids()) {
      const code = library.code(id)
      if (code !== undefined && ((code.parsers?.length ?? 0) > 0 || (code.conversions?.length ?? 0) > 0)) expect(primitives, id).toContain(id)
    }
  })

  it('DS-17.2, DS-17.3: a parser is named with a core name, and no two in one chain share one', () => {
    for (const id of primitives) {
      const names = library.chain(id).flatMap((member) => library.code(member)?.parsers?.map((parser) => parser.name) ?? [])
      for (const name of names) expect(isCoreName(name), `${id} ${name}`).toBe(true)
      expect(new Set(names).size, id).toBe(names.length)
    }
  })

  it('DS-17.9: the stored form of a core primitive lists its parsers in order, each with the parameters it reads', () => {
    const from = stored('core:string')['@from'] as JsonObject
    expect(from['@self']).toEqual([
      { '@parser': '@multiline', '@reads': ['@multiline'] },
      { '@parser': '@remove_any_other_special_characters', '@reads': ['@remove_any_other_special_characters'] },
      { '@parser': '@trim', '@reads': ['@trim'] },
      { '@parser': '@slice', '@reads': ['@slice', '@trim'] },
      { '@parser': '@max', '@reads': ['@max'] },
      { '@parser': '@min', '@reads': ['@min'] },
      { '@parser': '@options', '@reads': ['@options'] },
    ])
    // a conversion in code is an object with @reads, and @returns unless it is ["@self"]
    expect(from['core:number']).toEqual({ '@reads': [] })
    expect(from['core:boolean']).toEqual({ '@reads': [] })
    expect((stored('core:primitive')['@from'] as JsonObject)['core:null']).toEqual({ '@reads': ['@use_default_on_null'] })
  })

  it('DS-17.9: each name in @reads is a parameter of the primitive or of one in its chain', () => {
    for (const id of primitives) {
      const parameters = new Set(library.chain(id).flatMap((member) => Object.keys(fieldsOf(member))))
      const from = (stored(id)['@from'] ?? {}) as JsonObject
      const reads = [
        ...((from['@self'] ?? []) as JsonObject[]).flatMap((entry) => entry['@reads'] as string[]),
        ...Object.entries(from).filter(([key]) => key !== '@self').flatMap(([, entry]) => (entry as JsonObject)['@reads'] as string[]),
      ]
      for (const name of reads) expect(parameters.has(name), `${id} reads ${name}`).toBe(true)
    }
  })

  it('DS-17.5: an optional parser at its default passes its input on unchanged', () => {
    const cases: [Declaration, Json][] = [
      ['core:string', '  Ana  María ✓ '],
      ['core:number', -12.5],
      ['core:decimal', '-12.5'],
      ['core:timestamp', '2026-11-13T20:00:00.000Z'],
      ['core:date', '2026-11-13'],
      ['core:year-date', '11-13'],
      [{ '@extends': 'core:inline-list', '@max_items': 3 }, ['x', 1, true]],
    ]
    for (const [declaration, value] of cases) expect(library.parse(value, declaration)).toEqual({ ok: true, value })
  })
})

describe('DS-14.3–14.7 primitives and their parameters', () => {
  it('DS-14.3: every primitive bounds the size of its values, by itself or through a parameter', () => {
    // a place is bounded by itself: two numbers, nothing more (DS-21.28)
    const bounded = new Set(['core:string', 'core:boolean', 'core:number', 'core:decimal', 'core:timestamp', 'core:date', 'core:year-date', 'core:null', 'core:location'])
    for (const id of primitives) {
      // the nearest primitive in the chain that defines the JSON form defines the bound
      const owner = library.chain(id).find((member) => library.code(member)?.form !== undefined)
      expect(owner, id).toBeDefined()
      expect(bounded.has(owner as string) || library.code(owner as string)?.bound !== undefined, id).toBe(true)
    }
  })

  it('DS-14.5: every name the library defines starts with @, and none is @self or a lone @', () => {
    for (const id of primitives) {
      for (const name of Object.keys(fieldsOf(id))) {
        expect(name.startsWith('@'), `${id} ${name}`).toBe(true)
        expect(['@self', '@']).not.toContain(name)
      }
    }
  })

  it('DS-14.7: no primitive declares a parameter named like a declaration key, or like a key of core:neuron or core:def', () => {
    const reserved = new Set(['@extends', '@nullable', '@default', '@label', '@was', ...Object.keys(fieldsOf('core:neuron')), ...Object.keys(fieldsOf('core:def'))])
    for (const id of primitives) for (const name of Object.keys(fieldsOf(id))) expect(reserved.has(name), `${id} ${name}`).toBe(false)
  })

  it('DS-14.6: core primitives set parameters they inherit and @default at their root, valid for them', () => {
    for (const id of primitives) {
      const configured = library.configure(id === 'core:inline-list' || id === 'core:inline-dictionary' ? { '@extends': id, '@max_items': 1 } : id)
      expect(configured.ok, id).toBe(true)
      const fallback = stored(id)['@default']
      if (fallback !== undefined) expect(library.check(fallback, id === 'core:inline-list' || id === 'core:inline-dictionary' ? { '@extends': id, '@max_items': 1 } : id).ok, id).toBe(true)
    }
  })
})

/** A small deterministic generator, so every runtime checks the same corpus. */
function generator(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const pieces = [
  'a', 'Z', '0', '9', ' ', '  ', '\t', '\n', '\r\n', '\r', '\u2028', '\u0085', ' ', '　', 'é', 'é', 'ß', 'İ', 'ǅ',
  '🐈', '日本', '٣', '-', '_', '.', '@', '#', ':', '/', '"', '{', '}', '[', ']', ',', '+', 'ff', 'Ana', 'example.com',
]

function corpus(): Json[] {
  const random = generator(2026)
  const strings: Json[] = [
    '', ' ', 'x', ' padded ', 'a\r\nb', '#ABC', '#aabbccff', 'Ana@Example.COM', ' ana@example.com ', 'HTTPS://Example.com/A?q=1',
    'mailto:Ana@Example.com', '2026-11-13 14:00-06:00', '2026-11-13t20:00:00.5z', '2024-02-29', '23:59:59', '012.50', '-0.0', '1e3',
    ' 12 ', '-0', 'true', '{"b":1,"a":[2,{"c":null}]}', 'aGVsbG8=', '@accent', 'brand', 'core:string',
    'def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d07', 'data:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d07', 'i0000001', 'renamed', 'Invoice <2026>: final',
  ]
  for (let index = 0; index < 160; index += 1) {
    let text = ''
    const count = Math.floor(random() * 8)
    for (let part = 0; part < count; part += 1) text += pieces[Math.floor(random() * pieces.length)]
    strings.push(text)
  }
  return [
    ...strings,
    0, -0, 1, -1, 0.5, 12, 2 ** 53 - 1, -(2 ** 53 - 1), 1e-7, 32767, 40000, 2026,
    true, false, null,
    [], ['1', 2], ['a', 'a'], [[1, [2]]], { a: 1 }, { b: 'x', a: [true] }, {},
  ]
}

function declarationsOf(id: string): Declaration[] {
  if (id === 'core:inline-list') {
    return [
      { '@extends': id, '@max_items': 5 },
      { '@extends': id, '@max_items': 5, '@items_extend': 'core:number' },
      { '@extends': id, '@max_items': 5, '@items_extend': 'core:string' },
    ]
  }
  if (id === 'core:inline-dictionary') return [{ '@extends': id, '@max_items': 5 }, { '@extends': id, '@max_items': 5, '@values_extend': 'core:boolean' }]
  if (id === 'core:string') {
    const declarations: Declaration[] = []
    for (const multiline of [false, true]) {
      for (const trim of [false, true]) {
        for (const sliced of [null, 0, 3]) {
          declarations.push({ '@extends': id, '@multiline': multiline, '@trim': trim, '@slice': sliced })
        }
      }
    }
    declarations.push(
      { '@extends': id, '@remove_any_other_special_characters': ['-'], '@trim': true },
      { '@extends': id, '@remove_any_other_special_characters': [], '@multiline': true, '@slice': 2 },
      { '@extends': id, '@max': 5, '@min': 1, '@nullable': true },
      { '@extends': id, '@options': ['a', 'Ana'], '@trim': true },
    )
    return declarations
  }
  if (id === 'core:number') return [id, { '@extends': id, '@min': -1, '@max': 100 }]
  if (id === 'core:decimal') return [id, { '@extends': id, '@decimals': 1, '@min': '-5' }]
  return [id]
}

describe('DS-19.29 a pipeline returns its own result unchanged, for every core primitive', () => {
  it('parsing a result again gives it, and it is valid as stored (DS-14.11), over a generated corpus', () => {
    const inputs = corpus()
    let accepted = 0
    for (const id of primitives) {
      if (id === 'core:null' || library.chain(id).includes('core:field-declaration')) continue
      for (const declaration of declarationsOf(id)) {
        for (const input of inputs) {
          const once = library.parse(input, declaration)
          if (!once.ok) continue
          accepted += 1
          const label = `${JSON.stringify(declaration)} ${JSON.stringify(input)} → ${JSON.stringify(once.value)}`
          expect(library.parse(once.value, declaration), label).toEqual(once)
          expect(library.check(once.value, declaration).ok, label).toBe(true)
        }
      }
    }
    expect(accepted).toBeGreaterThan(1000)
  })
})
