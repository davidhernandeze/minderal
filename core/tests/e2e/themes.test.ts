import { contrastRatio, createDataset, library, NeuronRefusedError, readableOn, type Core, type NeuronInstance } from '@minderal/core'
import { rawDocuments } from '@minderal/core/testing'
import { describe, expect, it } from 'vitest'
import { freshHome, track } from '../support/datasets.js'

/** Themes (dataset.md §7, core-ui.md §2): which one a device applies, the value of each variable, and contrast. */

const definition = { as: 'definition' } as const
const HEX = /^#[0-9a-f]{6}([0-9a-f]{2})?$/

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

/** The §7 example: a dark theme with another accent and a variable of its own. */
async function orangeNight(core: Core): Promise<NeuronInstance> {
  return core.dataset.create('core:theme-dark', { '@title': 'Orange night', '@accent': '#FF8A3D', '@fields': { brand: 'core:color' }, brand: '#00b894' })
}

describe('§7 themes: the library', () => {
  it('DS-7.3, DS-7.8, DS-7.9, UI-2.1: core:theme declares the variables; light and dark give each a value', async () => {
    const core = await fresh()
    const fields = library.storedForm('core:theme')?.['@fields'] as Record<string, unknown>
    expect(Object.keys(fields)).toEqual(['@title', '@mode', '@background', '@surface', '@border', '@text', '@accent', '@neutral', '@info', '@success', '@warning', '@danger', '@icon', '@icon_hover', '@icon_on', '@padding_x', '@padding_y'])
    expect(library.storedForm('core:theme')?.['@to']).toMatchObject({ 'core:string': '@title' })
    const light = await core.ui.theme({ picked: 'core:theme-light', system: null })
    const dark = await core.ui.theme({ picked: 'core:theme-dark', system: null })
    expect([light.title, light.mode, light.variables['@background'], light.variables['@danger']]).toEqual(['Light', 'light', '#ffffff', '#c62828'])
    expect([dark.title, dark.mode, dark.variables['@background'], dark.variables['@accent']]).toEqual(['Dark', 'dark', '#14171a', '#7fa6ff'])
    expect(Object.keys(light.variables).sort()).toEqual(['@accent', '@background', '@border', '@danger', '@icon', '@icon_hover', '@icon_on', '@info', '@neutral', '@success', '@surface', '@text', '@warning'])
    // DS-7.9 rationale: every text color has a contrast of 4.5 with @background and @surface, and the border of 3
    for (const theme of [light, dark]) {
      for (const text of ['@text', '@accent', '@neutral', '@info', '@success', '@warning', '@danger']) {
        for (const under of ['@background', '@surface']) expect(contrastRatio(theme.variables[text] as string, theme.variables[under] as string), `${theme.id} ${text} on ${under}`).toBeGreaterThanOrEqual(4.5)
      }
      expect(contrastRatio(theme.variables['@border'] as string, theme.variables['@background'] as string)).toBeGreaterThanOrEqual(3)
      // the icon colors, each of 3 on @background and @surface, as a picture needs
      for (const icon of ['@icon', '@icon_hover', '@icon_on']) {
        for (const under of ['@background', '@surface']) expect(contrastRatio(theme.variables[icon] as string, theme.variables[under] as string), `${theme.id} ${icon} on ${under}`).toBeGreaterThanOrEqual(3)
      }
    }
  })

  it('DS-7.4, DS-7.6, DS-7.7, DS-7.9, DS-21.13: a custom theme replaces what it stores, adds variables of its own, and reads #808080 for what it lacks', async () => {
    const core = await fresh()
    const orange = await orangeNight(core)
    expect([orange.state, orange.stored['@accent'], orange.text]).toEqual(['valid', '#ff8a3d', 'Orange night'])
    const theme = await core.ui.theme({ picked: orange.id, system: null })
    expect([theme.id, theme.picked, theme.mode, theme.variables['@accent'], theme.variables['@background'], theme.variables['brand']]).toEqual([orange.id, true, 'dark', '#ff8a3d', '#14171a', '#00b894'])
    // a theme that extends core:theme alone reads the default of core:color for each variable it does not store
    const bare = await core.dataset.create('core:theme', { '@title': 'Bare', '@accent': '#123456' })
    const plain = await core.ui.theme({ picked: bare.id, system: null })
    expect([plain.variables['@accent'], plain.variables['@background'], plain.mode]).toEqual(['#123456', '#808080', 'light'])
    // a def: that extends a theme is a base for themes, not one: it is not offered, and picking it picks nothing
    const base = await core.dataset.create('core:theme-light', { '@name': 'Brand base', '@fields': { brand: 'core:color' } }, definition)
    const offered = await core.ui.themes()
    expect(offered.themes.map((one) => one.id)).toEqual(['core:theme-light', 'core:theme-dark', ...[orange.id, bare.id].sort()])
    expect((await core.ui.theme({ picked: base.id, system: null })).id).toBe('core:theme-light')
    // DS-7.10: a core never refuses a theme for how its colors look together
    const unreadable = await core.dataset.create('core:theme-light', { '@title': 'Unreadable', '@text': '#ffffff' })
    expect(unreadable.state).toBe('valid')
  })
})

describe('§7 which theme a device applies (DS-7.5, UI-2.2)', () => {
  it('a device that picked none follows its system, then the app\'s own theme for that mode, then the core\'s; what it picked comes first', async () => {
    const core = await fresh()
    const orange = await orangeNight(core)
    // two devices of one dataset: one in dark mode, one that has no setting
    expect((await core.ui.theme({ picked: null, system: 'dark' })).id).toBe('core:theme-dark')
    expect((await core.ui.theme({ picked: null, system: null })).id).toBe('core:theme-light')
    const app = await core.dataset.readSingleton('core:app')
    await core.dataset.update(app.id, app.rev, { '@dark_theme': orange.id })
    expect((await core.ui.theme({ picked: null, system: 'dark' })).id).toBe(orange.id)
    expect((await core.ui.theme({ picked: null, system: 'light' })).id).toBe('core:theme-light')
    // what a person picked comes before the app's
    expect(await core.ui.theme({ picked: 'core:theme-light', system: 'dark' })).toMatchObject({ id: 'core:theme-light', picked: true })
    // a picked theme that is not there counts as none picked
    expect(await core.ui.theme({ picked: 'data:01936f2a-7c4e-7b21-9d3f-5a8e2c1b4d99', system: 'dark' })).toMatchObject({ id: orange.id, picked: false })
    // the app's dark theme deleted: the core's dark
    await core.dataset.delete(orange.id, (await core.dataset.read(orange.id))!.rev)
    expect((await core.ui.theme({ picked: null, system: 'dark' })).id).toBe('core:theme-dark')
    expect((await core.ui.theme({ picked: orange.id, system: null })).id).toBe('core:theme-light')
  })

  it('T6, UI-3.3, UI-3.4: a theme value that does not parse as its type never reaches a style; a theme that is not valid counts as not there', async () => {
    const core = await fresh()
    const orange = await orangeNight(core)
    const stored = await rawDocuments(core).get(orange.id)
    await rawDocuments(core).put({ ...stored, _id: orange.id, '@accent': 'red; background:url(x)', brand: 'url(javascript:x)' })
    expect((await core.dataset.read(orange.id))?.state).toBe('invalid')
    const app = await core.dataset.readSingleton('core:app')
    await core.dataset.update(app.id, app.rev, { '@dark_theme': orange.id })
    for (const choice of [{ picked: orange.id, system: 'dark' as const }, { picked: null, system: 'dark' as const }]) {
      const theme = await core.ui.theme(choice)
      expect(theme.id).toBe('core:theme-dark')
      for (const value of Object.values(theme.variables)) expect(value).toMatch(HEX)
    }
    expect((await core.ui.themes()).themes.map((one) => one.id)).toEqual(['core:theme-light', 'core:theme-dark'])
  })
})

describe('§7 elements refer to variables by name (DS-7.10, DS-21.14, DS-6.5)', () => {
  it('the §7 examples: a color that depends on a field, a name no theme has, and a literal color refused', async () => {
    const core = await fresh()
    const data = core.dataset
    const task = await data.create(
      'core:neuron',
      {
        '@fields': { status: 'core:string', late: 'core:boolean' },
        '@to': {
          'core:string': 'status',
          'core:ui-grid-row': {
            'core:ui-flag': { '@text': '${status}', '@color': { '@extends': 'core:to-choice', '@cases': [{ '@if': { late: true }, '@then': '@danger' }], '@else': 'brand' } },
            red: { '@extends': 'core:ui-text', '@order': 1, '@text': '${status}', '@color': 'red' },
          },
        },
      },
      definition,
    )
    const late = await data.create(task.id, { status: 'Late', late: true })
    const fine = await data.create(task.id, { status: 'Fine', late: false })
    const colors = async (id: string) => (await core.ui.element(id, 'core:ui-grid-row')).element.children.map((child) => child.attributes['@color'])
    expect(await colors(late.id)).toEqual(['@danger', 'red'])
    expect(await colors(fine.id)).toEqual(['brand', 'red'])
    // a name that the light theme has not: the core UI shows the default of core:color (UI-2.4)
    expect((await core.ui.theme({ picked: 'core:theme-light', system: null })).variables['brand']).toBeUndefined()
    expect(await refused(data.create('core:neuron', { '@fields': { name: 'core:string' }, '@to': { 'core:ui-grid-row': { 'core:ui-text': { '@text': 'x', '@color': '#ff0000' } } } }, definition))).toEqual(['not_valid DS-21.14'])
  })

  it('UI-2.5: over a color with no @color of its own, the theme\'s @text or @background, whichever contrasts more; @text when equal; blended when not opaque', async () => {
    const core = await fresh()
    const light = await core.ui.theme({ picked: 'core:theme-light', system: null })
    const dark = await core.ui.theme({ picked: 'core:theme-dark', system: null })
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21)
    expect(contrastRatio('#777777', '#777777')).toBe(1)
    expect(readableOn(light.variables['@danger'] as string, light)).toBe('#ffffff')
    expect(readableOn(light.variables['@surface'] as string, light)).toBe('#1b1f24')
    expect(readableOn(dark.variables['@accent'] as string, dark)).toBe('#14171a')
    // a color that is fully transparent is the theme's background, over which its text reads
    expect(readableOn('#c6282800', light)).toBe('#1b1f24')
    // equal contrast: @text
    expect(readableOn('#808080', { variables: { '@text': '#000000', '@background': '#000000' } })).toBe('#000000')
  })
})
