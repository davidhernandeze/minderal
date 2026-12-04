import { describe, expect, it } from 'vitest'
import cases from '../../../docs/grid-cases.json' with { type: 'json' }
import { calculate, type GridInput, type GridOutput } from '../../src/model/grid.js'

/** The calculator's cases (dataset.md DS-23.51), in both runtimes: every core gives each output from its input. */
describe('DS-23.43–23.51 the calculator', () => {
  for (const one of cases.cases as { name: string; rules: string; input: GridInput; output: GridOutput | null }[]) {
    it(`${one.rules}: ${one.name}`, () => {
      expect(calculate(one.input)).toEqual(one.output)
    })
  }

  it('DS-23.48, DS-23.51: a pure function, giving the same output for the same input', () => {
    const input: GridInput = { '@x_slots': 3, '@y_slots': 0, '@children': { a: { '@x_size': 2 }, b: { '@order': 1 }, c: { '@order': 2, '@height': 4 } } }
    const frozen = JSON.parse(JSON.stringify(input)) as GridInput
    expect(calculate(input)).toEqual(calculate(frozen))
    expect(input).toEqual(frozen)
  })
})
