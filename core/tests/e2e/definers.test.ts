import { createDataset, NeuronRefusedError, type Core, type Element } from '@minderal/core'
import { rawDocuments } from '@minderal/core/testing'
import { describe, expect, it } from 'vitest'
import { freshHome, track } from '../support/datasets.js'

/** Definers (dataset.md §26): a definition made from a few parameters, kept or copied. */

const definition = { as: 'definition' } as const

async function fresh(): Promise<Core> {
  return track(await createDataset({ home: freshHome() }))
}

async function refused(write: Promise<unknown>): Promise<string[]> {
  try {
    await write
    return ['written']
  } catch (error) {
    if (!(error instanceof NeuronRefusedError)) throw error
    return error.refusals.map((one) => `${one.code} ${one.rule}${one.at.length > 0 ? ` ${one.at.join('.')}` : ''}`)
  }
}

const texts = (element: Element): string[] => [...(typeof element.attributes['@text'] === 'string' ? [element.attributes['@text']] : []), ...element.children.flatMap(texts)]

/** §26's titled grid, and the notice that keeps it. */
async function notices() {
  const core = await fresh()
  const data = core.dataset
  const titled = await data.create(
    'core:define',
    {
      '@name': 'titled grid',
      // a heading has no default: a text of at least one character (gap 19 of docs/implementation.md)
      '@fields': { heading: { '@extends': 'core:string', '@min': 1 }, spacing: { '@extends': 'core:size', '@default': 1 } },
      '@to': {
        'core:ui-grid': {
          '@gap': '${@params.spacing}',
          '@y_slots': 0,
          '@children': { heading: { 'core:ui-text': { '@text': '${@params.heading}' } }, body: { '@order': 1, 'core:ui-text': { '@text': '${description}' } } },
        },
      },
    },
    definition,
  )
  const notice = await data.create('core:neuron', { '@name': 'notice', '@fields': { description: 'core:string' }, '@to': { 'core:ui': { '@extends': titled.id, heading: 'Notice', spacing: 2 } } }, definition)
  const closed = await data.create(notice.id, { description: 'Closed on Monday' })
  return { core, data, titled, notice, closed }
}

describe('§26 examples', () => {
  it('DS-26.1–26.6: a notice keeps the definer: a grid with a gap of 2, the heading Notice, and its description', async () => {
    const { core, titled, closed } = await notices()
    expect(titled.state).toBe('valid')
    const { element } = await core.ui.element(closed.id)
    expect([element.ui, element.attributes['@gap'], texts(element)]).toEqual(['core:ui-grid', 2, ['Notice', 'Closed on Monday']])
  })

  it('DS-26.10, DS-26.7: the core’s two-by-two grid, kept and shown; copied when it was created, it is stored as its output', async () => {
    const core = await fresh()
    const data = core.dataset
    const widget = { '@extends': 'core:define-two-by-two-grid', '@gap': 0.5, '@cells': { time: { 'core:ui-text': { '@text': '${ends_at}' } }, title: { 'core:ui-text': { '@text': '${title}' } } } }
    const kept = await data.create('core:neuron', { '@fields': { ends_at: 'core:string', title: 'core:string' }, ends_at: '18:00', title: 'Launch', '@to': { 'core:ui': widget } })
    const { element } = await core.ui.element(kept.id)
    expect([element.ui, element.attributes['@x_slots'], element.attributes['@y_slots'], texts(element)]).toEqual(['core:ui-grid', 2, 2, ['18:00', 'Launch']])
    const copied = await data.create('core:neuron', { '@to': { 'core:ui': widget } }, { copy: [['@to', 'core:ui']] })
    expect(copied.stored['@to']).toEqual({
      'core:ui': {
        '@extends': 'core:ui-grid',
        '@x_slots': 2,
        '@y_slots': 2,
        '@gap': 0.5,
        '@children': { time: { '@x_size': 1, '@y_size': 1, 'core:ui-text': { '@text': '${ends_at}' } }, title: { '@order': 1, '@x_size': 1, '@y_size': 1, 'core:ui-text': { '@text': '${title}' } } },
      },
    })
    // the author sets another definer value there, copied: its output replaces the stored grid
    const titled = await data.create('core:define', { '@fields': { heading: 'core:string' }, '@to': { 'core:ui-grid': { '@y_slots': 0, '@children': { heading: { 'core:ui-text': { '@text': '${@params.heading}' } } } } } }, definition)
    const replaced = await data.update(copied.id, copied.rev, { '@to': { 'core:ui': { '@extends': titled.id, heading: 'Launch' } } }, { copy: [['@to', 'core:ui']] })
    expect((replaced.stored['@to'] as Record<string, unknown>)['core:ui']).toEqual({ '@extends': 'core:ui-grid', '@y_slots': 0, '@children': { heading: { 'core:ui-text': { '@text': 'Launch' } } } })
  })
})

describe('§26 case table', () => {
  it('a missing parameter is refused when written; one its output cannot take is an integrity error where it stands', async () => {
    const { core, data, titled } = await notices()
    expect(await refused(data.create('core:neuron', { '@to': { 'core:ui': { '@extends': titled.id } } }))).toEqual(['required DS-14.15 @to.core:ui.heading'])
    const wide = await data.create('core:neuron', { '@fields': { description: 'core:string' }, description: 'x', '@to': { 'core:ui': { '@extends': titled.id, heading: 'Wide', spacing: 9 } } })
    const { element } = await core.ui.element(wide.id)
    expect(element.error?.map((one) => `${one.code} ${one.rule}`)).toEqual(['integrity DS-26.5'])
  })

  it('every notice that keeps the definer follows a change to it; one that copied it does not', async () => {
    const { core, data, titled, notice, closed } = await notices()
    // a neuron of its own that copies the definer, and so owns what it gives
    const copied = await data.create('core:neuron', { '@fields': { description: 'core:string' }, description: 'Open', '@to': { 'core:ui': { '@extends': titled.id, heading: 'Notice' } } }, { copy: [['@to', 'core:ui']] })
    void notice
    const current = (await data.read(titled.id))!
    const template = (current.stored['@to'] as Record<string, Record<string, unknown>>)['core:ui-grid'] as Record<string, Record<string, unknown>>
    await data.update(titled.id, current.rev, { '@to': { 'core:ui-grid': { ...template, '@children': { ...template['@children'], heading: { 'core:ui-flag': { '@text': '${@params.heading}' } } } } } })
    const kept = (await core.ui.element(closed.id)).element
    expect(kept.children.find((child) => child.key === 'heading')?.children[0]?.ui ?? kept.children.find((child) => child.key === 'heading')?.ui).toBe('core:ui-flag')
    const own = (await core.ui.element(copied.id)).element
    expect(own.children.find((child) => child.key === 'heading')?.children[0]?.ui ?? own.children.find((child) => child.key === 'heading')?.ui).toBe('core:ui-text')
  })

  it('a definer that defines only a grid is no row (DS-23.5); one that reaches itself is an error (DS-13.7)', async () => {
    const { core, data, titled } = await notices()
    expect(await refused(data.create('core:neuron', { '@to': { 'core:ui-row': { '@extends': titled.id, heading: 'x' } } }))).toEqual(['not_valid DS-23.5 @to.core:ui-row'])
    const draft = await data.create('core:define', { '@to': { 'core:ui': {} } }, definition)
    const looping = await data.update(draft.id, draft.rev, { '@to': { 'core:ui': { '@extends': draft.id } } })
    expect(looping.state).toBe('valid')
    const shown = await data.create('core:neuron', { '@to': { 'core:ui': { '@extends': looping.id } } })
    expect((await core.ui.element(shown.id)).element.error?.map((one) => one.rule)).toEqual(['DS-13.7'])
  })

  it('DS-26.8: a definer value in @fields is stored as its output, which a later change of the definer does not touch; one received there makes the neuron invalid', async () => {
    const core = await fresh()
    const data = core.dataset
    const price = await data.create('core:define', { '@name': 'price', '@fields': { most: { '@extends': 'core:number', '@default': 100 } }, '@to': { 'core:number': { '@min': 0, '@max': '${@params.most}' } } }, definition)
    const item = await data.create('core:neuron', { '@fields': { price: { '@extends': price.id, most: 50 } } }, definition)
    expect((item.stored['@fields'] as Record<string, unknown>)['price']).toEqual({ '@extends': 'core:number', '@min': 0, '@max': 50 })
    await data.update(price.id, price.rev, { '@to': { 'core:number': { '@min': 10 } } })
    expect(((await data.read(item.id))!.stored['@fields'] as Record<string, unknown>)['price']).toEqual({ '@extends': 'core:number', '@min': 0, '@max': 50 })
    await rawDocuments(core).put({ _id: 'def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d76', '@created_at': '2025-01-01T00:00:00.000Z', '@fields': { price: { '@extends': price.id } } } as never)
    const received = (await data.read('def:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d76'))!
    expect([received.state, received.broken.map((one) => one.rule)]).toEqual(['invalid', ['DS-26.8']])
  })
})

describe('DS-26.9, DS-26.3, DS-26.7: custom definers, definers wherever a value goes, and copying', () => {
  it('a custom definer holds a @to, and no @functions; one extending another sets defaults only, without a @to of its own', async () => {
    const { data, titled } = await notices()
    expect(await refused(data.create('core:define', { '@fields': { a: 'core:string' } }, definition))).toEqual(['required DS-26.9 @to'])
    expect(await refused(data.create(titled.id, { '@fields': { extra: 'core:string' } }, definition))).toEqual(['not_allowed DS-26.9 @fields.extra'])
    expect((await data.create(titled.id, { '@fields': { heading: { '@default': 'News' } } }, definition)).state).toBe('valid')
    expect(await refused(data.create('core:define', { '@to': { 'core:ui': {} }, '@functions': { go: ['@delete()'] } }, definition))).toEqual(['not_allowed DS-26.9 @functions'])
  })

  it('a definer value stands for a query, a step and a conversion; a definer that reads the space is never copied', async () => {
    const { core, data, notice, closed } = await notices()
    const all = await data.create('core:define', { '@fields': { of: 'core:def-id' }, '@to': { 'core:query-table': { '@extends': 'core:query-table', '@from': '${@params.of}' } } }, definition)
    expect((await data.query({ '@extends': all.id, of: notice.id })).ids).toEqual([closed.id])
    const describing = await data.create('core:define', { '@fields': { text: 'core:string' }, '@to': { 'core:step': { '@extends': '@set()', '@values': { description: '${@params.text}' } }, 'core:to-string-template': { '@extends': 'core:to-string-template', '@expression': '${description}!' } } }, definition)
    const host = await data.create(notice.id, { description: 'x', '@functions': { describe: [{ '@extends': describing.id, text: 'Described' }] }, '@to': { 'core:string': { '@extends': describing.id, text: 'unused' } } })
    expect((await data.run(host.id, 'describe')).ok).toBe(true)
    expect((await data.evaluate(host.id, 'core:string()'))).toMatchObject({ ok: true, value: { value: 'Described!' } })
    const responsive = { '@extends': 'core:define-responsive-ui', 'core:area-threshold-dictionary': { 'core:area-threshold': { 'core:ui-text': { '@text': 'x' } } } }
    expect(await refused(data.create('core:neuron', { '@to': { 'core:ui': responsive } }, { copy: [['@to', 'core:ui']] }))).toEqual(['not_allowed DS-26.7 @to.core:ui'])
    // what a core UI shows before an author keeps or copies one (UI-4.9)
    expect(await data.definerOutput(notice.id, ['@to', 'core:ui'])).toMatchObject({ output: { '@extends': 'core:ui-grid', '@gap': 2 } })
    void core
  })
})
