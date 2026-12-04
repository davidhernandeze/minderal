import { createDataset, library, type Core, type Element, type NeuronInstance } from '@minderal/core'
import { describe, expect, it } from 'vitest'
import { freshHome, track } from '../support/datasets.js'

/** Trees (dataset.md DS-23.23): nodes that open, their branches, and what an open node shows. */

const definition = { as: 'definition' } as const
type Address = NonNullable<Element['items']>['address']

async function fresh(): Promise<Core> {
  return track(await createDataset({ home: freshHome() }))
}

/** The texts an element shows, depth first. */
function texts(element: Element): string[] {
  const own = typeof element.attributes['@text'] === 'string' ? [element.attributes['@text']] : []
  return [...own, ...element.children.flatMap(texts)]
}

/** A node's row, its text and its id, and a tree of it, as the definitions here say they show (DS-23.27). */
const node = {
  'core:ui-tree': {},
  'core:ui-tree-row': { 'core:ui-text': { '@text': '${core:string()}' }, id: { '@extends': 'core:ui-text', '@order': 2, '@text': '${core:neuron-id()}' } },
}

/** The first nodes of the tree at an address, or the branches of a node. */
async function nodes(core: Core, address: Address, limit = 50) {
  const page = await core.ui.items(address, { limit })
  if (page.error !== null) throw new Error(JSON.stringify(page.error.error))
  return page.items
}

/** The texts of each node at an address. */
async function shown(core: Core, address: Address): Promise<string[][]> {
  return (await nodes(core, address)).map((node) => texts(node.element))
}

/** A person with a name, a mother, and a list of friends, whose text is its name. */
async function family(core: Core) {
  const data = core.dataset
  const draft = await data.create('core:neuron', { '@name': 'person', '@fields': { name: 'core:string' }, '@to': { 'core:string': 'name', ...node } }, definition)
  const person = await data.update(draft.id, draft.rev, {
    '@fields': { name: 'core:string', mother: { '@extends': draft.id, '@nullable': true }, next: { '@extends': draft.id, '@nullable': true }, friends: { '@extends': 'core:list', '@nullable': true } },
  })
  return { data, person }
}

describe('§23 trees: what they are', () => {
  it('DS-23.23, DS-23.26: core:ui-tree, its rows and what an open node shows', () => {
    expect(library.chain('core:ui-tree-row')).toEqual(['core:ui-tree-row', 'core:ui-grid-row', 'core:ui', 'core:inline', 'core:neuron'])
    expect(library.chain('core:ui-expanded')).toEqual(['core:ui-expanded', 'core:ui', 'core:inline', 'core:neuron'])
    expect(library.storedForm('core:ui-tree')?.['@fields']).toEqual({
      '@each': { '@extends': 'core:member-name', '@nullable': true },
      '@items_ui': { '@extends': 'core:ui-id', '@default': 'core:ui-tree-row' },
      '@search': { '@extends': 'core:boolean', '@default': false },
      '@branches': { '@extends': 'core:branches', '@nullable': true },
    })
    expect(library.chain('core:branches')).toEqual(['core:branches', 'core:primitive', 'core:inline', 'core:neuron'])
  })

  it('DS-23.25: @branches takes a source, or { "@inverse": name }, and is never a template', async () => {
    const core = await fresh()
    const write = (branches: unknown) => core.dataset.create('core:neuron', { '@fields': { a: 'core:string' }, '@to': { 'core:ui-tree': { '@branches': branches } } }, definition)
    expect((await write('${a}')).state).toBe('valid')
    expect((await write({ '@inverse': 'mother' })).state).toBe('valid')
    expect((await write({ '@inverse': '@parent' })).state).toBe('valid')
    await expect(write({ '@inverse': 'Not A Name' })).rejects.toMatchObject({ refusals: [{ rule: 'DS-23.23' }] })
    await expect(write('the ${a} text')).rejects.toMatchObject({ refusals: [{ rule: 'DS-23.23' }] })
  })
})

describe('§23 trees: nodes and branches (DS-23.23)', () => {
  it('first nodes are the items of a list, or else the thing itself; each asked for its row (DS-23.20)', async () => {
    const core = await fresh()
    const { data, person } = await family(core)
    const ana = await data.create(person.id, { name: 'Ana' })
    const bo = await data.create(person.id, { name: 'Bo' })
    const people = await data.create('core:list', { '@items_extend': person.id, '@to': { 'core:ui-tree': {} } })
    await data.add(people.id, ana.id)
    await data.add(people.id, bo.id)
    const ofList = (await core.ui.element(people.id, 'core:ui-tree')).element
    expect(ofList.ui).toBe('core:ui-tree')
    const first = await nodes(core, ofList.items!.address)
    expect(first.map((node) => [node.element.ui, texts(node.element)])).toEqual([
      ['core:ui-tree-row', ['Ana', ana.id]],
      ['core:ui-tree-row', ['Bo', bo.id]],
    ])
    const ofOne = (await core.ui.element(ana.id, 'core:ui-tree')).element
    expect(await shown(core, ofOne.items!.address)).toEqual([['Ana', ana.id]])
  })

  it('@branches null: a list node holds its items, and any other neuron its children, by @position', async () => {
    const core = await fresh()
    const data = core.dataset
    const folder = await data.create('core:neuron', { '@fields': { name: 'core:string' }, '@to': { 'core:string': 'name', ...node }, name: 'Root' })
    const second = await data.create('core:neuron', { '@fields': { name: 'core:string' }, '@to': { 'core:string': 'name', ...node }, name: 'second', '@parent': folder.id })
    await data.create('core:neuron', { '@fields': { name: 'core:string' }, '@to': { 'core:string': 'name', ...node }, name: 'first', '@parent': folder.id }, { place: { before: second.id } })
    const tree = (await core.ui.element(folder.id, 'core:ui-tree')).element
    const [root] = await nodes(core, tree.items!.address)
    expect(root?.element.node?.leaf).toBe(false)
    expect((await shown(core, root!.element.node!.branches)).map((one) => one[0])).toEqual(['first', 'second'])
    const [first] = await nodes(core, root!.element.node!.branches)
    expect(first?.element.node?.leaf).toBe(true)
    expect(await nodes(core, first!.element.node!.branches)).toEqual([])
  })

  it('@branches as a source gives a list, whose items they are, or one neuron; @each names the node', async () => {
    const core = await fresh()
    const { data, person } = await family(core)
    const friends = await data.create('core:list', { '@items_extend': person.id })
    const ana = await data.create(person.id, { name: 'Ana', friends: friends.id })
    await data.add(friends.id, (await data.create(person.id, { name: 'Bo' })).id)
    await data.add(friends.id, (await data.create(person.id, { name: 'Cy' })).id)
    const ofList = await data.create(person.id, { name: 'x', '@to': { 'core:ui': { '@extends': 'core:ui-tree', '@of': `\${@}`, '@each': 'one', '@branches': '${one.friends}' } } })
    const tree = (await core.ui.element(ana.id, 'core:ui-tree')).element
    expect(tree.items).toBeDefined()
    // as written in the person definition, read at each node
    const shows = await data.create('core:neuron', { '@fields': { who: person.id } }, definition)
    const holder = await data.create(shows.id, { who: ana.id, '@to': { 'core:ui': { '@extends': 'core:ui-tree', '@of': '${who}', '@each': 'one', '@branches': '${one.friends}' } } })
    const part = (await core.ui.element(holder.id)).element
    const [root] = await nodes(core, part.items!.address)
    expect((await shown(core, root!.element.node!.branches)).map((one) => one[0])).toEqual(['Bo', 'Cy'])
    // one neuron: the mother
    const mother = await data.create(person.id, { name: 'Eva' })
    const child = await data.create(person.id, { name: 'Fe', mother: mother.id })
    const line = await data.create(shows.id, { who: child.id, '@to': { 'core:ui': { '@extends': 'core:ui-tree', '@of': '${who}', '@each': 'one', '@branches': '${one.mother}' } } })
    const [fe] = await nodes(core, (await core.ui.element(line.id)).element.items!.address)
    const [eva] = await nodes(core, fe!.element.node!.branches)
    expect(texts(eva!.element)[0]).toBe('Eva')
    expect(eva!.element.node?.leaf).toBe(true)
    expect(ofList.state).toBe('valid')
  })

  it('{ "@inverse": name }: the neurons that hold the node in that relation, by _id', async () => {
    const core = await fresh()
    const { data, person } = await family(core)
    const eva = await data.create(person.id, { name: 'Eva' })
    const kids = [await data.create(person.id, { name: 'Zoe', mother: eva.id }), await data.create(person.id, { name: 'Al', mother: eva.id })]
    const shows = await data.create('core:neuron', { '@fields': { who: person.id } }, definition)
    const holder = await data.create(shows.id, { who: eva.id, '@to': { 'core:ui': { '@extends': 'core:ui-tree', '@of': '${who}', '@branches': { '@inverse': 'mother' } } } })
    const [root] = await nodes(core, (await core.ui.element(holder.id)).element.items!.address)
    const branches = await nodes(core, root!.element.node!.branches)
    expect(branches.map((one) => one.element.thing)).toEqual([...kids].sort((a, b) => (a.id < b.id ? -1 : 1)).map((one) => ({ kind: 'neuron', id: one.id })))
    // a deleted holder holds nothing
    await data.delete(kids[0]!.id, kids[0]!.rev)
    expect((await nodes(core, root!.element.node!.branches)).map((one) => texts(one.element)[0])).toEqual(['Al'])
  })

  it('an open node shows core:ui-expanded: the tree child alone, or the node’s own with the child as its layer 1; it MAY hold another tree', async () => {
    const core = await fresh()
    const { data, person } = await family(core)
    const friends = await data.create('core:list', { '@items_extend': person.id })
    await data.add(friends.id, (await data.create(person.id, { name: 'Bo' })).id)
    const ana = await data.create(person.id, { name: 'Ana', friends: friends.id })
    const shows = await data.create('core:neuron', { '@fields': { who: person.id } }, definition)
    const holder = await data.create(shows.id, {
      who: ana.id,
      '@to': { 'core:ui': { '@extends': 'core:ui-tree', '@of': '${who}', '@each': 'node', 'core:ui-expanded': { 'core:ui-text': { '@text': 'inside ${node}' }, pals: { '@extends': 'core:ui-tree', '@order': 1, '@of': '${node.friends}' } } } },
    })
    const [root] = await nodes(core, (await core.ui.element(holder.id)).element.items!.address)
    const open = (await core.ui.element(root!.element.node!.expanded!)).element
    expect(open.ui).toBe('core:ui-expanded')
    expect(texts(open)[0]).toBe('inside Ana')
    const pals = open.children.find((child) => child.key === 'pals')!
    expect(await shown(core, pals.items!.address)).toEqual([['Bo', expect.stringMatching(/^data:/)]])
    // a person whose own core:ui-expanded adds a note: the tree's child is its layer 1
    await data.update(person.id, (await data.read(person.id))!.rev, { '@to': { 'core:string': 'name', ...node, 'core:ui-expanded': { note: { '@extends': 'core:ui-text', '@order': 2, '@text': 'a person' } } } })
    const again = (await core.ui.element(root!.element.node!.expanded!)).element
    expect(texts(again)).toEqual(['inside Ana', 'a person'])
    expect(again.children.map((child) => child.key)).toEqual(['core:ui-text', 'pals', 'note'])
    // a tree without core:ui-expanded opens only its branches
    const plain = await data.create(shows.id, { who: ana.id, '@to': { 'core:ui': { '@extends': 'core:ui-tree', '@of': '${who}' } } })
    const [only] = await nodes(core, (await core.ui.element(plain.id)).element.items!.address)
    expect(only!.element.node?.expanded).toBeUndefined()
  })

  it('the §23 example: a tree of projects, each with its text, id and definition, whose open node shows a tree of its members', async () => {
    const core = await fresh()
    const data = core.dataset
    const project = await data.create('core:neuron', { '@name': 'project', '@fields': { name: 'core:string', members: { '@extends': 'core:list', '@nullable': true } }, '@to': { 'core:string': 'name', ...node } }, definition)
    const draft = await data.create('core:neuron', { '@name': 'task', '@fields': { name: 'core:string' }, '@to': { 'core:string': 'name', ...node } }, definition)
    const task = await data.update(draft.id, draft.rev, { '@fields': { name: 'core:string', project: project.id } })
    const team = await data.create('core:list', {})
    const apollo = await data.create(project.id, { name: 'Apollo', members: team.id })
    await data.add(team.id, (await data.create(project.id, { name: 'Member' })).id)
    await data.create(task.id, { name: 'Launch', project: apollo.id })
    const projects = await data.create('core:list', { '@items_extend': project.id })
    await data.add(projects.id, apollo.id)
    const board = await data.create('core:neuron', {
      '@fields': { projects: 'core:list' },
      projects: projects.id,
      '@to': {
        'core:ui-tree': {
          '@of': '${projects}',
          '@each': 'node',
          '@branches': { '@inverse': 'project' },
          'core:ui-tree-row': { 'core:ui-flag': { '@order': 1, '@text': '${node.core:def-name()}' } },
          'core:ui-expanded': { members: { '@extends': 'core:ui-tree', '@of': '${node.members}' } },
        },
      },
    })
    const tree = (await core.ui.element(board.id, 'core:ui-tree')).element
    const [root] = await nodes(core, tree.items!.address)
    expect(texts(root!.element)).toEqual(['Apollo', 'project', apollo.id])
    expect((await shown(core, root!.element.node!.branches)).map((one) => one[0])).toEqual(['Launch'])
    const open = (await core.ui.element(root!.element.node!.expanded!)).element
    expect((await shown(core, open.children[0]!.items!.address)).map((one) => one[0])).toEqual(['Member'])
  })
})

describe('§23 trees: termination (DS-23.30, T5)', () => {
  it('T5: a tree of relations that loop opens as far as a person opens it, and a node under itself is an error', async () => {
    const core = await fresh()
    const { data, person } = await family(core)
    const a = await data.create(person.id, { name: 'A' })
    const b = await data.create(person.id, { name: 'B', next: a.id })
    await data.update(a.id, a.rev, { next: b.id })
    const shows = await data.create('core:neuron', { '@fields': { who: person.id } }, definition)
    const holder = await data.create(shows.id, { who: a.id, '@to': { 'core:ui': { '@extends': 'core:ui-tree', '@of': '${who}', '@each': 'node', '@branches': '${node.next}' } } })
    // each level is opened by a person: A, B, A, B … until more than 32 parts are inside one another
    let level = (await core.ui.element(holder.id)).element.items!.address
    const names: string[] = []
    let last: Element | undefined
    for (let depth = 0; depth < 40; depth += 1) {
      const page = await core.ui.items(level, { limit: 5 })
      if (page.error !== null) {
        last = page.error
        break
      }
      const [node] = page.items
      if (node?.element.node === undefined) {
        last = node?.element
        break
      }
      names.push(texts(node.element)[0] as string)
      level = node.element.node.branches
    }
    expect(names.slice(0, 4)).toEqual(['A', 'B', 'A', 'B'])
    expect(names.length).toBe(32)
    expect(last?.error?.[0]).toMatchObject({ code: 'too_deep', rule: 'DS-23.30' })
    // a node that is its own branch is the same thing under the same key inside itself
    const self = await data.create(person.id, { name: 'S' })
    await data.update(self.id, self.rev, { next: self.id })
    const mirror = await data.create(shows.id, { who: self.id, '@to': { 'core:ui': { '@extends': 'core:ui-tree', '@of': '${who}', '@each': 'node', '@branches': '${node.next}' } } })
    const [s] = await nodes(core, (await core.ui.element(mirror.id)).element.items!.address)
    const [inner] = await nodes(core, s!.element.node!.branches)
    expect(inner?.element.error?.[0]).toMatchObject({ rule: 'DS-13.7', values: { reason: 'cycle' } })
    // an open node that shows a tree of itself
    const looking = await data.create(shows.id, { who: a.id, '@to': { 'core:ui': { '@extends': 'core:ui-tree', '@of': '${who}', '@each': 'node', 'core:ui-expanded': { again: { '@extends': 'core:ui-tree', '@of': '${node}' } } } } })
    const [first] = await nodes(core, (await core.ui.element(looking.id)).element.items!.address)
    const open = (await core.ui.element(first!.element.node!.expanded!)).element
    const [itself] = await nodes(core, open.children[0]!.items!.address)
    expect(itself?.element.error?.[0]).toMatchObject({ rule: 'DS-13.7' })
    // and the core keeps serving
    expect(((await data.read(a.id)) as NeuronInstance).text).toBe('A')
  })
})
