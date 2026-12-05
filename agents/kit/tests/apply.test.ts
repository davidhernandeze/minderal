import { afterEach, describe, expect, it } from 'vitest'
import { applyBundle } from '../src/bundle/apply.js'
import { homeListOf } from '../src/bundle/run.js'
import { recipe } from '../src/cookbook.js'
import { preview } from '../src/preview.js'
import { closeAll, fresh, named } from './support.js'

afterEach(closeAll)

describe('bundle_apply', () => {
  it('writes nothing when the check is not OK', async () => {
    const core = await fresh()
    const before = (await core.dataset.readAll()).length
    const report = await applyBundle(core, [{ create: 'core:widget-note', values: { txt: 'typo' } }])
    expect(report.applied).toBe(false)
    expect(report.check?.ok).toBe(false)
    expect((await core.dataset.readAll()).length).toBe(before)
  })

  it('undoes what it wrote, in reverse, when a step fails half-way: creates purged, updates put back', async () => {
    const core = await fresh()
    const note = await core.dataset.create('core:widget-note', { text: 'before' })
    const ids = new Set((await core.dataset.readAll()).map((neuron) => neuron.id))
    const ops = [{ update: note.id, values: { text: 'after' } }, ...recipe('reading-club')!.ops]
    const report = await applyBundle(core, ops, {
      beforeStep: (_step, position) => {
        if (position === 5) throw new Error('the network went away')
      },
    })
    expect(report.applied).toBe(false)
    expect(report.failure?.message).toBe('the network went away')
    expect(report.written.length).toBe(5)
    expect(report.not_undone).toEqual([])
    // every neuron it made is gone (purged), entries included; the note is as it was
    expect(new Set((await core.dataset.readAll()).map((neuron) => neuron.id))).toEqual(ids)
    expect((await core.dataset.read(note.id))!.stored['text']).toBe('before')
  })

  it('undoes a step the core refuses when written without a check', async () => {
    const core = await fresh()
    const ids = new Set((await core.dataset.readAll()).map((neuron) => neuron.id))
    const report = await applyBundle(core, [{ ref: '$a', create: 'core:widget-note', values: { text: 'kept?' }, in: '$home' }, { create: 'core:widget-note', values: { txt: 'typo' } }], { check: false })
    expect(report.applied).toBe(false)
    expect(report.failure?.refusals.map((refusal) => refusal.at)).toEqual([[1, 'values', 'txt']])
    expect(new Set((await core.dataset.readAll()).map((neuron) => neuron.id))).toEqual(ids)
  })
})

describe('agents.md Phase A exit', () => {
  it('a dozen related definitions with a self-relation, as one bundle, give the same UI as the same neurons written one by one', async () => {
    const others = ['team', 'project', 'task', 'meeting', 'note_card', 'skill', 'office', 'device', 'contract', 'review', 'goal']
    const ops: object[] = [
      { ref: '$person', create: 'core:widget', as: 'definition', values: { '@name': 'Person', '@fields': { name: 'core:string', mentor: { '@extends': '$person', '@nullable': true } }, '@to': { 'core:string': 'name' }, '@indexed_by': ['name'] } },
      ...others.map((name) => ({ ref: `$${name}`, create: 'core:widget', as: 'definition', values: { '@name': name, '@fields': { title: 'core:string', owner: { '@extends': '$person', '@nullable': true } }, '@to': { 'core:string': 'title' } } })),
      { ref: '$all', create: 'core:list', values: { '@items_extend': 'core:widget' } },
      { ref: '$shelf', create: 'core:widget-list', values: { '@name': 'Everything', 'core:list': '$all' }, in: '$home' },
      { ref: '$ana', create: '$person', values: { name: 'Ana' }, in: '$all' },
      { ref: '$bo', create: '$person', values: { name: 'Bo', mentor: '$ana' }, in: '$all' },
      ...others.map((name) => ({ ref: `$${name}_one`, create: `$${name}`, values: { title: `A ${name}`, owner: '$ana' }, in: '$all' })),
    ]
    const bundled = await fresh()
    const applied = await applyBundle(bundled, ops)
    expect(applied.applied).toBe(true)
    expect(Object.keys(applied.ids)).toHaveLength(12 + 2 + 2 + 11)

    // the same, by hand, in the order a person would write it
    const handmade = await fresh()
    const d = handmade.dataset
    const byHand = new Map<string, string>()
    const person = await d.create('core:widget', { '@name': 'Person', '@fields': { name: 'core:string' }, '@to': { 'core:string': 'name' } }, { as: 'definition' })
    await d.update(person.id, person.rev, { '@fields': { name: 'core:string', mentor: { '@extends': person.id, '@nullable': true } }, '@indexed_by': ['name'] })
    byHand.set('$person', person.id)
    for (const name of others) byHand.set(`$${name}`, (await d.create('core:widget', { '@name': name, '@fields': { title: 'core:string', owner: { '@extends': person.id, '@nullable': true } }, '@to': { 'core:string': 'title' } }, { as: 'definition' })).id)
    const all = await d.create('core:list', { '@items_extend': 'core:widget' })
    const shelf = await d.create('core:widget-list', { '@name': 'Everything', 'core:list': all.id })
    await d.add((await homeListOf(handmade))!, shelf.id)
    byHand.set('$all', all.id).set('$shelf', shelf.id)
    const ana = await d.create(person.id, { name: 'Ana' })
    await d.add(all.id, ana.id)
    const bo = await d.create(person.id, { name: 'Bo', mentor: ana.id })
    await d.add(all.id, bo.id)
    byHand.set('$ana', ana.id).set('$bo', bo.id)
    for (const name of others) {
      // one relation deep: an owner whose mentor is set would show a form in a form in a form, past DS-23.29
      const one = await d.create(byHand.get(`$${name}`)!, { title: `A ${name}`, owner: ana.id })
      await d.add(all.id, one.id)
      byHand.set(`$${name}_one`, one.id)
    }

    const bundledNames = new Map(Object.entries(applied.ids).map(([ref, id]) => [id, ref]))
    const handNames = new Map([...byHand].map(([ref, id]) => [id, ref]))
    const draw = async (core: typeof bundled, names: Map<string, string>, id?: string) => named((await preview(core, id, { follow: 3, items: 20, maxLines: 400 })).text, names)
    expect(await draw(bundled, bundledNames, applied.ids['$shelf'])).toBe(await draw(handmade, handNames, shelf.id))
    expect(await draw(bundled, bundledNames, applied.ids['$bo'])).toBe(await draw(handmade, handNames, bo.id))
    expect(await draw(bundled, bundledNames, applied.ids['$review_one'])).toBe(await draw(handmade, handNames, byHand.get('$review_one')))
    expect((await preview(bundled, applied.ids['$shelf'], { follow: 3, items: 20 })).problems).toEqual([])
  })
})
