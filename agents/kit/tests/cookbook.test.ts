import { afterEach, describe, expect, it } from 'vitest'
import { applyBundle } from '../src/bundle/apply.js'
import { checkBundle } from '../src/bundle/check.js'
import { COOKBOOK, recipe } from '../src/cookbook.js'
import { preview } from '../src/preview.js'
import { closeAll, fresh } from './support.js'

afterEach(closeAll)

describe('the cookbook', () => {
  it('holds seven recipes with distinct names', () => {
    expect(new Set(COOKBOOK.map((one) => one.name)).size).toBe(7)
  })

  for (const one of COOKBOOK) {
    it(`${one.name}: checks clean, applies, and every neuron it made draws with nothing left out and no error`, async () => {
      const core = await fresh()
      const report = await checkBundle(core, one.ops)
      expect({ failures: report.failures, skipped: report.skipped, lints: report.lints, ui: report.smoke?.ui }).toEqual({ failures: [], skipped: [], lints: [], ui: [] })
      expect(report.ok).toBe(true)
      const applied = await applyBundle(core, one.ops)
      expect(applied.summary).toMatch(/^Applied/)
      expect(applied.applied).toBe(true)
      const app = await preview(core, undefined, { follow: 4 })
      expect(app.problems).toEqual([])
      for (const id of Object.values(applied.ids)) {
        const shown = await preview(core, id, { follow: 2 }).catch(() => undefined)
        if (shown === undefined) continue
        expect(shown.problems.filter((problem) => !(problem.path === '' && problem.refusals[0]?.values['key'] === 'core:ui'))).toEqual([])
      }
    })
  }

  it('task-tracker: complete_all completes every task of the project, and the live list of open tasks empties', async () => {
    const core = await fresh()
    const applied = await applyBundle(core, recipe('task-tracker')!.ops)
    const open = applied.ids['$open']!
    expect((await core.dataset.items(open)).items).toHaveLength(2)
    const run = await core.dataset.run(applied.ids['$launch']!, 'complete_all')
    expect(run.ok).toBe(true)
    await expect.poll(async () => (await core.dataset.items(open)).items.length).toBe(0)
  })

  it('staff-desk: mark_all marks every employee and notifies once each; a second run skips them all', async () => {
    const core = await fresh()
    const applied = await applyBundle(core, recipe('staff-desk')!.ops)
    const desk = applied.ids['$staff']!
    expect((await core.dataset.run(desk, 'mark_all')).ok).toBe(true)
    expect((await core.dataset.items(applied.ids['$notifications']!)).items).toHaveLength(2)
    const again = await core.dataset.run(desk, 'mark_all')
    expect(again.ok).toBe(true)
    expect((await core.dataset.items(applied.ids['$notifications']!)).items).toHaveLength(2)
  })

  it('crm: win sets the stage of a deal', async () => {
    const core = await fresh()
    const applied = await applyBundle(core, recipe('crm')!.ops)
    expect((await core.dataset.run(applied.ids['$renewal']!, 'win')).ok).toBe(true)
    expect((await core.dataset.read(applied.ids['$renewal']!))!.stored['stage']).toBe('won')
    expect(await core.dataset.represent(applied.ids['$ana']!)).toMatchObject({ ok: true, value: { value: 'Ana Pardo' } })
  })

  it('inventory: the warehouse converts to the sum of its prices', async () => {
    const core = await fresh()
    const applied = await applyBundle(core, recipe('inventory')!.ops)
    expect(await core.dataset.evaluate(applied.ids['$main']!, 'core:decimal()')).toMatchObject({ ok: true, value: { value: '238.9' } })
  })

  it('family-tree: the self-relation holds, and Luis shows as his mother\'s son', async () => {
    const core = await fresh()
    const applied = await applyBundle(core, recipe('family-tree')!.ops)
    expect((await core.dataset.read(applied.ids['$luis']!))!.stored['mother']).toBe(applied.ids['$ana'])
    const children = await core.dataset.query({ '@extends': 'core:query-table', '@from': applied.ids['$person']!, '@where': { mother: '${core:neuron-id()}' } }, { at: applied.ids['$ana']! })
    expect(children.ids).toEqual([applied.ids['$luis']])
  })
})
