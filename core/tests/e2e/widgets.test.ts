import { type Core, type Element } from '@minderal/core'
import { describe, expect, it } from 'vitest'
import { createTracked } from '../support/datasets.js'
import { addWidget, all, buttonOf, fieldOf, go, homeOf, listKeys, shown, titleOf, workspaceOf } from '../support/frame.js'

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
    expect(((await core.dataset.evaluate(note.id, 'core:chain()')) as unknown as { value: { value: unknown } }).value.value).toEqual(['core:widget-note', 'core:widget', 'core:neuron'])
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
    expect(row?.children[1]).toMatchObject({ attributes: { '@placeholder': 'Note', '@font_size': 1, '@font_weight': 'normal', '@disabled': true } })
    // shown, not edited: its name is edited where the widget is open
    expect(row?.children[1]?.edits).toBeUndefined()
  })
})

describe('dataset.md DS-28.5: adding widgets to the home', () => {
  it('+ New shows the selector of widgets on this device; picking one adds a new widget of it to the home and hides it', async () => {
    const core = await createTracked()
    const size = { width: 40, height: 46 }
    const router = await workspaceOf(core)
    const home = await homeOf(core)
    const grid = async () => shown(core, { width: 40, height: 50 })
    const keys = async () => listKeys(await grid())
    // + New is an action of the widget, at the end of its title (DS-26.19)
    expect(await keys()).toEqual(['items'])
    const button = buttonOf(await grid(), '+ New')
    expect((await core.ui.run(button.attributes['@click'] as never)).ok).toBe(true)
    expect(await keys()).toEqual(['selector', 'items'])
    // it is a modal over the workspace (DS-23.63), titled, whose close closes it without adding anything; + New opens
    // it again
    const modal = all(await grid()).find((one) => one.ui === 'core:ui-modal')!
    expect(modal.attributes['@title']).toBe('New widget')
    // its title is the name of the widget to add, to write, "New widget" while it is empty
    expect(all(modal).find((one) => one.ui === 'core:ui-title-input')?.attributes).toMatchObject({ '@text': '', '@placeholder': 'New widget' })
    expect((await core.ui.run(modal.attributes['@close'] as never)).ok).toBe(true)
    expect(await keys()).toEqual(['items'])
    expect((await core.ui.run(button.attributes['@click'] as never)).ok).toBe(true)
    expect(await keys()).toEqual(['selector', 'items'])
    // the selector: every definition that implements core:widget and has a core:ui, by name (DS-28.5, DS-25.28); each
    // has one now, the one core:widget gives (DS-26.19)
    const selector = all(await grid()).find((one) => one.items !== undefined)!
    const rows = await core.ui.items(selector.items!.address, {}, size)
    const nameOf = (row: Element) => row.children.find((one) => one.ui === 'core:ui-text')?.attributes['@text']
    expect(rows.items.map((one) => nameOf(one.element))).toEqual(['Checklist', 'Note', 'Task', 'Widget', 'Widget list'])
    // each with the icon a widget of it has by default (DS-23.58)
    expect(rows.items.map((one) => one.element.children.find((child) => child.ui === 'core:ui-icon')?.attributes['@icon'])).toEqual(['checklist', 'note', 'task', 'widget', 'list'])
    // the dataset's own widgets too (DS-25.26), found by what a person writes in its search box (DS-23.52, DS-23.53)
    await core.dataset.create('core:widget', { '@name': 'Recipe' }, { as: 'definition' })
    const found = async (search: string) => (await core.ui.items(selector.items!.address, { search }, size)).items.map((one) => nameOf(one.element))
    expect(await found('rec')).toEqual(['Recipe'])
    expect(await found('list')).toEqual(['Checklist', 'Widget list'])
    expect(await found('nothing like it')).toEqual([])
    const picked = rows.items.find((one) => nameOf(one.element) === 'Widget list')!
    const workspace = (picked.element.attributes['@click'] as { '@workspace'?: string })['@workspace']
    await core.dataset.runStep(home, { '@extends': '@set_local()', '@neuron': home, '@values': { '@new_widget_name': 'Groceries' } }, new Map(), workspace === undefined ? {} : { workspace })
    const run = await core.ui.run(picked.element.attributes['@click'] as never)
    expect(run.ok, JSON.stringify(run.failed)).toBe(true)
    // the new widget is in the home's list, and the workspace it was added from shows it (DS-28.5, DS-29.7)
    const items = (await core.dataset.read(home))?.stored['core:list'] as string
    const entries = (await core.dataset.children(items, {})).items
    expect(entries).toHaveLength(1)
    const widget = { id: (await core.dataset.read(entries[0]!.id))?.stored['@item'] as string }
    // named as the title said
    expect((await core.dataset.read(widget.id))?.stored).toMatchObject({ '@extends': 'core:widget-list', '@name': 'Groceries' })
    expect((await grid()).thing).toEqual({ kind: 'neuron', id: widget.id })
    expect((await core.dataset.read(router))?.values['core:breadcrumb']?.value).toEqual([{ id: widget.id, name: 'Groceries' }])
    // the home, where it was added from, has its selector closed
    await core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@neuron': null })
    expect(await keys()).toEqual(['items'])
    // a definition's keys of @to, its chain's included: what the selector reads
    expect(await core.dataset.represent(widget.id, 'core:representation-keys')).toMatchObject({ ok: true, value: { value: expect.arrayContaining(['core:ui', 'core:string']) } })
    const plain = await core.dataset.create('core:neuron', {})
    expect(((await core.dataset.represent(plain.id, 'core:representation-keys')) as unknown as { value: { value: string[] } }).value.value).not.toContain('core:ui')
  })
})

describe('dataset.md DS-16.11, DS-28.5: names, and widget lists inside widget lists', () => {
  it("a neuron's text is its @name, or else its id; a widget list added to another takes widgets at once, at any depth", async () => {
    const core = await createTracked()
    const router = await workspaceOf(core)
    const home = await homeOf(core)
    const inner = await addWidget(core, home, 'core:widget-list')
    expect((await core.dataset.read(inner))?.stored['core:list']).toBeUndefined()
    const deeper = await addWidget(core, inner, 'core:widget-list')
    const note = await addWidget(core, deeper, 'core:widget-note')
    expect((await core.dataset.read(note))?.stored['@extends']).toBe('core:widget-note')
    expect(typeof (await core.dataset.read(inner))?.stored['core:list']).toBe('string')
    // its text: its id, until it is named; a definition's name is not its neurons' (DS-16.11)
    const shownText = async (id: string) => {
      await core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@neuron': id })
      const title = await titleOf(core)
      return title?.attributes['@text'] || title?.attributes['@placeholder']
    }
    // with no name, the title shows its definition's name, and its text is its id
    expect(await shownText(note)).toBe('Note')
    expect((await core.dataset.represent(note, 'core:string'))).toMatchObject({ ok: true, value: { value: note } })
    const named = await core.dataset.read(note)
    await core.dataset.update(note, named!.rev, { '@name': 'Milk' })
    expect(await shownText(note)).toBe('Milk')
    // a widget's picture is its kind's by default, and one of the core UI's own (DS-23.58)
    expect((await core.dataset.read(note))?.values['@icon']).toMatchObject({ value: 'note' })
    expect((await core.dataset.read(inner))?.values['@icon']).toMatchObject({ value: 'list' })
    await expect(core.dataset.update(note, (await core.dataset.read(note))!.rev, { '@icon': 'rocket' })).rejects.toThrow(/not_an_option/)
    // only a widget has a name: any other data neuron that holds one is refused (DS-8.7)
    await expect(core.dataset.create('core:neuron', { '@name': 'Loose' })).rejects.toThrow()
  })
})

describe('dataset.md DS-26.19, DS-26.20: core:define-ui-widget', () => {
  const at = async (core: Core, width: number) => shown(core, { width, height: 50 })
  it("a widget's UI: its title and actions on top, beside each other from sm and one under the other below it; its content below, scrolling", async () => {
    const core = await createTracked()
    const wide = await at(core, 80)
    const top = (shown: Element) => shown.children.find((one) => one.key === 'top')!
    // the widget list sets its actions and content; core:widget gives the rest (DS-26.20)
    expect(wide.layout?.y_tracks).toEqual([3.5, 'fill'])
    expect(top(wide).layout?.x_tracks).toEqual(['fill', 0])
    // its own action, then + Field, which every widget has (DS-28.7)
    expect(all(top(wide)).filter((one) => one.ui === 'core:ui-button').map((one) => one.attributes['@text']).sort()).toEqual(['+ Field', '+ New'])
    const narrow = await at(core, 15)
    expect(top(narrow).layout?.y_tracks).toEqual([2, 2])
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
    const form = all(shown).find((one) => one.key === 'content' && one.ui === 'core:ui-grid' && one.children.some((child) => child.key === 'size'))!
    const element = (key: string) => all(form.children.find((one) => one.key === key)!.children.find((one) => one.key === 'field')!).find((one) => one.ui !== 'core:ui-grid')!
    const label = (key: string) => all(form.children.find((one) => one.key === key)!).find((one) => one.ui === 'core:ui-text')?.attributes['@text']
    expect(form.children.map((one) => one.key)).toEqual(['size', 'mood', 'any', 'note', 'items', 'due_date'])
    expect([element('size').ui, label('size'), element('size').edits?.field]).toEqual(['core:ui-number-input', 'Size', 'size'])
    expect(element('mood')).toMatchObject({ ui: 'core:ui-choice', attributes: { '@options': ['good', 'bad'] } })
    expect(label('mood')).toBe('Mood')
    // a relation to any neuron: a picker; to a widget: a picker, and the widget's own UI nested below it
    expect(element('any')).toMatchObject({ ui: 'core:ui-neuron-picker', attributes: { '@implements': 'core:neuron', '@target': null }, edits: { neuron: link.id, field: 'any' } })
    expect(element('note')).toMatchObject({ ui: 'core:ui-neuron-picker', attributes: { '@implements': 'core:widget-note' } })
    // naming none, nothing is nested
    const nested = all(form.children.find((one) => one.key === 'note')!).find((one) => one.key === 'shown')!
    expect(nested.children).toEqual([])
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
    // the widget it names shows below, as it shows itself: the note's text area (DS-28.3)
    const shown = await formOf(core, link.id)
    expect(all(shown).find((one) => one.ui === 'core:ui-text-area')?.attributes['@value']).toBe('Milk')
  })

  it("a widget sets how a field shows, or none, by inputs; a checklist shows its tasks as each task's own row", async () => {
    const core = await createTracked()
    const checklist = await core.dataset.create('core:widget-checklist', { title: 'Shop' })
    expect((await core.dataset.runStep(checklist.id, { '@extends': 'add_task()' })).ok).toBe(true)
    const shown = await formOf(core, checklist.id)
    // + Task is its action (DS-26.19)
    expect(all(shown).some((one) => one.ui === 'core:ui-button' && one.attributes['@text'] === '+ Task')).toBe(true)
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
  it('+ Field adds a field shaped as a field at the end of the form, its name to write and its kinds below; one adds it; a name it has is refused', async () => {
    const core = await createTracked()
    const router = await workspaceOf(core)
    const task = await core.dataset.create('core:widget-task', { title: 'Call' })
    await core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@neuron': task.id })
    const view = async () => shown(core)
    const draftOf = async () => all(await view()).find((one) => one.key === 'new_field')
    const plus = buttonOf(await view(), '+ Field')
    expect(await draftOf()).toBeUndefined()
    expect((await core.ui.run(plus.attributes['@click'] as never)).ok).toBe(true)
    // the last cell of the form, after its fields
    const form = all(await view()).find((one) => one.ui === 'core:ui-grid' && one.children.some((child) => child.key === 'new_field'))!
    expect(form.children.map((one) => one.key)).toEqual(['title', 'done', 'new_field'])
    const modal = (await draftOf())!
    // its label is the name to write, open to write in: a title input of a local value of the widget, within the workspace (DS-29.14)
    const name = all(modal).find((one) => one.ui === 'core:ui-title-input')!
    expect(name.attributes).toMatchObject({ '@text': '', '@placeholder': 'New field', '@open': true })
    expect(name.edits).toEqual({ neuron: task.id, field: '@new_field_name', local: true, workspace: router })
    await core.dataset.runStep(task.id, { '@extends': '@set_local()', '@neuron': task.id, '@values': { '@new_field_name': 'Due date' } }, new Map(), { workspace: router })
    const kinds = all(modal).filter((one) => one.ui === 'core:ui-button').map((one) => one.attributes['@text'])
    expect(kinds).toEqual(['Text', 'Long text', 'Number', 'Yes / no', 'Date', 'Link', 'Widget', '×'])
    const date = buttonOf(modal, 'Date')
    const added = await core.ui.run(date.attributes['@click'] as never)
    expect(added.ok, JSON.stringify(added.failed)).toBe(true)
    // a field of its own, keyed by its name in words, labelled as written; it takes the place of the one being added
    expect((await core.dataset.read(task.id))?.stored['@fields']).toEqual({ due_date: { '@extends': 'core:date', '@nullable': true, '@label': 'Due date' } })
    expect(await draftOf()).toBeUndefined()
    const input = fieldOf(await view(), 'Due date')!
    expect(input.edits).toEqual({ neuron: task.id, field: 'due_date' })
    // a field it has already is refused
    const again = await core.dataset.runStep(task.id, { '@extends': '@add_field()', '@name': 'Title', '@kind': 'text' })
    expect([again.ok, again.failed?.refusals[0]?.rule]).toEqual([false, 'DS-24.30'])
    // a widget that shows itself its own way shows the fields added to it below that (DS-26.19): the home, a widget list
    const home = await homeOf(core)
    expect((await core.dataset.runStep(home, { '@extends': '@add_field()', '@name': 'Budget', '@kind': 'number' })).ok).toBe(true)
    await core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@neuron': null })
    expect(fieldOf(await view(), 'Budget')?.ui).toBe('core:ui-number-input')
    expect(listKeys(await view())).toEqual(['items'])
  })
})

describe('dataset.md DS-23.60, DS-28.3: the note', () => {
  it('a note shows its text as a text area that fills it, with no label, a placeholder while it is empty, editing its text', async () => {
    const core = await createTracked()
    const router = await workspaceOf(core)
    const note = await core.dataset.create('core:widget-note', {})
    await core.dataset.runStep(router, { '@extends': '@navigate()', '@router': router, '@neuron': note.id })
    const view = await shown(core)
    const area = all(view).find((one) => one.ui === 'core:ui-text-area')
    expect(area?.attributes).toMatchObject({ '@value': null, '@placeholder': 'Write something…' })
    expect(area?.edits).toEqual({ neuron: note.id, field: 'text' })
    // no label shows over it; what reads it aloud names the field it edits
    expect(area?.label).toBe('Text')
    // it fills the widget, and scrolls inside itself (DS-26.19)
    expect(view.children.find((one) => one.key === 'content')?.attributes['@scroll_y']).toBe(false)
    // a text of many lines
    const editing = (await core.dataset.edit(note.id))!
    expect((await editing.set('text', 'Milk\nEggs')).ok).toBe(true)
    await editing.save()
    const again = all(await shown(core)).find((one) => one.ui === 'core:ui-text-area')
    expect(again?.attributes['@value']).toBe('Milk\nEggs')
  })
})
