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
      await core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@neuron': null })
      const run = await core.ui.run(iconButtonOf(await grid(), 'widget').attributes['@click'] as never)
      expect(run.ok, JSON.stringify(run.failed)).toBe(true)
      return run.result as unknown as string
    }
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
      ['Note', 'note'],
    ])
    // the dataset's own ready-made kinds too (DS-25.26)
    await core.dataset.create('core:widget-preset', { '@name': 'Recipe' }, { as: 'definition' })
    expect((await kinds()).map((one) => one.attributes['@text'])).toEqual(['Folder', 'Note', 'Recipe'])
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
    const wide = await at(core, 80)
    const top = (shown: Element) => shown.children.find((one) => one.key === 'top')!
    // the widget list sets its actions and content; core:widget gives the rest (DS-26.20)
    expect(wide.layout?.y_tracks).toEqual([3.5, 'fill'])
    // its title takes what its actions leave, each action 7 rem
    expect(top(wide).layout?.x_tracks).toEqual(['fill', 7])
    // its own action, and no + Field: a list offers none, so its widgets are not confused with fields (DS-28.7)
    expect(all(top(wide)).filter((one) => one.ui === 'core:ui-button' || one.ui === 'core:ui-icon-button').map((one) => [one.attributes['@text'], one.attributes['@icon'], one.attributes['@label']])).toEqual([['+', 'widget', 'New widget']])
    // 9 rem: the title, 3 at least, and its one action, 7, do not fit on one line: the action under it
    const narrow = await at(core, 9)
    expect([top(narrow).layout?.x_tracks, top(narrow).layout?.y_tracks]).toEqual([1, [2, 0]])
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
    expect(kind.attributes).toMatchObject({ '@value': 'text', '@buttons': true, '@labels': ['Text', 'Long text', 'Number', 'Yes / no', 'Date', 'Relation to', 'List'] })
    expect(all(modal).some((one) => one.attributes['@kinds_of'] === 'core:widget-preset')).toBe(false)
    expect(all(modal).some((one) => one.ui === 'core:ui-value-input')).toBe(false)
    // Add with no name: nothing added, the name marked
    expect((await add()).ok).toBe(true)
    expect((await core.dataset.read(task.id))?.stored['@fields']).toBeUndefined()
    expect(all((await editor())!).find((one) => one.ui === 'core:ui-title-input')?.attributes['@invalid']).toBe(true)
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
    expect(target.attributes).toMatchObject({ '@options': ['core:widget-folder', 'core:widget-note'], '@labels': ['Folder', 'Note'], '@icons': ['folder', 'note'], '@placeholder': 'Anything', '@value': null, '@buttons': true })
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
    expect(adder.attributes).toMatchObject({ '@adds': true, '@implements': 'core:widget-note', '@create': 'core:widget-note' })
    const note = await core.dataset.create('core:widget-note', { '@name': 'Dune' })
    expect((await core.dataset.runStep(task.id, { '@extends': '@add_item()', '@field': 'readings', '@item': note.id })).ok).toBe(true)
    const list = (await core.dataset.read(task.id))!.stored['readings'] as string
    expect((await core.dataset.read(list))?.stored['@items_extend']).toBe('core:widget-note')
    expect(await Promise.all((await core.dataset.children(list, {})).items.map(async (entry) => (await core.dataset.read(entry.id))?.stored['@item']))).toEqual([note.id])
    // a field it has already is refused
    const again = await core.dataset.runStep(task.id, { '@extends': '@add_field()', '@name': 'Title', '@kind': 'text' })
    expect([again.ok, again.failed?.refusals[0]?.rule]).toEqual([false, 'DS-24.30'])
    // a widget that shows itself its own way shows the fields added to it below that (DS-26.19): the home, a folder
    const home = await homeOf(core)
    expect((await core.dataset.runStep(home, { '@extends': '@add_field()', '@name': 'Budget', '@kind': 'number' })).ok).toBe(true)
    await core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@neuron': null })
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

describe('dataset.md DS-23.65, DS-28.3: the note', () => {
  it('a note shows its text as a neuron text as tall as it needs, with no label, a placeholder while it is empty, editing its text', async () => {
    const core = await createTracked()
    const router = await workspaceOf(core)
    const note = await core.dataset.create('core:widget-note', {})
    await core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@neuron': note.id })
    const view = await shown(core)
    const area = all(view).find((one) => one.ui === 'core:ui-neuron-text')
    expect(area?.attributes).toMatchObject({ '@value': null, '@placeholder': 'Write something…', '@parts': [] })
    expect(area?.edits).toEqual({ neuron: note.id, field: 'text' })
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
    const again = all(await shown(core)).find((one) => one.ui === 'core:ui-neuron-text')
    expect(again?.attributes['@value']).toBe('Milk\nEggs')
    expect(again?.attributes['@parts']).toEqual([{ text: 'Milk\nEggs' }])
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
    for (const [category, names] of [['animals', ['cat', 'bird']], ['technology', ['laptop', 'phone', 'cluster']], ['buildings', ['house', 'office']], ['humans', ['person', 'people']]] as const) {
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
    // the options: a flex of text buttons, 7 rem each at most, at its end, wrapping, in their order
    const wide = await at(40)
    expect(wide.options.attributes).toMatchObject({ '@item_max_width': 7, '@gap': 0.5, '@align': 'end', '@wrap': true })
    expect(wide.options.children.map((one) => one.attributes['@text'])).toEqual(['+ User', '+ Admin', '+ Dataset', '+ Node'])
    // 33 rem and wider: on the title line, the title taking what they leave
    expect(wide.top.layout?.x_tracks).toEqual(['fill', 29.5])
    // narrower, as a phone with twice the text: under the title, where the flex wraps them
    const phone = await at(9)
    expect(phone.top.layout?.x_tracks).toEqual(1)
    expect(phone.options.children).toHaveLength(4)
  })
})

