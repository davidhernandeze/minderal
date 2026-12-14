import { afterEach, describe, expect, it } from 'vitest'
import { applyBundle } from '../src/bundle/apply.js'
import { checkBundle } from '../src/bundle/check.js'
import { closeAll, fresh } from './support.js'

afterEach(closeAll)

describe('bundle_check', () => {
  it('dry-runs a dataset that holds users as one of them: the copy seeds what no author may write (DS-27.5)', async () => {
    const core = await fresh()
    core.actAs('system')
    const ana = await core.dataset.create('core:user', { username: 'ana', roles: ['admin'] })
    core.actAs(ana.id)
    const report = await checkBundle(core, [{ create: 'core:widget-note', values: { text: 'hello' } }])
    expect(report.failures).toEqual([])
    expect(report.ok).toBe(true)
    // an author without the role is refused in the copy as in the dataset
    core.actAs('system')
    const bo = await core.dataset.create('core:user', { username: 'bo', roles: [] })
    core.actAs(bo.id)
    const refused = await checkBundle(core, [{ create: 'core:user', values: { username: 'cy' } }])
    expect(refused.failures[0]!.refusals[0]).toMatchObject({ code: 'not_permitted', rule: 'DS-27.7', at: [0, 'values'] })
  })

  it('reports each refusal with its path in the bundle and the rule text, and skips what depends on it', async () => {
    const core = await fresh()
    const report = await checkBundle(core, [
      { ref: '$x', create: 'core:widget', as: 'definition', values: { '@name': 'X', '@fields': { title: 'core:string' }, titel: 3 } },
      { create: '$x', values: { title: 'a' } },
      { create: 'core:widget-task', values: { title: 'x'.repeat(400) } },
    ])
    expect(report.ok).toBe(false)
    expect(report.failures.map((failure) => ({ index: failure.index, codes: failure.refusals.map((refusal) => `${refusal.code} ${refusal.rule}`), at: failure.refusals.map((refusal) => refusal.at) }))).toEqual([
      { index: 0, codes: ['unknown_key DS-19.4'], at: [[0, 'values', 'titel']] },
      { index: 2, codes: [expect.stringMatching(/^too_long /)], at: [[2, 'values', 'title']] },
    ])
    expect(report.failures[0]!.refusals[0]!.rationale).toMatch(/unknown key is refused/)
    expect(report.skipped).toEqual([{ index: 1, reason: '$x was not created' }])
    // nothing reached the dataset
    expect((await core.dataset.lookup('core:def', '@name', 'x')).length).toBe(0)
  })

  it('refuses a stale revision as the real write would (behind, DS-18.18), and maps a current one to the copy', async () => {
    const core = await fresh()
    const note = await core.dataset.create('core:widget-note', { text: 'one' })
    await core.dataset.update(note.id, note.rev, { text: 'two' })
    const stale = await checkBundle(core, [{ update: note.id, rev: note.rev, values: { text: 'three' } }])
    expect(stale.failures[0]!.refusals.map((refusal) => refusal.code)).toEqual(['behind'])
    const current = (await core.dataset.read(note.id))!.rev
    const fine = await checkBundle(core, [{ update: note.id, rev: current, values: { text: 'three' } }, { update: note.id, rev: current, values: { '@name': 'Twice' } }])
    expect(fine.ok).toBe(true)
    expect((await core.dataset.read(note.id))!.stored['text']).toBe('two')
  })

  it('lints a text field nothing names a neuron by, a widget no one reaches, and a query on a path not indexed', async () => {
    // the query still runs: unindexed, it reads every neuron of the definition (refused only past 100,000, DS-25.12)
    const core = await fresh()
    const report = await checkBundle(core, [
      { ref: '$thing', create: 'core:widget', as: 'definition', values: { '@name': 'Thing', '@fields': { label: 'core:string', size: 'core:integer' } } },
      { create: '$thing', values: { label: 'lonely', size: 1 } },
      { create: 'core:live-list', values: { '@items_extend': '$thing', '@query': { '@extends': 'core:query-table', '@from': '$thing', '@order_by': ['size'] } } },
    ])
    expect(report.lints.map((lint) => `${lint.code} ${lint.ref ?? ''}`).sort()).toEqual(['no_text $thing', 'not_indexed ', 'unreachable '])
    expect(report.smoke!.queries.map((query) => query.ok)).toEqual([true])
    expect(report.ok).toBe(true)
  })

  it('writes $$ text with one $ less; a create with no list is of none, which its kind’s table lists', async () => {
    const core = await fresh()
    const applied = await applyBundle(core, [{ ref: '$note', create: 'core:widget-note', values: { text: '$$5 a month' } }])
    expect(applied.applied).toBe(true)
    expect((await core.dataset.read(applied.ids['$note']!))!.stored['text']).toBe('$5 a month')
    expect(await core.dataset.listsOf(applied.ids['$note']!)).toEqual([])
    expect((await core.dataset.query({ '@extends': 'core:query-of-kind', '@from': 'core:widget-note' })).ids).toContain(applied.ids['$note'])
    // nothing to warn of: its kind's table shows it
    const checked = await checkBundle(core, [{ create: 'core:widget-note', values: { text: 'loose' } }])
    expect(checked.lints.map((lint) => lint.code)).not.toContain('unreachable')
  })

  it('stops at compile errors before reading the dataset', async () => {
    const core = await fresh()
    const report = await checkBundle(core, [{ create: '$nope' }])
    expect(report.summary).toMatch(/compile error/)
    expect(report.compile_errors).toHaveLength(1)
  })
})
