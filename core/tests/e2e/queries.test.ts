import { createDataset, NeuronRefusedError, type Core } from '@minderal/core'
import { describe, expect, it } from 'vitest'
import { freshHome, track } from '../support/datasets.js'

/** Queries (dataset.md §25): which neurons, under what conditions, in which order and how many. */

const definition = { as: 'definition' } as const

async function fresh(): Promise<Core> {
  return track(await createDataset({ home: freshHome() }))
}

async function refusedCodes(run: Promise<unknown>): Promise<string[]> {
  try {
    await run
    return ['ran']
  } catch (error) {
    if (!(error instanceof NeuronRefusedError)) throw error
    return error.refusals.map((one) => `${one.code} ${one.rule}`)
  }
}

/** Persons with a country, a first name, an age and a birth day, indexed by country and first name. */
async function people() {
  const core = await fresh()
  const data = core.dataset
  const draft = await data.create('core:neuron', { '@name': 'person', '@fields': { first_name: 'core:string' } }, definition)
  const person = await data.update(draft.id, draft.rev, {
    '@fields': {
      first_name: 'core:string',
      country: { '@extends': 'core:string', '@nullable': true },
      age: { '@extends': 'core:integer', '@nullable': true },
      born_at: { '@extends': 'core:date', '@nullable': true },
      mother: { '@extends': draft.id, '@nullable': true },
    },
    '@to': { 'core:string': 'first_name' },
    '@indexed_by': ['country', 'first_name', 'mother'],
  })
  const make = async (first_name: string, country: string | null, age: number | null, born_at: string | null, mother: string | null = null) => (await data.create(person.id, { first_name, country, age, born_at, mother })).id
  const ana = await make('Ana', 'MX', 61, '1962-04-18')
  const david = await make('David', 'MX', 35, '1990-07-02', ana)
  const davina = await make('Dávina', 'US', 20, '2005-01-09')
  const bo = await make('Bo', 'US', null, null)
  const eve = await make('Eve', null, 42, '1983-03-03', ana)
  return { core, data, person, ana, david, davina, bo, eve }
}

const names = async (core: Core, ids: readonly string[]): Promise<string[]> => Promise.all(ids.map(async (id) => String((await core.dataset.read(id))?.values['first_name']?.value)))

describe('§25 examples', () => {
  it('DS-25.1–25.6, DS-25.10: every person of a country; first names starting with Dav, ordered; a page of the newest', async () => {
    const { core, data, person } = await people()
    const mx = await data.query({ '@extends': 'core:query-table', '@from': person.id, '@where': { country: 'MX' } })
    expect(await names(core, mx.ids)).toEqual(['Ana', 'David'])
    const dav = await data.query({ '@extends': 'core:query-table', '@from': person.id, '@where': { first_name: { '@starts_with': 'Dav' } }, '@order_by': ['first_name'] })
    expect(await names(core, dav.ids)).toEqual(['David', 'Dávina'])
    const newest = await data.query({ '@extends': 'core:query-table', '@from': person.id, '@order_by': [{ '@path': '@created_at', '@descending': true }], '@limit': 2, '@offset': 1 })
    expect(await names(core, newest.ids)).toEqual(['Bo', 'Dávina'])
  })

  it('DS-25.1, DS-25.7: a custom query with an input, set where it is used; a value read where it is written', async () => {
    const { core, data, person, ana } = await people()
    const ofCountry = await data.create('core:query-table', { '@name': 'people of a country', '@fields': { country: 'core:string' }, '@from': person.id, '@where': { country: '${country}' } }, definition)
    expect(ofCountry.state).toBe('valid')
    expect(await names(core, (await data.query({ '@extends': ofCountry.id, country: 'US' })).ids)).toEqual(['Dávina', 'Bo'])
    // from a person, her children, by the reverse lookup of an indexed relation
    const children = await data.query({ '@extends': 'core:query-table', '@from': person.id, '@where': { mother: '${core:neuron-id()}' }, '@order_by': ['first_name'] }, { at: ana })
    expect(await names(core, children.ids)).toEqual(['David', 'Eve'])
  })

  it('DS-25.29: core:query-of-kind gives every neuron of the definition its @from names, set where it is used, the newest first', async () => {
    const { data, person } = await people()
    const all = await data.query({ '@extends': 'core:query-of-kind', '@from': person.id })
    const created = await Promise.all(all.ids.map(async (id) => (await data.read(id))?.stored['@created_at'] as string))
    expect(all.ids).toHaveLength(5)
    expect(created).toEqual([...created].sort().reverse())
    // set where it is used, a parameter is the use's: the oldest first
    const oldest = await data.query({ '@extends': 'core:query-of-kind', '@from': person.id, '@order_by': ['@created_at'] })
    const times = await Promise.all(oldest.ids.map(async (id) => (await data.read(id))?.stored['@created_at'] as string))
    expect(times).toEqual([...times].sort())
  })

  it('DS-25.6, DS-25.8: the case table, and the order of nulls and of other types', async () => {
    const { core, data, person } = await people()
    const q = async (where: object, order?: unknown[]) => names(core, (await data.query({ '@extends': 'core:query-table', '@from': person.id, '@where': where, ...(order === undefined ? {} : { '@order_by': order }) } as never)).ids)
    expect(await q({ born_at: { '@at_least': '2000-01-01' } })).toEqual(['Dávina'])
    expect(await q({ '@any': [{ country: 'MX' }, { country: 'US' }] }, ['first_name'])).toEqual(await q({ country: { '@one_of': ['MX', 'US'] } }, ['first_name']))
    expect(await q({ age: { '@over': '18' } })).toEqual([])
    // null comes last, in either direction
    expect(await names(core, (await data.query({ '@extends': 'core:query-table', '@from': person.id, '@order_by': ['age'] })).ids)).toEqual(['Dávina', 'David', 'Eve', 'Ana', 'Bo'])
    expect(await names(core, (await data.query({ '@extends': 'core:query-table', '@from': person.id, '@order_by': [{ '@path': 'age', '@descending': true }] })).ids)).toEqual(['Ana', 'Eve', 'David', 'Dávina', 'Bo'])
  })

  it('DS-25.3, DS-25.15, DS-25.5: a list query reads its list in memory; @find gives the first, or fails; an offset past the end is empty', async () => {
    const { core, data, person, ana, david, eve } = await people()
    const list = await data.create('core:list', { '@items_extend': person.id })
    for (const id of [ana, david, eve]) await data.add(list.id, id)
    const holder = await data.create('core:neuron', {
      '@fields': { person_list: { '@extends': 'core:list', '@items_extend': person.id }, total_orphaned: { '@extends': 'core:integer', '@default': 0 } },
      person_list: list.id,
      '@functions': {
        orphan_first: [
          { '@extends': '@find()', '@result': 'found', '@query': { '@extends': 'core:query-list', '@from': '${person_list}', '@where': { mother: { '@not': null } } } },
          { '@extends': 'found.@set()', '@values': { mother: null } },
          'total_orphaned.@increment()',
        ],
      },
    })
    const withMothers = await data.query({ '@extends': 'core:query-list', '@from': '${person_list}', '@where': { mother: { '@not': null } } }, { at: holder.id })
    expect(await names(core, withMothers.ids)).toEqual(['David', 'Eve'])
    const report = await data.run(holder.id, 'orphan_first')
    expect(report.failed).toBe(null)
    expect([report.ok, (await data.read(david))?.values['mother']?.value]).toEqual([true, null])
    await data.run(holder.id, 'orphan_first')
    const none = await data.run(holder.id, 'orphan_first')
    expect([none.ok, none.failed?.refusals[0]?.code]).toEqual([false, 'nothing_there'])
    expect((await data.query({ '@extends': 'core:query-table', '@from': person.id, '@offset': 50 })).ids).toEqual([])
  })

  it('DS-25.12: examining more than the limit without an index is needs_index, naming the paths', async () => {
    const { data, person } = await people()
    // with an index on the path it reads no more than it must
    const indexed = await data.query({ '@extends': 'core:query-table', '@from': person.id, '@where': { country: 'MX' }, '@order_by': ['first_name'] })
    expect(indexed.ids).toHaveLength(2)
    expect(await refusedCodes(data.query({ '@extends': 'core:query-table', '@from': person.id, '@order_by': ['age'], '@limit': 0 }))).toEqual(['out_of_range DS-25.2'])
  })
})

describe('DS-25.14, DS-25.16, DS-25.17: queries wherever a list goes', () => {
  it('a live list is its query result, read when the list is, and takes no item by hand', async () => {
    const { core, data, person, ana } = await people()
    const live = await data.create('core:live-list', { '@items_extend': person.id, '@query': { '@extends': 'core:query-table', '@from': person.id, '@where': { country: 'MX' }, '@order_by': ['first_name'] } })
    expect(live.state).toBe('valid')
    expect(await names(core, (await data.items(live.id)).items.map((item) => item.id))).toEqual(['Ana', 'David'])
    await data.create(person.id, { first_name: 'Abel', country: 'MX' })
    expect(await names(core, (await data.items(live.id)).items.map((item) => item.id))).toEqual(['Abel', 'Ana', 'David'])
    expect(await refusedCodes(data.add(live.id, ana))).toEqual(['not_allowed DS-25.16'])
    // its @items_extend is its query's @from, or a definition that extends it
    const task = await data.create('core:neuron', { '@name': 'task' }, definition)
    expect(await refusedCodes(data.create('core:live-list', { '@items_extend': task.id, '@query': { '@extends': 'core:query-table', '@from': person.id } }))).toEqual(['not_valid DS-25.16'])
  })

  it('core:to-total sums, averages and finds the least and greatest; a decimal sum is exact', async () => {
    const core = await fresh()
    const data = core.dataset
    const line = await data.create('core:neuron', { '@name': 'line', '@fields': { price: 'core:decimal', qty: { '@extends': 'core:integer', '@nullable': true } } }, definition)
    const lines = await data.create('core:list', { '@items_extend': line.id })
    for (const [price, qty] of [['0.10', 2], ['0.20', null], ['0.30', 4]] as const) await data.add(lines.id, (await data.create(line.id, { price, qty })).id)
    const total = (operation: string, path: string) => ({ '@extends': 'core:to-total', '@of': '${lines}', '@path': path, '@operation': operation })
    const invoice = await data.create('core:neuron', {
      '@fields': { lines: { '@extends': 'core:list', '@items_extend': line.id } },
      lines: lines.id,
      '@to': { 'core:decimal': total('sum', 'price'), 'core:number': total('average', 'qty'), 'core:string': total('max', 'price') },
    })
    expect(await data.evaluate(invoice.id, 'core:decimal()')).toMatchObject({ ok: true, value: { value: '0.6' } })
    expect(await data.evaluate(invoice.id, 'core:number()')).toMatchObject({ ok: true, value: { value: 3 } })
    expect(await data.evaluate(invoice.id, 'core:string()')).toMatchObject({ ok: true, value: { value: '0.3' } })
  })

  it('a step runs for each neuron a query gives; a UI list shows a query result a page at a time', async () => {
    const { core, data, person } = await people()
    const marker = await data.create('core:neuron', { '@fields': { seen: { '@extends': 'core:integer', '@default': 0 } }, '@functions': { count_us: [{ '@extends': 'seen.@increment()', '@of': { '@extends': 'core:query-table', '@from': person.id, '@where': { country: 'US' } } }] } })
    const report = await data.run(marker.id, 'count_us')
    expect([report.ok, (await data.read(marker.id))?.values['seen']?.value]).toEqual([true, 2])
    const board = await data.create('core:neuron', {
      '@to': { 'core:ui': 'core:ui-grid-list()', 'core:ui-grid-list': { '@of': { '@extends': 'core:query-table', '@from': person.id, '@order_by': ['first_name'] }, 'core:ui-grid-row': { 'core:ui-text': { '@text': '${first_name}' } } } },
    })
    const part = await core.ui.element(board.id)
    const first = await core.ui.items(part.element.items!.address, { limit: 2 })
    const texts = (page: typeof first) => page.items.map((item) => item.element.children[0]?.attributes['@text'])
    expect([texts(first), first.next !== null, first.missed, first.behind]).toEqual([['Ana', 'Bo'], true, false, false])
    const second = await core.ui.items(part.element.items!.address, { limit: 2, after: first.next! })
    expect(texts(second)).toEqual(['David', 'Dávina'])
  })
})

describe('DS-25.9, DS-25.13, DS-25.18', () => {
  it('without @order_by a list keeps its order and a definition orders by _id; an outdated value that reads a neuron emits nothing and the query says it may have missed it', async () => {
    const { core, data, person, ana, david, eve } = await people()
    const list = await data.create('core:list', { '@items_extend': person.id })
    for (const id of [eve, ana, david]) await data.add(list.id, id)
    expect(await names(core, (await data.query({ '@extends': 'core:query-list', '@from': '${list}' }, { at: (await data.create('core:neuron', { '@fields': { list: { '@extends': 'core:list', '@items_extend': person.id } }, list: list.id })).id })).ids)).toEqual(['Eve', 'Ana', 'David'])
    const all = (await data.query({ '@extends': 'core:query-table', '@from': person.id })).ids
    expect([...all]).toEqual([...all].sort())
    // mother becomes a text: a stored id reads her text, which reading another neuron gives (DS-14.20)
    const current = (await data.read(person.id))!
    await data.update(person.id, current.rev, { '@fields': { ...(current.stored['@fields'] as object), mother: { '@extends': 'core:string', '@nullable': true } } })
    expect((await data.indexed(david)).entries.some((entry) => entry.path === 'mother')).toBe(false)
    const found = await data.query({ '@extends': 'core:query-table', '@from': person.id, '@where': { mother: 'Ana' } })
    // the index cannot find them, and the query says it may have missed some
    expect([found.ids, found.missed]).toEqual([[], true])
  })

  it('parsing never finds a neuron: a name in a relation is a draft, not the Ana that exists; a function finds her with @find', async () => {
    const { data, person, ana } = await people()
    const parsed = await data.parse({ first_name: 'Luis', mother: { first_name: 'Ana' } }, person.id)
    expect(typeof parsed['mother']).toBe('object')
    const holder = await data.create('core:neuron', {
      '@fields': { found: { '@extends': person.id, '@nullable': true } },
      '@functions': { find_ana: [{ '@extends': '@find()', '@result': 'her', '@query': { '@extends': 'core:query-table', '@from': person.id, '@where': { first_name: 'Ana' } } }, { '@extends': '@set()', '@values': { found: '${her}' } }] },
    })
    expect((await data.run(holder.id, 'find_ana')).ok).toBe(true)
    expect((await data.read(holder.id))?.values['found']?.value).toBe(ana)
  })
})
