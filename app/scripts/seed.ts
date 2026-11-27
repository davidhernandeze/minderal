/**
 * Seed data for the dev cluster: neurons that follow docs/dataset.md, so Inspect shows no unknown id
 * forms. Deterministic, so every reset shows the same dataset: ids are UUIDv7s from fixed times and
 * fixed random bits, and `@created_at` is the time each id carries (DS-20.2).
 *
 * - definitions: Person, Employee (extends Person) and Task;
 * - data neurons: three people, four tasks, and self-evolved neurons that declare their own fields
 *   (DS-8.22).
 *
 * The showcase grows with each phase of docs/implementation.md.
 */
import { uuidV7 } from '../../core/src/neurons/uuid.ts'

type Seed = { _id: string } & Record<string, unknown>

const start = Date.parse('2026-11-01T09:00:00Z')
let sequence = 0

/** A fixed id and creation time: the next minute after the last, with random bits from the sequence. */
function next(prefix: 'def' | 'data'): { _id: string; '@created_at': string } {
  sequence += 1
  const time = start + sequence * 60_000
  const id = uuidV7(time, (bytes) => bytes.fill(sequence % 256))
  return { _id: `${prefix}:${id}`, '@created_at': new Date(time).toISOString() }
}

const topics = ['Garden', 'Reading', 'Kitchen', 'Travel', 'Workshop', 'Music']
const verbs = ['Plan', 'Review', 'Sketch', 'Fix']

export function seedDocuments(): Seed[] {
  sequence = 0
  const person = next('def')
  const employee = next('def')
  const task = next('def')
  const definitions: Seed[] = [
    {
      ...person,
      '@name': 'Person',
      '@description': 'Someone the app knows about.',
      '@fields': {
        first_name: 'core:string',
        last_name: 'core:string',
        born_on: { '@extends': 'core:date', '@nullable': true },
        mother: { '@extends': person._id, '@nullable': true },
      },
    },
    {
      ...employee,
      '@extends': person._id,
      '@name': 'Employee',
      '@fields': { badge: { '@extends': 'core:string', '@max': 20 }, marked: { '@extends': 'core:boolean', '@default': false } },
    },
    {
      ...task,
      '@name': 'Task',
      '@fields': { title: { '@extends': 'core:string', '@max': 200 }, done: { '@extends': 'core:boolean', '@default': false } },
    },
  ]

  const ana = next('data')
  const people: Seed[] = [
    { ...ana, '@extends': person._id, first_name: 'Ana', last_name: 'López', born_on: '1962-04-18' },
    { ...next('data'), '@extends': person._id, first_name: 'David', last_name: 'Hdz', born_on: '1990-07-02', mother: ana._id },
    { ...next('data'), '@extends': employee._id, first_name: 'Luis', last_name: 'Pérez', badge: 'L-042' },
  ]

  const tasks: Seed[] = ['Water the tomatoes', 'Return library books', 'Sharpen the chisels', 'Book train tickets'].map((title, index) => ({
    ...next('data'),
    '@extends': task._id,
    title,
    done: index % 2 === 1,
  }))

  // self-evolved: each declares its own fields (DS-8.9, DS-8.22)
  const neurons: Seed[] = Array.from({ length: 12 }, (_, index) => {
    const topic = topics[index % topics.length] ?? 'Misc'
    const verb = verbs[Math.floor(index / topics.length) % verbs.length] ?? 'Plan'
    return {
      ...next('data'),
      '@fields': {
        title: 'core:string',
        body: { '@extends': 'core:string', '@multiline': true, '@max': 2000 },
        tags: { '@extends': 'core:inline-list', '@items_extend': 'core:string', '@max_items': 10 },
      },
      title: `${verb} ${topic.toLowerCase()} ideas`,
      body: `Seeded neuron ${index + 1} about ${topic.toLowerCase()}.`,
      tags: [topic.toLowerCase(), index % 3 === 0 ? 'pinned' : 'inbox'],
    }
  })

  return [...definitions, ...people, ...tasks, ...neurons]
}

/** A self-evolved neuron written now, for activity and for the app's "add" box. */
export function selfEvolvedNeuron(id: string, createdAt: string, title: string, body: string, tags: string[]): Seed {
  return {
    _id: id,
    '@created_at': createdAt,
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
