import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { library, NeuronRefusedError } from '@minderal/core'
import { afterEach, describe, expect, it } from 'vitest'
import { catalog, catalogText, declarationText, findCatalog } from '../src/catalog.js'
import { describeDefinition, definitionText } from '../src/describe.js'
import { guide, guideCitations } from '../src/guide.js'
import { preview } from '../src/preview.js'
import { describeRefusal, explainRefusal } from '../src/refusals.js'
import { allRules, citedIds, findRules, rule, ruleText } from '../src/rules.js'
import { closeAll, fresh } from './support.js'

afterEach(closeAll)

describe('the rule index', () => {
  it('is what the specifications say now (run `npm run rules` after changing one)', () => {
    const fresh = execFileSync(process.execPath, ['scripts/build-rules.mjs', '--print'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    expect(readFileSync('src/generated/rules.ts', 'utf8') === fresh).toBe(true)
  })

  it('has each rule once, its rationale with it', () => {
    const ids = allRules().map((one) => one.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(rule('DS-19.4')!.text).toMatch(/own form/)
    expect(rule('DS-19.4')!.rationale).toMatch(/unknown key is refused/)
    expect(rule('DS-16.11')!.text).toMatch(/^`core:neuron` gives under `core:string`/)
    expect(rule('DS-16.11')!.rationale).toMatch(/comes from its own data/)
    expect(ruleText(rule('DS-16.11')!)).toMatch(/Why: /)
  })

  it('finds rules by ids and ranges, by section and by words', () => {
    expect(findRules({ ids: ['DS-21.9–21.11'] }).map((one) => one.id)).toEqual(['DS-21.9', 'DS-21.10', 'DS-21.11'])
    expect(findRules({ section: '§25', limit: 500 }).every((one) => one.id.startsWith('DS-25.'))).toBe(true)
    expect(findRules({ section: 'CLI §3', limit: 500 }).length).toBeGreaterThan(0)
    expect(findRules({ search: 'needs_index' }).length).toBeGreaterThan(0)
    expect(citedIds('see DS-24.16 and UI-4.1–4.3')).toEqual(['DS-24.16', 'UI-4.1', 'UI-4.2', 'UI-4.3'])
  })

  it('every rule the guide cites exists', () => {
    expect(guideCitations().filter((id) => rule(id) === undefined)).toEqual([])
    expect(guide('queries', { rules: true })).toMatch(/# Rules cited\n\nDS-25\.1 /)
  })
})

describe('the catalog', () => {
  it('has every core definition, grouped', () => {
    expect(catalog().map((entry) => entry.id).sort()).toEqual([...library.ids()].sort())
    expect(findCatalog({ group: 'widgets' }).map((entry) => entry.id)).toContain('core:widget-note')
    expect(findCatalog({ search: 'total' }).map((entry) => entry.id)).toContain('core:to-total')
    expect(catalogText(findCatalog({ ids: ['core:widget-task'] }))).toMatch(/done: core:boolean = false/)
  })

  it('writes a declaration in one line', () => {
    expect(declarationText({ '@extends': 'core:string', '@max': 200, '@nullable': true })).toBe('core:string? {@max:200}')
    expect(declarationText({ '@nullable': true }, 'core:list')).toBe('core:list?')
  })
})

describe('describe', () => {
  it('resolves a custom definition along its chain: own and inherited fields, text, functions, indexes', async () => {
    const core = await fresh()
    const member = await core.dataset.create('core:widget', { '@name': 'Member', '@fields': { name: 'core:string' }, '@to': { 'core:string': 'name' }, '@indexed_by': ['name'], '@functions': { hello: { '@extends': '@set()', '@values': { name: 'hi' } } } }, { as: 'definition' })
    const view = (await describeDefinition(core, member.id))!
    expect(view.chain).toEqual([member.id, 'core:widget', 'core:neuron'])
    expect(view.fields.map((field) => `${field.name} ${field.from === member.id ? 'own' : field.from}`)).toEqual(['@name core:widget', '@icon core:widget', 'name own'])
    expect(view.to.find((entry) => entry.key === 'core:string')).toMatchObject({ entry: 'name', from: member.id })
    expect(view.functions[0]!.name).toBe('hello')
    expect(view.indexed_by).toContain('name')
    // a data neuron describes its definition
    const ana = await core.dataset.create(member.id, { name: 'Ana' })
    expect((await describeDefinition(core, ana.id))!.id).toBe(member.id)
    expect(definitionText(view)).toMatch(/name: core:string\n/)
    expect(await describeDefinition(core, 'core:nothing')).toBeUndefined()
  })
})

describe('refusals and the UI preview', () => {
  it('a refusal reads as one line, with the rule text beside it', async () => {
    const core = await fresh()
    const error = await core.dataset.create('core:widget-note', { txt: 1 }).catch((thrown: unknown) => thrown)
    expect(error).toBeInstanceOf(NeuronRefusedError)
    const refusal = (error as NeuronRefusedError).refusals[0]!
    expect(describeRefusal(refusal)).toBe('unknown_key (DS-19.4) at txt {"key":"txt"}')
    expect(explainRefusal(refusal)).toMatchObject({ rule_text: expect.stringMatching(/own form/), rationale: expect.stringMatching(/unknown key is refused/) })
  })

  it('draws the app of the template as text: its start page, its title, Home among its favorites and New of each kind', async () => {
    const core = await fresh()
    const drawn = await preview(core)
    expect(drawn.text).toMatch(/text "Minderal"/)
    expect(drawn.text).toMatch(/title-input "Home"/)
    expect(drawn.text).toMatch(/grid-row → run new_of_preset\(\)/)
    expect(drawn.text).toMatch(/text "New Note"/)
    expect(drawn.problems).toEqual([])
    const cut = await preview(core, undefined, { maxLines: 3 })
    expect(cut.lines).toBe(3)
    expect(cut.truncated).toBe(true)
  })
})
