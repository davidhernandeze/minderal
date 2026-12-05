import { describe, expect, it } from 'vitest'
import { compileBundle, splitValues } from '../src/bundle/compile.js'
import { validateBundle } from '../src/bundle/schema.js'

const order = (input: unknown) => compileBundle(input).steps.map((step) => `${step.index}${step.kind === 'create' ? '' : `:${step.kind}`}${step.deferred ? '*' : ''}`)

describe('bundle form', () => {
  it('takes an array of operations, or { ops }', () => {
    expect(validateBundle([{ create: 'core:list' }]).errors).toEqual([])
    expect(validateBundle({ ops: [{ create: 'core:list' }] }).errors).toEqual([])
    expect(validateBundle({ create: 'core:list' }).errors[0]!.message).toMatch(/array of operations/)
  })

  it('names every mistake of form with its path', () => {
    const { errors } = validateBundle([
      'create',
      { create: 'core:list', update: 'data:x' },
      { nothing: 1 },
      { create: 'core:list', as: 'thing', ref: 'Book', colour: 1 },
      { update: 'data:x' },
      { move: 'data:x' },
      { add: 'data:l', item: 'data:i', place: { below: 'data:j' } },
    ])
    expect(errors.map((error) => error.at)).toEqual([[0], [1], [2], [3, 'colour'], [3, 'as'], [3, 'ref'], [4, 'values'], [5, 'place'], [6, 'place']])
  })
})

describe('references', () => {
  it('orders creates so that each reference exists before it is used, keeping the bundle order otherwise', () => {
    const bundle = [
      { ref: '$book', create: 'core:widget', as: 'definition', values: { '@fields': { lent_to: { '@extends': '$member' } } } },
      { ref: '$member', create: 'core:widget', as: 'definition', values: { '@fields': { name: 'core:string' } } },
      { ref: '$list', create: 'core:list', values: { '@items_extend': 'core:widget' } },
      { add: '$home', item: '$list' },
      { create: '$book', values: {}, in: '$list' },
    ]
    expect(order(bundle)).toEqual(['1', '0', '2', '3:add', '4'])
  })

  it('refuses a reference no create declares, one declared twice, and a predefined one declared', () => {
    const { errors } = compileBundle([
      { ref: '$a', create: 'core:list' },
      { ref: '$a', create: 'core:list' },
      { ref: '$home', create: 'core:list' },
      { add: '$nowhere', item: '$a' },
    ])
    expect(errors.map((error) => error.message)).toEqual(['$a is declared twice (first at operation 0)', '$home is predefined', '$nowhere is used but no create declares it'])
  })

  it('leaves $$ text alone: it is a $ text, never a reference', () => {
    const compiled = compileBundle([{ create: 'core:widget-note', values: { text: '$$5 a month' } }])
    expect(compiled.errors).toEqual([])
    expect(compiled.steps[0]!.uses).toEqual([])
  })

  it('finds references in keys too', () => {
    const compiled = compileBundle([
      { ref: '$a', create: 'core:neuron', as: 'definition', values: {} },
      { create: 'core:neuron', as: 'definition', values: { '@to': { $a: { '@extends': 'core:to-string-template', '@expression': 'x' } } } },
    ])
    expect(compiled.steps[1]!.uses).toEqual(['$a'])
  })
})

describe('cycles', () => {
  it('splits a definition that relates to itself into a create and an update after', () => {
    const compiled = compileBundle([
      { ref: '$person', create: 'core:widget', as: 'definition', values: { '@name': 'Person', '@fields': { name: 'core:string', mother: { '@extends': '$person', '@nullable': true } }, '@indexed_by': ['name', 'mother'] } },
      { create: '$person', values: { name: 'Ana' } },
    ])
    expect(compiled.errors).toEqual([])
    expect(compiled.steps.map((step) => `${step.index}:${step.kind}${step.deferred ? '*' : ''}`)).toEqual(['0:create', '0:update*', '1:create'])
    expect(compiled.steps[0]!.op).toMatchObject({ values: { '@name': 'Person', '@fields': { name: 'core:string' } } })
    // @indexed_by reads mother, which waits: it waits too
    expect((compiled.steps[0]!.op as { values: object }).values).not.toHaveProperty('@indexed_by')
    expect(compiled.steps[1]!.op).toEqual({ update: '$person', values: { '@fields': { name: 'core:string', mother: { '@extends': '$person', '@nullable': true } }, '@indexed_by': ['name', 'mother'] } })
  })

  it('splits two definitions that relate to each other; what uses one waits for its update', () => {
    const compiled = compileBundle([
      { create: '$team', values: { name: 'Core' } },
      { ref: '$team', create: 'core:neuron', as: 'definition', values: { '@fields': { name: 'core:string', lead: { '@extends': '$person', '@nullable': true } } } },
      { ref: '$person', create: 'core:neuron', as: 'definition', values: { '@fields': { name: 'core:string', team: { '@extends': '$team', '@nullable': true } } } },
    ])
    expect(compiled.errors).toEqual([])
    expect(compiled.steps.map((step) => `${step.index}:${step.kind}${step.deferred ? '*' : ''}`)).toEqual(['1:create', '2:create', '1:update*', '0:create', '2:update*'])
  })

  it('cannot split what a create needs to exist at all: a definition extending one in its cycle', () => {
    const { errors } = compileBundle([
      { ref: '$a', create: '$b', as: 'definition', values: {} },
      { ref: '$b', create: '$a', as: 'definition', values: {} },
    ])
    expect(errors[0]!.message).toMatch(/cannot be made before/)
  })

  it('splitValues keeps the entries of a dictionary that name nothing in the cycle', () => {
    expect(splitValues({ '@fields': { a: 'core:string', b: '$x' }, '@to': { 'core:string': 'a' } }, new Set(['$x']))).toEqual({
      kept: { '@fields': { a: 'core:string' }, '@to': { 'core:string': 'a' } },
      deferred: { '@fields': { a: 'core:string', b: '$x' } },
    })
  })
})
