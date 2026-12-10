import { type Core, type Element } from '@minderal/core'
import { describe, expect, it } from 'vitest'
import { createTracked } from '../support/datasets.js'
import { all, go, shown } from '../support/frame.js'

/**
 * Neuron strings (dataset.md DS-21.27): text whose marks name data neurons; `@mention` puts a mark in one (DS-24.31);
 * a neuron text shows it, each mark a link, and lists the neurons a mark may name (DS-23.65); and the neurons a note
 * names are found from them (DS-20.27, DS-28.3).
 */

const size = { width: 80, height: 46 }

/** A widget of a story, a neuron string as long as one may be, and a plain text. */
const storied = async (core: Core) =>
  core.dataset.create('core:widget', { '@name': 'Story', '@fields': { story: { '@extends': 'core:neuron-string', '@nullable': true }, plain: { '@extends': 'core:string', '@nullable': true } } }, { as: 'definition' })

async function textOf(core: Core, note: string): Promise<Element> {
  await go(core, note)
  return all(await shown(core)).find((one) => one.chain.includes('core:ui-neuron-text'))!
}

describe('dataset.md DS-21.27: core:neuron-string', () => {
  it('takes text, marks of data neurons, with a field or not, and {{{{ for {{; refuses any other {{', async () => {
    const core = await createTracked()
    const person = await core.dataset.create('core:widget-note', { '@name': 'David' })
    const ok = await core.dataset.create('core:widget-note', { text: `with {{${person.id}}} and {{${person.id}.text}}, {{{{ is text` })
    expect(ok.state).toBe('valid')
    for (const text of ['an {{ open', '{{core:widget}}', `{{${person.id}.not a name}}`]) {
      const one = await core.dataset.create('core:widget-note', { text }).catch((error: { refusals?: { code: string; rule: string }[] }) => error)
      expect('refusals' in one ? one.refusals?.map((refusal) => [refusal.code, refusal.rule]) : one, text).toContainEqual(['not_valid', 'DS-21.27'])
    }
  })

  it('holds at most 256 marks', async () => {
    const core = await createTracked()
    const person = await core.dataset.create('core:widget-note', { '@name': 'David' })
    const story = (await storied(core)).id
    const marks = (count: number) => Array.from({ length: count }, () => `{{${person.id}}}`).join('')
    expect((await core.dataset.create(story, { story: marks(256) })).state).toBe('valid')
    const one = await core.dataset.create(story, { story: marks(257) }).catch((error: { refusals?: { rule: string }[] }) => error)
    expect('refusals' in one ? one.refusals?.map((refusal) => refusal.rule) : one).toContain('DS-21.27')
  })
})

describe('dataset.md DS-24.31: @mention', () => {
  it('puts a mark where a person places it, counting each mark as one character', async () => {
    const core = await createTracked()
    const person = await core.dataset.create('core:widget-note', { '@name': 'David' })
    const note = await core.dataset.create('core:widget-note', { text: 'with  today' })
    expect((await core.dataset.runStep(note.id, { '@extends': '@mention()', '@field': 'text', '@target': person.id, '@at': 5 })).ok).toBe(true)
    expect((await core.dataset.read(note.id))?.stored.text).toBe(`with {{${person.id}}} today`)
    // after the mark, which counts as one: 5 + 1 + 6
    expect((await core.dataset.runStep(note.id, { '@extends': '@mention()', '@field': 'text', '@target': person.id, '@at': 12 })).ok).toBe(true)
    expect((await core.dataset.read(note.id))?.stored.text).toBe(`with {{${person.id}}} today{{${person.id}}}`)
  })

  it('with @reads, the mark reads that field of the neuron, which it must have', async () => {
    const core = await createTracked()
    const person = await core.dataset.create('core:widget-note', { '@name': 'David', text: 'likes films' })
    const note = await core.dataset.create('core:widget-note', { text: 'David ' })
    expect((await core.dataset.runStep(note.id, { '@extends': '@mention()', '@field': 'text', '@target': person.id, '@at': 6, '@reads': 'text' })).ok).toBe(true)
    expect((await core.dataset.read(note.id))?.stored.text).toBe(`David {{${person.id}.text}}`)
    const missing = await core.dataset.runStep(note.id, { '@extends': '@mention()', '@field': 'text', '@target': person.id, '@at': 0, '@reads': 'email' })
    expect(missing.failed?.refusals.map((one) => [one.code, one.rule])).toContainEqual(['not_valid', 'DS-24.31'])
  })

  it('refuses a place past the end, a field that is no neuron string, and a neuron that is not there', async () => {
    const core = await createTracked()
    const person = await core.dataset.create('core:widget-note', { '@name': 'David' })
    const note = await core.dataset.create('core:widget-note', { text: 'hi' })
    const refused = async (step: Record<string, unknown>) => (await core.dataset.runStep(note.id, { '@extends': '@mention()', ...step } as never)).failed?.refusals.map((one) => [one.code, one.rule])
    expect(await refused({ '@field': 'text', '@target': person.id, '@at': 3 })).toContainEqual(['not_valid', 'DS-24.31'])
    expect(await refused({ '@field': 'text', '@target': 'data:00000000-0000-4000-8000-000000000000', '@at': 0 })).toContainEqual(['missing_target', 'DS-24.31'])
    expect((await core.dataset.read(note.id))?.stored.text).toBe('hi')
    const story = await core.dataset.create((await storied(core)).id, { plain: 'hi' })
    const plain = await core.dataset.runStep(story.id, { '@extends': '@mention()', '@field': 'plain', '@target': person.id, '@at': 0 })
    expect(plain.failed?.refusals.map((one) => [one.code, one.rule])).toContainEqual(['not_valid', 'DS-24.31'])
  })
})

describe('dataset.md DS-23.65, DS-28.3: a neuron text', () => {
  it('shows its parts, a mark as the name or the field of the neuron it names, and unknown for one that is not there', async () => {
    const core = await createTracked()
    const person = await core.dataset.create('core:widget-note', { '@name': 'David', text: 'likes films' })
    const gone = await core.dataset.create('core:widget-note', { '@name': 'Gone' })
    const note = await core.dataset.create('core:widget-note', { text: `with {{${person.id}}} who {{${person.id}.text}}, not {{${gone.id}}}` })
    expect((await core.dataset.runStep(gone.id, { '@extends': '@delete()' })).ok).toBe(true)
    const text = await textOf(core, note.id)
    const parts = text.attributes['@parts'] as Record<string, unknown>[]
    expect(parts.map((part) => part.text ?? part.value ?? part.name)).toEqual(['with ', 'David', ' who ', 'likes films', ', not ', null])
    // a mark of its name lists the fields another mark of it may read, with their labels and values
    expect(parts[1]).toMatchObject({ mark: `{{${person.id}}}`, id: person.id, name: 'David', icon: 'note', fields: [{ name: 'text', label: 'Text', value: 'likes films' }] })
    // a mark of a field: the value, the field and its label, and the neuron's name
    expect(parts[3]).toMatchObject({ mark: `{{${person.id}.text}}`, id: person.id, name: 'David', field: 'text', label: 'Text', value: 'likes films' })
    expect(parts[3]).not.toHaveProperty('fields')
    // a link opens the neuron in a new tab of the pane in focus
    const before = (await core.ui.panes()).panes[0]!.tabs.length
    expect((await core.ui.run(parts[1]!.open as never)).ok).toBe(true)
    const pane = (await core.ui.panes()).panes[0]!
    expect(pane.tabs.length).toBe(before + 1)
    // a value read once, as the part is converted: it shows a new name when it is asked for again
    expect(text.edits).toMatchObject({ neuron: note.id, field: 'text' })
  })

  it('a mark of a name lists its relations as fields that name a neuron, with its name and icon; an empty one is left out', async () => {
    const core = await createTracked()
    const person = (await core.dataset.create('core:widget', { '@name': 'Person', '@fields': { friend: { '@extends': 'core:neuron', '@nullable': true }, email: { '@extends': 'core:string', '@nullable': true } } }, { as: 'definition' })).id
    const carla = await core.dataset.create(person, { '@name': 'Carla', email: 'carla@example.com' })
    const beto = await core.dataset.create(person, { '@name': 'Beto', friend: carla.id })
    const note = await core.dataset.create('core:widget-note', { text: `{{${beto.id}}} and {{${carla.id}}}` })
    const parts = (await textOf(core, note.id)).attributes['@parts'] as Record<string, unknown>[]
    expect(parts[0]!.fields).toEqual([{ name: 'friend', label: 'Friend', value: 'Carla', target: carla.id, icon: 'widget' }, { name: 'email', label: 'Email', value: null }])
    // Carla names no friend: only her email
    expect(parts[2]!.fields).toEqual([{ name: 'email', label: 'Email', value: 'carla@example.com' }])
  })

  it('lists the neurons a mark may name by what a person writes, and @mention puts the one chosen where the person is', async () => {
    const core = await createTracked()
    const person = await core.dataset.create('core:widget-note', { '@name': 'David' })
    await core.dataset.create('core:widget-note', { '@name': 'Beto' })
    const note = await core.dataset.create('core:widget-note', { text: 'with ' })
    const text = await textOf(core, note.id)
    const choices = text.children[0]!
    expect(choices).toMatchObject({ key: 'choices', ui: 'core:ui-grid-list', attributes: { '@search': true } })
    const page = await core.ui.items(choices.items!.address, { search: 'dav' }, size)
    expect(page.items.map((one) => one.element.thing)).toEqual([{ kind: 'neuron', id: person.id }])
    expect(page.items[0]!.element.children[0]).toMatchObject({ ui: 'core:ui-icon', attributes: { '@icon': 'note', '@text': 'David' } })
    // the event the element declares, run with the neuron chosen and the place
    const run = await core.ui.run(text.attributes['@mention'] as never, { '@target': person.id, '@at': 5 })
    expect(run.ok, JSON.stringify(run)).toBe(true)
    expect((await core.dataset.read(note.id))?.stored.text).toBe(`with {{${person.id}}}`)
    // what is given never changes what the step sets
    const other = await core.ui.run(text.attributes['@mention'] as never, { '@field': '@name', '@target': person.id, '@at': 0 })
    expect(other.ok).toBe(true)
    expect((await core.dataset.read(note.id))?.stored['@name'] ?? null).toBeNull()
  })

  it('lists the fields of the neuron it edits, but the one it edits, so a mark of it may read them', async () => {
    const core = await createTracked()
    const contact = (await core.dataset.create('core:widget', { '@name': 'Contact', '@fields': { email: { '@extends': 'core:string', '@nullable': true }, story: { '@extends': 'core:neuron-string', '@nullable': true } } }, { as: 'definition' })).id
    const ana = await core.dataset.create(contact, { '@name': 'Ana', email: 'ana@example.com', story: 'Write to ' })
    await go(core, ana.id)
    const text = all(await shown(core)).find((one) => one.chain.includes('core:ui-neuron-text'))!
    expect(text.attributes['@neuron_fields']).toEqual([{ name: 'email', label: 'Email', value: 'ana@example.com' }])
    // `.@email`: a mark of its own email
    expect((await core.ui.run(text.attributes['@mention'] as never, { '@target': ana.id, '@at': 9, '@reads': 'email' })).ok).toBe(true)
    expect((await core.dataset.read(ana.id))?.stored.story).toBe(`Write to {{${ana.id}.email}}`)
    const parts = (await textOf(core, ana.id)).attributes['@parts'] as Record<string, unknown>[]
    expect(parts[1]).toMatchObject({ id: ana.id, field: 'email', value: 'ana@example.com' })
  })

  it('a field of a neuron string shows as a neuron text in a form', async () => {
    const core = await createTracked()
    const one = await core.dataset.create((await storied(core)).id, {})
    await go(core, one.id)
    expect(all(await shown(core)).some((element) => element.ui === 'core:ui-neuron-text' && element.edits?.field === 'story')).toBe(true)
  })
})

describe('dataset.md DS-20.27, DS-28.3: the neurons a note names', () => {
  it('a note emits the search form of its text and each id it names, so the notes that name a neuron are found', async () => {
    const core = await createTracked()
    const person = await core.dataset.create('core:widget-note', { '@name': 'David' })
    const note = await core.dataset.create('core:widget-note', { text: `Movies with {{${person.id}}}` })
    await core.dataset.create('core:widget-note', { text: 'Movies alone' })
    expect(await core.dataset.lookup('core:widget-note', 'text', person.id)).toEqual([note.id])
    // and its words, without the marks
    expect((await core.dataset.lookup('core:widget-note', 'text', 'movies with')).sort()).toEqual([note.id])
  })
})
