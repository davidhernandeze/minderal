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
 *   children (DS-22.3);
 * - UI (§23): a row for persons and a flag for marked employees; the staff desk, whose rows are composed
 *   from Person, Employee and Staff desk; a Speaker; two partners who show each other, which the second
 *   time gives an error (DS-23.30); and the app neuron's home and menu (DS-23.31).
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
      // the row of a person, which employees and partners inherit (DS-23.15)
      'core:ui-row': { 'core:ui-text': { '@text': '${core:string}' } },
    },
  })
  const employee = await data.create(
    person.id,
    {
      '@name': 'Employee',
      '@fields': { badge: { '@extends': 'core:string', '@max': 20 }, marked: { '@extends': 'core:boolean', '@default': false } },
      // a flag after the person's text, red when marked (§23 example)
      '@to': {
        'core:ui-row': {
          'core:ui-flag': {
            '@order': 1,
            '@text': '${badge}',
            '@severity': { '@extends': 'core:to-choice', '@cases': [{ '@if': { marked: true }, '@then': 'danger' }], '@else': 'neutral' },
          },
        },
      },
    },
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

  // the staff desk (§23): each row has the name from Person, the flag from Employee, the options from the desk
  const desk = await data.create(
    'core:neuron',
    {
      '@name': 'Staff desk',
      '@fields': { title: 'core:string', employees: { '@extends': 'core:list', '@items_extend': employee.id }, notifications: 'core:list' },
      '@to': {
        'core:string': 'title',
        'core:ui': 'core:ui-list',
        'core:ui-list': {
          '@of': '${employees}',
          '@each': 'employee',
          'core:ui-row': { 'core:ui-row-options': { '@order': 2, 'core:ui-danger-button': { '@text': 'Mark', '@click': 'mark' } } },
        },
      },
    },
    definition,
  )
  const staff = await data.create('core:list', { '@items_extend': employee.id })
  const notifications = await data.create('core:list', {})
  for (const [first_name, last_name, badge, marked] of [
    ['Rosa', 'Ruiz', 'R-007', true],
    ['Tomás', 'Vidal', 'T-311', false],
    ['Inés', 'Mora', 'I-120', false],
  ] as const) {
    await data.add(staff.id, (await data.create(employee.id, { first_name, last_name, badge, marked })).id)
  }
  // one desk changes one text, and follows its definitions in everything else (§23 example)
  const front = await data.create(desk.id, {
    title: 'Front desk',
    employees: staff.id,
    notifications: notifications.id,
    '@to': { 'core:ui-list': { 'core:ui-row': { 'core:ui-row-options': { 'core:ui-danger-button': { '@text': 'Send notice' } } } } },
  })

  // a neuron whose row shows what it plays; a write to it on any node shows on every device within the notice window (UI-4.4)
  const speaker = await data.create(
    'core:neuron',
    {
      '@name': 'Speaker',
      '@fields': { room: 'core:string', playing: { '@extends': 'core:string', '@nullable': true }, volume: { '@extends': 'core:integer', '@min': 0, '@max': 100, '@default': 30 }, muted: { '@extends': 'core:boolean', '@default': false } },
      '@to': {
        'core:string': { '@extends': 'core:to-string-template', '@expression': 'Speaker, ${room}' },
        'core:ui-row': {
          'core:ui-text': { '@text': '${core:string}' },
          playing: { '@extends': 'core:ui-flag', '@order': 1, '@text': '${playing}', '@severity': 'info' },
          volume: { '@extends': 'core:ui-text', '@order': 2, '@text': 'volume ${volume}' },
        },
      },
    },
    definition,
  )
  const living = await data.create(speaker.id, { room: 'Living room', playing: 'Morning radio' })

  // two partners who show each other: the second time, the same neuron under the same key is an error (DS-23.30)
  const partner = await data.create(person.id, { '@name': 'Partner', '@fields': { spouse: { '@extends': person.id, '@nullable': true } } }, definition)
  const withSpouse = await data.update(partner.id, partner.rev, {
    '@to': { 'core:ui-form': { spouse_card: { '@extends': 'core:ui-form', '@order': 10, '@of': '${spouse}' } } },
  })
  const marta = await data.create(withSpouse.id, { first_name: 'Marta', last_name: 'Soler' })
  const jordi = await data.create(withSpouse.id, { first_name: 'Jordi', last_name: 'Pons', spouse: marta.id })
  await data.update(marta.id, marta.rev, { spouse: jordi.id })

  // the app neuron (DS-23.31): its home is the front desk, and its menu a list of what to open
  const menu = await data.create('core:list', {})
  for (const id of [front.id, family.id, today.id, living.id, marta.id]) await data.add(menu.id, id)
  const app = await data.read(core.ui.appId)
  if (app !== undefined) {
    await data.update(app.id, app.rev, {
      '@home': front.id,
      '@menu': menu.id,
      '@to': { 'core:string': { '@extends': 'core:to-string-template', '@expression': 'Minderal showcase' } },
    })
  }

  for (let index = 0; index < 12; index += 1) {
    const topic = topics[index % topics.length] ?? 'Misc'
    const verb = verbs[Math.floor(index / topics.length) % verbs.length] ?? 'Plan'
    await data.create('core:neuron', selfEvolved(`${verb} ${topic.toLowerCase()} ideas`, `Seeded neuron ${index + 1} about ${topic.toLowerCase()}.`, [topic.toLowerCase(), index % 3 === 0 ? 'pinned' : 'inbox']))
  }
}
