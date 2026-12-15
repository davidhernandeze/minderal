import { openDataset, type Core, type Element, type Json } from '@minderal/core'
import { rawDocuments } from '@minderal/core/testing'
import { describe, expect, it } from 'vitest'
import { createTracked, freshHome, track } from '../support/datasets.js'
import { addWidget, all, buttonOf, go, iconButtonOf, homeOf, listKeys, shown, titleOf, workspaceOf } from '../support/frame.js'

/**
 * Local values and local neurons (dataset.md §29): what each device keeps of its own, the workspaces that scope it
 * (DS-29.14), the app's panes and tabs (DS-23.31, DS-29.15, DS-29.16), and what a workspace keeps of where a person
 * went: what it shows, its title and its breadcrumb (DS-29.7 to DS-29.11).
 */

const definition = { as: 'definition' } as const

describe('dataset.md §29 local values', () => {
  it('DS-29.1, DS-29.2, DS-29.4, DS-29.6: a local field reads what this device set, never what the neuron stores; a stored one is refused', async () => {
    const core = await createTracked()
    const data = core.dataset
    const panel = await data.create('core:neuron', { '@fields': { title: 'core:string', open: { '@extends': 'core:boolean', '@local': true, '@default': false } } }, definition)
    const one = await data.create(panel.id, { title: 'Filters' })
    expect((await data.read(one.id))?.values['open']).toEqual({ value: false, from: 'default' })
    const run = await data.runStep(one.id, { '@extends': '@set_local()', '@neuron': '${@}', '@values': { open: true } })
    expect(run.ok, JSON.stringify(run.failed)).toBe(true)
    expect((await data.read(one.id))?.values['open']).toEqual({ value: true, from: 'local' })
    expect(await rawDocuments(core).get(one.id)).not.toHaveProperty('open')
    // a neuron that stores a local field is invalid (DS-29.2)
    await rawDocuments(core).put({ _id: 'data:0a0a0a0a-0a0a-4a0a-8a0a-0a0a0a0a0a99', '@extends': panel.id, title: 'x', open: true })
    expect((await data.read('data:0a0a0a0a-0a0a-4a0a-8a0a-0a0a0a0a0a99'))?.broken.map((one) => one.rule)).toContain('DS-29.2')
  })

  it('DS-29.3: local values stay on the device, across a reopening', async () => {
    const home = freshHome()
    const core = await createTracked({ home })
    const router = await workspaceOf(core)
    const list = await core.dataset.create('core:list', {})
    expect((await core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@neuron': list.id })).ok).toBe(true)
    await core.close()
    const again = track(await openDataset(core.datasetId, { home }))
    // the workspace is a local neuron, kept whole on this device, and still the one the app shows (DS-29.12, DS-29.15)
    expect((await again.ui.panes()).workspace).toBe(router)
    expect((await again.dataset.read(router))?.values['core:data-neuron-id']?.value).toBe(list.id)
  })

  it('DS-29.7, DS-29.8, DS-26.17: @navigate sets what a router shows; a neuron that is not there is skipped, never failing', async () => {
    const core = await createTracked()
    const router = await workspaceOf(core)
    // the core gives no UI by context (DS-23.27): the note says how it shows as a row
    const note = await core.dataset.create('core:neuron', { '@fields': { text: 'core:string' }, text: 'Milk', '@to': { 'core:ui-grid-row': { 'core:ui-text': { '@text': '${text}' } } } })
    const run = await core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@neuron': note.id, '@ui': 'core:ui-grid-row' })
    expect(run.ok, JSON.stringify(run.failed)).toBe(true)
    expect((await core.dataset.read(router))?.values['core:ui-id']?.value).toBe('core:ui-grid-row')
    const view = await shown(core)
    expect([view.ui, view.thing]).toEqual(['core:ui-grid-row', { kind: 'neuron', id: note.id }])
    const missing = await core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@neuron': 'data:0a0a0a0a-0a0a-4a0a-8a0a-0a0a0a0a0a98' })
    expect([missing.ok, missing.skipped[0]?.refusals[0]?.rule]).toEqual([true, 'DS-29.8'])
    expect((await core.dataset.read(router))?.values['core:data-neuron-id']?.value).toBe(note.id)
  })

  it('DS-29.5: a part that read a local value is asked for again when it changes', async () => {
    const core = await createTracked()
    const router = await workspaceOf(core)
    const part = await core.ui.element(router, 'core:ui', { width: 80, height: 40 })
    let asked = 0
    const stop = core.ui.watch(part.reads, () => (asked += 1))
    await core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@neuron': (await core.dataset.create('core:list', {})).id })
    stop()
    expect(asked).toBeGreaterThan(0)
  })
})

describe('dataset.md DS-29.12, DS-29.13: local neurons', () => {
  it('@create with @local keeps a neuron on this device, read as any; only inline fields; @delete forgets it', async () => {
    const core = await createTracked()
    const app = core.ui.appId
    const made = await core.dataset.runStep(app, { '@extends': '@create()', '@definition': 'core:router', '@local': true, '@values': { 'core:ui-id': 'core:ui-grid-row' } })
    expect(made.ok, JSON.stringify(made.failed)).toBe(true)
    const id = made.result as unknown as string
    expect(id).toMatch(/^local:/)
    const read = await core.dataset.read(id)
    expect([read?.state, read?.extends, read?.values['core:ui-id']?.value]).toEqual(['valid', 'core:router', 'core:ui-grid-row'])
    // never in the copy, so no query or holder finds it
    expect((await core.dataset.readAll()).some((one) => one.id === id)).toBe(false)
    // a definition with a relation has no local neurons
    const refused = await core.dataset.runStep(app, { '@extends': '@create()', '@definition': 'core:widget-folder', '@local': true })
    expect([refused.ok, refused.failed?.refusals[0]?.rule]).toEqual([false, 'DS-29.12'])
    // @set_local writes its fields, and @delete forgets it
    await core.dataset.runStep(app, { '@extends': '@set_local()', '@neuron': id, '@values': { 'core:ui-id': 'core:ui' } })
    expect((await core.dataset.read(id))?.values['core:ui-id']?.value).toBe('core:ui')
    expect((await core.dataset.runStep(id, { '@extends': '@delete()' })).ok).toBe(true)
    expect(await core.dataset.read(id)).toBeUndefined()
  })

  it('@push_local, @pop_local and @remove_local add an item last, take the last, or take one, the taken one their result', async () => {
    const core = await createTracked()
    const app = core.ui.appId
    const field = 'core:pane-id[]'
    const ids = async () => (await core.dataset.read(app))?.values[field]?.value
    const make = async () => (await core.dataset.runStep(app, { '@extends': '@create()', '@definition': 'core:pane', '@local': true })).result as unknown as string
    const [a, b, c] = [await make(), await make(), await make()]
    for (const id of [a, b, c]) await core.dataset.runStep(app, { '@extends': '@push_local()', '@neuron': app, '@field': field, '@value': id })
    expect(await ids()).toEqual([a, b, c])
    const popped = await core.dataset.runStep(app, { '@extends': '@pop_local()', '@neuron': app, '@field': field })
    expect([popped.ok, popped.result]).toEqual([true, c])
    const removed = await core.dataset.runStep(app, { '@extends': '@remove_local()', '@neuron': app, '@field': field, '@value': a })
    expect([removed.ok, removed.result]).toEqual([true, a])
    expect(await ids()).toEqual([b])
    // what the list does not hold is skipped, never failing (DS-29.8)
    const absent = await core.dataset.runStep(app, { '@extends': '@remove_local()', '@neuron': app, '@field': field, '@value': a })
    expect([absent.ok, absent.skipped[0]?.refusals[0]?.rule]).toEqual([true, 'DS-29.13'])
    await core.dataset.runStep(app, { '@extends': '@pop_local()', '@neuron': app, '@field': field })
    const empty = await core.dataset.runStep(app, { '@extends': '@pop_local()', '@neuron': app, '@field': field })
    expect([empty.ok, empty.skipped[0]?.refusals[0]?.rule]).toEqual([true, 'DS-29.13'])
  })
})

describe('dataset.md DS-29.14: workspaces', () => {
  const size = { width: 80, height: 50 }
  it("each workspace keeps its own local values of the neurons it shows; the app's own are the device's", async () => {
    const core = await createTracked()
    await core.ui.app(size)
    await core.dataset.runStep(core.ui.appId, { '@extends': 'add_pane()' })
    const [one, two] = (await core.ui.panes()).panes.map((pane) => pane.workspace!)
    const home = await homeOf(core)
    // both open Home, from the start page each starts on (DS-23.32)
    for (const space of [one!, two!]) await core.dataset.runStep(space, { '@extends': '@navigate()', '@router': space, '@neuron': home })
    // what a workspace reads of a local field: a step run within it
    const hidden = async (workspace: string | undefined) =>
      (await core.dataset.runStep(home, { '@extends': '@return()', '@value': '${@field_form_hidden}' }, new Map(), workspace === undefined ? {} : { workspace })).result
    const showing = async (workspace: string) => (await core.dataset.read(workspace))?.values['core:data-neuron-id']?.value ?? null
    // + New, pressed in the first pane's workspace, carries that workspace in its event
    const app = (await core.ui.app(size)).element
    const contents = all(app).filter((element) => element.content !== undefined)
    expect(contents).toHaveLength(2)
    const shownIn = async (index: number) => (await core.ui.content(contents[index]!.content!, null, { width: 40, height: 46 })).element
    const button = iconButtonOf(await shownIn(0), 'widget')
    expect((button.attributes['@click'] as { '@workspace'?: string })['@workspace']).toBe(one)
    // the home is the same neuron in both, but a local value set within the first is the first's only
    await core.dataset.runStep(home, { '@extends': '@set_local()', '@neuron': home, '@values': { '@field_form_hidden': false } }, new Map(), { workspace: one! })
    expect([await hidden(one), await hidden(two), await hidden(undefined)]).toEqual([false, true, true])
    // and + opens the widget it adds in the first only
    const added = await core.ui.run(button.attributes['@click'] as never)
    expect(added.ok).toBe(true)
    expect(await showing(one!)).toBe(added.result)
    expect(await showing(two!)).not.toBe(added.result)
    // the app's own local values are read the same in any workspace
    const count = async (workspace: string) => (await core.dataset.runStep(core.ui.appId, { '@extends': '@return()', '@value': '${core:pane-id[].core:count()}' }, new Map(), { workspace })).result
    expect([await count(one!), await count(two!)]).toEqual([2, 2])
  })

  it('a device-wide local field is the device\'s: set within one workspace, read the same in every other', async () => {
    const core = await createTracked()
    await core.ui.app(size)
    await core.dataset.runStep(core.ui.appId, { '@extends': 'add_pane()' })
    const [one, two] = (await core.ui.panes()).panes.map((pane) => pane.workspace!)
    const kind = await core.dataset.create('core:widget', { '@name': 'Pinned', '@fields': { pinned: { '@extends': 'core:boolean', '@local': true, '@device_wide': true, '@default': false } } }, { as: 'definition' })
    const thing = await core.dataset.create(kind.id, {})
    const pinned = async (workspace: string | undefined) =>
      (await core.dataset.runStep(thing.id, { '@extends': '@return()', '@value': '${pinned}' }, new Map(), workspace === undefined ? {} : { workspace })).result
    await core.dataset.runStep(thing.id, { '@extends': '@set_local()', '@neuron': thing.id, '@values': { pinned: true } }, new Map(), { workspace: one! })
    expect([await pinned(one), await pinned(two), await pinned(undefined)]).toEqual([true, true, true])
  })

  it('closing a tab forgets its workspace and every local value kept within it', async () => {
    const core = await createTracked()
    await core.ui.app(size)
    const pane = (await core.ui.panes()).pane!
    await core.dataset.runStep(pane, { '@extends': 'add_tab()' })
    const tab = (await core.ui.panes()).panes[0]!.tabs[1]!
    const home = await homeOf(core)
    await core.dataset.runStep(home, { '@extends': '@set_local()', '@neuron': home, '@values': { '@field_form_hidden': false } }, new Map(), { workspace: tab.workspace })
    const hidden = async () => (await core.dataset.runStep(home, { '@extends': '@return()', '@value': '${@field_form_hidden}' }, new Map(), { workspace: tab.workspace })).result
    expect(await hidden()).toBe(false)
    await core.dataset.runStep(pane, { '@extends': 'close_tab()', tab: tab.id })
    expect(await core.dataset.read(tab.workspace)).toBeUndefined()
    // nothing is left of it: read within its id again, the field has its default
    expect(await hidden()).toBe(true)
  })
})

describe('dataset.md DS-23.31, DS-29.15, DS-29.16: the app, its panes and their tabs', () => {
  const size = { width: 80, height: 50 }
  type Tab = { id: string; workspace: string; name: string; selected: boolean }
  const bars = async (core: Core) => all((await core.ui.app(size)).element).filter((one) => one.ui === 'core:ui-tabs').map((one) => one.attributes['@tabs'] as Tab[])
  it('a new dataset has one pane with one tab, on a local workspace made for this device, which shows its start page', async () => {
    const core = await createTracked()
    // the template writes the app and its home, and no pane, tab or workspace: each device makes its own (DS-28.6)
    expect((await core.dataset.readAll()).some((one) => ['core:pane', 'core:tab', 'core:workspace'].includes(one.extends))).toBe(false)
    const app = (await core.ui.app(size)).element
    const { panes, pane, workspace } = await core.ui.panes()
    expect(panes).toHaveLength(1)
    expect(panes[0]!.tabs).toHaveLength(1)
    expect([pane, workspace]).toEqual([panes[0]!.id, panes[0]!.tabs[0]!.workspace])
    // from md, the frame is a row: the sidebar, closed here, so taking no space, and the main column, filling it
    expect(app.layout?.x_tracks).toEqual(['fill'])
    // the main column: the panes, filling it, and over them at the bottom left, where scrolling never moves it, the
    // button that opens the sidebar; below md, it stands in a line of 2.5 rem on top instead
    const main = app.children.find((child) => child.key === 'main')!
    expect(main.layout?.y_tracks).toEqual(['fill'])
    expect(main.fixed?.map((one) => one.key)).toEqual(['menu'])
    expect(main.layout?.fixed['menu']).toEqual({ x: 0, y: 11, x_span: 2, y_span: 1 })
    const narrowMain = (await core.ui.app({ width: 30, height: 40 })).element
    expect([narrowMain.layout?.y_tracks, narrowMain.children.map((one) => one.key)]).toEqual([[2, 'fill'], ['top', 'panes']])
    expect(main.children.find((child) => child.key === 'panes')?.layout?.children).toEqual({ pane_0: { x: 0, y: 0, x_span: 1, y_span: 1 } })
    // the pane: with one tab, no tab bar, and the workspace it shows filling it
    const shownPane = all(app).find((one) => one.thing?.kind === 'neuron' && one.thing.id === pane && one.key === 'core:ui')
    expect(shownPane?.layout?.y_tracks).toEqual(['fill'])
    expect(await bars(core)).toEqual([])
    // the workspace's panel: its breadcrumb, hidden with nothing open, and what it shows filling the rest (DS-23.32)
    const panel = all(app).find((one) => one.thing?.kind === 'neuron' && one.thing.id === workspace && one.key === 'core:ui')
    expect(panel?.layout?.y_tracks).toEqual(['fill'])
    // never wider than 48 rem, centered: its breadcrumb and what it shows in one column (DS-23.32, DS-23.64)
    expect(panel?.attributes['@max_width']).toBe(48)
    // with nothing open, its start page: the app's, its title as large and bold as a widget's (DS-23.32)
    const start = await shown(core)
    expect(start).toMatchObject({ ui: 'core:ui-start', thing: { kind: 'neuron', id: core.ui.appId }, attributes: { '@padding': 'x', '@scroll_y': true } })
    expect(all(start).find((one) => one.ui === 'core:ui-text')?.attributes).toMatchObject({ '@text': 'Minderal', '@font_size': 1.75, '@font_weight': 'bold' })
    expect(all(start).filter((one) => one.ui === 'core:ui-text' && /^[A-Z]+$/.test(one.attributes['@text'] as string)).map((one) => one.attributes['@text'])).toEqual(['FAVORITES', 'NEW'])
    // New of each ready-made kind, which makes one of no folder and opens it
    // its lists' rows, read a page at a time
    const rows: Element[] = []
    for (const list of all(start).filter((one) => one.ui === 'core:ui-grid-list' && one.items !== undefined)) {
      const read = await core.ui.items(list.items!.address, {}, { width: 80, height: 46 })
      if ('items' in read) rows.push(...read.items.map((item) => item.element))
    }
    const rowOf = (text: string) => rows.find((one) => all(one).some((inner) => inner.attributes['@text'] === text))!
    expect(rowOf('New Note')).toBeDefined()
    expect((await core.ui.run(rowOf('New Note').attributes['@click'] as never)).ok).toBe(true)
    const made = (await core.dataset.read(workspace!))?.values['core:data-neuron-id']?.value as string
    expect((await core.dataset.read(made))?.extends).toBe('core:widget-note')
    expect(await core.dataset.listsOf(made)).toEqual([])
    await core.dataset.runStep(workspace!, { '@extends': '@navigate()', '@router': workspace!, '@neuron': null })
    // its favorites, Home among them, each opened where it stands
    expect((await core.ui.run(rowOf('Home').attributes['@click'] as never)).ok).toBe(true)
    // what it shows lays itself out: a widget's top bar of 3.5 rem with its title, larger and bold, and the kinds it is,
    // a folder, as chips under its name (DS-23.56, DS-23.57, DS-28.14), and its content with the standard padding, which scrolls down (DS-26.19)
    const view = await shown(core)
    expect(view.layout?.y_tracks).toEqual([3.5, 'fill'])
    // its title is its icon, then its name, Home (DS-26.19, DS-23.57, DS-28.6)
    expect((await titleOf(core))?.attributes).toMatchObject({ '@text': 'Home', '@font_size': 1.75, '@font_weight': 'bold' })
    expect(all(view.children.find((one) => one.key === 'top')!).find((one) => one.ui === 'core:ui-icon')?.attributes['@icon']).toBe('folder')
    expect(view.children.find((one) => one.key === 'content')?.attributes).toMatchObject({ '@padding': 'x', '@scroll_y': true })
    // Home, a widget list with no padding of its own (DS-28.5)
    const home = await homeOf(core)
    // its icon is a folder's, as it sets none of its own (DS-23.58, DS-28.6)
    expect((await core.dataset.read(home))?.values['@icon']?.value).toBe('folder')
    expect(await shown(core)).toMatchObject({ ui: 'core:ui-grid', thing: { kind: 'neuron', id: home }, attributes: { '@padding': 'none' } })
    const other = await core.dataset.create('core:list', {})
    await core.dataset.runStep(workspace!, { '@extends': '@navigate()', '@router': workspace!, '@neuron': other.id })
    expect((await shown(core)).thing).toEqual({ kind: 'neuron', id: other.id })
    // null goes back to the start page
    await core.dataset.runStep(workspace!, { '@extends': '@navigate()', '@router': workspace!, '@neuron': null })
    expect((await shown(core)).thing).toEqual({ kind: 'neuron', id: core.ui.appId })
  })

  it("a pane's add_tab opens a tab on a new workspace at its start page and shows it; choosing one shows it; close_tab forgets it, down to 1", async () => {
    const core = await createTracked()
    await core.ui.app(size)
    const pane = (await core.ui.panes()).pane!
    const run = async (step: Json) => expect((await core.dataset.runStep(pane, step)).ok).toBe(true)
    const tabsOf = async () => (await core.ui.panes()).panes[0]!
    const first = (await tabsOf()).tabs[0]!
    await run({ '@extends': 'add_tab()' })
    const { tabs, workspace } = await tabsOf()
    expect(tabs).toHaveLength(2)
    // with two, the pane shows its tab bar, 2 rem, above the workspace it shows
    const shownPane = all((await core.ui.app(size)).element).find((one) => one.thing?.kind === 'neuron' && one.thing.id === pane && one.key === 'core:ui')
    expect(shownPane?.layout?.y_tracks).toEqual([2, 'fill'])
    // a start page is called by the app's title, with no icon (DS-23.32)
    expect((await bars(core))[0]![0]).toEqual({ id: first.id, workspace: first.workspace, name: 'Minderal', selected: false })
    expect(workspace).toBe(tabs[1]!.workspace)
    // a new workspace shows nothing: its start page (DS-23.32)
    expect((await core.dataset.read(tabs[1]!.workspace))?.values['core:data-neuron-id']?.value).toBeNull()
    // each tab is named by what its workspace shows; the one shown is marked
    const list = await addWidget(core, await homeOf(core), 'core:widget-folder')
    await core.dataset.runStep(tabs[1]!.workspace, { '@extends': '@navigate()', '@router': tabs[1]!.workspace, '@neuron': list })
    expect((await bars(core))[0]!.map((tab) => [tab.name, tab.selected])).toEqual([['Minderal', false], ['Unnamed', true]])
    expect((await titleOf(core))?.attributes['@placeholder']).toBe('Unnamed')
    // choosing a tab is setting the workspace its pane shows
    await run({ '@extends': '@set_local()', '@neuron': pane, '@values': { 'core:workspace-id': first.workspace } })
    expect((await bars(core))[0]!.map((tab) => tab.selected)).toEqual([true, false])
    expect((await shown(core)).thing).toEqual({ kind: 'neuron', id: core.ui.appId })
    // closing the one shown shows the first; it and its workspace are forgotten
    await run({ '@extends': '@set_local()', '@neuron': pane, '@values': { 'core:workspace-id': tabs[1]!.workspace } })
    await run({ '@extends': 'close_tab()', tab: tabs[1]!.id })
    expect(await tabsOf()).toMatchObject({ tabs: [first], workspace: first.workspace })
    expect(await bars(core)).toEqual([])
    expect(await core.dataset.read(tabs[1]!.workspace)).toBeUndefined()
    expect(await core.dataset.read(tabs[1]!.id)).toBeUndefined()
    // the last tab stays
    const last = await core.dataset.runStep(pane, { '@extends': 'close_tab()', tab: first.id })
    expect([last.ok, last.skipped]).toEqual([true, []])
    expect((await tabsOf()).tabs).toEqual([first])
  })

  it('add_pane and remove_pane keep 1 to 4 panes, last in and first out, each new one in focus; the layout follows their count', async () => {
    const core = await createTracked()
    const run = async (step: string) => expect((await core.dataset.runStep(core.ui.appId, { '@extends': step })).ok).toBe(true)
    const panesOf = async () => all((await core.ui.app(size)).element).find((child) => child.key === 'panes')
    const cells = async () => (await panesOf())?.layout?.children
    await core.ui.app(size)
    const first = (await core.ui.panes()).panes[0]!
    await run('add_pane()')
    // two side by side, their line one a person may drag (DS-23.59), the new one in focus with its own tab on the home
    expect(await cells()).toEqual({ pane_0: { x: 0, y: 0, x_span: 1, y_span: 1 }, pane_1: { x: 1, y: 0, x_span: 1, y_span: 1 } })
    expect((await panesOf())?.attributes['@resizable']).toBe(true)
    const state = await core.ui.panes()
    expect(state.pane).toBe(state.panes[1]!.id)
    // with more than one pane, each shows its tab bar, though it has one tab (DS-29.16)
    expect((await bars(core)).map((tabs) => tabs.length)).toEqual([1, 1])
    await run('add_pane()')
    // one over two
    expect(await cells()).toEqual({ pane_0: { x: 0, y: 0, x_span: 2, y_span: 1 }, pane_1: { x: 0, y: 1, x_span: 1, y_span: 1 }, pane_2: { x: 1, y: 1, x_span: 1, y_span: 1 } })
    await run('add_pane()')
    await run('add_pane()')
    // two over two, and no fifth
    expect((await core.ui.panes()).panes).toHaveLength(4)
    expect(Object.keys((await cells()) ?? {})).toEqual(['pane_0', 'pane_1', 'pane_2', 'pane_3'])
    const last = (await core.ui.panes()).panes[3]!
    await core.dataset.runStep(last.id, { '@extends': 'add_tab()' })
    const lastTabs = (await core.ui.panes()).panes[3]!.tabs
    await run('remove_pane()')
    // the last is taken away and forgotten on this device, with its tabs and their workspaces; the focus goes to the first
    expect((await core.ui.panes()).panes).toHaveLength(3)
    expect(await core.dataset.read(last.id)).toBeUndefined()
    for (const tab of lastTabs) expect([await core.dataset.read(tab.id), await core.dataset.read(tab.workspace)]).toEqual([undefined, undefined])
    expect((await core.ui.panes()).pane).toBe(first.id)
    for (let index = 0; index < 4; index += 1) await run('remove_pane()')
    expect((await core.ui.panes()).panes.map((pane) => pane.id)).toEqual([first.id])
    // one pane with one tab: no tab bar again
    expect(await bars(core)).toEqual([])
  })

  it('close_pane takes a pane away and forgets it, with its tabs and their workspaces, down to 1; the focus goes to one still there', async () => {
    const core = await createTracked()
    await core.ui.app(size)
    const first = (await core.ui.panes()).panes[0]!
    expect((await core.dataset.runStep(core.ui.appId, { '@extends': 'add_pane()' })).ok).toBe(true)
    expect((await core.dataset.runStep(core.ui.appId, { '@extends': 'add_pane()' })).ok).toBe(true)
    const middle = (await core.ui.panes()).panes[1]!
    expect((await core.dataset.runStep(core.ui.appId, { '@extends': '@set_local()', '@neuron': core.ui.appId, '@values': { 'core:pane-id': middle.id } })).ok).toBe(true)
    expect((await core.dataset.runStep(core.ui.appId, { '@extends': 'close_pane()', pane: middle.id } as never)).ok).toBe(true)
    const state = await core.ui.panes()
    expect(state.panes.map((pane) => pane.id)).not.toContain(middle.id)
    expect(state.panes).toHaveLength(2)
    expect([await core.dataset.read(middle.id), await core.dataset.read(middle.tabs[0]!.id), await core.dataset.read(middle.tabs[0]!.workspace)]).toEqual([undefined, undefined, undefined])
    expect(state.pane).toBe(first.id)
    // down to 1: the last pane stays, and shows no tab bar
    for (const pane of state.panes) await core.dataset.runStep(core.ui.appId, { '@extends': 'close_pane()', pane: pane.id } as never)
    expect((await core.ui.panes()).panes).toHaveLength(1)
    expect(await bars(core)).toEqual([])
  })

  it('DS-23.31, DS-29.11: opening a neuron from the sidebar makes its breadcrumb anew, traced from the outermost folder holding it, whatever way the workspace went', async () => {
    const core = await createTracked()
    const app = core.ui.appId
    const home = await homeOf(core)
    const inner = await addWidget(core, home, 'core:widget-folder')
    const nested = await addWidget(core, inner, 'core:widget-note')
    const elsewhere = await addWidget(core, home, 'core:widget-note')
    await core.ui.app(size)
    const workspace = async () => (await core.ui.panes()).workspace!
    const crumbs = async () => ((await core.dataset.read(await workspace()))?.values['core:breadcrumb']?.value as { id: string }[]).map((one) => one.id)
    // the workspace went somewhere else first
    await core.dataset.runStep(await workspace(), { '@extends': '@navigate()', '@router': await workspace(), '@neuron': elsewhere })
    expect(await crumbs()).toEqual([elsewhere])
    // opened from the sidebar: from Home, which nothing holds but the favorites, down to it, through the lists that hold it
    expect((await core.dataset.runStep(app, { '@extends': 'open()', neuron: nested })).ok).toBe(true)
    expect(await crumbs()).toEqual([home, inner, nested])
    // and on a new tab, the same
    expect((await core.dataset.runStep(app, { '@extends': 'open_in_tab()', neuron: nested })).ok).toBe(true)
    expect(await crumbs()).toEqual([home, inner, nested])
    // a widget of no folder: itself alone
    const loose = await core.dataset.create('core:widget-note', { '@shaped': true })
    expect((await core.dataset.runStep(app, { '@extends': 'open()', neuron: loose.id })).ok).toBe(true)
    expect(await crumbs()).toEqual([loose.id])
  })

  it('the sidebar: closed until the menu opens it; the settings of this device and the favorites, each opened in the workspace in focus, on a new tab or on a new pane', async () => {
    const core = await createTracked()
    const app = core.ui.appId
    const frameAt = async (width: number) => (await core.ui.app({ width, height: 40 })).element
    const sidebar = async (width: number) => {
      const frame = await frameAt(width)
      return [...frame.children, ...(frame.fixed ?? [])].find((one) => one.key === 'sidebar')
    }
    // closed: no sidebar, and the menu at the start of the top line opens it (DS-23.31)
    expect(await sidebar(80)).toBeUndefined()
    const menu = buttonOf((await core.ui.app(size)).element, '')
    expect(menu.attributes['@icon']).toBe('menu')
    expect((await core.ui.run(menu.attributes['@click'] ?? null)).ok).toBe(true)
    // from md, a column of the frame, 14 rem, beside the main column, which takes the rest; below md, over all of it
    expect([(await sidebar(80))?.space?.width, (await sidebar(48))?.space?.width, (await sidebar(30))?.space?.width]).toEqual([14, 14, 30])
    expect((await frameAt(80)).layout?.x_tracks).toEqual([14, 'fill'])
    expect(((await frameAt(30)).fixed ?? []).map((one) => one.key)).toEqual(['sidebar'])
    const open = (await sidebar(80))!
    expect(all(open).filter((one) => ['core:ui-zoom', 'core:ui-theme-switch'].includes(one.ui ?? '')).map((one) => [one.ui, one.attributes['@direction'] ?? null])).toEqual([
      ['core:ui-zoom', 'out'],
      ['core:ui-zoom', 'in'],
      ['core:ui-theme-switch', null],
    ])
    // the favorites hold the home (DS-28.8); each row opens it, and its buttons open it on a new tab or a new pane
    const home = await homeOf(core)
    const list = all(open).find((one) => one.items !== undefined)!
    const rows = (await core.ui.items(list.items!.address, {}, { width: 20, height: 40 })).items
    expect(rows).toHaveLength(1)
    const row = rows[0]!.element
    expect(row.attributes['@click']).toMatchObject({ '@run': { '@extends': 'open()' } })
    // a favorite that is no widget, with no @icon, as the cluster's neuron: no icon, and nothing refused
    const plain = await core.dataset.create('core:neuron', {})
    const kept = (await core.dataset.read((await core.dataset.read(app))?.stored['core:widget-favorites'] as string))?.stored['core:list'] as string
    expect((await core.dataset.runStep(kept, { '@extends': '@add()', '@item': plain.id })).ok).toBe(true)
    const both = (await core.ui.items(list.items!.address, {}, { width: 20, height: 40 })).items
    expect(both).toHaveLength(2)
    expect(both.flatMap((one) => all(one.element)).flatMap((one) => [...(one.error ?? []), ...one.left_out])).toEqual([])
    const iconOf = (index: number) => all(both[index]!.element).find((one) => one.ui === 'core:ui-icon')?.attributes['@icon']
    // the home first, a favorite added later after it (DS-28.6, DS-22.6)
    expect([iconOf(0), iconOf(1)]).toEqual(['folder', null])
    await core.dataset.runStep(kept, { '@extends': '@remove()', '@item': plain.id })
    // its name, a step smaller than the rest, and nothing in it refused
    expect(all(row).find((one) => one.ui === 'core:ui-title-input')?.attributes['@font_size']).toBe(0.75)
    expect(all(row).flatMap((one) => one.error ?? [])).toEqual([])
    // icon buttons, with no border (DS-23.66): the tab icon alone, and + and the pane icon
    expect(all(row).filter((one) => one.ui === 'core:ui-icon-button').map((one) => [one.attributes['@text'], one.attributes['@icon'], (one.attributes['@click'] as { '@run': { '@extends': string } })['@run']['@extends']])).toEqual([
      ['', 'tab', 'open_in_tab()'],
      ['+', 'pane', 'open_in_pane()'],
    ])
    // the workspace in focus is a local value of the app, which the core keeps (DS-23.31)
    const focused = async () => (await core.dataset.read(app))?.values['core:workspace-id']?.value
    const shows = async (workspace: unknown) => (await core.dataset.read(workspace as string))?.values['core:data-neuron-id']?.value ?? null
    expect(await focused()).toBe((await core.ui.panes()).workspace)
    const note = await core.dataset.create('core:widget-note', { text: 'Hi' })
    expect((await core.dataset.runStep(app, { '@extends': 'open()', neuron: note.id })).ok).toBe(true)
    expect(await shows(await focused())).toBe(note.id)
    expect((await core.dataset.runStep(app, { '@extends': 'open_in_tab()', neuron: home })).ok).toBe(true)
    const tabbed = await core.ui.panes()
    expect([tabbed.panes[0]!.tabs.length, await focused()]).toEqual([2, tabbed.panes[0]!.tabs[1]!.workspace])
    expect(await shows(await focused())).toBe(home)
    expect((await core.dataset.runStep(app, { '@extends': 'open_in_pane()', neuron: note.id })).ok).toBe(true)
    const split = await core.ui.panes()
    expect([split.panes.length, split.pane, await focused()]).toEqual([2, split.panes[1]!.id, split.panes[1]!.workspace])
    expect(await shows(await focused())).toBe(note.id)
    // the close button closes it again
    const close = all((await sidebar(80))!).find((one) => one.ui === 'core:ui-icon-button' && one.attributes['@icon'] === 'times')!
    expect((await core.ui.run(close.attributes['@click'] ?? null)).ok).toBe(true)
    expect(await sidebar(80)).toBeUndefined()
  })

  it("a tab showing a kind's table is called as its crumb is, with the kind's icon", async () => {
    const core = await createTracked()
    await core.dataset.create('core:widget-note', { '@name': 'Milk' })
    // two tabs, so the pane shows its tab bar; the one in focus shows the table
    const { pane } = await core.ui.panes()
    await core.dataset.runStep(pane!, { '@extends': 'add_tab()' } as never)
    expect((await core.dataset.runStep(core.ui.appId, { '@extends': 'open_kind()', kind: 'core:widget-note' })).ok).toBe(true)
    expect((await bars(core))[0]!.map((one) => [one.name, (one as Tab & { icon?: string }).icon])).toEqual([['Note Table', 'note'], ['Minderal', undefined]])
  })

  it('with no pane or tab it can use, the app gets one on the home', async () => {
    const core = await createTracked()
    await core.ui.app(size)
    const { panes } = await core.ui.panes()
    // a tab whose workspace this device no longer keeps is dropped, and a pane with no tab left gets a new one
    await core.dataset.runStep(panes[0]!.tabs[0]!.workspace, { '@extends': '@delete()' })
    const again = await core.ui.panes()
    expect(again.panes[0]!.tabs).toHaveLength(1)
    expect(again.panes[0]!.tabs[0]!.id).not.toBe(panes[0]!.tabs[0]!.id)
    expect(again.workspace).toBe(again.panes[0]!.tabs[0]!.workspace)
    // with no pane left, the app gets one
    await core.dataset.runStep(again.pane!, { '@extends': '@delete()' })
    const last = await core.ui.panes()
    expect(last.panes).toHaveLength(1)
    expect(last.pane).not.toBe(again.pane)
  })
})

describe('dataset.md DS-16.22, DS-23.57, DS-29.9: the title follows the router', () => {
  it("the app's title is a title input of the @name of the neuron its router shows, its default or what this device chose", async () => {
    const core = await createTracked()
    const title = async () => titleOf(core)
    const router = await workspaceOf(core)
    const home = await homeOf(core)
    // Home is named Home (DS-16.11, DS-28.6), and the title edits that name
    await core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@neuron': home })
    const first = await title()
    expect(first?.attributes['@text']).toBe('Home')
    expect(first?.attributes['@font_weight']).toBe('bold')
    expect(first?.edits).toEqual({ neuron: home, field: '@name' })
    const named = await core.dataset.create('core:widget', { '@name': 'Groceries' })
    await core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@neuron': named.id })
    expect((await title())?.attributes['@text']).toBe('Groceries')
  })

  it('a neuron with no name shows the name of the nearest named definition in its chain, which is not its value', async () => {
    const core = await createTracked()
    const title = async () => titleOf(core)
    const router = await workspaceOf(core)
    const show = async (definition: string) => {
      const made = await core.dataset.create(definition, {})
      await core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@neuron': made.id })
      const shown = await title()
      // only a widget has a title, its name to edit (DS-28.1, DS-26.19): any other neuron lays itself out
      if (definition === 'core:neuron') return shown === undefined ? null : 'a title'
      expect(shown?.attributes['@text']).toBe('')
      expect(shown?.edits).toEqual({ neuron: made.id, field: '@name' })
      return shown?.attributes['@placeholder']
    }
    // DS-28.1: a widget with no name reads "Unnamed", whatever its kind, the dataset's own too
    expect(await show('core:widget-folder')).toBe('Unnamed')
    expect(await show('core:widget-checklist')).toBe('Unnamed')
    expect(await show('core:widget')).toBe('Unnamed')
    const own = await core.dataset.create('core:widget-folder', { '@fields': { aisle: { '@extends': 'core:string', '@nullable': true } } }, definition)
    expect(await show(own.id)).toBe('Unnamed')
    // a neuron that is no widget has no title
    expect(await show('core:neuron')).toBeNull()
  })
})

describe('dataset.md DS-29.10: the breadcrumb', () => {
  const size = { width: 80, height: 50 }
  const crumbsOf = async (core: Core) => all((await core.ui.app(size)).element).find((one) => one.ui === 'core:ui-breadcrumb')?.attributes['@crumbs'] as { id: string; name: string; query?: Json }[] | undefined
  const names = async (core: Core) => (await crumbsOf(core))?.map((one) => one.name)
  const setUp = async (options: Parameters<typeof createTracked>[0] = {}) => {
    const core = await createTracked(options)
    const router = await workspaceOf(core)
    const go = async (neuron: string | null) => {
      const run = await core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@neuron': neuron })
      expect(run.ok, JSON.stringify(run.failed)).toBe(true)
    }
    const widget = async (name: string | null, definition = 'core:widget-folder') => (await core.dataset.create(definition, name === null ? {} : { '@name': name })).id
    return { core, router, go, widget }
  }

  it('DS-29.7, DS-23.32: a router shows a query, its values bound where the step stands; its crumb leads back to it from a neuron opened from it', async () => {
    const { core, router, go } = await setUp()
    const note = (await core.dataset.create('core:widget-note', { '@name': 'Milk' })).id
    // a step that names the definition by a path, as the sidebar's does: bound where it stands
    const asked = await core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@query': { '@extends': 'core:query-of-kind', '@from': '${kind}' } } as never, new Map([['kind', { kind: 'value', value: 'core:widget-note', type: 'core:def-id' }]]) as never)
    expect([asked.ok, asked.skipped], JSON.stringify(asked.skipped)).toEqual([true, []])
    const query = { '@extends': 'core:query-of-kind', '@from': 'core:widget-note' }
    const values = (await core.dataset.read(router))?.values
    // it keeps the query's crumb, alone, so hidden (DS-29.10)
    expect(values?.['@query']?.value).toEqual(query)
    expect(values?.['core:breadcrumb']?.value).toEqual([{ query: JSON.stringify(query), name: 'Note Table' }])
    expect(await crumbsOf(core)).toBeUndefined()
    // a neuron opened from it: after its crumb; the query no longer shown
    await go(note)
    expect(await crumbsOf(core)).toEqual([{ query, name: 'Note Table' }, expect.objectContaining({ name: 'Milk' })])
    expect((await core.dataset.read(router))?.values['@query']?.value ?? null).toBeNull()
    // the query again, from its crumb: cut there
    const back = await core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@query': (await crumbsOf(core))![0]!.query } as never)
    expect(back.ok).toBe(true)
    expect((await core.dataset.read(router))?.values['core:breadcrumb']?.value).toEqual([{ query: JSON.stringify(query), name: 'Note Table' }])
    // a list query is not one a router shows
    const list = await core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@query': { '@extends': 'core:query-list', '@from': '${core:neuron-id()}' } } as never)
    expect(list.ok).toBe(false)
  })

  it('DS-26.23, DS-23.79: a router that shows a query draws it as a view: "Table", the kind and how many, then a row for each, the newest first, which opens it', async () => {
    const { core, router } = await setUp()
    const milk = (await core.dataset.create('core:widget-note', { '@name': 'Milk' })).id
    const eggs = (await core.dataset.create('core:widget-note', { '@name': 'Eggs' })).id
    await core.dataset.create('core:widget-folder', { '@name': 'Not a note' })
    expect((await core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@query': { '@extends': 'core:query-of-kind', '@from': 'core:widget-note' } } as never)).ok).toBe(true)
    // the frame and the parts it holds
    const frame = (await core.ui.app(size)).element
    const parts = [frame]
    for (const one of all(frame).filter((element) => element.content !== undefined)) parts.push((await core.ui.content(one.content!, null, { width: 80, height: 46 })).element)
    const app = { ...frame, children: parts } as typeof frame
    expect(all(app).find((one) => one.ui === 'core:ui-query-title')?.attributes['@text']).toBe('Table · Note · 2 total')
    // New and the kind's name: a note of no folder, opened here, which the table then lists
    const newNote = all(app).find((one) => one.ui === 'core:ui-text-button' && one.attributes['@text'] === 'New Note')!
    expect(newNote).toBeDefined()
    // no router element: the query's view is drawn in its place, its rows read a page at a time
    const pages: { items: { element: { thing?: unknown; attributes: Record<string, unknown> } }[] }[] = []
    for (const list of all(app).filter((one) => one.ui === 'core:ui-grid-list' && one.items !== undefined)) {
      const read = await core.ui.items(list.items!.address, {}, { width: 80, height: 46 })
      if ('items' in read) pages.push(read as never)
    }
    const ids = pages.map((one) => one.items.map((item) => (item.element.thing as { id: string }).id))
    const page = pages[ids.findIndex((one) => one.includes(milk))]!
    expect(ids.find((one) => one.includes(milk))).toEqual([eggs, milk])
    // a row opens its neuron, after the query's crumb
    const row = page.items[0]!.element
    expect(row.attributes['@click']).toEqual({ '@open': eggs })
    // opened as a core UI opens it (DS-23.24)
    expect((await core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@neuron': eggs })).ok).toBe(true)
    expect(await names(core)).toEqual(['Note Table', 'Eggs'])
    expect((await core.ui.run(newNote.attributes['@click'] as never)).ok).toBe(true)
    const made = (await core.dataset.read(router))?.values['core:data-neuron-id']?.value as string
    expect((await core.dataset.read(made))?.stored).toMatchObject({ '@extends': 'core:widget-note', '@shaped': true })
    expect((await core.dataset.query({ '@extends': 'core:query-of-kind', '@from': 'core:widget-note' })).ids).toEqual([made, eggs, milk])
  })

  it('DS-29.7: showing something else hides what the router names in @navigate_hides: the preset editor over a workspace', async () => {
    const { core, router, go, widget } = await setUp()
    const hidden = async () => {
      const values = (await core.dataset.read(router))?.values
      return [values?.['@preset_hidden']?.value, values?.['@preset_field_hidden']?.value]
    }
    const open = async () => core.dataset.runStep(router, { '@extends': '@set_local()', '@neuron': router, '@values': { '@preset': 'core:widget-note', '@preset_hidden': false, '@preset_field_hidden': false } })
    await open()
    expect(await hidden()).toEqual([false, false])
    // to a neuron
    await go(await widget('Groceries'))
    expect(await hidden()).toEqual([true, true])
    // to a query
    await open()
    expect((await core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@query': { '@extends': 'core:query-of-kind', '@from': 'core:widget-note' } } as never)).ok).toBe(true)
    expect(await hidden()).toEqual([true, true])
  })

  it('DS-29.10: opened as a root, what is shown starts the breadcrumb, shown alone too; a neuron opened from it goes after it', async () => {
    const { core, router, go } = await setUp()
    const milk = (await core.dataset.create('core:widget-note', { '@name': 'Milk' })).id
    // as a preset's name in the sidebar opens its table
    expect((await core.dataset.runStep(core.ui.appId, { '@extends': 'open_kind()', kind: 'core:widget-note' })).ok).toBe(true)
    expect(await names(core)).toEqual(['Note Table'])
    await go(milk)
    expect(await names(core)).toEqual(['Note Table', 'Milk'])
    // back to it, from its crumb: the root again, alone
    const root = (await crumbsOf(core))![0]!.query
    expect((await core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@query': root } as never)).ok).toBe(true)
    expect(await names(core)).toEqual(['Note Table'])
    // nothing open: no breadcrumb
    await go(null)
    expect(await crumbsOf(core)).toBeUndefined()
  })

  it('is hidden with nothing open or one neuron, and shows from the second neuron on, each by what it is called', async () => {
    const { core, router, go, widget } = await setUp()
    const panel = async () => all((await core.ui.app(size)).element).find((one) => one.key === 'core:ui' && one.thing?.kind === 'neuron' && one.thing.id === router)?.layout?.y_tracks
    expect(await crumbsOf(core)).toBeUndefined()
    // hidden, its line takes no room in the top bar (DS-23.44)
    expect(await panel()).toEqual(['fill'])
    const groceries = await widget('Groceries')
    const plain = await widget(null, 'core:widget-note')
    // one neuron alone says what its title says
    await go(groceries)
    expect(await crumbsOf(core)).toBeUndefined()
    expect(await panel()).toEqual(['fill'])
    await go(plain)
    // a widget with no name reads "Unnamed" (DS-28.1)
    expect(await names(core)).toEqual(['Groceries', 'Unnamed'])
    // each crumb with its icon (DS-23.58): a folder's, a note's
    expect((await crumbsOf(core))?.map((one) => (one as { icon?: string }).icon)).toEqual(['folder', 'note'])
    expect(await panel()).toEqual([1.5, 'fill'])
    // the router keeps the neurons it went through, with what each was called
    expect((await core.dataset.read(router))?.values['core:breadcrumb']?.value).toEqual([
      { id: groceries, name: 'Groceries' },
      { id: plain, name: 'Unnamed' },
    ])
    // what a crumb shows is what its neuron is called now
    await core.dataset.update(groceries, (await core.dataset.read(groceries))!.rev, { '@name': 'Shopping' })
    expect(await names(core)).toEqual(['Shopping', 'Unnamed'])
  })

  it('going to a neuron it holds cuts it there; null clears it; it follows where a person went, not relations', async () => {
    const { core, router, go, widget } = await setUp()
    const [a, b, c] = [await widget('A'), await widget('B'), await widget('C')]
    await go(a)
    await go(b)
    await go(c)
    expect(await names(core)).toEqual(['A', 'B', 'C'])
    await go(b)
    expect(await names(core)).toEqual(['A', 'B'])
    // B is held by no one, and A holds C: the breadcrumb is where this device went
    const run = await core.dataset.runStep(a, { '@extends': 'add_widget()' })
    expect(run.ok).toBe(true)
    await go(c)
    expect(await names(core)).toEqual(['A', 'B', 'C'])
    // Home is a folder like any other: a crumb after them
    const home = await homeOf(core)
    await go(home)
    expect(await names(core)).toEqual(['A', 'B', 'C', 'Home'])
    await go(null)
    expect((await core.dataset.read(router))?.values['core:data-neuron-id']?.value).toBeNull()
    expect((await core.dataset.read(router))?.values['core:breadcrumb']?.value).toEqual([])
    expect(await crumbsOf(core)).toBeUndefined()
  })

  it('DS-29.11: a neuron opened with @trace gets its way down from the outermost that holds it, through what holds what, or else stands alone', async () => {
    const { core, router, go } = await setUp()
    const home = await homeOf(core)
    const trace = async (neuron: string) => {
      const run = await core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@neuron': neuron, '@trace': true })
      expect(run.ok, JSON.stringify(run.failed)).toBe(true)
      return names(core)
    }
    const outer = await addWidget(core, home, 'core:widget-folder')
    const inner = await addWidget(core, outer, 'core:widget-folder')
    const note = await addWidget(core, inner, 'core:widget-note')
    await core.dataset.update(outer, (await core.dataset.read(outer))!.rev, { '@name': 'Outer' })
    // through the lists that hold each widget, and the widget lists that hold those lists
    expect(await trace(note)).toEqual(['Home', 'Outer', 'Unnamed', 'Unnamed'])
    // a checklist holds its tasks by a relation to its own list
    const checklist = await addWidget(core, home, 'core:widget-checklist')
    expect((await core.dataset.runStep(checklist, { '@extends': 'add_task()' })).ok).toBe(true)
    const tasks = (await core.dataset.read(checklist))?.stored.tasks as string
    const entry = (await core.dataset.children(tasks, {})).items[0]!.id
    const task = (await core.dataset.read(entry))?.stored['@item'] as string
    expect(await trace(task)).toEqual(['Home', 'Unnamed', 'Unnamed'])
    // held by nothing: the neuron alone, so no breadcrumb shows
    const loose = (await core.dataset.create('core:widget-note', {})).id
    expect(await trace(loose)).toBeUndefined()
    expect((await core.dataset.read(router))?.values['core:breadcrumb']?.value).toEqual([{ id: loose, name: 'Unnamed' }])
    // held by a widget of no folder: from it
    const top = await core.dataset.create('core:widget-folder', { '@name': 'Top' })
    const held = await addWidget(core, top.id, 'core:widget-note')
    expect(await trace(held)).toEqual(['Top', 'Unnamed'])
    // what the breadcrumb holds already is cut, as any navigation does, never traced (DS-29.10)
    await go(null)
    await go(note)
    await go(outer)
    await go(inner)
    expect(await trace(outer)).toEqual(['Unnamed', 'Outer'])
  })

  it('a reopened app resumes at its page and breadcrumb; when its page is gone, at its start page with none', async () => {
    const home = freshHome()
    const { core, router, go, widget } = await setUp({ home })
    const [a, b] = [await widget('A'), await widget('B')]
    await go(a)
    await go(b)
    await core.close()
    const again = track(await openDataset(core.datasetId, { home }))
    expect((await again.dataset.read(router))?.values['core:data-neuron-id']?.value).toBe(b)
    expect(await names(again)).toEqual(['A', 'B'])
    await again.dataset.delete(b, (await again.dataset.read(b))!.rev)
    await again.close()
    const last = track(await openDataset(core.datasetId, { home }))
    const read = await last.dataset.read(router)
    expect(read?.values['core:data-neuron-id']?.value).toBeNull()
    expect(read?.values['core:breadcrumb']?.value).toEqual([])
    expect(await crumbsOf(last)).toBeUndefined()
  })
})
