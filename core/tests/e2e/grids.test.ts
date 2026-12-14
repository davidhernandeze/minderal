import { createDataset, library, NeuronRefusedError, type Core, type Element, type NeuronInstance } from '@minderal/core'
import { describe, expect, it } from 'vitest'
import { calculate } from '../../src/model/grid.js'
import { freshHome, track } from '../support/datasets.js'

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
    return error.refusals.map((one) => `${one.code} ${one.rule}`)
  }
}

/** The cells of each placed and fixed child of a grid, as `key x,y w×h`. */
function cells(element: Element): string[] {
  const layout = element.layout
  if (layout === undefined) return []
  const one = (key: string, cell: { x: number; y: number; x_span: number; y_span: number }): string => `${key} ${cell.x},${cell.y} ${cell.x_span}×${cell.y_span}`
  return [...Object.entries(layout.children).map(([key, cell]) => one(key, cell)), ...Object.entries(layout.fixed).map(([key, cell]) => one(`fixed ${key}`, cell))]
}

const reports = (element: Element): string[] => element.left_out.map((one) => `${one.code} ${one.rule} ${one.at.join('.')}${typeof one.values['reason'] === 'string' ? ` ${one.values['reason']}` : ''}`)
const errors = (element: Element): string[] => (element.error ?? []).map((one) => `${one.code} ${one.rule}${typeof one.values['reason'] === 'string' ? ` ${one.values['reason']}` : ''}`)
const size = (width: number, height = 40) => ({ width, height })

const responsive = (dictionary: Record<string, unknown>) => ({ '@extends': 'core:define-ui-responsive', 'core:area-threshold-dictionary': dictionary })

/** A row and a button for a neuron with a name, which the responsive examples choose between (DS-23.27). */
const named = { 'core:ui-grid-row': { 'core:ui-text': { '@text': '${name}' } }, 'core:ui-button': { '@text': '${name}', '@click': { '@open': '${@}' } } }

/** The examples of §23: the site layout, the countdown and the titled list, each responsive (dataset.md DS-23.34–23.51, DS-26.11). */
interface Examples {
  core: Core
  home: NeuronInstance
  menu: NeuronInstance
  site: NeuronInstance
  appLayout: NeuronInstance
  appWide: NeuronInstance
  appDesktop: NeuronInstance
  countdownLayout: NeuronInstance
  launch: NeuronInstance
  titledList: NeuronInstance
  groceries: NeuronInstance
}

async function examples(): Promise<Examples> {
  const core = await fresh()
  const data = core.dataset
  const page = await data.create('core:neuron', { '@name': 'page', '@fields': { title: 'core:string' }, '@to': { 'core:string': 'title', 'core:ui': 'core:ui-form()' } }, definition)
  const home = await data.create(page.id, { title: 'Welcome' })
  const menu = await data.create('core:list', {})
  await data.add(menu.id, home.id)
  const appLayout = await data.create(
    'core:ui-grid',
    {
      '@name': 'site layout',
      '@children': {
        content: { '@scroll_y': true, 'core:ui-router': { '@of': '${core:data-neuron-id}' } },
        menu: { '@order': 1, '@hidden': true, '@scroll_y': true, 'core:ui-grid-list': { '@of': '${menu}', 'core:ui-grid-row': { 'core:ui-text': { '@text': '${core:string()}' } } } },
      },
    },
    definition,
  )
  const appWide = await data.create(appLayout.id, { '@name': 'site layout, wide', '@x_slots': 12, '@children': { content: { '@x_size': 9 }, menu: { '@hidden': false, '@x_size': 3 } } }, definition)
  const appDesktop = await data.create(appWide.id, { '@name': 'site layout, desktop', '@gap': 2 }, definition)
  // a site: the neuron it shows, and a menu, laid out for the space it stands in
  const siteKind = await data.create(
    'core:neuron',
    {
      '@name': 'site',
      '@fields': { 'core:data-neuron-id': { '@nullable': true }, menu: 'core:list' },
      '@to': { 'core:ui': responsive({ 'core:area-threshold': { '@extends': appLayout.id }, 'core:area-threshold-md': { '@extends': appWide.id }, 'core:area-threshold-lg': { '@extends': appDesktop.id } }) },
    },
    definition,
  )
  const site = await data.create(siteKind.id, { 'core:data-neuron-id': home.id, menu: menu.id })
  const countdownLayout = await data.create(
    'core:ui-grid',
    {
      '@name': 'countdown layout',
      '@y_slots': 4,
      '@children': {
        title: { '@hidden': true, 'core:ui-text': { '@text': '${title}' } },
        time: { '@order': 1, '@y_size': 0, 'core:ui-text': { '@text': '${ends_at}', '@color': '${color}' } },
      },
    },
    definition,
  )
  const countdownWide = await data.create(countdownLayout.id, { '@name': 'countdown layout, wide', '@children': { title: { '@hidden': false, '@y_size': 1 } } }, definition)
  const countdown = await data.create(
    'core:neuron',
    {
      '@name': 'countdown',
      '@fields': { title: 'core:string', ends_at: 'core:timestamp', color: 'core:theme-color' },
      '@to': { 'core:ui': responsive({ 'core:area-threshold': { '@extends': countdownLayout.id }, 'core:area-threshold-md': { '@extends': countdownWide.id } }) },
    },
    definition,
  )
  const launch = await data.create(countdown.id, { title: 'Launch', ends_at: '2026-12-31T23:59:59Z', color: 'danger' })
  const titledList = await data.create(
    'core:ui-grid',
    {
      '@name': 'titled list',
      '@y_slots': 12,
      '@children': {
        title: { '@y_size': 2, 'core:ui-text': { '@text': '${name}' } },
        items: { '@order': 1, '@y_size': 0, '@scroll_y': true, 'core:ui-grid-list': { '@of': '${tasks}', 'core:ui-grid-row': { 'core:ui-text': { '@text': '${core:string()}' } } } },
      },
      '@fixed_children': { add: { '@x': 11, '@y': 11, 'core:ui-button': { '@text': 'Add', '@click': 'add_task()' } } },
    },
    definition,
  )
  const titledWide = await data.create(titledList.id, { '@name': 'titled list, wide', '@children': { title: { '@y_size': 1 } } }, definition)
  const taskList = await data.create(
    'core:neuron',
    { '@name': 'task list', '@fields': { name: 'core:string', tasks: 'core:list' }, '@to': { 'core:ui': responsive({ 'core:area-threshold': { '@extends': titledList.id }, 'core:area-threshold-md': { '@extends': titledWide.id } }) } },
    definition,
  )
  const tasks = await data.create('core:list', {})
  await data.add(tasks.id, home.id)
  const groceries = await data.create(taskList.id, { name: 'Groceries', tasks: tasks.id })
  return { core, home, menu, site, appLayout, appWide, appDesktop, countdownLayout, launch, titledList, groceries }
}

/** A dataset with one neuron, Ana, whose definition holds what a test writes. */
async function ana(to: Record<string, unknown> = {}): Promise<{ core: Core; one: NeuronInstance; kind: NeuronInstance }> {
  const core = await fresh()
  const kind = await core.dataset.create('core:neuron', { '@fields': { name: 'core:string' }, '@to': { 'core:string': 'name', ...named, ...to } }, definition)
  const one = await core.dataset.create(kind.id, { name: 'Ana' })
  return { core, one, kind }
}

describe('§23 grids and area thresholds: the library', () => {
  it('DS-23.36, DS-23.38, DS-23.39, DS-23.42, DS-26.11: core:ui-grid declares its attributes; the core thresholds, the dictionary and the definer', () => {
    const grid = library.storedForm('core:ui-grid')
    expect(grid?.['@extends']).toBe('core:ui')
    const fields = grid?.['@fields'] as Record<string, Record<string, unknown>>
    const defaults = Object.fromEntries(Object.entries(fields).map(([name, declaration]) => [name, declaration['@default'] ?? (declaration['@nullable'] === true ? null : undefined)]))
    expect(defaults).toEqual({
      '@x_slots': 1, '@y_slots': 1, '@gap': 1, '@invert_x_direction': false, '@invert_y_direction': false, '@scroll_x': false, '@scroll_y': false,
      '@scrollbar_hidden': false, '@padding': 'none', '@max_width': null, '@fold': false, '@fold_toggle': false, '@resizable': false, '@align_x': 'stretch', '@align_y': 'stretch',
      '@x_fixed_slots': 12, '@y_fixed_slots': 12, '@x_size': 1, '@y_size': 1, '@width': null, '@fold_width': null, '@height': null, '@x': 0, '@y': 0,
    })
    expect([fields['@x_slots']?.['@max'], fields['@gap']?.['@max'], fields['@x_fixed_slots']?.['@min'], fields['@x']?.['@max']]).toEqual([12, 4, 1, 11])
    const threshold = library.storedForm('core:area-threshold')
    expect([threshold?.['@extends'], Object.keys(threshold?.['@fields'] as object)]).toEqual(['core:inline', ['@min_width', '@max_width', '@min_height', '@max_height']])
    const widths = ['core:area-threshold-sm', 'core:area-threshold-md', 'core:area-threshold-lg'].map((id) => [id, library.storedForm(id)?.['@extends'], library.storedForm(id)?.['@min_width']])
    expect(widths).toEqual([
      ['core:area-threshold-sm', 'core:area-threshold', 20],
      ['core:area-threshold-md', 'core:area-threshold', 37.5],
      ['core:area-threshold-lg', 'core:area-threshold', 64],
    ])
    expect(library.storedForm('core:area-threshold-dictionary')?.['@extends']).toBe('core:primitive')
    expect(library.storedForm('core:define')?.['@extends']).toBe('core:inline')
    // the definer's one parameter is keyed by its type (DS-14.8), and its output is code (DS-26.2)
    expect(library.storedForm('core:define-ui-responsive')).toMatchObject({ '@extends': 'core:define', '@fields': { 'core:area-threshold-dictionary': {} }, '@to': { 'core:ui': { '@reads': ['core:area-threshold-dictionary'] } } })
    expect(library.parse({}, 'core:area-threshold-dictionary')).toMatchObject({ ok: false, refusals: [{ rule: 'DS-23.42' }] })
    expect(library.parse({ x: {} }, 'core:area-threshold-dictionary')).toMatchObject({ ok: false, refusals: [{ rule: 'DS-23.42' }] })
    expect(library.parse({ 'core:area-threshold': 'core:ui-grid-row()' }, 'core:area-threshold-dictionary')).toMatchObject({ ok: true })
  })

  it('DS-23.38, DS-16.2, DS-23.3: custom thresholds; nothing converts to a threshold; a grid holds no @to', async () => {
    const core = await fresh()
    const data = core.dataset
    const roomy = await data.create('core:area-threshold', { '@name': 'roomy', '@min_width': 30, '@min_height': 20 }, definition)
    expect((await data.read(roomy.id))?.state).toBe('valid')
    const narrow = await data.create('core:area-threshold-md', { '@name': 'narrow md', '@max_width': 50 }, definition)
    expect((await data.read(narrow.id))?.state).toBe('valid')
    // a least bound not below its greatest, as the chain resolves them, is invalid; and each is a size
    expect(await refused(data.create('core:area-threshold', { '@name': 'empty', '@min_width': 30, '@max_width': 30 }, definition))).toEqual(['not_valid DS-23.38'])
    expect(await refused(data.create('core:area-threshold-md', { '@name': 'below', '@max_width': 20 }, definition))).toEqual(['not_valid DS-23.38'])
    expect(await refused(data.create('core:area-threshold', { '@name': 'huge', '@min_height': 300 }, definition))).toEqual(['out_of_range DS-21.16'])
    expect(await refused(data.create('core:area-threshold', { '@name': 'odd', '@min_height': 0.3 }, definition))).toEqual(['not_valid DS-23.25'])
    // nothing converts to a threshold or a definer: no @to holds one
    expect(await refused(data.create('core:neuron', { '@fields': { name: 'core:string' }, '@to': { 'core:area-threshold-md': 'name' } }, definition))).toEqual(['not_allowed DS-16.2'])
    expect(await refused(data.create('core:neuron', { '@fields': { name: 'core:string' }, '@to': { 'core:define-ui-responsive': 'name' } }, definition))).toEqual(['not_allowed DS-16.2'])
    // a custom grid holds no @to (DS-23.3), and in an entry @to is no attribute (DS-23.11)
    expect(await refused(data.create('core:ui-grid', { '@to': { 'core:area-threshold-md': {} } }, definition))).toEqual(['not_allowed DS-23.3', 'not_allowed DS-16.2'])
    expect(await refused(data.create('core:neuron', { '@fields': { name: 'core:string' }, '@to': { 'core:ui': { '@extends': 'core:ui-grid', '@to': {} } } }, definition))).toEqual(['unknown_key DS-23.11'])
    // a custom grid holds @fixed_children; another custom UI does not
    const fixed = await data.create('core:ui-grid', { '@fixed_children': { veil: {} } }, definition)
    expect((await data.read(fixed.id))?.state).toBe('valid')
    expect(await refused(data.create('core:ui-grid-row', { '@fixed_children': {} }, definition))).toEqual(['not_allowed DS-23.3'])
  })
})

describe('§23 grids: what a grid holds', () => {
  it('DS-23.34, DS-23.35, DS-23.43, DS-23.12: content, children or neither; an error in a grid replaces that grid only', async () => {
    const { core, one } = await ana()
    const data = core.dataset
    const show = async (grid: Record<string, unknown>): Promise<Element> => {
      const custom = await data.create('core:ui-grid-row', { '@children': { holder: { '@extends': 'core:ui-grid', ...grid } } }, definition)
      return (await core.ui.element(one.id, custom.id, size(30))).element.children[0] as Element
    }
    // content: one key that is not @, which fills the grid
    const slot = await show({ 'core:ui-text': { '@text': '${name}' } })
    expect([slot.ui, slot.children.map((child) => child.attributes['@text']), slot.layout?.children]).toEqual(['core:ui-grid', ['Ana'], {}])
    // a grid MAY be the content, so a cell holds a thing whose UI is a layout
    const nested = await show({ inner: { '@extends': 'core:ui-grid', '@x_slots': 2, '@children': { a: { '@x_size': 1 }, b: { '@order': 1, '@x_size': 1 } } } })
    expect([nested.error, nested.children.map((child) => `${child.key} ${child.ui}`), cells(nested.children[0] as Element)]).toEqual([null, ['inner core:ui-grid'], ['a 0,0 1×1', 'b 1,0 1×1']])
    // children: grids, a child without @extends is a core:ui-grid, and one that is not a grid is left out
    const layout = await show({ '@x_slots': 2, '@children': { a: { '@x_size': 1, 'core:ui-text': { '@text': 'A' } }, b: { '@order': 1, '@extends': 'core:ui-grid' }, x: { '@extends': 'core:ui-text', '@text': 'no' } } })
    expect([layout.children.map((child) => `${child.key} ${child.ui}`), cells(layout), reports(layout)]).toEqual([
      ['a core:ui-grid', 'b core:ui-grid'],
      ['a 0,0 1×1', 'b 1,0 1×1'],
      ['not_valid DS-23.35 holder.x.@extends not a grid'],
    ])
    // neither: it shows nothing and keeps its space
    const empty = await show({})
    expect([empty.children, empty.layout?.children, empty.error]).toEqual([[], {}, null])
    // errors in that grid, and in no other
    expect(errors(await show({ '@children': { a: {} }, 'core:ui-text': { '@text': 'x' } }))).toEqual(['not_valid DS-23.34 both @children and content'])
    expect(errors(await show({ 'core:ui-text': { '@text': 'x' }, two: { '@extends': 'core:ui-text', '@text': 'y' } }))).toEqual(['not_valid DS-23.34 more than one content'])
    expect(errors(await show({ '@x_slots': 0, '@y_slots': 0 }))).toEqual(['not_valid DS-23.43 two counts of 0'])
    const beside = await data.create('core:ui-grid-row', { '@children': { bad: { '@extends': 'core:ui-grid', '@x_slots': 0, '@y_slots': 0 }, ok: { '@extends': 'core:ui-text', '@order': 1, '@text': 'fine' } } }, definition)
    const row = (await core.ui.element(one.id, beside.id)).element
    expect(row.children.map((child) => `${child.key} ${child.ui ?? 'generic'}`)).toEqual(['bad generic', 'ok core:ui-text'])
  })

  it('DS-23.11, DS-23.34, DS-26.11, DS-23.42: a local write is refused for what a grid or a responsive UI would leave out', async () => {
    const core = await fresh()
    const data = core.dataset
    const kind = (to: Record<string, unknown>) => data.create('core:neuron', { '@fields': { name: 'core:string' }, '@to': { 'core:string': 'name', ...to } }, definition)
    // a content is a child the grid takes; @children are checked as grids
    expect(await refused(kind({ 'core:ui': { '@extends': 'core:ui-grid', 'core:ui-text': { '@text': '${name}' } } }))).toEqual(['written'])
    expect(await refused(kind({ 'core:ui': { '@extends': 'core:ui-grid', '@children': { a: { '@text': 'x' } } } }))).toEqual(['unknown_key DS-23.11'])
    expect(await refused(data.create('core:ui-grid', { '@children': { a: { '@icon': 'check' } } }, definition))).toEqual(['unknown_key DS-23.11'])
    expect(await refused(data.create('core:ui-grid', { '@fixed_children': { a: { '@x': 12 } } }, definition))).toEqual(['out_of_range DS-21.16'])
    // a responsive UI: its one parameter, keyed by thresholds, each value a UI entry of the key it stands in
    expect(await refused(kind({ 'core:ui': responsive({ 'core:area-threshold': 'core:ui-grid-row()', 'core:area-threshold-md': { '@extends': 'core:ui-grid', '@x_slots': 2 } }) }))).toEqual(['written'])
    expect(await refused(kind({ 'core:ui': responsive({ 'core:area-threshold': { '@extends': 'core:ui-grid', '@x_slots': 13 } }) }))).toEqual(['out_of_range DS-21.16'])
    expect(await refused(kind({ 'core:ui': responsive({ 'core:ui-grid-row': {} }) }))).toEqual(['not_valid DS-23.42'])
    expect(await refused(kind({ 'core:ui': responsive({ 'core:area-threshold': null }) }))).toEqual(['not_valid DS-23.42'])
    expect(await refused(kind({ 'core:ui': responsive({ 'core:area-threshold': 'not a path' }) }))).toEqual(['not_valid DS-23.6'])
    expect(await refused(kind({ 'core:ui': responsive({}) }))).toEqual(['not_valid DS-23.42'])
    expect(await refused(kind({ 'core:ui': { '@extends': 'core:define-ui-responsive' } }))).toEqual(['required DS-26.11'])
    expect(await refused(kind({ 'core:ui': { ...responsive({ 'core:area-threshold': 'core:ui-grid-row()' }), '@gap': 1 } }))).toEqual(['unknown_key DS-26.3'])
    // as a named child of an element that takes children, it is checked the same way
    expect(await refused(kind({ 'core:ui-grid-row': { side: responsive({ 'core:area-threshold': { '@extends': 'core:ui-text', '@icon': 'x' } }) } }))).toEqual(['unknown_key DS-23.11'])
  })
})

describe('§23 the space and area thresholds', () => {
  it('DS-23.40–23.42, DS-26.11: the site layout and the countdown change layout at the md width, and at a large base size', async () => {
    const { core, site, launch, appLayout, appWide, appDesktop } = await examples()
    // the table of §23: a watch, a tablet, a laptop window, a television whose base size is 120
    const app = async (width: number) => (await core.ui.element(site.id, 'core:ui', size(width))).element
    const watch = await app(12.4)
    expect([watch.ui, watch.space, cells(watch), watch.attributes['@gap']]).toEqual([appLayout.id, { width: 12.4, height: 40 }, ['content 0,0 1×1'], 1])
    const tablet = await app(50)
    expect([tablet.ui, cells(tablet), tablet.attributes['@gap']]).toEqual([appWide.id, ['content 0,0 9×1', 'menu 9,0 3×1'], 1])
    const laptop = await app(80)
    expect([laptop.ui, cells(laptop), laptop.attributes['@gap'], laptop.attributes['@x_slots']]).toEqual([appDesktop.id, ['content 0,0 9×1', 'menu 9,0 3×1'], 2, 12])
    expect(laptop.children.map((child) => [child.key, child.attributes['@scroll_y'], child.children[0]?.ui])).toEqual([
      ['content', true, 'core:ui-router'],
      ['menu', true, 'core:ui-grid-list'],
    ])
    const television = await app(1920 / 120)
    expect(cells(television)).toEqual(['content 0,0 1×1'])
    // the countdown: the time alone below md, in its color; from md up, the title above it
    const countdown = async (width: number) => (await core.ui.element(launch.id, 'core:ui', size(width))).element
    const small = await countdown(12.4)
    expect([cells(small), small.children[0]?.children[0]?.attributes]).toEqual([['time 0,0 1×4'], { '@order': 0, '@hidden': false, '@grow': false, '@color': 'danger', '@background': null, '@text': '2026-12-31T23:59:59.000Z', '@font_size': 1, '@font_weight': 'normal', '@tooltip': null }])
    expect(cells(await countdown(80))).toEqual(['title 0,0 1×1', 'time 0,1 1×3'])
    expect(cells(await countdown(37.5))).toEqual(['title 0,0 1×1', 'time 0,1 1×3'])
    expect(cells(await countdown(37.25))).toEqual(['time 0,0 1×4'])
    expect(cells(await countdown(16))).toEqual(['time 0,0 1×4'])
    // with no size, the space has no limit: the fullest form, which asks for the most (DS-23.40)
    expect(cells((await core.ui.element(launch.id)).element)).toEqual(['title 0,0 1×1', 'time 0,1 1×3'])
  })

  it('DS-23.41: best fit by the least bounds asked for, height included; then by bounds set; then by id; greatest bounds exclusive', async () => {
    const core = await fresh()
    const data = core.dataset
    const threshold = (name: string, bounds: Record<string, number>) => data.create('core:area-threshold', { '@name': name, ...bounds }, definition)
    const line = await threshold('line', { '@min_width': 12, '@max_height': 8 })
    const roomy = await threshold('roomy', { '@min_width': 30, '@min_height': 20 })
    const wide = await threshold('wide', { '@min_width': 50, '@min_height': 20 })
    const board = await data.create('core:ui-grid', { '@name': 'board', '@x_slots': 12, '@y_slots': 0, '@children': { tasks: { '@x_size': 8 }, team: { '@order': 1, '@x_size': 4 } } }, definition)
    const stacked = await data.create(board.id, { '@name': 'board, stacked', '@children': { tasks: { '@x_size': 12 }, team: { '@x_size': 12 } } }, definition)
    const project = await data.create(
      'core:neuron',
      {
        '@name': 'project',
        '@fields': { name: 'core:string' },
        '@to': {
          'core:string': 'name',
          ...named,
          'core:ui': responsive({ 'core:area-threshold': 'core:ui-button()', [line.id]: 'core:ui-grid-row()', [roomy.id]: { '@extends': stacked.id }, [wide.id]: { '@extends': board.id } }),
        },
      },
      definition,
    )
    const apollo = await data.create(project.id, { name: 'Apollo' })
    const at = async (width: number, height: number) => {
      const element = (await core.ui.element(apollo.id, 'core:ui', { width, height })).element
      return `${element.ui === board.id ? 'board' : element.ui === stacked.id ? 'stacked' : element.ui} ${cells(element).join(', ')}`.trim()
    }
    expect(await at(80, 45)).toBe('board tasks 0,0 8×1, team 8,0 4×1')
    expect(await at(40, 45)).toBe('stacked tasks 0,0 12×1, team 0,1 12×1')
    expect(await at(40, 4)).toBe('core:ui-grid-row')
    expect(await at(8, 6)).toBe('core:ui-button')
    // a greatest bound is exclusive: a line is below 8 rem high
    expect(await at(40, 8)).toBe('core:ui-button')
    // its button: its text, and opening it
    const button = (await core.ui.element(apollo.id, 'core:ui', { width: 8, height: 6 })).element
    expect([button.attributes['@text'], button.attributes['@click']]).toEqual(['Apollo', { '@open': apollo.id }])
    // ties: more bounds set wins, then the first id by code point
    const capped = await threshold('capped', { '@max_width': 100 })
    const tie = await data.create('core:neuron', { '@fields': { name: 'core:string' }, '@to': { 'core:string': 'name', ...named, 'core:ui': responsive({ 'core:area-threshold': 'core:ui-button()', [capped.id]: 'core:ui-grid-row()' }) } }, definition)
    const one = await data.create(tie.id, { name: 'One' })
    expect((await core.ui.element(one.id, 'core:ui', size(30))).element.ui).toBe('core:ui-grid-row')
    expect((await core.ui.element(one.id, 'core:ui', size(120))).element.ui).toBe('core:ui-button')
    const twin = await threshold('twin', { '@max_width': 100 })
    const twins = await data.create('core:neuron', { '@fields': { name: 'core:string' }, '@to': { 'core:string': 'name', ...named, 'core:ui': responsive({ [twin.id]: 'core:ui-grid-row()', [capped.id]: 'core:ui-button()' }) } }, definition)
    const two = await data.create(twins.id, { name: 'Two' })
    const first = [twin.id, capped.id].sort()[0]
    expect((await core.ui.element(two.id, 'core:ui', size(30))).element.ui).toBe(first === twin.id ? 'core:ui-grid-row' : 'core:ui-button')
  })

  it('DS-26.11, DS-26.4, DS-26.5, core-ui.md UI-4.10: nothing fits, a definer value as a child, and what a definer value cannot be', async () => {
    const { core, one, kind } = await ana()
    const data = core.dataset
    const tall = await data.create('core:area-threshold', { '@name': 'tall', '@min_height': 30 }, definition)
    // at the root of a part, nothing that fits leaves it out: the core UI then asks for its button (UI-4.10)
    await data.update(kind.id, (await data.read(kind.id))!.rev, { '@to': { 'core:string': 'name', ...named, 'core:ui': responsive({ [tall.id]: 'core:ui-grid-row()' }) } })
    const short = (await core.ui.element(one.id, 'core:ui', size(40, 10))).element
    expect([short.ui, errors(short)]).toEqual([null, ['not_valid DS-26.11 does_not_fit']])
    expect((await core.ui.element(one.id, 'core:ui', size(40, 40))).element.ui).toBe('core:ui-grid-row')
    // a named child that is a definer value is its output for the space where it stands
    const row = await data.create(
      'core:ui-grid-row',
      { '@children': { side: responsive({ 'core:area-threshold': { '@extends': 'core:ui-text', '@text': 'small' }, 'core:area-threshold-md': { '@extends': 'core:ui-flag', '@text': 'large' } }) } },
      definition,
    )
    const child = async (width: number) => (await core.ui.element(one.id, row.id, size(width))).element.children[0] as Element
    expect([(await child(20)).ui, (await child(20)).attributes['@text'], (await child(40)).ui]).toEqual(['core:ui-text', 'small', 'core:ui-flag'])
    // nothing that fits leaves a child out, and reports it; a child of a row has no limit down, so it meets any least height
    const slim = await data.create('core:area-threshold', { '@name': 'slim', '@max_width': 30 }, definition)
    const picky = await data.create('core:ui-grid-row', { '@children': { side: responsive({ [slim.id]: { '@extends': 'core:ui-text', '@text': 'x' } }), high: responsive({ [tall.id]: { '@extends': 'core:ui-text', '@text': 'high' } }) } }, definition)
    const left = (await core.ui.element(one.id, picky.id, size(40, 10))).element
    expect(left.children.map((child) => child.attributes['@text'])).toEqual(['high'])
    expect(reports(left)).toEqual(['not_valid DS-26.11 side does_not_fit'])
    // a child is an object, never a path; in @children a definer value is no grid
    const pathed = await data.create('core:ui-grid-row', { '@children': { side: responsive({ 'core:area-threshold': 'core:ui-grid-row()' }) } }, definition)
    expect(errors((await core.ui.element(one.id, pathed.id)).element.children[0] as Element)).toEqual(['not_valid DS-26.5 a child is an object'])
    const placed = await data.create('core:ui-grid', { '@children': { side: responsive({ 'core:area-threshold': {} }) } }, definition)
    expect(reports((await core.ui.element(one.id, placed.id, size(30))).element)).toEqual(['not_valid DS-23.35 side.@extends not a grid'])
    // a custom definer that extends it gives its dictionary a default (DS-26.9); its output MAY be a definer value again (DS-26.5)
    const house = await data.create('core:define-ui-responsive', { '@name': 'house style', '@fields': { 'core:area-threshold-dictionary': { '@default': { 'core:area-threshold': 'core:ui-button()', 'core:area-threshold-md': responsive({ 'core:area-threshold': 'core:ui-grid-row()' }) } } } }, definition)
    await data.update(kind.id, (await data.read(kind.id))!.rev, { '@to': { 'core:string': 'name', ...named, 'core:ui': { '@extends': house.id } } })
    expect([(await core.ui.element(one.id, 'core:ui', size(20))).element.ui, (await core.ui.element(one.id, 'core:ui', size(40))).element.ui]).toEqual(['core:ui-button', 'core:ui-grid-row'])
  })

  it('DS-23.40, DS-23.6: the space of each element: cells less gaps, its own length or no limit on an axis that grows, shares of fixed children; a string entry passes it on or sets it', async () => {
    const { core, one, kind } = await ana()
    const data = core.dataset
    const outer = await data.create(
      'core:ui-grid',
      {
        '@x_slots': 12,
        '@y_slots': 0,
        '@gap': 2,
        '@children': {
          side: { '@x_size': 3, '@children': { a: {} } },
          main: { '@order': 1, '@x_size': 0, '@x_slots': 0, '@children': { card: { '@width': 10 }, loose: { '@order': 1 } } },
          tall: { '@order': 2, '@height': 6 },
        },
        '@fixed_children': { corner: { '@x': 9, '@x_size': 3, '@y_size': 6 } },
      },
      definition,
    )
    const element = (await core.ui.element(one.id, outer.id, size(50, 30))).element
    const [side, main, tall] = element.children as [Element, Element, Element]
    const track = (50 - 2 * 11) / 12
    expect(side.space?.width).toBeCloseTo(3 * track + 2 * 2)
    expect(main.space?.width).toBeCloseTo(9 * track + 8 * 2)
    // an axis that grows: a child's own length, or no limit
    expect([side.space?.height, tall.space?.height]).toEqual([null, 6])
    expect(main.children.map((child) => [child.key, child.space?.width])).toEqual([
      ['card', 10],
      ['loose', null],
    ])
    expect(element.fixed?.[0]?.space).toEqual({ width: 12.5, height: 15 })
    // the content of a grid that scrolls down has no limit there; a divided axis inside it divides the visible length (DS-23.46)
    await data.update(kind.id, (await data.read(kind.id))!.rev, { '@to': { 'core:string': 'name', 'core:ui': { '@extends': 'core:ui-grid', '@scroll_y': true, inner: { '@extends': 'core:ui-grid', '@y_slots': 4, '@children': { a: { '@y_size': 1 } } } } } })
    const inner = (await core.ui.element(one.id, 'core:ui', size(40, 20))).element.children[0] as Element
    expect([inner.space, inner.children[0]?.space]).toEqual([{ width: 40, height: null }, { width: 40, height: (20 - 3) / 4 }])
    // a string entry passes the space on, or sets a length of its own
    await data.update(kind.id, (await data.read(kind.id))!.rev, { '@to': { 'core:string': 'name', 'core:ui': `${outer.id}()`, 'core:ui-grid-row': { inside: { '@extends': outer.id } } } })
    expect((await core.ui.element(one.id, 'core:ui', size(50, 30))).element.space).toEqual({ width: 50, height: 30 })
    await data.update(kind.id, (await data.read(kind.id))!.rev, { '@to': { 'core:string': 'name', 'core:ui': `${outer.id}(width: 20, height: null)` } })
    expect((await core.ui.element(one.id, 'core:ui', size(50, 30))).element.space).toEqual({ width: 20, height: null })
    for (const [call, rule] of [['(depth: 1)', 'unknown_key DS-23.6'], ['(width: 0.3)', 'not_valid DS-23.25'], ['(width: "wide")', 'wrong_form DS-14.11']] as const) {
      await data.update(kind.id, (await data.read(kind.id))!.rev, { '@to': { 'core:string': 'name', 'core:ui': `${outer.id}${call}` } })
      expect(errors((await core.ui.element(one.id, 'core:ui', size(50))).element).map((one) => one.split(' ').slice(0, 2).join(' '))).toEqual([rule])
    }
    // a child of an element that is not a grid has its width and no limit down
    await data.update(kind.id, (await data.read(kind.id))!.rev, { '@to': { 'core:string': 'name', 'core:ui-grid-row': { inside: { '@extends': outer.id } } } })
    expect((await core.ui.element(one.id, 'core:ui-grid-row', size(50, 30))).element.children.find((child) => child.key === 'inside')?.space).toEqual({ width: 50, height: null })
  })

  it('core-ui.md UI-4.1, UI-5.7: a part says the sizes for which it holds, from the bounds of every choice, mapped back through cells and gaps', async () => {
    const { core, site, launch, groceries } = await examples()
    // the site at 50 rem chose md: it holds from 37.5 up to 64
    const app = await core.ui.element(site.id, 'core:ui', size(50))
    expect(app.holds_for).toEqual({ min_width: 37.5, max_width: 64, min_height: null, max_height: null })
    expect((await core.ui.element(site.id, 'core:ui', size(80))).holds_for).toEqual({ min_width: 64, max_width: null, min_height: null, max_height: null })
    expect((await core.ui.element(launch.id, 'core:ui', size(12))).holds_for).toEqual({ min_width: null, max_width: 37.5, min_height: null, max_height: null })
    // with no size, a part says nothing
    expect((await core.ui.element(launch.id)).holds_for).toBeUndefined()
    // a choice in a cell maps back: half of a grid with a gap of 1 is (W − 1) / 2, so md there is W ≥ 76
    const data = core.dataset
    const twoUp = await data.create(
      'core:ui-grid',
      { '@x_slots': 2, '@children': { left: { '@x_size': 1, pick: responsive({ 'core:area-threshold': { '@extends': 'core:ui-text', '@text': 'small' }, 'core:area-threshold-md': { '@extends': 'core:ui-text', '@text': 'large' } }) }, right: { '@order': 1, '@x_size': 1 } } },
      definition,
    )
    const wide = await core.ui.element(groceries.id, twoUp.id, size(100, 30))
    expect([(wide.element.children[0]?.children[0] as Element).attributes['@text'], wide.holds_for]).toEqual(['large', { min_width: 76, max_width: null, min_height: null, max_height: null }])
    const narrow = await core.ui.element(groceries.id, twoUp.id, size(60, 30))
    expect([(narrow.element.children[0]?.children[0] as Element).attributes['@text'], narrow.holds_for]).toEqual(['small', { min_width: null, max_width: 76, min_height: null, max_height: null }])
    // items of a list hold as the part that asked for them does: their own choices map back to its size
    const page = await core.ui.items((await core.ui.element(groceries.id, 'core:ui', size(22))).element.children[1]!.children[0]!.items!.address)
    expect(page.items[0]?.holds_for).toEqual({ min_width: null, max_width: null, min_height: null, max_height: null })
  })

  it('DS-23.40, DS-23.30: lists and content inside a grid are asked for at the size of their part; hidden ones are not there', async () => {
    const { core, site, home } = await examples()
    const laptop = await core.ui.element(site.id, 'core:ui', size(80))
    expect(laptop.address.size).toEqual(size(80))
    const [content, menu] = laptop.element.children as [Element, Element]
    const area = content.children[0] as Element
    expect(area.content?.steps).toEqual([{ child: 'content' }, { child: 'core:ui-router' }, { content: null }])
    expect(area.content?.size).toEqual(size(80))
    const list = menu.children[0] as Element
    const page = await core.ui.items(list.items!.address, {}, size(18))
    expect(page.items.map((item) => [item.element.thing, item.address.steps.at(-1)])).toEqual([[{ kind: 'neuron', id: home.id }, { item: home.id, size: size(18) }]])
    const opened = await core.ui.content(area.content!, home.id, size(57, 30))
    expect([opened.element.ui, opened.address.steps.at(-1)]).toEqual(['core:ui-form', { content: home.id, size: size(57, 30) }])
    // on a watch the app shows its narrow layout, where the menu is hidden, so there is no list to ask
    const watch = await core.ui.element(site.id, 'core:ui', size(12))
    const gone = await core.ui.items({ ...list.items!.address, size: size(12) })
    expect([watch.element.children.map((child) => child.key), gone.error === null]).toEqual([['content'], false])
  })
})

describe('§23 placement and the calculator', () => {
  it('DS-23.44–23.47: the titled list: a title of two lines, of one from md up, the list in the rest, a button fixed in the corner', async () => {
    const { core, groceries } = await examples()
    const phone = (await core.ui.element(groceries.id, 'core:ui', size(22))).element
    expect(cells(phone)).toEqual(['title 0,0 1×2', 'items 0,2 1×10', 'fixed add 11,11 1×1'])
    expect([phone.children.map((child) => child.key), phone.fixed?.map((child) => [child.key, child.children[0]?.ui, child.children[0]?.attributes['@text']])]).toEqual([
      ['title', 'items'],
      [['add', 'core:ui-button', 'Add']],
    ])
    expect(phone.fixed?.[0]?.space?.width).toBeCloseTo(22 / 12)
    const tablet = (await core.ui.element(groceries.id, 'core:ui', size(40))).element
    expect(cells(tablet)).toEqual(['title 0,0 1×1', 'items 0,1 1×11', 'fixed add 11,11 1×1'])
  })

  it('DS-23.45, DS-23.47, DS-23.44: a child that does not fit, or a fixed one outside the overlay, is left out and reported; a hidden one takes no cell', async () => {
    const core = await fresh()
    const data = core.dataset
    const kind = await data.create('core:neuron', { '@fields': { name: 'core:string' }, '@to': { 'core:string': 'name' } }, definition)
    const one = await data.create(kind.id, { name: 'Ana' })
    const grid = await data.create(
      'core:ui-grid',
      {
        '@x_slots': 2,
        '@y_slots': 2,
        '@x_fixed_slots': 4,
        '@children': { a: { '@x_size': 1, '@y_size': 1 }, gone: { '@order': 1, '@hidden': true }, b: { '@order': 2, '@x_size': 1, '@y_size': 1 }, c: { '@order': 3, '@x_size': 2, '@y_size': 1 }, d: { '@order': 4, '@x_size': 2, '@y_size': 1 } },
        '@fixed_children': { far: { '@x': 6 } },
      },
      definition,
    )
    const element = (await core.ui.element(one.id, grid.id, size(30))).element
    expect(cells(element)).toEqual(['a 0,0 1×1', 'b 1,0 1×1', 'c 0,1 2×1'])
    expect(reports(element)).toEqual(['not_valid DS-23.45 d does_not_fit', 'not_valid DS-23.47 @fixed_children.far does_not_fit'])
    expect(element.children.map((child) => child.key)).toEqual(['a', 'b', 'c'])
  })

  it('DS-23.48–23.50: the output given with a grid is the calculator\'s, from what the calculator reads and nothing else', async () => {
    const { core, groceries } = await examples()
    const element = (await core.ui.element(groceries.id, 'core:ui', size(22))).element
    expect(element.layout).toEqual(
      calculate({
        '@y_slots': 12,
        '@children': { title: { '@y_size': 2 }, items: { '@order': 1, '@y_size': 0 } },
        '@fixed_children': { add: { '@x': 11, '@y': 11 } },
      }),
    )
    expect(Object.keys(element)).toEqual(expect.arrayContaining(['layout', 'fixed', 'space']))
  })

  it('DS-23.29: each grid is one level; @children and @fixed_children count toward the 256 children of a level', async () => {
    const core = await fresh()
    const data = core.dataset
    const kind = await data.create('core:neuron', { '@fields': { name: 'core:string' }, '@to': { 'core:string': 'name' } }, definition)
    const one = await data.create(kind.id, { name: 'Ana' })
    let nested: Record<string, unknown> = { 'core:ui-text': { '@text': 'deep' } }
    for (let level = 0; level < 16; level += 1) nested = { '@children': { g: nested } }
    const deep = await data.create('core:ui-grid', nested, definition)
    expect(errors((await core.ui.element(one.id, deep.id)).element)).toEqual(['too_deep DS-23.29'])
    const wide: Record<string, unknown> = {}
    for (let index = 0; index < 200; index += 1) wide[`c${index}`] = {}
    const fixed: Record<string, unknown> = {}
    for (let index = 0; index < 57; index += 1) fixed[`f${index}`] = {}
    const many = await data.create('core:ui-grid', { '@x_slots': 0, '@y_slots': 1, '@children': wide, '@fixed_children': fixed }, definition)
    expect(errors((await core.ui.element(one.id, many.id)).element)).toEqual(['too_deep DS-23.29'])
  })
})
describe('dataset.md DS-23.54: the padding of a grid', () => {
  it("a grid with @padding lays its children out inside the theme's standard padding, across, down or both; its fixed children stay over it all", async () => {
    const core = await fresh()
    const grid = (padding: string) => ({ '@extends': 'core:ui-grid', '@padding': padding, '@x_slots': 2, '@y_slots': 1, '@gap': 0, '@children': { a: {}, b: {} }, '@fixed_children': { over: { '@x_size': 12, '@y_size': 12 } } })
    const plain = await core.dataset.create('core:neuron', { '@to': { 'core:ui': grid('none') } })
    const padded = await core.dataset.create('core:neuron', { '@to': { 'core:ui': grid('both') } })
    const across = await core.dataset.create('core:neuron', { '@to': { 'core:ui': grid('x') } })
    const down = await core.dataset.create('core:neuron', { '@to': { 'core:ui': grid('y') } })
    const size = { width: 40, height: 20 }
    const one = (await core.ui.element(plain.id, 'core:ui', size)).element
    const two = (await core.ui.element(padded.id, 'core:ui', size)).element
    expect(one.children.map((child) => child.space)).toEqual([{ width: 20, height: 20 }, { width: 20, height: 20 }])
    // 1 rem across and 0.75 rem down, at each edge
    expect(two.children.map((child) => child.space)).toEqual([{ width: 19, height: 18.5 }, { width: 19, height: 18.5 }])
    expect(two.fixed?.[0]?.space).toEqual({ width: 40, height: 20 })
    // across only, or down only
    expect((await core.ui.element(across.id, 'core:ui', size)).element.children.map((child) => child.space)).toEqual([{ width: 19, height: 20 }, { width: 19, height: 20 }])
    expect((await core.ui.element(down.id, 'core:ui', size)).element.children.map((child) => child.space)).toEqual([{ width: 20, height: 18.5 }, { width: 20, height: 18.5 }])
    expect(two.space).toEqual({ width: 40, height: 20 })
  })
})

describe('dataset.md DS-23.64: the widest a grid is', () => {
  it('a grid with @max_width lays out at that width when given more, centered, and at what it is given when less; its answer holds on that side', async () => {
    const core = await fresh()
    const grid = { '@extends': 'core:ui-grid', '@max_width': 30, '@x_slots': 2, '@y_slots': 1, '@gap': 0, '@children': { a: {}, b: {} } }
    const capped = await core.dataset.create('core:neuron', { '@to': { 'core:ui': grid } })
    const wide = await core.ui.element(capped.id, 'core:ui', { width: 80, height: 20 })
    expect(wide.element.space).toEqual({ width: 80, height: 20 })
    expect(wide.element.children.map((child) => child.space)).toEqual([{ width: 15, height: 20 }, { width: 15, height: 20 }])
    // it holds while it is given at least its width
    expect(wide.holds_for?.min_width).toBe(30)
    const narrow = await core.ui.element(capped.id, 'core:ui', { width: 20, height: 20 })
    expect(narrow.element.children.map((child) => child.space)).toEqual([{ width: 10, height: 20 }, { width: 10, height: 20 }])
    expect(narrow.holds_for?.max_width).toBe(30)
  })
})

describe('dataset.md DS-26.12: the stack', () => {
  it('core:define-ui-grid-stack lays its items one after another along an axis, each as long as what it holds', async () => {
    const core = await fresh()
    const text = (value: string) => ({ '@extends': 'core:ui-text', '@text': value })
    const stack = (more: Record<string, unknown>) => ({ '@extends': 'core:define-ui-grid-stack', '@items': [text('a'), text('b'), text('c')], ...more })
    const across = await core.dataset.create('core:neuron', { '@to': { 'core:ui': stack({}) } })
    const down = await core.dataset.create('core:neuron', { '@to': { 'core:ui': stack({ '@direction': 'y', '@gap': 0.5 }) } })
    const one = (await core.ui.element(across.id, 'core:ui', size(40, 10))).element
    expect([one.attributes['@y_slots'], (one.layout?.x_tracks as readonly unknown[] | undefined)?.length, one.children.map((child) => child.children[0]?.attributes['@text'])]).toEqual([1, 3, ['a', 'b', 'c']])
    const two = (await core.ui.element(down.id, 'core:ui', size(40, 10))).element
    expect([two.attributes['@x_slots'], two.attributes['@gap'], (two.layout?.y_tracks as readonly unknown[] | undefined)?.length]).toEqual([1, 0.5, 3])
  })
})

describe('dataset.md DS-23.55: alignment in a grid', () => {
  it('@align_x and @align_y say where children stand in their cells, stretched by default; each is laid out for its cells all the same', async () => {
    const core = await fresh()
    const grid = (align: Record<string, string>) => ({ '@extends': 'core:ui-grid', '@x_slots': 2, ...align, '@children': { a: {}, b: { '@order': 1 } } })
    const plain = await core.dataset.create('core:neuron', { '@to': { 'core:ui': grid({}) } })
    const placed = await core.dataset.create('core:neuron', { '@to': { 'core:ui': grid({ '@align_x': 'center', '@align_y': 'end' }) } })
    const one = (await core.ui.element(plain.id, 'core:ui', size(40, 20))).element
    const two = (await core.ui.element(placed.id, 'core:ui', size(40, 20))).element
    expect([one.attributes['@align_x'], one.attributes['@align_y'], two.attributes['@align_x'], two.attributes['@align_y']]).toEqual(['stretch', 'stretch', 'center', 'end'])
    // two cells across a gap of 1: what each child MAY take is its cells, aligned or not
    expect(two.children.map((child) => child.space)).toEqual(one.children.map((child) => child.space))
    expect(two.children.map((child) => child.space)).toEqual([{ width: 19.5, height: 20 }, { width: 19.5, height: 20 }])
  })
})
