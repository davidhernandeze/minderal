/**
 * Seed data for the dev cluster, written through the neuron API (`core.dataset.create`), so every rule of
 * docs/dataset.md checks it. The core gives each neuron its id and `@created_at`, so ids differ between
 * resets while the content stays the same.
 *
 * - definitions: Description (a text type), Person (whose `mother` is a Person, with a text and a
 *   description), Employee (extends Person), Task, and Team (a list with a name, §22);
 * - data neurons: three people, four tasks, and self-evolved neurons that declare their own fields
 *   (DS-8.22);
 * - lists: Family, with two people through entries and one as a child, and Today, whose tasks are its
 *   children (DS-22.3).
 *
 * The app neuron is already there: every dataset gets it when it is created (DS-1.12). The showcase grows
 * with each phase of docs/implementation.md.
 */
import type { Core, JsonObject } from '../../core/src/index.ts'

const topics = ['Garden', 'Reading', 'Kitchen', 'Travel', 'Workshop', 'Music']
const verbs = ['Plan', 'Review', 'Sketch', 'Fix']

/** The values of a self-evolved neuron with a title, a body and tags. */
export function selfEvolved(title: string, body: string, tags: string[]): JsonObject {
  return {
    '@fields': {
      title: 'core:string',
      body: { '@extends': 'core:string', '@multiline': true, '@max': 2000 },
      tags: { '@extends': 'core:inline-list', '@items_extend': 'core:string', '@max_items': 10 },
    },
    '@to': { 'core:string': 'title' },
    title,
    body,
    tags,
  }
}

export async function seed(core: Core): Promise<void> {
  const data = core.dataset
  const definition = { as: 'definition' } as const

  // a type of its own for one sentence about a neuron, so any definition can give one (§16 example)
  const description = await data.create('core:string', { '@name': 'Description', '@description': 'One sentence about a neuron, for a card or a search result.' }, definition)
  // a definition cannot name its own id before the core gives it one (DS-11.6): mother comes in an update
  const draft = await data.create(
    'core:neuron',
    { '@name': 'Person', '@description': 'Someone the app knows about.', '@fields': { first_name: 'core:string', last_name: 'core:string', born_on: { '@extends': 'core:date', '@nullable': true } } },
    definition,
  )
  const person = await data.update(draft.id, draft.rev, {
    '@fields': { ...(draft.stored['@fields'] as JsonObject), mother: { '@extends': draft.id, '@nullable': true } },
    // its text (DS-16.10), and a description that reads through the relation (DS-16.17)
    '@to': {
      'core:string': { '@extends': 'core:to-string-template', '@expression': '${first_name} ${last_name}' },
      [description.id]: { '@extends': 'core:to-string-template', '@expression': '${core:string}, born ${born_on.core:year}, mother: ${mother}' },
    },
  })
  const employee = await data.create(
    person.id,
    { '@name': 'Employee', '@fields': { badge: { '@extends': 'core:string', '@max': 20 }, marked: { '@extends': 'core:boolean', '@default': false } } },
    definition,
  )
  const task = await data.create(
    'core:neuron',
    {
      '@name': 'Task',
      '@fields': { title: { '@extends': 'core:string', '@max': 200 }, done: { '@extends': 'core:boolean', '@default': false } },
      '@to': { 'core:string': 'title' },
    },
    definition,
  )

  // a list with a name of its own: authors may extend core:list (DS-22.1)
  const team = await data.create('core:list', { '@name': 'Team', '@fields': { name: 'core:string' }, '@to': { 'core:string': 'name' } }, definition)
  const family = await data.create(team.id, { name: 'Family', '@items_extend': person.id })
  const today = await data.create(team.id, { name: 'Today', '@items_extend': task.id })

  const ana = await data.create(person.id, { first_name: 'Ana', last_name: 'López', born_on: '1962-04-18' })
  const david = await data.create(person.id, { first_name: 'David', last_name: 'Hdz', born_on: '1990-07-02', mother: ana.id })
  // Luis belongs to Family only: a child of the list, with no entry (§22)
  await data.create(employee.id, { first_name: 'Luis', last_name: 'Pérez', badge: 'L-042', '@parent': family.id })
  // Ana and David may be in many lists: each through an entry, David placed first (DS-22.4, DS-20.14)
  await data.add(family.id, ana.id)
  await data.add(family.id, david.id, { place: 'first' })

  const tasks = ['Water the tomatoes', 'Return library books', 'Sharpen the chisels', 'Book train tickets']
  for (const [index, title] of tasks.entries()) await data.create(task.id, { title, done: index % 2 === 1, '@parent': today.id })

  for (let index = 0; index < 12; index += 1) {
    const topic = topics[index % topics.length] ?? 'Misc'
    const verb = verbs[Math.floor(index / topics.length) % verbs.length] ?? 'Plan'
    await data.create('core:neuron', selfEvolved(`${verb} ${topic.toLowerCase()} ideas`, `Seeded neuron ${index + 1} about ${topic.toLowerCase()}.`, [topic.toLowerCase(), index % 3 === 0 ? 'pinned' : 'inbox']))
  }
}
