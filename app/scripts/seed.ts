/**
 * Seed data for the dev cluster, written through the neuron API (`core.dataset.create`), so every rule of
 * docs/dataset.md checks it. The core gives each neuron its id and `@created_at`, so ids differ between
 * resets while the content stays the same.
 *
 * - definitions: Person (whose `mother` is a Person), Employee (extends Person) and Task;
 * - data neurons: three people, four tasks, and self-evolved neurons that declare their own fields
 *   (DS-8.22).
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
    title,
    body,
    tags,
  }
}

export async function seed(core: Core): Promise<void> {
  const data = core.dataset
  const definition = { as: 'definition' } as const

  // a definition cannot name its own id before the core gives it one (DS-11.6): mother comes in an update
  const draft = await data.create(
    'core:neuron',
    { '@name': 'Person', '@description': 'Someone the app knows about.', '@fields': { first_name: 'core:string', last_name: 'core:string', born_on: { '@extends': 'core:date', '@nullable': true } } },
    definition,
  )
  const person = await data.update(draft.id, draft.rev, {
    '@fields': { ...(draft.stored['@fields'] as JsonObject), mother: { '@extends': draft.id, '@nullable': true } },
  })
  const employee = await data.create(
    person.id,
    { '@name': 'Employee', '@fields': { badge: { '@extends': 'core:string', '@max': 20 }, marked: { '@extends': 'core:boolean', '@default': false } } },
    definition,
  )
  const task = await data.create(
    'core:neuron',
    { '@name': 'Task', '@fields': { title: { '@extends': 'core:string', '@max': 200 }, done: { '@extends': 'core:boolean', '@default': false } } },
    definition,
  )

  const ana = await data.create(person.id, { first_name: 'Ana', last_name: 'López', born_on: '1962-04-18' })
  await data.create(person.id, { first_name: 'David', last_name: 'Hdz', born_on: '1990-07-02', mother: ana.id })
  await data.create(employee.id, { first_name: 'Luis', last_name: 'Pérez', badge: 'L-042' })

  const tasks = ['Water the tomatoes', 'Return library books', 'Sharpen the chisels', 'Book train tickets']
  for (const [index, title] of tasks.entries()) await data.create(task.id, { title, done: index % 2 === 1 })

  for (let index = 0; index < 12; index += 1) {
    const topic = topics[index % topics.length] ?? 'Misc'
    const verb = verbs[Math.floor(index / topics.length) % verbs.length] ?? 'Plan'
    await data.create('core:neuron', selfEvolved(`${verb} ${topic.toLowerCase()} ideas`, `Seeded neuron ${index + 1} about ${topic.toLowerCase()}.`, [topic.toLowerCase(), index % 3 === 0 ? 'pinned' : 'inbox']))
  }
}
