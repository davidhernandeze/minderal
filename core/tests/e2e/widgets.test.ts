import { type Core, type Element } from '@minderal/core'
import { describe, expect, it } from 'vitest'
import { createTracked } from '../support/datasets.js'
import { addWidget, all, buttonOf, fieldOf, iconButtonOf, go, homeOf, listKeys, shown, titleOf, workspaceOf } from '../support/frame.js'

/**
 * Widgets (dataset.md §28) and the definers that show them (DS-26.19 to DS-26.21): the home, a widget list; adding
 * widgets to it and fields to any widget; each widget's form; and the core's widgets.
 */

describe('dataset.md DS-28.1, DS-28.3, DS-28.4, DS-25.27: the core widgets', () => {
  it('widgets are leaves; a checklist makes its list of tasks the first time it adds one', async () => {
    const core = await createTracked()
    const data = core.dataset
    const checklist = await data.create('core:widget-checklist', { title: 'Trip' })
    expect(checklist.state).toBe('valid')
    expect(((await data.evaluate(checklist.id, 'core:chain()')) as unknown as { value: { value: string[] } }).value.value).not.toContain('core:list')
    expect((await data.run(checklist.id, 'add_task')).ok).toBe(true)
    expect((await data.run(checklist.id, 'add_task')).ok).toBe(true)
    const tasks = (await data.read(checklist.id))?.stored['tasks'] as string
    expect((await data.read(tasks))?.stored['@items_extend']).toBe('core:widget-task')
    const items = (await data.children(tasks)).items
    expect(items).toHaveLength(2)
    // each item is an entry of the list (DS-22.8), whose @item is the task
    const first = (await data.read(items[0]!.id))?.stored['@item'] as string
    const task = await data.read(first)
    expect([task?.stored['@extends'], task?.values['done']?.value]).toEqual(['core:widget-task', false])
  })

  it('every neuron converts to core:chain, the definitions of its chain', async () => {
    const core = await createTracked()
    const note = await core.dataset.create('core:widget-note', { text: 'Milk' })
    expect(((await core.dataset.evaluate(note.id, 'core:chain()')) as unknown as { value: { value: unknown } }).value.value).toEqual(['core:widget-note', 'core:widget-preset', 'core:widget', 'core:neuron'])
  })
})

describe('dataset.md DS-23.20, DS-28.5: the home', () => {
  it('DS-23.20, DS-28.1, DS-28.2, DS-28.5: the home draws each widget it holds as a row of its picture and its name, which the widget list says', async () => {
    const core = await createTracked()
    const router = await workspaceOf(core)
    const home = await homeOf(core)
    const items = (await core.dataset.read(home))?.stored['core:list'] as string
    const note = await core.dataset.create('core:widget-note', { text: 'Milk' })
    const run = await core.dataset.runStep(items, { '@extends': '@add()', '@item': note.id })
    expect(run.ok, JSON.stringify(run.failed)).toBe(true)
    await go(core, home)
    const list = all(await shown(core)).find((one) => one.items !== undefined)!
    const page = await core.ui.items(list.items!.address, {}, { width: 80, height: 46 })
    expect(page.error ?? null).toBeNull()
    const row = page.items[0]?.element
    // the row is the widget list's entry, reading the note, whatever entries the note has of its own
    expect(row).toMatchObject({ ui: 'core:ui-grid-row', thing: { kind: 'neuron', id: note.id }, attributes: { '@click': { '@open': note.id } } })
    // its picture, the note's by default, and its name, with the name of its kind while it has none (DS-23.57)
    expect(row?.children.map((one: Element) => [one.ui, one.attributes['@icon'] ?? one.attributes['@text']])).toEqual([['core:ui-icon', 'note'], ['core:ui-title-input', '']])
    expect(row?.children[1]).toMatchObject({ attributes: { '@placeholder': 'Unnamed', '@font_size': 1, '@font_weight': 'normal', '@disabled': true } })
    // shown, not edited: its name is edited where the widget is open
    expect(row?.children[1]?.edits).toBeUndefined()
  })
})

describe('dataset.md DS-28.5: adding widgets to the home', () => {
  it('DS-28.5, DS-28.9, DS-28.7, DS-25.28: + adds a widget to the home, not shaped yet, and opens it: its name open to write in, What is?, Skip and the ready-made kinds', async () => {
    const core = await createTracked()
    const size = { width: 40, height: 46 }
    const router = await workspaceOf(core)
    const home = await homeOf(core)
    const grid = async () => shown(core, { width: 40, height: 50 })
    const add = async () => {
      await core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@neuron': home })
      const run = await core.ui.run(iconButtonOf(await grid(), 'widget').attributes['@click'] as never)
      expect(run.ok, JSON.stringify(run.failed)).toBe(true)
      return run.result as unknown as string
    }
    await go(core, home)
    // + and the widget icon is an action of the widget, at the end of its title (DS-26.19)
    expect(listKeys(await grid())).toEqual(['items', 'new'])
    expect(iconButtonOf(await grid(), 'widget').attributes).toMatchObject({ '@text': '+', '@label': 'New widget' })
    const widget = await add()
    // the new widget is in the home's list, a ready-made one not shaped yet, and the workspace it was added from shows it (DS-29.7)
    const items = (await core.dataset.read(home))?.stored['core:list'] as string
    const entries = (await core.dataset.children(items, {})).items
    expect(entries).toHaveLength(1)
    expect((await core.dataset.read(entries[0]!.id))?.stored['@item']).toBe(widget)
    expect((await core.dataset.read(widget))?.stored).toMatchObject({ '@extends': 'core:widget-preset', '@shaped': false })
    expect((await grid()).thing).toEqual({ kind: 'neuron', id: widget })
    // its name, open to write in, "New widget" while it has none, with the widget icon
    const title = all(await grid()).find((one) => one.ui === 'core:ui-title-input')!
    expect(title.attributes).toMatchObject({ '@text': '', '@placeholder': 'Unnamed', '@open': true })
    expect(all(await grid()).find((one) => one.ui === 'core:ui-icon')?.attributes['@icon']).toBe('widget')
    expect(title.edits).toEqual({ neuron: widget, field: '@name' })
    // no fields to add while it is not shaped
    expect(all(await grid()).some((one) => one.ui === 'core:ui-text-button' && one.attributes['@text'] === 'Add field')).toBe(false)
    // What is?, then a flex: Skip first, then the ready-made kinds but the empty one, by name, each its icon and name
    expect(all(await grid()).some((one) => one.ui === 'core:ui-text' && one.attributes['@text'] === 'What is?')).toBe(true)
    const whatIs = async () => all(await grid()).find((one) => one.ui === 'core:ui-flex' && one.children.some((child) => child.key === 'skip'))
    const flex = (await whatIs())!
    expect(flex.children.map((one) => one.key)).toEqual(['skip', 'presets'])
    expect(flex.children[0]!.attributes['@text']).toBe('Skip')
    const kinds = async () => (await core.ui.items(all(await grid()).find((one) => one.items !== undefined)!.items!.address, {}, size)).items.map((one) => all(one.element).find((child) => child.ui === 'core:ui-button')!)
    expect((await kinds()).map((one) => [one.attributes['@text'], one.attributes['@icon']])).toEqual([
      ['Folder', 'folder'],
      ['Markdown', 'pencil'],
      ['Note', 'note'],
    ])
    // the dataset's own ready-made kinds too (DS-25.26)
    await core.dataset.create('core:widget-preset', { '@name': 'Recipe' }, { as: 'definition' })
    expect((await kinds()).map((one) => one.attributes['@text'])).toEqual(['Folder', 'Markdown', 'Note', 'Recipe'])
    // a person names it and presses Enter: it stays the empty widget, shaped, of that name, still open where it was,
    // and What is? is gone; its title no longer opens by itself
    await core.dataset.update(widget, (await core.dataset.read(widget))!.rev, { '@name': 'Groceries' })
    expect((await core.ui.run(title.attributes['@enter'] as never)).ok).toBe(true)
    expect((await core.dataset.read(widget))?.stored).toMatchObject({ '@extends': 'core:widget-preset', '@name': 'Groceries', '@shaped': true })
    expect((await grid()).thing).toEqual({ kind: 'neuron', id: widget })
    // shaped empty, it offers Add field, which it did not while it was not shaped (DS-28.7)
    expect(all(await grid()).some((one) => one.ui === 'core:ui-text-button' && one.attributes['@text'] === 'Add field')).toBe(true)
    expect(await whatIs()).toBeUndefined()
    expect(all(await grid()).find((one) => one.ui === 'core:ui-title-input')?.attributes['@open']).toBe(false)
    // Skip does the same
    const skipped = await add()
    expect((await core.ui.run((await whatIs())!.children[0]!.attributes['@click'] as never)).ok).toBe(true)
    expect((await core.dataset.read(skipped))?.stored).toMatchObject({ '@extends': 'core:widget-preset', '@shaped': true })
    // or a person adds another and chooses a kind: it becomes one of that kind, shaped, still open where it was
    const other = await add()
    const folder = (await kinds()).find((one) => one.attributes['@text'] === 'Folder')!
    const picked = await core.ui.run(folder.attributes['@click'] as never)
    expect(picked.ok, JSON.stringify(picked.failed)).toBe(true)
    expect((await core.dataset.read(other))?.stored).toMatchObject({ '@extends': 'core:widget-folder', '@shaped': true })
    expect((await grid()).thing).toEqual({ kind: 'neuron', id: other })
    // a definition's keys of @to, its chain's included: what the kinds read
    expect(await core.dataset.represent(widget, 'core:representation-keys')).toMatchObject({ ok: true, value: { value: expect.arrayContaining(['core:ui', 'core:string']) } })
    const plain = await core.dataset.create('core:neuron', {})
    expect(((await core.dataset.represent(plain.id, 'core:representation-keys')) as unknown as { value: { value: string[] } }).value.value).not.toContain('core:ui')
  })
})

describe('dataset.md DS-16.11, DS-28.5: names, and widget lists inside widget lists', () => {
  it("a neuron's text is its @name, or else its id; a widget list added to another takes widgets at once, at any depth", async () => {
    const core = await createTracked()
    const router = await workspaceOf(core)
    const home = await homeOf(core)
    const inner = await addWidget(core, home, 'core:widget-folder')
    expect((await core.dataset.read(inner))?.stored['core:list']).toBeUndefined()
    const deeper = await addWidget(core, inner, 'core:widget-folder')
    const note = await addWidget(core, deeper, 'core:widget-note')
    expect((await core.dataset.read(note))?.stored['@extends']).toBe('core:widget-note')
    expect(typeof (await core.dataset.read(inner))?.stored['core:list']).toBe('string')
    // its text: its id, until it is named; a definition's name is not its neurons' (DS-16.11)
    const shownText = async (id: string) => {
      await core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@neuron': id })
      const title = await titleOf(core)
      return title?.attributes['@text'] || title?.attributes['@placeholder']
    }
    // with no name, the title reads "Unnamed" (DS-28.1), and its text is its id
    expect(await shownText(note)).toBe('Unnamed')
    expect((await core.dataset.represent(note, 'core:string'))).toMatchObject({ ok: true, value: { value: note } })
    const named = await core.dataset.read(note)
    await core.dataset.update(note, named!.rev, { '@name': 'Milk' })
    expect(await shownText(note)).toBe('Milk')
    // a widget's picture is its kind's by default, and one of the core UI's own (DS-23.58)
    expect((await core.dataset.read(note))?.values['@icon']).toMatchObject({ value: 'note' })
    expect((await core.dataset.read(inner))?.values['@icon']).toMatchObject({ value: 'folder' })
    await expect(core.dataset.update(note, (await core.dataset.read(note))!.rev, { '@icon': 'rocket' })).rejects.toThrow(/not_an_option/)
    // only a widget has a name: any other data neuron that holds one is refused (DS-8.7)
    await expect(core.dataset.create('core:neuron', { '@name': 'Loose' })).rejects.toThrow()
  })
})

describe('dataset.md DS-26.19, DS-26.20: core:define-ui-widget', () => {
  const at = async (core: Core, width: number) => shown(core, { width, height: 50 })
  it("a widget's UI: its title and actions on top, beside each other while they fit and one under the other else (DS-23.70); its content below, scrolling", async () => {
    const core = await createTracked()
    await go(core, await homeOf(core))
    const wide = await at(core, 80)
    const top = (shown: Element) => shown.children.find((one) => one.key === 'top')!
    // the folder sets its actions and content; core:widget gives the rest (DS-26.20): the top, its kinds as chips under
    // its name (DS-28.14), then its content
    expect(wide.layout?.y_tracks).toEqual([3.5, 'fill'])
    const title = top(wide).children.find((one) => one.key === 'title')!
    expect(title.children.map((one) => one.key)).toEqual(['name', 'kinds'])
    expect(title.children[0]!.children.find((one) => one.key === 'name')?.children[0]?.attributes['@font_size']).toBe(1.75)
    // its title takes what its actions leave: three icons 2.5 rem each, a gap between
    expect(top(wide).layout?.x_tracks).toEqual(['fill', 8.5])
    // whether it is a favorite (DS-23.76), its own action, and Delete last (DS-28.19); no Consolidate, a folder never
    // is (DS-28.15); no Add field: a list offers none (DS-28.7)
    expect(all(top(wide)).filter((one) => ['core:ui-favorite', 'core:ui-button', 'core:ui-icon-button', 'core:ui-text-button'].includes(one.ui ?? '')).map((one) => [one.attributes['@text'], one.attributes['@icon'], one.attributes['@label'] ?? null])).toEqual([
      ['', 'favorite', 'Remove from favorites'],
      ['+', 'widget', 'New widget'],
      ['', 'trash', 'Delete'],
    ])
    // 9 rem: the title, 10 at least, and its actions do not fit on one line: the actions under it
    const narrow = await at(core, 9)
    expect([top(narrow).layout?.x_tracks, top(narrow).layout?.y_tracks]).toEqual([1, [2.5, 0]])
    expect(narrow.children.find((one) => one.key === 'content')?.attributes['@scroll_y']).toBe(true)
  })

  it('a widget that sets nothing shows the form of its fields; one may turn scrolling off or give an aside, beside its content from md', async () => {
    const core = await createTracked()
    const router = await workspaceOf(core)
    const task = await core.dataset.create('core:widget-task', { title: 'Milk' })
    await core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@neuron': task.id })
    const shown = await at(core, 80)
    // its form (DS-26.21): each field an input that fits it, its label the placeholder, editing the field (DS-23.19)
    const title = all(shown).find((one) => one.ui === 'core:ui-text-input')
    // each field under its label (DS-26.21), a box to check named beside it
    expect(title?.attributes['@value']).toBe('Milk')
    expect(fieldOf(shown, 'Title')).toBe(title)
    expect(title?.edits).toEqual({ neuron: task.id, field: 'title' })
    expect(all(shown).find((one) => one.ui === 'core:ui-checkbox')?.attributes).toMatchObject({ '@value': false, '@placeholder': 'Done' })
    // its own definer value: only what it changes
    const panel = await core.dataset.create('core:widget', {
      '@to': { 'core:ui': { '@extends': 'core:define-ui-widget', '@scroll_y': false, '@content': { '@extends': 'core:ui-text', '@text': 'body' }, '@aside': { '@extends': 'core:ui-text', '@text': 'side' } } },
    })
    await core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@neuron': panel.id })
    const wide = await at(core, 80)
    expect(wide.layout?.children).toMatchObject({ top: { x: 0, y: 0, x_span: 3 }, content: { x: 0, y: 1, x_span: 2 }, aside: { x: 2, y: 1, x_span: 1 } })
    expect(wide.children.find((one) => one.key === 'content')?.attributes['@scroll_y']).toBe(false)
    const middle = await at(core, 30)
    expect(middle.layout?.children).toMatchObject({ content: { y: 1 }, aside: { y: 2 } })
    // its title is core:widget's still, its name to edit
    expect(all(wide).find((one) => one.ui === 'core:ui-title-input')?.edits).toEqual({ neuron: panel.id, field: '@name' })
  })
})

describe('dataset.md DS-26.21, DS-26.18, DS-23.61, DS-23.62: the form of a widget', () => {
  const formOf = async (core: Core, id: string) => {
    await go(core, id)
    return shown(core)
  }
  const definition = async (core: Core) =>
    core.dataset.create(
      'core:widget',
      {
        '@name': 'Link',
        '@fields': {
          size: { '@extends': 'core:number', '@nullable': true },
          mood: { '@extends': 'core:string', '@options': ['good', 'bad'], '@nullable': true },
          any: { '@extends': 'core:neuron', '@nullable': true },
          note: { '@extends': 'core:widget-note', '@nullable': true },
          items: { '@extends': 'core:list', '@nullable': true },
          due_date: { '@extends': 'core:string', '@nullable': true, '@label': 'When' },
        },
      },
      { as: 'definition' },
    )

  it('each editable field is the input that fits its type, under its label, in the order declared', async () => {
    const core = await createTracked()
    const link = await core.dataset.create((await definition(core)).id, {})
    const shown = await formOf(core, link.id)
    const form = all(shown).find((one) => one.ui === 'core:ui-grid' && one.children.some((child) => child.key === 'size'))!
    const element = (key: string) => all(form.children.find((one) => one.key === key)!.children.find((one) => one.key === 'field')!).find((one) => one.ui !== 'core:ui-grid')!
    const label = (key: string) => all(form.children.find((one) => one.key === key)!).find((one) => one.ui === 'core:ui-text')?.attributes['@text']
    expect(form.children.map((one) => one.key)).toEqual(['size', 'mood', 'any', 'note', 'items', 'due_date'])
    expect([element('size').ui, label('size'), element('size').edits?.field]).toEqual(['core:ui-number-input', 'Size', 'size'])
    expect(element('mood')).toMatchObject({ ui: 'core:ui-choice', attributes: { '@options': ['good', 'bad'] } })
    expect(label('mood')).toBe('Mood')
    // a relation to any neuron, or to a widget: a picker, and nothing of the widget below it
    expect(element('any')).toMatchObject({ ui: 'core:ui-neuron-picker', attributes: { '@implements': 'core:neuron', '@target': null }, edits: { neuron: link.id, field: 'any' } })
    expect(element('note')).toMatchObject({ ui: 'core:ui-neuron-picker', attributes: { '@implements': 'core:widget-note' } })
    expect(all(form.children.find((one) => one.key === 'note')!).some((one) => one.key === 'shown')).toBe(false)
    // a field's label, or its name in words
    expect(label('due_date')).toBe('When')
  })

  it('a picker lists the neurons it may name, a click sets the field, and its target shows by its icon and name', async () => {
    const core = await createTracked()
    const link = await core.dataset.create((await definition(core)).id, {})
    const note = await core.dataset.create('core:widget-note', { '@name': 'Shopping', text: 'Milk' })
    const picker = async () => all(await formOf(core, link.id)).find((one) => one.ui === 'core:ui-neuron-picker' && one.edits?.field === 'note')!
    const choices = (await picker()).children[0]!
    const page = await core.ui.items(choices.items!.address, {}, { width: 80, height: 46 })
    expect(page.items.map((one) => one.element.thing)).toEqual([{ kind: 'neuron', id: note.id }])
    expect((await core.ui.run(page.items[0]!.element.attributes['@click'] as never)).ok).toBe(true)
    expect((await core.dataset.read(link.id))?.stored.note).toBe(note.id)
    expect((await picker()).attributes['@target']).toEqual({ id: note.id, name: 'Shopping', icon: 'note' })
    // the widget it names does not show below it
    expect(all(await formOf(core, link.id)).some((one) => one.ui === 'core:ui-neuron-text')).toBe(false)
  })

  it('DS-23.62, DS-24.32: Create where a name alone makes what the field names; @set_new makes a neuron of a definition, with values, which the field then names', async () => {
    const core = await createTracked()
    const link = await core.dataset.create((await definition(core)).id, {})
    const pickerOf = async (field: string) => all(await formOf(core, link.id)).find((one) => one.ui === 'core:ui-neuron-picker' && one.edits?.field === field)!
    // a note is made from a name alone: Create; any neuron is not
    expect((await pickerOf('note')).attributes['@create']).toBe('core:widget-note')
    expect((await pickerOf('any')).attributes['@create']).toBeNull()
    // nor is a widget with a field that must be given
    const strict = await core.dataset.create('core:widget-preset', { '@name': 'Card', '@fields': { code: { '@extends': 'core:string', '@max': 10 } } }, { as: 'definition' })
    const holder = await core.dataset.create('core:widget', { '@fields': { card: { '@extends': strict.id, '@nullable': true } } }, { as: 'definition' })
    const held = await core.dataset.create(holder.id, {})
    expect(all(await formOf(core, held.id)).find((one) => one.ui === 'core:ui-neuron-picker')?.attributes['@create']).toBeNull()
    // @set_new: a new neuron of a definition, with values, named by the field
    const made = await core.dataset.runStep(link.id, { '@extends': '@set_new()', '@field': 'any', '@definition': 'core:widget-preset', '@values': { '@shaped': false } })
    expect(made.ok, JSON.stringify(made)).toBe(true)
    const named = (await core.dataset.read(link.id))?.stored.any as string
    expect(await core.dataset.read(named)).toMatchObject({ extends: 'core:widget-preset', stored: { '@shaped': false } })
    expect((await pickerOf('any')).attributes['@target']).toMatchObject({ id: named, name: 'Unnamed', icon: 'widget' })
    // refused: a field that names no neuron, and a definition not of the field's type
    const refused = async (step: Record<string, unknown>) => (await core.dataset.runStep(link.id, { '@extends': '@set_new()', ...step } as never)).failed?.refusals.map((one) => [one.code, one.rule])
    expect(await refused({ '@field': 'size', '@definition': 'core:widget' })).toContainEqual(['not_valid', 'DS-24.32'])
    expect(await refused({ '@field': 'note', '@definition': 'core:widget-preset' })).toContainEqual(['not_valid', 'DS-24.32'])
  })

  it("a widget sets how a field shows, or none, by inputs; a checklist shows its tasks as each task's own row", async () => {
    const core = await createTracked()
    const checklist = await core.dataset.create('core:widget-checklist', { title: 'Shop' })
    expect((await core.dataset.runStep(checklist.id, { '@extends': 'add_task()' })).ok).toBe(true)
    const shown = await formOf(core, checklist.id)
    // + Task is its action, a text button (DS-26.19, DS-23.71)
    expect(all(shown).some((one) => one.ui === 'core:ui-text-button' && one.attributes['@text'] === '+ Task')).toBe(true)
    const table = all(shown).find((one) => one.ui === 'core:ui-table')!
    const rows = await core.ui.items(table.items!.address, {}, { width: 80, height: 46 })
    expect(rows.items[0]!.element.children.map((one) => one.ui)).toEqual(['core:ui-checkbox', 'core:ui-text-input'])
    // a field its widget hides is not shown
    const plain = await core.dataset.create('core:widget', { '@fields': { a: { '@extends': 'core:string', '@nullable': true }, b: { '@extends': 'core:string', '@nullable': true } }, '@to': { 'core:ui': { '@extends': 'core:define-ui-widget', '@content': { '@extends': 'core:define-ui-widget-form', inputs: { b: { '@hidden': true } } } } } }, { as: 'definition' })
    const one = await core.dataset.create(plain.id, {})
    const form = all(await formOf(core, one.id)).find((element) => element.ui === 'core:ui-grid' && element.children.some((child) => child.key === 'a'))!
    expect(form.children.map((element) => element.key)).toEqual(['a'])
  })
})

describe('dataset.md DS-24.30, DS-28.7: adding fields to a widget', () => {
  it('DS-21.29, DS-24.30, DS-23.61: a Day and month field: a month and a day with no year, chosen in its own input, read by its parts', async () => {
    const core = await createTracked()
    const router = await workspaceOf(core)
    const ana = await core.dataset.create('core:widget-preset', { '@name': 'Ana', '@shaped': true })
    expect((await core.dataset.runStep(ana.id, { '@extends': '@add_field()', '@kind': 'year_date' })).ok).toBe(true)
    expect((await core.dataset.read(ana.id))?.stored['@fields']).toEqual({ 'core:year-date': { '@nullable': true } })
    // empty, its form shows its own input, bare, labelled by its type
    await core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@neuron': ana.id })
    expect(all(await shown(core)).find((element) => element.ui === 'core:ui-year-date-input')?.attributes).toMatchObject({ '@value': null, '@bare': true, '@placeholder': 'No value yet' })
    expect(fieldOf(await shown(core), 'Day and month')).toBeDefined()
    // February 29 is a day some years have; a date, a year in it, is refused
    const one = await core.dataset.edit(ana.id)
    const refused = await one!.set('core:year-date', '1990-07-02')
    expect(refused.ok ? undefined : refused.refusals[0]?.code).toBe('not_valid')
    expect((await one!.set('core:year-date', '02-29')).ok).toBe(true)
    await one!.save()
    expect((await core.dataset.read(ana.id))?.stored['core:year-date']).toBe('02-29')
    const part = async (path: string) => {
      const read = await core.dataset.evaluate(ana.id, path)
      return read.ok && read.value?.kind === 'value' ? read.value.value : undefined
    }
    expect([await part('core:year-date.core:month()'), await part('core:year-date.core:day()')]).toEqual([2, 29])
  })

  it('DS-21.28, DS-24.30: a Location field: set from a pasted link, shown as its numbers with a link that opens it, converted, and found by equality', async () => {
    const core = await createTracked()
    const router = await workspaceOf(core)
    const cafe = await core.dataset.create('core:widget-preset', { '@name': 'Café', '@shaped': true })
    expect((await core.dataset.runStep(cafe.id, { '@extends': '@add_field()', '@kind': 'location' })).ok).toBe(true)
    expect((await core.dataset.read(cafe.id))?.stored['@fields']).toEqual({ 'core:location': { '@nullable': true } })
    // empty, its form shows it with nothing to open
    await core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@neuron': cafe.id })
    expect(all(await shown(core)).find((element) => element.ui === 'core:ui-location')?.attributes).toMatchObject({ '@value': null, '@href': null, '@placeholder': 'No value yet' })
    const one = await core.dataset.edit(cafe.id)
    expect((await one!.set('core:location', 'https://www.google.com/maps/place/Plaza+Mayor/@-12.04,-77.03,17z/data=!3d-12.046374!4d-77.042793')).ok).toBe(true)
    await one!.save()
    expect((await core.dataset.read(cafe.id))?.stored['core:location']).toEqual({ lat: -12.046374, lng: -77.042793 })
    // a short link is refused, saying why
    const again = await core.dataset.edit(cafe.id)
    const refused = await again!.set('core:location', 'https://maps.app.goo.gl/abc')
    expect(refused.ok ? undefined : refused.refusals[0]?.values?.['reason']).toBe('short_link')
    again!.discard()
    // its form: a place to write or paste, bare, and the link that opens it in Google Maps
    await core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@neuron': cafe.id })
    const input = all(await shown(core)).find((element) => element.ui === 'core:ui-location')!
    expect(input.attributes).toMatchObject({ '@value': { lat: -12.046374, lng: -77.042793 }, '@href': 'https://www.google.com/maps/search/?api=1&query=-12.046374,-77.042793', '@bare': true })
    expect(fieldOf(await shown(core), 'Location')).toBeDefined()
    // found by being the same place
    const found = await core.dataset.query({ '@extends': 'core:query-table', '@from': 'core:widget-preset', '@where': { 'core:location': { '@is': { lat: -12.046374, lng: -77.042793 } } } })
    expect(found.ids).toEqual([cafe.id])
  })

  it('DS-24.30, DS-14.8: with no name, a field keyed by its type; refused where the widget or a kind it is declares that key already', async () => {
    const core = await createTracked()
    const router = await workspaceOf(core)
    const pet = await core.dataset.create('core:widget-preset', { '@name': 'Rex', '@shaped': true })
    const add = async (values: Record<string, unknown>) => core.dataset.runStep(pet.id, { '@extends': '@add_field()', ...values } as never)
    expect((await add({ '@kind': 'text' })).ok).toBe(true)
    expect((await add({ '@name': '', '@kind': 'number' })).ok).toBe(true)
    expect((await add({ '@kind': 'relation', '@target': 'core:widget-note' })).ok).toBe(true)
    expect((await add({ '@kind': 'list', '@target': 'core:widget-note' })).ok).toBe(true)
    // the key gives the type: no @extends beside it, nor what a list holds
    expect((await core.dataset.read(pet.id))?.stored['@fields']).toEqual({
      'core:string': { '@max': 1000, '@nullable': true },
      'core:number': { '@nullable': true },
      'core:widget-note': { '@nullable': true },
      'core:widget-note[]': { '@nullable': true },
    })
    expect((await core.dataset.read(pet.id))?.state).toBe('valid')
    // one of that type already, of its own: refused; a long text is a string too
    const again = await add({ '@kind': 'long_text' })
    expect([again.ok, again.failed?.refusals[0]?.values]).toEqual([false, { reason: 'a field of that type', key: 'core:string' }])
    // its form reads each by its type, a value set by its key
    await core.dataset.update(pet.id, (await core.dataset.read(pet.id))!.rev, { 'core:string': 'Collie' })
    await core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@neuron': pet.id })
    expect(fieldOf(await shown(core), 'Text')?.attributes['@value']).toBe('Collie')
    expect(fieldOf(await shown(core), 'Number')).toBeDefined()
    expect(fieldOf(await shown(core), 'Relation to Note')).toBeDefined()
    // consolidated, the kind declares them: a widget of it adds none of those types again
    expect((await core.dataset.runStep(pet.id, { '@extends': '@consolidate()', '@name': 'Pet' })).ok).toBe(true)
    const kind = (await core.dataset.read(pet.id))!.stored['@extends'] as string
    const other = await core.dataset.create(kind, { '@shaped': true })
    const refused = await core.dataset.runStep(other.id, { '@extends': '@add_field()', '@kind': 'text' })
    expect([refused.ok, refused.failed?.refusals[0]?.values]).toEqual([false, { reason: 'a field of that type', key: 'core:string' }])
    expect((await core.dataset.runStep(other.id, { '@extends': '@add_field()', '@kind': 'date' })).ok).toBe(true)
  })

  it('DS-28.7, DS-24.30, DS-24.33, DS-23.73: Add field opens the field editor over the workspace: its name, its kind, what a relation or a list names, whether it is required and its value; Add adds it', async () => {
    const core = await createTracked()
    const router = await workspaceOf(core)
    const task = await core.dataset.create('core:widget-task', { title: 'Call' })
    await core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@neuron': task.id })
    const view = async () => shown(core)
    const editor = async () => all(await view()).find((one) => one.ui === 'core:ui-modal')
    const local = async (values: Record<string, unknown>) => core.dataset.runStep(task.id, { '@extends': '@set_local()', '@neuron': task.id, '@values': values as never }, new Map(), { workspace: router })
    const add = async () => core.ui.run(buttonOf((await editor())!, 'Add').attributes['@click'] as never)
    // a task is no list: Add field below its fields, and no + among its options (DS-28.7)
    const first = await view()
    expect(() => iconButtonOf(first, 'Add a field')).toThrow()
    const open = buttonOf(await view(), 'Add field')
    expect(await editor()).toBeUndefined()
    expect((await core.ui.run(open.attributes['@click'] as never)).ok).toBe(true)
    // over the workspace: its name, open to write in, a local value of the widget within the workspace (DS-29.14)
    const modal = (await editor())!
    expect(modal.attributes['@title']).toBe('New field')
    const name = all(modal).find((one) => one.ui === 'core:ui-title-input')!
    expect(name.attributes).toMatchObject({ '@text': '', '@placeholder': 'Field name', '@open': true, '@invalid': false })
    expect(name.edits).toEqual({ neuron: task.id, field: '@new_field_name', local: true, workspace: router })
    // its kinds, as buttons, Text chosen; nothing to name for a value of a kind, nor a value while it is not required
    const kind = all(modal).find((one) => one.ui === 'core:ui-choice' && one.attributes['@labels'] !== null && Array.isArray(one.attributes['@options']) && (one.attributes['@options'] as string[]).includes('list'))!
    expect(kind.attributes).toMatchObject({ '@value': 'text', '@buttons': true, '@labels': ['Text', 'Long text', 'Number', 'Yes / no', 'Date', 'Day and month', 'Location', 'Relation to', 'List'] })
    expect(all(modal).some((one) => one.attributes['@kinds_of'] === 'core:widget-preset')).toBe(false)
    expect(all(modal).some((one) => one.ui === 'core:ui-value-input')).toBe(false)
    // a name and a kind: a field of its own, keyed by its name in words, labelled as written; the editor closes, forgotten
    await local({ '@new_field_name': 'Due date', '@new_field_kind': 'date' })
    // the name as written shows as the editor's title
    expect(all((await editor())!).find((one) => one.ui === 'core:ui-title-input')?.attributes['@text']).toBe('Due date')
    expect((await add()).ok).toBe(true)
    expect((await core.dataset.read(task.id))?.stored['@fields']).toEqual({ due_date: { '@extends': 'core:date', '@nullable': true, '@label': 'Due date' } })
    expect(await editor()).toBeUndefined()
    expect(fieldOf(await view(), 'Due date')?.edits).toEqual({ neuron: task.id, field: 'due_date' })
    // Relation to: the ready-made kinds to name, as buttons with their icons, or anything; required, then its value
    await core.ui.run(open.attributes['@click'] as never)
    await local({ '@new_field_name': 'Shelf', '@new_field_kind': 'relation' })
    const target = all((await editor())!).find((one) => one.attributes['@kinds_of'] === 'core:widget-preset')!
    expect(target.edits).toEqual({ neuron: task.id, field: '@new_field_target', local: true, workspace: router })
    expect(target.attributes).toMatchObject({ '@options': ['core:widget-folder', 'core:widget-markdown', 'core:widget-note'], '@labels': ['Folder', 'Markdown', 'Note'], '@icons': ['folder', 'pencil', 'note'], '@placeholder': 'Anything', '@value': null, '@buttons': true })
    await local({ '@new_field_target': 'core:widget-folder', '@new_field_required': true })
    expect(all((await editor())!).find((one) => one.attributes['@kinds_of'] === 'core:widget-preset')?.attributes['@value']).toBe('core:widget-folder')
    const value = all((await editor())!).find((one) => one.ui === 'core:ui-value-input')!
    // a neuron to pick of that kind, which a name alone makes: Create
    expect(value.attributes).toMatchObject({ '@kind': 'relation', '@create': 'core:widget-folder', '@target': null })
    expect(value.edits).toMatchObject({ neuron: task.id, field: '@new_field_value', local: true })
    const shelf = await core.dataset.create('core:widget-folder', { '@name': 'Books' })
    const choices = await core.ui.items(value.children[0]!.items!.address, {}, { width: 40, height: 46 })
    expect(choices.items.map((one) => one.element.thing)).toContainEqual({ kind: 'neuron', id: shelf.id })
    // required and with no value: nothing added, the value marked
    expect((await add()).ok).toBe(true)
    expect(Object.keys((await core.dataset.read(task.id))?.stored['@fields'] as object)).toEqual(['due_date'])
    expect(all((await editor())!).find((one) => one.ui === 'core:ui-value-input')?.attributes['@invalid']).toBe(true)
    const picked = choices.items.find((one) => one.element.thing?.kind === 'neuron' && one.element.thing.id === shelf.id)!
    expect((await core.ui.run(picked.element.attributes['@click'] as never)).ok).toBe(true)
    expect((await add()).ok).toBe(true)
    const stored = (await core.dataset.read(task.id))!.stored
    expect((stored['@fields'] as Record<string, unknown>)['shelf']).toEqual({ '@extends': 'core:widget-folder', '@label': 'Shelf' })
    expect(stored['shelf']).toBe(shelf.id)
    // List: what it holds, a ready-made kind; never required; it adds through its own picker, the list made the first time
    await core.ui.run(open.attributes['@click'] as never)
    await local({ '@new_field_name': 'Readings', '@new_field_kind': 'list', '@new_field_target': 'core:widget-note' })
    expect(all((await editor())!).some((one) => one.ui === 'core:ui-checkbox' && one.attributes['@placeholder'] === 'Required')).toBe(false)
    expect((await add()).ok).toBe(true)
    expect(((await core.dataset.read(task.id))!.stored['@fields'] as Record<string, unknown>)['readings']).toEqual({ '@extends': 'core:list', '@items_extend': 'core:widget-note', '@nullable': true, '@label': 'Readings' })
    const adder = all(await view()).find((one) => one.ui === 'core:ui-neuron-picker' && one.edits?.field === 'readings')!
    expect(adder.attributes).toMatchObject({ '@adds': true, '@compact': true, '@implements': 'core:widget-note', '@create': 'core:widget-note' })
    const note = await core.dataset.create('core:widget-note', { '@name': 'Dune' })
    expect((await core.dataset.runStep(task.id, { '@extends': '@add_item()', '@field': 'readings', '@item': note.id })).ok).toBe(true)
    const list = (await core.dataset.read(task.id))!.stored['readings'] as string
    expect((await core.dataset.read(list))?.stored['@items_extend']).toBe('core:widget-note')
    expect(await Promise.all((await core.dataset.children(list, {})).items.map(async (entry) => (await core.dataset.read(entry.id))?.stored['@item']))).toEqual([note.id])
    // its items close together (DS-23.20)
    expect(all(await view()).some((one) => one.ui === 'core:ui-grid-list' && one.attributes['@dense'] === true)).toBe(true)
    // once a field names a kind, every ready-made kind is still offered for the next (DS-25.26); and Anything names any
    // ready-made widget, not any neuron
    await core.ui.run(open.attributes['@click'] as never)
    await local({ '@new_field_name': 'Any', '@new_field_kind': 'relation' })
    expect(all((await editor())!).find((one) => one.attributes['@kinds_of'] === 'core:widget-preset')?.attributes['@options']).toEqual(['core:widget-folder', 'core:widget-markdown', 'core:widget-note'])
    expect(all((await editor())!).find((one) => one.ui === 'core:ui-value-input')).toBeUndefined()
    expect((await add()).ok).toBe(true)
    expect(((await core.dataset.read(task.id))!.stored['@fields'] as Record<string, unknown>)['any']).toEqual({ '@extends': 'core:widget-preset', '@nullable': true, '@label': 'Any' })
    // a field it has already is refused
    const again = await core.dataset.runStep(task.id, { '@extends': '@add_field()', '@name': 'Title', '@kind': 'text' })
    expect([again.ok, again.failed?.refusals[0]?.rule]).toEqual([false, 'DS-24.30'])
    // a widget that shows itself its own way shows the fields added to it below that (DS-26.19): the home, a folder
    const home = await homeOf(core)
    expect((await core.dataset.runStep(home, { '@extends': '@add_field()', '@name': 'Budget', '@kind': 'number' })).ok).toBe(true)
    await core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@neuron': home })
    expect(fieldOf(await view(), 'Budget')?.ui).toBe('core:ui-number-input')
    // a list offers no Add field, though it may still be given fields (DS-28.7): the folder and the checklist
    const homeView = await view()
    expect(() => buttonOf(homeView, 'Add field')).toThrow()
    const checklist = await core.dataset.create('core:widget-checklist', { title: 'Trip' })
    await core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@neuron': checklist.id })
    const checklistView = await view()
    expect(buttonOf(checklistView, '+ Task').attributes['@text']).toBe('+ Task')
    expect(() => buttonOf(checklistView, 'Add field')).toThrow()
  })
})

describe('dataset.md DS-23.76, DS-23.31: favorites', () => {
  it('a widget says whether it is a favorite and is added or taken out by a click; the sidebar lists each, its name filling what its buttons leave; Home is one like any other', async () => {
    const core = await createTracked()
    const router = await workspaceOf(core)
    const note = await core.dataset.create('core:widget-note', { '@name': 'Trip' })
    await core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@neuron': note.id })
    const toggle = async () => all(await shown(core)).find((one) => one.ui === 'core:ui-favorite')!
    expect((await toggle()).attributes).toMatchObject({ '@icon': 'favorite', '@on': false, '@label': 'Add to favorites', '@disabled': false })
    expect((await core.ui.run((await toggle()).attributes['@click'] as never)).ok).toBe(true)
    expect((await toggle()).attributes).toMatchObject({ '@on': true, '@label': 'Remove from favorites' })
    // the sidebar, open: FAVORITES above them; each row its name, which grows, then tab, pane and favorite
    await core.dataset.runStep(core.ui.appId, { '@extends': '@set_local()', '@neuron': core.ui.appId, '@values': { '@sidebar_hidden': false } })
    const app = (await core.ui.app({ width: 80, height: 40 })).element
    const sidebar = all(app).find((one) => one.key === 'sidebar')!
    expect(all(sidebar).some((one) => one.ui === 'core:ui-text' && one.attributes['@text'] === 'FAVORITES')).toBe(true)
    const list = all(sidebar).find((one) => one.items !== undefined)!
    const rows = (await core.ui.items(list.items!.address, {}, { width: 20, height: 40 })).items.map((one) => one.element)
    expect(rows.map((row) => row.children.map((child) => [child.ui, child.attributes['@grow'], child.children.map((one) => one.ui)]))[1]).toEqual([
      ['core:ui-icon', false, []],
      ['core:ui-title-input', true, []],
      ['core:ui-row-options', false, ['core:ui-icon-button', 'core:ui-icon-button', 'core:ui-favorite']],
    ])
    // Trip's is taken out from there too
    expect((await core.ui.run(all(rows[1]!).find((one) => one.ui === 'core:ui-favorite')!.attributes['@click'] as never)).ok).toBe(true)
    expect((await toggle()).attributes['@on']).toBe(false)
    // and Home's, as any (DS-28.6)
    const homeToggle = all(rows[0]!).find((one) => one.ui === 'core:ui-favorite')!
    expect(homeToggle.attributes).toMatchObject({ '@on': true, '@label': 'Remove from favorites', '@disabled': false })
    expect((await core.ui.run(homeToggle.attributes['@click'] as never)).ok).toBe(true)
    const kept = (await core.dataset.read((await core.dataset.read(core.ui.appId))!.stored['core:widget-favorites'] as string))!.stored['core:list'] as string
    expect((await core.dataset.items(kept, { limit: 10 })).items).toEqual([])
  })
})

describe('dataset.md DS-28.14, DS-28.15, DS-24.34, DS-23.74, DS-23.75: kinds as chips, and consolidating a widget', () => {
  it('DS-24.34, DS-14.13, DS-28.16: a kind consolidated with an icon, its default an override, is renamed as an edit saves it', async () => {
    const core = await createTracked()
    const pet = await core.dataset.create('core:widget-preset', { '@name': 'Rex', '@shaped': true })
    const made = await core.dataset.runStep(pet.id, { '@extends': '@consolidate()', '@name': 'Pet', '@icon': 'dog' } as never)
    expect(made.ok, JSON.stringify(made.failed)).toBe(true)
    const kind = (await core.dataset.read(pet.id))!.stored['@extends'] as string
    expect((await core.dataset.read(kind))?.stored['@fields']).toMatchObject({ '@icon': { '@default': 'dog' } })
    // as the preset editor's name saves it
    const edit = (await core.dataset.edit(kind))!
    expect((await edit.set('@name', 'Pets')).ok).toBe(true)
    await edit.save()
    expect((await core.dataset.read(kind))?.stored).toMatchObject({ '@name': 'Pets', '@fields': { '@icon': { '@default': 'dog' } } })
    expect((await core.dataset.read(kind))?.state).toBe('valid')
  })

  it('DS-26.19: a widget of a content of its own, consolidated, still shows the fields it had; a new one of the new definition shows them, empty', async () => {
    const core = await createTracked()
    const router = await workspaceOf(core)
    const go = async (id: string) => core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@neuron': id })
    // an empty widget, shaped, its content the kinds it may be, hidden: its fields are the ones a person added
    const pet = await core.dataset.create('core:widget-preset', { '@name': 'Rex', '@shaped': true })
    expect((await core.dataset.runStep(pet.id, { '@extends': '@add_field()', '@name': 'Breed', '@kind': 'text' })).ok).toBe(true)
    await core.dataset.update(pet.id, (await core.dataset.read(pet.id))!.rev, { breed: 'Collie' })
    await go(pet.id)
    expect(fieldOf(await shown(core), 'Breed')?.attributes['@value']).toBe('Collie')
    // its value alone, edited in place, No value yet while empty (DS-26.21, DS-23.61)
    expect(fieldOf(await shown(core), 'Breed')?.attributes).toMatchObject({ '@bare': true, '@placeholder': 'No value yet' })
    expect((await core.dataset.runStep(pet.id, { '@extends': '@consolidate()', '@name': 'Pet' })).ok).toBe(true)
    const kind = (await core.dataset.read(pet.id))!.stored['@extends'] as string
    expect(kind).toMatch(/^def:/)
    // the field is the definition's now, and shows as before
    expect(fieldOf(await shown(core), 'Breed')?.attributes['@value']).toBe('Collie')
    // a new widget of it, empty: its field there to fill in
    const home = await homeOf(core)
    const added = await core.dataset.runStep(home, { '@extends': 'add_of()', preset: kind })
    expect(added.ok).toBe(true)
    await go(added.result as string)
    const breed = fieldOf(await shown(core), 'Breed')
    expect(breed).toBeDefined()
    expect(breed!.attributes['@value'] ?? null).toBeNull()
  })

  it('a widget shows the kinds it is as chips, and each field its definition; Consolidate makes its fields a definition of the dataset, which it then is; a parent may be left out', async () => {
    const core = await createTracked()
    const router = await workspaceOf(core)
    const view = async () => shown(core)
    const chipsOpening = async () => all(await view()).find((one) => one.ui === 'core:ui-chips')?.attributes['@chips'] as { id: string; open?: unknown }[]
    // each chip of a preset opens it in the preset editor (DS-23.74, DS-28.16); here, what it shows
    const chips = async () => (await chipsOpening()).map(({ open: _open, ...chip }) => chip)
    const go = async (id: string) => core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@neuron': id })
    const local = async (id: string, values: Record<string, unknown>) => core.dataset.runStep(id, { '@extends': '@set_local()', '@neuron': id, '@values': values as never }, new Map(), { workspace: router })
    const editor = async () => all(await view()).find((one) => one.ui === 'core:ui-modal' && one.attributes['@title'] === 'Consolidate')
    const state = async () => all((await editor())!).find((one) => one.ui === 'core:ui-consolidation')!.attributes as { '@parents': { id: string; name: string; on: boolean; toggle: unknown }[]; '@groups': { name: string; locked: boolean; fields: { key: string; type: string; required: boolean; invalid?: boolean; remove?: unknown; require?: unknown }[] }[] }
    const run = async (event: unknown) => core.ui.run(event as never)
    // a note Ana added fields to: Note as a chip, and Consolidate among its options
    const ana = await core.dataset.create('core:widget-note', { '@name': 'Ana', text: 'Hi' })
    expect((await core.dataset.runStep(ana.id, { '@extends': '@add_field()', '@name': 'Email', '@kind': 'text' })).ok).toBe(true)
    expect((await core.dataset.runStep(ana.id, { '@extends': '@add_field()', '@name': 'Phone', '@kind': 'text' })).ok).toBe(true)
    expect((await core.dataset.runStep(ana.id, { '@extends': '@add_field()', '@name': 'Nickname', '@kind': 'text' })).ok).toBe(true)
    await core.dataset.update(ana.id, (await core.dataset.read(ana.id))!.rev, { email: 'ana@x.org' })
    await go(ana.id)
    expect(await chips()).toEqual([{ id: 'core:widget-note', name: 'Note', icon: 'note' }])
    expect(await editor()).toBeUndefined()
    expect((await run(buttonOf(await view(), 'Consolidate').attributes['@click'])).ok).toBe(true)
    // the editor: its name, its icon the widget's, its parents, its fields by definition
    expect(all((await editor())!).find((one) => one.ui === 'core:ui-title-input')?.attributes).toMatchObject({ '@placeholder': 'Definition name', '@open': true })
    expect(all((await editor())!).find((one) => one.ui === 'core:ui-choice')?.attributes['@value']).toBe('note')
    const first = await state()
    expect(first['@parents'].map((one) => [one.name, one.on, one.toggle !== null])).toEqual([['Note', true, true]])
    expect(first['@groups'].map((group) => [group.name, group.locked, group.fields.map((one) => [one.key, one.type, one.required])])).toEqual([
      ['New definition', false, [['email', 'Text', false], ['phone', 'Text', false], ['nickname', 'Text', false]]],
      ['Note', true, [['text', 'Text', false]]],
    ])
    // Consolidate with no name: marked, nothing made
    const consolidate = async () => run(buttonOf((await editor())!, 'Consolidate').attributes['@click'])
    expect((await consolidate()).ok).toBe(true)
    expect(all((await editor())!).find((one) => one.ui === 'core:ui-title-input')?.attributes['@invalid']).toBe(true)
    expect((await core.dataset.read(ana.id))?.stored['@extends']).toBe('core:widget-note')
    // Email required, which it has; Phone required, which it has not: marked; Nickname left out
    const field = async (key: string) => (await state())['@groups'][0]!.fields.find((one) => one.key === key)!
    await run((await field('email')).require)
    await run((await field('phone')).require)
    expect((await field('phone')).invalid).toBe(true)
    await run((await field('phone')).require)
    await run((await field('nickname')).remove)
    await local(ana.id, { '@consolidation_name': 'Person', '@consolidation_icon': 'person' })
    expect((await consolidate()).ok).toBe(true)
    // a definition of the dataset, extending Note: its fields, Email required, its icon; the widget is one now, its values
    // kept, Nickname still its own; the editor closes
    const stored = (await core.dataset.read(ana.id))!.stored
    const person = stored['@extends'] as string
    expect(person).toMatch(/^def:/)
    expect((await core.dataset.read(person))?.stored).toMatchObject({
      '@extends': 'core:widget-note',
      '@name': 'Person',
      '@fields': { '@icon': { '@default': 'person' }, email: { '@extends': 'core:string', '@max': 1000, '@label': 'Email' }, phone: { '@nullable': true } },
    })
    expect(((await core.dataset.read(person))?.stored['@fields'] as Record<string, unknown>)['email']).not.toHaveProperty('@nullable')
    expect(stored).toMatchObject({ '@name': 'Ana', email: 'ana@x.org', text: 'Hi', '@fields': { nickname: { '@extends': 'core:string' } } })
    expect(await editor()).toBeUndefined()
    expect(await chips()).toEqual([{ id: person, name: 'Person', icon: 'person' }, { id: 'core:widget-note', name: 'Note', icon: 'note' }])
    // its chip opens Person in the preset editor of the workspace it is shown in
    expect((await run((await chipsOpening())[0]!.open)).ok).toBe(true)
    expect((await core.dataset.read(router))?.values['@preset']?.value).toBe(person)
    expect((await core.dataset.read(router))?.values['@preset_hidden']?.value).toBe(false)
    // each field's label says on hover its type and the definition that declares it, one of its own this widget; no
    // chip beside it, and a note's text shows with no label
    const tooltips = async () => all(await view()).filter((one) => one.ui === 'core:ui-text' && typeof one.attributes['@tooltip'] === 'string').map((one) => `${one.attributes['@text']}: ${one.attributes['@tooltip']}`)
    expect((await tooltips()).sort()).toEqual(['Email: Text - defined on Person', 'Nickname: Text - defined on this widget', 'Phone: Text - defined on Person'])
    expect(all(await view()).some((one) => one.ui === 'core:ui-chips' && Array.isArray(one.attributes['@definitions']))).toBe(false)
    // a widget that is not consolidable offers no Consolidate
    const plain = await core.dataset.create('core:widget-note', { '@name': 'Plain', '@consolidable': false })
    await go(plain.id)
    expect(all(await view()).some((one) => one.ui === 'core:ui-text-button' && one.attributes['@text'] === 'Consolidate')).toBe(false)
    await go(ana.id)
    // a ready-made kind now: a new widget offers it
    const kinds = await core.dataset.query({ '@extends': 'core:query-table', '@from': 'core:def', '@where': { 'core:chain()': { '@contains': 'core:widget-preset' } } })
    expect(kinds.ids).toContain(person)
    // Bo, a person with a salary: as a Person and an Employee, Employee holds the salary alone
    const bo = await core.dataset.create(person, { '@name': 'Bo', email: 'bo@x.org' })
    expect((await core.dataset.runStep(bo.id, { '@extends': '@add_field()', '@name': 'Salary', '@kind': 'number' })).ok).toBe(true)
    await go(bo.id)
    await run(buttonOf(await view(), 'Consolidate').attributes['@click'])
    expect((await state())['@parents'].map((one) => [one.name, one.on, one.toggle !== null])).toEqual([['Person', true, true], ['Note', true, false]])
    expect((await state())['@groups'].map((group) => [group.name, group.locked])).toEqual([['New definition', false], ['Person', true], ['Note', true]])
    // Person off: its fields are the new definition's, never removed; Note now the one to switch off, Person back on
    await run((await state())['@parents'][0]!.toggle)
    const off = await state()
    expect(off['@parents'].map((one) => [one.name, one.on, one.toggle !== null])).toEqual([['Person', false, true], ['Note', true, true]])
    expect(off['@groups'][0]!.fields.map((one) => [one.key, one.remove === null])).toEqual([['email', true], ['phone', true], ['salary', false]])
    // back on, and off again, then consolidated as Employee alone: extending Note, Person's fields its own
    await run(off['@parents'][0]!.toggle)
    expect((await state())['@parents'][0]!.on).toBe(true)
    await run((await state())['@parents'][0]!.toggle)
    await local(bo.id, { '@consolidation_name': 'Employee' })
    expect((await consolidate()).ok).toBe(true)
    const employee = (await core.dataset.read(bo.id))!.stored['@extends'] as string
    expect((await core.dataset.read(employee))?.stored).toMatchObject({ '@extends': 'core:widget-note', '@name': 'Employee', '@fields': { email: {}, phone: {}, salary: {} } })
    expect((await core.dataset.read(bo.id))?.stored).toMatchObject({ email: 'bo@x.org' })
    // Cy, a person with a salary too, as a Person and an Employee: extending Person, the salary alone
    const cy = await core.dataset.create(person, { '@name': 'Cy', email: 'cy@x.org' })
    await core.dataset.runStep(cy.id, { '@extends': '@add_field()', '@name': 'Salary', '@kind': 'number' })
    await go(cy.id)
    await run(buttonOf(await view(), 'Consolidate').attributes['@click'])
    await local(cy.id, { '@consolidation_name': 'Manager' })
    expect((await consolidate()).ok).toBe(true)
    const manager = (await core.dataset.read(cy.id))!.stored['@extends'] as string
    expect((await core.dataset.read(manager))?.stored['@extends']).toBe(person)
    expect(Object.keys((await core.dataset.read(manager))?.stored['@fields'] as object).sort()).toEqual(['@icon', 'salary'])
    // with no fields of its own, a kind of note all the same, a note wherever notes are picked
    const reading = await core.dataset.create('core:widget-note', { '@name': 'Dune' })
    await go(reading.id)
    await run(buttonOf(await view(), 'Consolidate').attributes['@click'])
    await local(reading.id, { '@consolidation_name': 'Reading note' })
    expect((await consolidate()).ok).toBe(true)
    const notes = await core.dataset.query({ '@extends': 'core:query-table', '@from': 'core:widget-note' })
    expect(notes.ids).toContain(reading.id)
  })
})

describe('dataset.md DS-23.60, DS-26.21: a text of many lines', () => {
  it('shows as a text area, in a box, editing its field', async () => {
    const core = await createTracked()
    const definition = await core.dataset.create('core:widget', { '@name': 'Diary', '@fields': { entry: { '@extends': 'core:string', '@multiline': true, '@max': 10000, '@nullable': true } } }, { as: 'definition' })
    const diary = await core.dataset.create(definition.id, { entry: 'Rain\nSun' })
    await go(core, diary.id)
    const area = all(await shown(core)).find((one) => one.ui === 'core:ui-text-area')
    expect(area).toMatchObject({ attributes: { '@value': 'Rain\nSun' }, edits: { neuron: diary.id, field: 'entry' } })
  })
})

describe('dataset.md DS-23.65, DS-23.78, DS-28.3, DS-30.10: the note', () => {
  it('a note shows its text, markdown, in a markdown editor as tall as it needs, with no label, a placeholder while it is empty, editing its text', async () => {
    const core = await createTracked()
    const router = await workspaceOf(core)
    const note = await core.dataset.create('core:widget-note', {})
    await core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@neuron': note.id })
    const view = await shown(core)
    const area = all(view).find((one) => one.ui === 'core:ui-markdown')
    expect(area?.attributes).toMatchObject({ '@value': null, '@placeholder': 'Write something…', '@parts': [] })
    expect(area?.edits).toEqual({ neuron: note.id, field: 'text' })
    // a markdown editor is a neuron text: its marks and the neurons a mark may name, as one's (DS-23.78, DS-23.65)
    expect(area?.chain.slice(0, 2)).toEqual(['core:ui-markdown', 'core:ui-neuron-text'])
    // its text is markdown, with no limit but the size of the neuron (DS-30.10, DS-21.6)
    const long = `# Notes\n${'- an item\n'.repeat(20000)}`
    await core.dataset.update(note.id, (await core.dataset.read(note.id))!.rev, { text: long })
    expect((await core.dataset.read(note.id))?.values['text']?.value).toBe(long)
    // no label shows over it; what reads it aloud names the field it edits
    expect(area?.label).toBe('Text')
    // as tall as what is written, so what follows it stands right below; the widget scrolls down as it grows (DS-26.19)
    expect(view.children.find((one) => one.key === 'content')?.attributes['@scroll_y']).toBe(true)
    const cell = all(view).find((one) => one.ui === 'core:ui-grid' && one.children.some((child) => child === area || all(child).includes(area!)) && one.key === 'text')
    expect(cell?.attributes['@y_size'] ?? null).not.toBe(0)
    // a text of many lines
    const editing = (await core.dataset.edit(note.id))!
    expect((await editing.set('text', 'Milk\nEggs')).ok).toBe(true)
    await editing.save()
    const again = all(await shown(core)).find((one) => one.ui === 'core:ui-markdown')
    expect(again?.attributes['@value']).toBe('Milk\nEggs')
    expect(again?.attributes['@parts']).toEqual([{ text: 'Milk\nEggs' }])
  })
})

describe('dataset.md DS-23.78, DS-30.11: how markdown is shown on a device', () => {
  it('line numbers, the size and the lines folded are the widget\'s on this device, each changed by an event of it', async () => {
    const core = await createTracked()
    const router = await workspaceOf(core)
    const note = await core.dataset.create('core:widget-note', { text: '# A\none\n# B\ntwo' })
    await core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@neuron': note.id })
    const editor = async () => all(await shown(core)).find((one) => one.ui === 'core:ui-markdown')!
    const first = await editor()
    expect(first.attributes).toMatchObject({ '@line_numbers': false, '@size': 1, '@folds': [] })
    expect((await core.ui.run(first.attributes['@toggle_line_numbers'] as never)).ok).toBe(true)
    expect((await core.ui.run(first.attributes['@larger'] as never)).ok).toBe(true)
    // a fold is the field's key and the line; another field's are not this one's
    expect((await core.ui.run(first.attributes['@fold'] as never, { '@value': 'text # B' })).ok).toBe(true)
    expect((await core.ui.run(first.attributes['@fold'] as never, { '@value': 'other # A' })).ok).toBe(true)
    const second = await editor()
    expect(second.attributes).toMatchObject({ '@line_numbers': true, '@size': 1.125, '@folds': ['# B'] })
    // what it keeps is the device's, never written to the note (DS-29.6)
    expect((await core.dataset.read(note.id))?.stored['@markdown_folds']).toBeUndefined()
    expect((await core.ui.run(second.attributes['@unfold'] as never, { '@value': 'text # B' })).ok).toBe(true)
    expect((await core.ui.run(second.attributes['@toggle_line_numbers'] as never)).ok).toBe(true)
    expect((await editor()).attributes).toMatchObject({ '@line_numbers': false, '@folds': [] })
    // the size goes as far as it goes, no further
    for (let step = 0; step < 10; step++) {
      const smaller = (await editor()).attributes['@smaller']
      if (smaller === null) break
      await core.ui.run(smaller as never)
    }
    expect((await editor()).attributes).toMatchObject({ '@size': 0.75, '@smaller': null })
  })
})

describe('dataset.md DS-30.12, DS-30.13: a markdown text kept in sections', () => {
  it('its text is saved to a list of sections, one per heading, only those that changed written, and read back whole', async () => {
    const core = await createTracked()
    const router = await workspaceOf(core)
    const doc = await core.dataset.create('core:widget-markdown', { '@name': 'Trip' })
    await core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@neuron': doc.id })
    const editor = async () => all(await shown(core)).find((one) => one.ui === 'core:ui-markdown')!
    const first = await editor()
    // no field to edit: it saves by its event, its folds under a key of their own
    expect(first.edits).toBeUndefined()
    expect(first.attributes).toMatchObject({ '@value': '', '@sections': null, '@fold_key': '@sections' })
    const text = 'Packing\n- passport\n# Day 1\nfly\n## Morning\ncoffee'
    // written from the text it shows, which is stored still: what it wrote is all there is
    expect((await core.ui.run(first.attributes['@save'] as never, { text, base: '' })).ok).toBe(true)
    const list = (await core.dataset.read(doc.id))?.values['core:list']?.value as string
    const sections = async () => {
      const page = await core.dataset.children(list)
      return Promise.all(page.items.map(async (item) => (await core.dataset.read(item.id))!))
    }
    expect((await sections()).map((one) => one.stored['core:markdown'])).toEqual(['Packing\n- passport', '# Day 1\nfly', '## Morning\ncoffee'])
    expect((await editor()).attributes['@value']).toBe(text)
    // an edit to one section writes that one; a new heading makes a new one, in its place
    const revs = (await sections()).map((one) => one.rev)
    const second = await editor()
    expect((await core.ui.run(second.attributes['@save'] as never, { text: 'Packing\n- passport\n# Day 1\nfly at 9\n# Day 2\nrest\n## Morning\ncoffee', base: text })).ok).toBe(true)
    const now = await sections()
    expect(now.map((one) => one.stored['core:markdown'])).toEqual(['Packing\n- passport', '# Day 1\nfly at 9', '# Day 2\nrest', '## Morning\ncoffee'])
    expect([now[0]!.rev, now[3]!.rev]).toEqual([revs[0], revs[2]])
    expect(now[1]!.rev).not.toBe(revs[1])
    // a section moved goes with its text; one taken out is deleted
    expect((await core.ui.run(second.attributes['@save'] as never, { text: '## Morning\ncoffee\n# Day 1\nfly at 9', base: 'Packing\n- passport\n# Day 1\nfly at 9\n# Day 2\nrest\n## Morning\ncoffee' })).ok).toBe(true)
    expect((await sections()).map((one) => one.stored['core:markdown'])).toEqual(['## Morning\ncoffee', '# Day 1\nfly at 9'])
    expect((await editor()).attributes['@value']).toBe('## Morning\ncoffee\n# Day 1\nfly at 9')
  })

  it('DS-30.14: a text written from one that is not stored any more merges what changed since, in one section and across them', async () => {
    const core = await createTracked()
    const router = await workspaceOf(core)
    const doc = await core.dataset.create('core:widget-markdown', { '@name': 'Trip' })
    await core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@neuron': doc.id })
    const editor = async () => all(await shown(core)).find((one) => one.ui === 'core:ui-markdown')!
    const save = (await editor()).attributes['@save'] as never
    const base = '# Day 1\nfly\nhotel\n# Day 2\nrest'
    expect((await core.ui.run(save, { text: base, base: '' })).ok).toBe(true)
    // another person changes a line of Day 1 and Day 2 meanwhile
    expect((await core.ui.run(save, { text: '# Day 1\nfly\nhotel by the sea\n# Day 2\nsleep', base })).ok).toBe(true)
    // this one, from the text before, changes another line of Day 1 and adds a section
    expect((await core.ui.run(save, { text: '# Day 1\nfly at 9\nhotel\n# Day 2\nrest\n# Day 3\nhome', base })).ok).toBe(true)
    expect((await editor()).attributes['@value']).toBe('# Day 1\nfly at 9\nhotel by the sea\n# Day 2\nsleep\n# Day 3\nhome')
    // one line both changed keeps both, what was stored first
    const now = (await editor()).attributes['@value'] as string
    expect((await core.ui.run(save, { text: now.replace('home', 'home by train'), base: now })).ok).toBe(true)
    expect((await core.ui.run(save, { text: now.replace('home', 'home by bus'), base: now })).ok).toBe(true)
    expect((await editor()).attributes['@value']).toBe(`${now.replace('home', 'home by train')}\nhome by bus`)
  })
})

describe('dataset.md DS-23.67, DS-28.10: the icon of a widget', () => {
  it('a click on its icon opens the icon selector of the emojis, by category; choosing one sets it, and the selector closes', async () => {
    const core = await createTracked()
    const router = await workspaceOf(core)
    const note = await core.dataset.create('core:widget-note', { '@name': 'Pets' })
    await core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@neuron': note.id })
    const selector = async () => all(await shown(core)).find((one) => one.ui === 'core:ui-icon-selector')
    expect(await selector()).toBeUndefined()
    const icon = all(await shown(core)).find((one) => one.ui === 'core:ui-icon' && one.attributes['@click'] !== null && one.attributes['@click'] !== undefined)!
    expect(icon.attributes).toMatchObject({ '@icon': 'note', '@text': 'Change icon' })
    expect((await core.ui.run(icon.attributes['@click'] as never)).ok).toBe(true)
    const open = (await selector())!
    expect(open.attributes['@title']).toBe('Icon')
    // the emojis, two of each new category among them (DS-23.58)
    const icons = open.attributes['@icons'] as { name: string; category: string }[]
    for (const [category, names] of [
      ['animals', ['cat', 'bird', 'dog', 'fish', 'rabbit', 'turtle', 'butterfly']],
      ['technology', ['laptop', 'phone', 'cluster']],
      ['buildings', ['house', 'office']],
      ['people', ['person', 'people', 'child', 'elder', 'student', 'worker', 'family']],
      ['reactions', ['heart', 'thumbs-up', 'smile', 'sad', 'fire']],
      ['office', ['briefcase', 'calendar', 'pencil', 'paperclip', 'chart']],
      ['nature', ['tree', 'flower', 'leaf', 'mountain', 'wave']],
    ] as const) {
      expect(icons.filter((one) => one.category === category).map((one) => one.name)).toEqual(names)
    }
    expect(icons.map((one) => one.name)).toContain('note')
    // the widget's UI says what choosing does: set_icon, given the icon chosen
    const chosen = await core.ui.run(open.attributes['@selected'] as never, { icon: 'cat' })
    expect(chosen.ok, JSON.stringify(chosen.failed)).toBe(true)
    expect((await core.dataset.read(note.id))?.stored['@icon']).toBe('cat')
    expect(await selector()).toBeUndefined()
    // its close closes it, and an icon that is none of the core UI's is refused
    await core.ui.run(icon.attributes['@click'] as never)
    expect((await core.ui.run((await selector())!.attributes['@close'] as never)).ok).toBe(true)
    expect(await selector()).toBeUndefined()
    expect((await core.dataset.runStep(note.id, { '@extends': 'set_icon()', icon: 'dragon' } as never)).ok).toBe(false)
  })
})

describe('dataset.md DS-23.68, DS-23.69, DS-28.11, DS-28.12, DS-28.13: values to read, graphs, and the cluster widget', () => {
  it('a read-only value is a field of a neuron, its name with no field, or a count; never edited', async () => {
    const core = await createTracked()
    const router = await workspaceOf(core)
    const note = await core.dataset.create('core:widget-note', { '@name': 'Plans', text: 'Movies' })
    await core.dataset.create('core:widget-note', { '@name': 'Other' })
    const valueOf = async (values: Record<string, unknown>) => {
      const card = await core.dataset.create('core:widget-readonly', { '@name': 'Card', ...values })
      await core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@neuron': card.id })
      const element = all(await shown(core)).find((one) => one.ui === 'core:ui-readonly')!
      expect(element.edits).toBeUndefined()
      return element.attributes['@value']
    }
    expect(await valueOf({ of: note.id, field: 'text' })).toBe('Movies')
    expect(await valueOf({ of: note.id })).toBe('Plans')
    expect(await valueOf({ count_of: 'core:widget-note' })).toBe('2')
    // a field it has not, or no neuron: nothing
    expect(await valueOf({ of: note.id, field: 'missing' })).toBeNull()
    expect(await valueOf({})).toBeNull()
  })

  it('a graph is its center and the neurons of a definition, each by its name and icon, with its node_id when it has one', async () => {
    const core = await createTracked()
    const router = await workspaceOf(core)
    const hub = await core.dataset.create('core:widget-note', { '@name': 'Hub' })
    const kind = (await core.dataset.create('core:widget', { '@name': 'Device', '@fields': { node_id: { '@extends': 'core:string', '@nullable': true } } }, { as: 'definition' })).id
    const phone = await core.dataset.create(kind, { '@name': 'Phone', '@icon': 'phone', node_id: 'n-1' })
    const graph = await core.dataset.create('core:widget-graph', { '@name': 'Devices', center: hub.id, nodes_of: kind, presence: true })
    await core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@neuron': graph.id })
    const element = all(await shown(core)).find((one) => one.ui === 'core:ui-graph')!
    expect(element.attributes['@presence']).toBe(true)
    expect(element.attributes['@graph']).toEqual({ center: { id: hub.id, name: 'Hub', icon: 'note' }, nodes: [{ id: phone.id, name: 'Phone', icon: 'phone', node_id: 'n-1' }] })
  })

  it('DS-28.13: the cluster as its own view: invitations as its options, and its cards, its graph and its users, side by side from md', async () => {
    const core = await createTracked()
    const router = await workspaceOf(core)
    core.actAs('system')
    const cluster = await core.dataset.create('core:cluster', { orchestrator: 'http://127.0.0.1:1/x' })
    await core.dataset.create('core:user', { username: 'ana', roles: ['admin'] })
    await core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@neuron': cluster.id })
    const wide = await shown(core, { width: 80, height: 46 })
    // at the end of the title's line, a flex of them in their order (DS-26.19, DS-23.72)
    expect(all(wide).filter((one) => one.ui === 'core:ui-invite').map((one) => [one.attributes['@target'], one.attributes['@text']])).toEqual([
      ['device', '+ Device'],
      ['user', '+ User'],
      ['admin', '+ Admin'],
      ['dataset', '+ Dataset'],
      ['node', '+ Node'],
    ])
    const content = all(wide).find((one) => one.ui === 'core:ui-grid' && one.children.some((child) => child.key === 'graph') && one.children.some((child) => child.key === 'users'))!
    expect(content.layout?.children).toMatchObject({ cards: { x: 0, x_span: 1 }, graph: { x: 1, x_span: 2 }, users: { x: 3, x_span: 1 } })
    // its icon and its title, read, never edited: a view, not a widget (DS-26.22)
    expect(all(wide).find((one) => one.ui === 'core:ui-title')?.attributes['@text']).toBe('Cluster')
    expect(all(wide).some((one) => one.ui === 'core:ui-title-input')).toBe(false)
    expect(all(wide).find((one) => one.ui === 'core:ui-icon')?.attributes['@icon']).toBe('cluster')
    // its name where it is listed, as a favorite is: its definition's (DS-27.10)
    expect(await core.dataset.represent(cluster.id, 'core:def-name')).toMatchObject({ ok: true, value: { value: 'Cluster' } })
    // the graph: the cluster at its center, its nodes around it
    expect(all(wide).find((one) => one.ui === 'core:ui-graph')?.attributes['@graph']).toMatchObject({ center: { id: cluster.id, icon: 'cluster' }, nodes: [] })
    // its cards read the cluster itself
    expect(all(content).filter((one) => one.ui === 'core:ui-readonly').map((one) => [one.attributes['@label'], one.attributes['@value']])).toEqual([
      ['Orchestrator', 'http://127.0.0.1:1/x'],
      ['Main node', null],
      ['Nodes', '0'],
      ['Users', '1'],
      ['Max nodes per user', '5'],
    ])
    // narrow: one under another, the graph first
    const narrow = all(await shown(core, { width: 30, height: 46 })).find((one) => one.ui === 'core:ui-grid' && one.children.some((child) => child.key === 'graph') && one.children.some((child) => child.key === 'users'))!
    expect(narrow.children.map((one) => one.key)).toEqual(['graph', 'cards', 'users'])
  })

  it('DS-27.10: a user, a node and a capability, each as its own view: its icon, its name, and what can be read of it', async () => {
    const core = await createTracked()
    const router = await workspaceOf(core)
    core.actAs('system')
    const ana = await core.dataset.create('core:user', { username: 'ana', roles: ['admin'] })
    const sync = await core.dataset.create('core:capability', { id: 'fetch@1', enabled: true })
    const capabilities = await core.dataset.create('core:list', { '@items_extend': 'core:capability' })
    await core.dataset.runStep(capabilities.id, { '@extends': '@add()', '@item': sync.id })
    const phone = await core.dataset.create('core:node', { node_id: 'n-1', name: 'Pixel', runtime: 'browser', owner: ana.id, '@icon': 'phone', capabilities: capabilities.id })
    const view = async (id: string) => {
      await core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@neuron': id })
      return all(await shown(core, { width: 40, height: 46 }))
    }
    const head = (elements: Element[]) => [elements.find((one) => one.ui === 'core:ui-icon')?.attributes['@icon'], elements.find((one) => one.ui === 'core:ui-title')?.attributes['@text']]
    const read = (elements: Element[]) => elements.filter((one) => one.ui === 'core:ui-readonly').map((one) => [one.attributes['@label'], one.attributes['@value']])
    const user = await view(ana.id)
    expect(head(user)).toEqual(['person', 'ana'])
    expect(read(user)).toEqual([['Roles', 'admin']])
    // the nodes it owns, under their label; and nothing in it left out
    expect(user.some((one) => one.ui === 'core:ui-text' && one.attributes['@text'] === 'Nodes')).toBe(true)
    // named by its own text where it is listed, not its definition's (DS-27.10)
    expect(await core.dataset.represent(ana.id, 'core:def-name')).toMatchObject({ ok: true, value: null })
    const node = await view(phone.id)
    expect(head(node)).toEqual(['phone', 'Pixel'])
    expect(node.some((one) => one.ui === 'core:ui-text' && one.attributes['@text'] === 'Capabilities')).toBe(true)
    expect(read(node)).toEqual([['Runtime', 'browser'], ['Owner', 'ana'], ['Trusted', 'false'], ['Node id', 'n-1']])
    const capability = await view(sync.id)
    expect(head(capability)).toEqual(['star', 'fetch@1'])
    expect(read(capability)[0]).toEqual(['Enabled', 'true'])
  })
})

describe('dataset.md DS-23.70, DS-26.12: mobile first, what folds', () => {
  it('a stack of items of a width lays them across while they fit, else one under another; its answer holds on the same side', async () => {
    const core = await createTracked()
    // a neuron of its own, so nothing else is laid out with the stack
    const kind = await core.dataset.create('core:neuron', {
      '@to': { 'core:ui': { '@extends': 'core:define-ui-grid-stack', '@item_width': 7, '@gap': 0.5, '@items': [1, 2, 3].map((n) => ({ '@extends': 'core:ui-button', '@text': `Button ${n}`, '@click': { '@extends': '@log()', '@message': 'x' } })) } },
    }, { as: 'definition' })
    const one = await core.dataset.create(kind.id, {})
    const at = async (width: number) => core.ui.element(one.id, 'core:ui', { width, height: 20 })
    // 3 × 7 and two gaps of 0.5: 22 rem
    const wide = await at(30)
    expect([wide.element.attributes['@fold'], wide.element.attributes['@fold_toggle'], wide.element.layout?.x_tracks]).toEqual([true, true, [7, 7, 7]])
    expect(wide.holds_for?.min_width).toBe(22)
    const narrow = await at(21)
    expect([narrow.element.layout?.x_tracks, narrow.element.layout?.y_tracks]).toEqual([1, [0, 0, 0]])
    expect(narrow.holds_for?.max_width).toBe(22)
    // one under another in their order
    expect(Object.entries(narrow.element.layout!.children).sort(([, a], [, b]) => a.y - b.y).map(([key]) => key)).toEqual(['item_00', 'item_01', 'item_02'])
  })

  it('DS-23.72: the cluster view: its options a flex at the end of the title line while they fit, else on a line of their own', async () => {
    const core = await createTracked()
    const router = await workspaceOf(core)
    core.actAs('system')
    const cluster = await core.dataset.create('core:cluster', {})
    await core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@neuron': cluster.id })
    const at = async (width: number) => {
      const top = (await shown(core, { width, height: 40 })).children.find((one) => one.key === 'top')!
      return { top, options: all(top).find((one) => one.ui === 'core:ui-flex')! }
    }
    // the options: a flex of text buttons, 10 rem each at most, at its end, wrapping, in their order
    const wide = await at(44)
    expect(wide.options.attributes).toMatchObject({ '@item_max_width': 10, '@gap': 0.5, '@align': 'end', '@wrap': true })
    expect(wide.options.children.map((one) => one.attributes['@text'])).toEqual(['+ Device', '+ User', '+ Admin', '+ Dataset', '+ Node'])
    // each as wide as its text reads (+ Device 6, + User 5, + Admin 6, + Dataset 7, + Node 5) and the gaps: on the title line, the title taking what they leave
    expect(wide.top.layout?.x_tracks).toEqual(['fill', 31])
    // narrower, as a phone with twice the text: under the title, where the flex wraps them
    const phone = await at(9)
    expect(phone.top.layout?.x_tracks).toEqual(1)
    expect(phone.options.children).toHaveLength(5)
  })
})


describe('dataset.md DS-28.16, DS-23.77, DS-24.35, DS-24.36: presets', () => {
  it('the sidebar lists every preset; a click shows its widgets as a table, its pencil opens the dataset’s own in its editor over the workspace in focus; + makes a widget of it, of no folder', async () => {
    const core = await createTracked()
    const router = await workspaceOf(core)
    const person = await core.dataset.create('core:widget-note', { '@name': 'Person', '@fields': { email: { '@extends': 'core:string', '@max': 1000, '@label': 'Email' }, nickname: { '@extends': 'core:string', '@nullable': true } } }, { as: 'definition' })
    await core.dataset.runStep(core.ui.appId, { '@extends': '@set_local()', '@neuron': core.ui.appId, '@values': { '@sidebar_hidden': false } })
    const app = async () => (await core.ui.app({ width: 80, height: 40 })).element
    const run = async (event: unknown) => core.ui.run(event as never)
    // PRESETS below the favorites, each its icon, its name, which grows, and +
    const sidebar = all(await app()).find((one) => one.key === 'sidebar')!
    // one list that scrolls down as a whole: FAVORITES, its items, then PRESETS and its items, each as tall as it takes,
    // the names of the sections small
    const lists = sidebar.children.find((one) => one.key === 'lists')!
    expect([lists.attributes['@scroll_y'], lists.children.map((one) => one.key)]).toEqual([true, ['favorites_label', 'favorites', 'presets_label', 'presets', 'create_preset']])
    expect(all(lists).filter((one) => one.ui === 'core:ui-text' && ['FAVORITES', 'PRESETS'].includes(String(one.attributes['@text']))).map((one) => one.attributes['@font_size'])).toEqual([0.5, 0.5])
    const list = all(sidebar).filter((one) => one.items !== undefined).at(-1)!
    const rows = (await core.ui.items(list.items!.address, {}, { width: 20, height: 40 })).items.map((one) => one.element)
    expect(rows.map((row) => all(row).find((one) => one.ui === 'core:ui-text')?.attributes['@text'])).toEqual(['Empty widget', 'Folder', 'Markdown', 'Note', 'Person'])
    // a click on a name shows its widgets as a table (DS-26.23); its pencil opens it in the editor
    expect((await run(rows[3]!.attributes['@click'])).ok).toBe(true)
    expect((await core.dataset.read(router))?.values['@query']?.value).toEqual({ '@extends': 'core:query-of-kind', '@from': 'core:widget-note' })
    const pencil = (row: Element) => iconButtonOf(row, 'Edit the kind').attributes['@click']
    // a pencil on the dataset's own preset alone: one of the library's is never written (DS-28.16)
    const hasPencil = (row: Element) => all(row).some((one) => one.ui === 'core:ui-icon-button' && one.attributes['@label'] === 'Edit the kind')
    expect(rows.map(hasPencil)).toEqual([false, false, false, false, true])
    expect(iconButtonOf(rows[4]!, 'Edit the kind').attributes['@icon']).toBe('edit')
    // Note, opened in the editor as its chip opens it (DS-23.74), as it is: no Required to switch, no Remove, no Add field
    expect((await core.dataset.runStep(core.ui.appId, { '@extends': 'edit_preset()', preset: 'core:widget-note' })).ok).toBe(true)
    const editor = async () => all(await app()).find((one) => one.ui === 'core:ui-modal' && one.attributes['@title'] === 'Preset')
    const groups = async () => all((await editor())!).find((one) => one.ui === 'core:ui-definition-fields')!.attributes['@groups'] as { id: string; locked: boolean; fields: { key: string; required: boolean; remove: unknown; require: unknown }[] }[]
    expect((await groups()).map((one) => [one.id, one.locked, one.fields.map((field) => [field.key, field.remove ?? null, field.require ?? null])])).toEqual([['core:widget-note', true, [['text', null, null]]]])
    expect(all((await editor())!).find((one) => one.ui === 'core:ui-title-input')?.edits).toBeUndefined()
    expect(all((await editor())!).some((one) => one.attributes['@text'] === 'Add field')).toBe(false)
    // Person: its name to edit, its own fields to require or remove, Note's locked
    expect((await run(pencil(rows[4]!))).ok).toBe(true)
    expect(all((await editor())!).find((one) => one.ui === 'core:ui-title-input')?.edits).toEqual({ neuron: person.id, field: '@name' })
    expect((await groups()).map((one) => [one.id, one.locked, one.fields.map((field) => [field.key, field.required, (field.require ?? null) !== null, (field.remove ?? null) !== null])])).toEqual([
      [person.id, false, [['email', true, true, true], ['nickname', false, false, true]]],
      ['core:widget-note', true, [['text', false, false, false]]],
    ])
    // a required field is made optional; an optional one is never made required, its neurons having no value for it (DS-14.17)
    expect((await run((await groups())[0]!.fields[0]!.require)).ok).toBe(true)
    expect(((await core.dataset.read(person.id))?.stored['@fields'] as Record<string, unknown>)['email']).toEqual({ '@extends': 'core:string', '@max': 1000, '@label': 'Email', '@nullable': true })
    // Add field opens the field editor over it, which adds a field to Person
    expect((await run(buttonOf((await editor())!, 'Add field').attributes['@click'])).ok).toBe(true)
    await core.dataset.runStep(router, { '@extends': '@set_local()', '@neuron': router, '@values': { '@preset_field_name': 'Phone' } }, new Map(), { workspace: router })
    const field = all(await app()).find((one) => one.ui === 'core:ui-modal' && one.attributes['@title'] === 'New field')!
    expect((await run(buttonOf(field, 'Add').attributes['@click'])).ok).toBe(true)
    expect(Object.keys((await core.dataset.read(person.id))?.stored['@fields'] as object)).toEqual(['email', 'nickname', 'phone'])
    expect((await run((await groups())[0]!.fields[0]!.remove)).ok).toBe(true)
    expect(Object.keys((await core.dataset.read(person.id))?.stored['@fields'] as object)).toEqual(['nickname', 'phone'])
    // + makes a Person of no folder, shaped, and opens it: Person's table lists it, the home does not
    expect((await run(iconButtonOf(rows[4]!, 'New widget of it').attributes['@click'])).ok).toBe(true)
    const opened = (await core.dataset.read(router))?.values['core:data-neuron-id']?.value as string
    expect((await core.dataset.read(opened))?.stored).toMatchObject({ '@extends': person.id, '@shaped': true })
    const home = (await core.dataset.read(await homeOf(core)))!.stored['core:list']
    const inHome = typeof home === 'string' ? (await core.dataset.items(home, { limit: 1000 })).items.map((one) => one.id) : []
    expect(inHome).not.toContain(opened)
    expect((await core.dataset.query({ '@extends': 'core:query-of-kind', '@from': person.id })).ids).toContain(opened)
  })
})

describe('dataset.md DS-28.18: presets made from scratch', () => {
  it('Create preset opens a draft with its consolidation editor open; consolidated, the preset is made, the draft goes, and its table shows; cancelled, the draft goes', async () => {
    const core = await createTracked()
    const router = await workspaceOf(core)
    const app = async () => (await core.ui.app({ width: 80, height: 40 })).element
    await core.dataset.runStep(core.ui.appId, { '@extends': '@set_local()', '@neuron': core.ui.appId, '@values': { '@sidebar_hidden': false } })
    const sidebar = all(await app()).find((one) => one.key === 'sidebar')!
    const create = all(sidebar).find((one) => one.ui === 'core:ui-text-button' && one.attributes['@text'] === 'Create preset')!
    const started = await core.ui.run(create.attributes['@click'] as never)
    expect(started.ok, JSON.stringify(started)).toBe(true)
    const draft = (await core.dataset.read(router))?.values['core:data-neuron-id']?.value as string
    expect((await core.dataset.read(draft))?.stored).toMatchObject({ '@extends': 'core:widget-preset', '@draft': true, '@shaped': true })
    // its editor open in the workspace that shows it, with no step to open it
    const editor = async () => all(await shown(core)).find((one) => one.ui === 'core:ui-modal' && one.attributes['@title'] === 'Consolidate')
    expect(await editor()).toBeDefined()
    // a field added, a name given, consolidated
    expect((await core.dataset.runStep(draft, { '@extends': '@add_field()', '@name': 'Breed', '@kind': 'text' })).ok).toBe(true)
    const within = { workspace: router }
    await core.dataset.runStep(draft, { '@extends': '@set_local()', '@neuron': draft, '@values': { '@consolidation_name': 'Pet', '@consolidation_icon': 'dog' } }, new Map(), within)
    const done = await core.dataset.runStep(draft, { '@extends': 'consolidate()' }, new Map(), within)
    expect(done.ok, JSON.stringify(done.failed)).toBe(true)
    const kind = (await core.dataset.query({ '@extends': 'core:query-table', '@from': 'core:def', '@where': { '@name': 'Pet' } })).ids[0] as string
    expect((await core.dataset.read(kind))?.stored).toMatchObject({ '@extends': 'core:widget-preset', '@name': 'Pet', '@fields': { '@icon': { '@default': 'dog' }, breed: { '@extends': 'core:string' } } })
    expect((await core.dataset.read(draft))?.stored['@deleted_at']).toBeDefined()
    expect((await core.dataset.read(router))?.values['@query']?.value).toEqual({ '@extends': 'core:query-of-kind', '@from': kind })
    // another, cancelled: the draft goes, and no preset is made
    expect((await core.ui.run(create.attributes['@click'] as never)).ok).toBe(true)
    const other = (await core.dataset.read(router))?.values['core:data-neuron-id']?.value as string
    expect((await core.dataset.runStep(other, { '@extends': 'close_consolidation()' }, new Map(), within)).ok).toBe(true)
    expect((await core.dataset.read(other))?.stored['@deleted_at']).toBeDefined()
  })

  it('Create subpreset, in a kind’s table, makes a draft of that kind: consolidated, the new preset extends it', async () => {
    const core = await createTracked()
    const router = await workspaceOf(core)
    expect((await core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@query': { '@extends': 'core:query-of-kind', '@from': 'core:widget-note' } } as never)).ok).toBe(true)
    const frame = (await core.ui.app({ width: 80, height: 40 })).element
    const subpreset = all(frame).find((one) => one.ui === 'core:ui-text-button' && one.attributes['@text'] === 'Create subpreset')!
    expect((await core.ui.run(subpreset.attributes['@click'] as never)).ok).toBe(true)
    const draft = (await core.dataset.read(router))?.values['core:data-neuron-id']?.value as string
    expect((await core.dataset.read(draft))?.stored).toMatchObject({ '@extends': 'core:widget-note', '@draft': true })
    const within = { workspace: router }
    await core.dataset.runStep(draft, { '@extends': '@set_local()', '@neuron': draft, '@values': { '@consolidation_name': 'Recipe' } }, new Map(), within)
    expect((await core.dataset.runStep(draft, { '@extends': 'consolidate()' }, new Map(), within)).ok).toBe(true)
    const recipe = (await core.dataset.query({ '@extends': 'core:query-table', '@from': 'core:def', '@where': { '@name': 'Recipe' } })).ids[0] as string
    expect((await core.dataset.read(recipe))?.stored).toMatchObject({ '@extends': 'core:widget-note', '@name': 'Recipe' })
    expect((await core.dataset.read(draft))?.stored['@deleted_at']).toBeDefined()
    // a folder may not be consolidated: its table offers no Create subpreset
    await core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@query': { '@extends': 'core:query-of-kind', '@from': 'core:widget-folder' } } as never)
    const folders = (await core.ui.app({ width: 80, height: 40 })).element
    expect(all(folders).some((one) => one.attributes['@text'] === 'Create subpreset')).toBe(false)
    expect(all(folders).some((one) => one.attributes['@text'] === 'New Folder')).toBe(true)
  })
})

describe('dataset.md DS-28.17: what another app shares', () => {
  it('a note of no folder, its name the title and its text the text, opened in the workspace in focus; with neither, an empty one', async () => {
    const core = await createTracked()
    const router = await workspaceOf(core)
    const shared = await core.dataset.runStep(core.ui.appId, { '@extends': 'share()', title: 'Trip ideas', text: 'Lima in May\nhttps://example.com/lima' })
    expect(shared.ok, JSON.stringify(shared)).toBe(true)
    const opened = (await core.dataset.read(router))?.values['core:data-neuron-id']?.value as string
    expect((await core.dataset.read(opened))?.stored).toMatchObject({ '@extends': 'core:widget-note', '@name': 'Trip ideas', text: 'Lima in May\nhttps://example.com/lima', '@shaped': true })
    // in no folder: the Note table lists it (DS-26.23)
    expect(await core.dataset.listsOf(opened)).toEqual([])
    expect((await core.dataset.query({ '@extends': 'core:query-of-kind', '@from': 'core:widget-note' })).ids).toContain(opened)
    expect((await core.dataset.runStep(core.ui.appId, { '@extends': 'share()', title: null, text: null })).ok).toBe(true)
    const empty = (await core.dataset.read(router))?.values['core:data-neuron-id']?.value as string
    expect(empty).not.toBe(opened)
    expect((await core.dataset.read(empty))?.stored).toMatchObject({ '@extends': 'core:widget-note' })
    expect((await core.dataset.read(empty))?.stored.text ?? null).toBeNull()
  })
})

describe('dataset.md DS-28.19: deleting a widget', () => {
  /** The ids a kind's table lists (DS-26.23). */
  const tableOf = async (core: Core, kind: string) => (await core.dataset.query({ '@extends': 'core:query-of-kind', '@from': kind })).ids
  const run = async (core: Core, event: unknown) => {
    const report = await core.ui.run(event as never)
    if (!report.ok) throw new Error(JSON.stringify(report))
  }
  const asking = (view: Element) => all(view).some((one) => one.ui === 'core:ui-text' && String(one.attributes['@text']).includes('leaves its folders'))

  it('Delete, its last option, asks first; confirmed, the widget alone goes, out of its folder, the favorites and its table, and the workspace goes back where it was', async () => {
    const core = await createTracked()
    const data = core.dataset
    const router = await workspaceOf(core)
    const home = await homeOf(core)
    await go(core, home)
    const note = await addWidget(core, home, 'core:widget-note')
    await data.update(note, (await data.read(note))!.rev, { '@name': 'Milk' })
    // a favorite too, and something that relates to it
    const favorites = (await data.read((await data.read(core.ui.appId))!.stored['core:widget-favorites'] as string))!.stored['core:list'] as string
    expect((await data.runStep(favorites, { '@extends': '@add()', '@item': note })).ok).toBe(true)
    const kind = await data.create('core:widget', { '@name': 'Reminder', '@fields': { about: 'core:widget-note' } }, { as: 'definition' })
    const reminder = await data.create(kind.id, { about: note })
    expect(await tableOf(core, 'core:widget-note')).toContain(note)
    await go(core, note)

    // its options end with Delete, a trash icon, and its confirmation is closed
    let view = await shown(core)
    const options = all(view).find((one) => one.ui === 'core:ui-flex' && one.children.some((child) => child.ui === 'core:ui-favorite'))!
    expect(options.children.at(-1)).toMatchObject({ ui: 'core:ui-icon-button', attributes: { '@icon': 'trash', '@label': 'Delete' } })
    expect(asking(view)).toBe(false)
    // it asks first, saying what goes and what stays; Cancel keeps it
    await run(core, iconButtonOf(view, 'trash').attributes['@click'])
    view = await shown(core)
    expect(asking(view)).toBe(true)
    expect(all(view).find((one) => one.ui === 'core:ui-text' && String(one.attributes['@text']).includes('leaves'))?.attributes['@text']).toBe('Milk leaves its folders and the favorites. What it relates to, and what it holds, stay.')
    await run(core, buttonOf(view, 'Cancel').attributes['@click'])
    expect(asking(await shown(core))).toBe(false)
    expect((await data.read(note))?.deleted).not.toBe(true)

    // confirmed, it goes
    await run(core, iconButtonOf(await shown(core), 'trash').attributes['@click'])
    view = await shown(core)
    const confirm = all(view).find((one) => one.ui === 'core:ui-danger-button' && one.attributes['@text'] === 'Delete')!
    await run(core, confirm.attributes['@click'])
    expect(await tableOf(core, 'core:widget-note')).not.toContain(note)
    expect((await data.items((await data.read(home))!.stored['core:list'] as string)).items.map((one) => one.id)).not.toContain(note)
    expect((await data.items(favorites)).items.map((one) => one.id)).not.toContain(note)
    // what relates to it stays, the relation dangling
    expect((await data.read(reminder.id))?.deleted).not.toBe(true)
    expect(await tableOf(core, kind.id)).toEqual([reminder.id])
    // the workspace is back on the folder it was opened from, its breadcrumb cut there
    const space = (await data.read(router))!
    expect(space.values['core:data-neuron-id']?.value).toBe(home)
    expect((space.values['core:breadcrumb']?.value as { id?: string }[]).map((one) => one.id)).toEqual([home])
  })

  it('opened from its kind\'s table, deleting it goes back to the table', async () => {
    const core = await createTracked()
    const data = core.dataset
    const router = await workspaceOf(core)
    const note = await data.create('core:widget-note', { '@name': 'Loose' })
    expect((await data.runStep(router, { '@extends': '@navigate()', '@router': router, '@query': { '@extends': 'core:query-of-kind', '@from': 'core:widget-note' }, '@root': true })).ok).toBe(true)
    await go(core, note.id)
    await run(core, iconButtonOf(await shown(core), 'trash').attributes['@click'])
    await run(core, all(await shown(core)).find((one) => one.ui === 'core:ui-danger-button')!.attributes['@click'])
    const space = (await data.read(router))!
    expect([space.values['core:data-neuron-id']?.value, (space.values['@query']?.value as { '@from'?: string } | null)?.['@from']]).toEqual([null, 'core:widget-note'])
    expect(await tableOf(core, 'core:widget-note')).not.toContain(note.id)
  })

  it('a folder deleted leaves what it holds, of no folder now, on its kind\'s table; with nothing before it, the start page', async () => {
    const core = await createTracked()
    const data = core.dataset
    const router = await workspaceOf(core)
    const home = await homeOf(core)
    await go(core, home)
    const note = await addWidget(core, home, 'core:widget-note')
    await go(core, home)
    expect((await data.read(router))!.values['core:breadcrumb']?.value).toHaveLength(1)
    await run(core, iconButtonOf(await shown(core), 'trash').attributes['@click'])
    await run(core, all(await shown(core)).find((one) => one.ui === 'core:ui-danger-button')!.attributes['@click'])
    expect(await tableOf(core, 'core:widget-folder')).not.toContain(home)
    expect((await data.read(note))?.deleted).not.toBe(true)
    expect(await tableOf(core, 'core:widget-note')).toContain(note)
    const space = (await data.read(router))!
    expect([space.values['core:data-neuron-id']?.value, space.values['@query']?.value, space.values['core:breadcrumb']?.value]).toEqual([null, null, []])
  })

  it('the favorites, which the app keeps, offer no Delete', async () => {
    const core = await createTracked()
    await workspaceOf(core)
    await go(core, (await core.dataset.read(core.ui.appId))!.stored['core:widget-favorites'] as string)
    expect(all(await shown(core)).some((one) => one.ui === 'core:ui-icon-button' && one.attributes['@icon'] === 'trash')).toBe(false)
  })
})
