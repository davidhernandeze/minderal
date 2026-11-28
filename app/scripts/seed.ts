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
 *   time gives an error (DS-23.30); and the app neuron's home and menu (DS-23.31);
 * - grids (DS-23.34–23.51): the app is shown as a layout grid, whose menu moves beside the content from a
 *   tablet up; a countdown whose title shows from a tablet up; and a titled list with a button fixed in
 *   its corner.
 *
 * - definers (§26): Notice keeps the Titled grid definer, so each notice is a grid with its heading and text;
 * - trees (DS-23.23): Topics, a tree of topics under topics, each showing what it is about when open;
 * - queries (§25): students, courses and teachers, and Courses by student, a composed definition whose index gives each
 *   student's table of courses;
 * - functions (§24): the staff desk's Mark button marks the employee of its row, adds a notification and logs it;
 * - conversions (§17, §19): a Contact made from a name or from a CRM's JSON; a Staff member whose position and
 *   boss changed type, so Pau's "Eng" reads as an outdated "engineer" and his boss "Ana" as a theoretical neuron.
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
      [description.id]: { '@extends': 'core:to-string-template', '@expression': '${core:string()}, born ${born_on.core:year()}, mother: ${mother}' },
      // the row of a person, which employees and partners inherit (DS-23.15)
      'core:ui-row': { 'core:ui-text': { '@text': '${core:string()}' } },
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

  // the staff desk (§23, §24): each row has the name from Person, the flag from Employee, the options from the desk;
  // its button marks the employee of the row, adds a notification and logs it, all or nothing
  const notification = await data.create('core:neuron', { '@name': 'Notification', '@fields': { text: 'core:string', at: 'core:timestamp' }, '@to': { 'core:string': 'text' } }, definition)
  const desk = await data.create(
    'core:neuron',
    {
      '@name': 'Staff desk',
      '@fields': {
        title: 'core:string',
        employees: { '@extends': 'core:list', '@items_extend': employee.id },
        notifications: { '@extends': 'core:list', '@items_extend': notification.id },
      },
      '@functions': {
        mark: {
          '@fields': { employee: employee.id },
          '@report': '${employee} was marked',
          '@steps': [
            { '@extends': '@check()', '@that': { 'employee.marked': false }, '@message': 'Already marked' },
            { '@extends': 'employee.@set()', '@values': { marked: true } },
            { '@extends': 'notifications.@add_new()', '@result': 'note', '@values': { text: '${employee} was marked', at: '${@now}' } },
            { '@extends': 'employee.@log()', '@message': 'Notified in ${note}' },
          ],
        },
        mark_all: [{ '@extends': 'mark()', '@of': '${employees}', '@each': 'one', employee: '${one}', '@optional': true }],
      },
      '@to': {
        'core:string': 'title',
        'core:ui': 'core:ui-list()',
        'core:ui-list': {
          '@of': '${employees}',
          '@each': 'employee',
          'core:ui-row': { 'core:ui-row-options': { '@order': 2, 'core:ui-danger-button': { '@text': 'Mark', '@click': 'mark()' } } },
        },
      },
    },
    definition,
  )
  const staff = await data.create('core:list', { '@items_extend': employee.id })
  const notifications = await data.create('core:list', { '@items_extend': notification.id })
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
          'core:ui-text': { '@text': '${core:string()}' },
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

  // a UI chosen by area thresholds: the entry of the one that fits the space best (dataset.md DS-23.41, DS-26.11)
  const responsive = (dictionary: JsonObject): JsonObject => ({ '@extends': 'core:define-responsive-ui', 'core:area-threshold-dictionary': dictionary })

  // a countdown: the time alone below md, its title above it from md up (§23 examples)
  const countdownLayout = await data.create(
    'core:ui-grid',
    {
      '@name': 'Countdown layout',
      '@y_slots': 4,
      '@children': {
        title: { '@hidden': true, 'core:ui-text': { '@text': '${title}' } },
        time: { '@order': 1, 'core:ui-text': { '@text': 'until ${ends_at}', '@color': '@accent' } },
      },
    },
    definition,
  )
  const countdownWide = await data.create(countdownLayout.id, { '@name': 'Countdown layout, wide', '@children': { title: { '@hidden': false, '@y_size': 1 } } }, definition)
  const countdown = await data.create(
    'core:neuron',
    {
      '@name': 'Countdown',
      '@fields': { title: 'core:string', ends_at: 'core:timestamp' },
      '@to': { 'core:string': 'title', 'core:ui': responsive({ 'core:area-threshold': { '@extends': countdownLayout.id }, 'core:area-threshold-md': { '@extends': countdownWide.id } }) },
    },
    definition,
  )
  const launch = await data.create(countdown.id, { title: 'Launch', ends_at: '2026-12-31T23:59:59Z' })

  // a list with its title, filling what holds it, and a button that stays in the corner however far it scrolls
  const titledList = await data.create(
    'core:ui-grid',
    {
      '@name': 'Titled list',
      '@y_slots': 12,
      '@children': {
        title: { '@y_size': 2, 'core:ui-text': { '@text': '${name}' } },
        items: { '@order': 1, '@scroll_y': true, 'core:ui-list': { '@of': '${tasks}' } },
      },
      '@fixed_children': { add: { '@x': 10, '@y': 11, '@x_size': 2, 'core:ui-button': { '@text': 'Add', '@click': 'add_task()' } } },
    },
    definition,
  )
  const titledWide = await data.create(titledList.id, { '@name': 'Titled list, wide', '@children': { title: { '@y_size': 1 } } }, definition)
  const taskList = await data.create(
    'core:neuron',
    {
      '@name': 'Task list',
      '@fields': { name: 'core:string', tasks: 'core:list' },
      '@to': { 'core:string': 'name', 'core:ui': responsive({ 'core:area-threshold': { '@extends': titledList.id }, 'core:area-threshold-md': { '@extends': titledWide.id } }) },
    },
    definition,
  )
  const errands = await data.create(taskList.id, { name: 'Errands', tasks: today.id })

  // a project shown wherever it is held: a board when there is room, its row in a strip, its button in a tile
  const line = await data.create('core:area-threshold', { '@name': 'Line', '@min_width': 12, '@max_height': 8 }, definition)
  const roomy = await data.create('core:area-threshold', { '@name': 'Roomy', '@min_width': 30, '@min_height': 16 }, definition)
  const wide = await data.create('core:area-threshold', { '@name': 'Wide', '@min_width': 50, '@min_height': 16 }, definition)
  const board = await data.create(
    'core:ui-grid',
    {
      '@name': 'Board',
      '@x_slots': 12,
      '@y_slots': 12,
      '@children': {
        heading: { '@y_size': 1, 'core:ui-text': { '@text': '${name}' } },
        tasks: { '@order': 1, '@x_size': 8, '@scroll_y': true, 'core:ui-list': { '@of': '${tasks}' } },
        team: { '@order': 2, '@x_size': 4, '@scroll_y': true, 'core:ui-list': { '@of': '${team}' } },
      },
    },
    definition,
  )
  const stacked = await data.create(board.id, { '@name': 'Board, stacked', '@children': { tasks: { '@x_size': 12, '@y_size': 7 }, team: { '@x_size': 12 } } }, definition)
  const project = await data.create(
    'core:neuron',
    {
      '@name': 'Project',
      // a team of persons: one relation, to a list whose items are persons (DS-14.8)
      '@fields': { name: 'core:string', tasks: 'core:list', team: `${person.id}[]` },
      '@to': {
        'core:string': 'name',
        'core:ui': responsive({ 'core:area-threshold': 'core:ui-button()', [line.id]: 'core:ui-row()', [roomy.id]: { '@extends': stacked.id }, [wide.id]: { '@extends': board.id } }),
        'core:ui-row': { 'core:ui-text': { '@text': '${name}' }, open: { '@extends': 'core:ui-flag', '@order': 1, '@text': '${tasks.core:count()} tasks', '@color': 'brand' } },
      },
    },
    definition,
  )
  const crew = await data.create('core:list', { '@items_extend': person.id })
  for (const id of [ana.id, david.id]) await data.add(crew.id, id)
  const apollo = await data.create(project.id, { name: 'Apollo', tasks: today.id, team: crew.id })

  // two neurons side by side, each in half of a widget, each choosing its own form for its half (DS-23.40)
  const pair = await data.create(
    'core:neuron',
    {
      '@name': 'Side by side',
      '@fields': { left: 'core:neuron', right: 'core:neuron' },
      '@to': {
        'core:string': { '@extends': 'core:to-string-template', '@expression': '${left} | ${right}' },
        'core:ui': {
          '@extends': 'core:ui-grid',
          '@x_slots': 2,
          '@children': {
            left: { '@x_size': 1, show: { '@extends': 'core:ui', '@of': '${left}' } },
            right: { '@order': 1, '@x_size': 1, show: { '@extends': 'core:ui', '@of': '${right}' } },
          },
        },
      },
    },
    definition,
  )
  const both = await data.create(pair.id, { left: apollo.id, right: launch.id })

  // the app neuron (DS-23.31): its home is the front desk, its menu a list of what to open; the menu below the
  // content in a narrow window, beside it from md up, with a wider gap from lg up
  const layout = await data.create(
    'core:ui-grid',
    {
      '@name': 'Showcase layout',
      '@y_slots': 12,
      '@children': {
        header: { '@y_size': 1, 'core:ui-text': { '@text': '${core:string()}' } },
        content: { '@order': 1, '@y_size': 8, '@scroll_y': true, 'core:ui-content': { '@of': '${@home}' } },
        menu: { '@order': 2, '@scroll_y': true, 'core:ui-list': { '@of': '${@menu}', '@each': 'entry', 'core:ui-row': { '@click': { '@open': '${entry}' } } } },
      },
    },
    definition,
  )
  const layoutWide = await data.create(layout.id, { '@name': 'Showcase layout, wide', '@x_slots': 12, '@children': { content: { '@x_size': 9, '@y_size': 0 }, menu: { '@x_size': 3 } } }, definition)
  const layoutDesktop = await data.create(layoutWide.id, { '@name': 'Showcase layout, desktop', '@gap': 2 }, definition)
  // conversions (§17, §19): a contact made from a name, or from a CRM's JSON; and a member of staff whose position was
  // a string and is now a closed list, and whose boss was a name and is now a relation (§14 examples)
  const contact = await data.create(
    'core:neuron',
    {
      '@name': 'Contact',
      '@fields': { name: 'core:string', email: { '@extends': 'core:email', '@nullable': true } },
      '@to': { 'core:string': 'name' },
      '@from': {
        'core:string': { '@extends': 'core:parse-into-field', '@field': 'name' },
        'core:inline-dictionary': { '@extends': 'core:parse-map', '@map': { name: { '@extends': 'core:to-string-template', '@expression': '${firstName} ${lastName}' }, email: 'contact.mail' } },
      },
    },
    definition,
  )
  await data.create(contact.id, 'Nora Vidal')
  await data.create(contact.id, { firstName: 'Iker', lastName: 'Sanz', contact: { mail: 'iker@example.com' } })
  const memberDraft = await data.create(
    'core:neuron',
    { '@name': 'Staff member', '@fields': { name: 'core:string', position: 'core:string', boss: { '@extends': 'core:string', '@nullable': true } }, '@to': { 'core:string': 'name' } },
    definition,
  )
  const memberKind = await data.update(memberDraft.id, memberDraft.rev, { '@from': { 'core:string': { '@extends': 'core:parse-into-field', '@field': 'name', '@null_when': ['', '-'] }, 'core:null': ['@self'] } })
  const pau = await data.create(memberKind.id, { name: 'Pau', position: 'Eng', boss: 'Ana' })
  await data.create(memberKind.id, { name: 'Rosa', position: 'designer', boss: '-' })
  const position = await data.create(
    'core:string',
    { '@name': 'Position', '@options': ['engineer', 'designer'], '@default': 'engineer', '@from': { 'core:string': { '@extends': 'core:parse-values', '@values': [{ '@equals': 'Eng', '@then': 'engineer' }] } } },
    definition,
  )
  // the core keeps the earlier types in @was, and the stored values read as outdated until a write replaces them (DS-14.18, DS-14.19)
  const retyped = (await data.read(memberKind.id)) ?? memberKind
  await data.update(memberKind.id, retyped.rev, { '@fields': { ...(retyped.stored['@fields'] as JsonObject), position: position.id, boss: { '@extends': memberKind.id, '@nullable': true } } })

  // queries (§25): students hold courses; courses by student is a composed definition, indexed by its parts and the
  // course title, and a student is shown as a table of their courses, read from that index alone
  const teacher = await data.create('core:neuron', { '@name': 'Teacher', '@fields': { name: 'core:string' }, '@to': { 'core:string': 'name' } }, definition)
  const course = await data.create('core:neuron', { '@name': 'Course', '@fields': { title: 'core:string', teacher: { '@extends': teacher.id, '@nullable': true } }, '@to': { 'core:string': 'title' }, '@indexed_by': ['title'] }, definition)
  const studentDraft = await data.create('core:neuron', { '@name': 'Student', '@fields': { name: 'core:string', courses: { '@extends': 'core:list', '@items_extend': course.id } }, '@to': { 'core:string': 'name' } }, definition)
  const coursesByStudent = await data.create(
    'core:composed',
    { '@name': 'Courses by student', '@parts': [{ '@name': 'student', '@from': studentDraft.id }, { '@name': 'course', '@from': '${student.courses}' }], '@indexed_by': ['student', 'course', 'course.title'] },
    definition,
  )
  await data.update(studentDraft.id, studentDraft.rev, {
    '@to': {
      'core:string': 'name',
      'core:ui': 'core:ui-table()',
      'core:ui-table': {
        '@each': 'row',
        '@page_size': 20,
        '@of': { '@extends': 'core:query-table', '@from': coursesByStudent.id, '@where': { student: '${core:neuron-id()}' }, '@order_by': ['course.title'] },
        '@headers': { course: 'Course', teacher: 'Teacher' },
        'core:ui-table-row': { course: { '@order': 0 }, teacher: { '@extends': 'core:ui-text', '@order': 1, '@text': '${row.course.teacher}' } },
      },
    },
  })
  const [vidal, soto] = await Promise.all([data.create(teacher.id, { name: 'Vidal' }), data.create(teacher.id, { name: 'Soto' })])
  const courses: { id: string }[] = []
  for (const [title, by] of [['Algebra', vidal], ['Biology', soto], ['Chemistry', vidal], ['Drawing', soto]] as const) courses.push(await data.create(course.id, { title, teacher: by.id }))
  const enrol = async (name: string, titles: number[]) => {
    const list = await data.create('core:list', { '@items_extend': course.id })
    for (const index of titles) await data.add(list.id, (courses[index] as { id: string }).id)
    return data.create(studentDraft.id, { name, courses: list.id })
  }
  const lucia = await enrol('Lucía', [2, 0, 3])
  await enrol('Mateo', [1, 0])

  // definers (§26): a titled grid made from a heading and a spacing, which every notice keeps and so follows
  const titledGrid = await data.create(
    'core:define',
    {
      '@name': 'Titled grid',
      '@fields': { heading: { '@extends': 'core:string', '@min': 1 }, spacing: { '@extends': 'core:size', '@default': 1 } },
      '@to': {
        'core:ui-grid': {
          '@gap': '${@params.spacing}',
          '@y_slots': 0,
          '@children': { heading: { 'core:ui-text': { '@text': '${@params.heading}' } }, body: { '@order': 1, 'core:ui-text': { '@text': '${description}' } } },
        },
      },
    },
    definition,
  )
  const notice = await data.create('core:neuron', { '@name': 'Notice', '@fields': { description: 'core:string' }, '@to': { 'core:string': 'description', 'core:ui': { '@extends': titledGrid.id, heading: 'Notice', spacing: 2 } } }, definition)
  const closed = await data.create(notice.id, { description: 'Closed on Monday' })

  // trees (DS-23.23): topics under topics, opened by their inverse relation, each showing what it is about when open
  const topicDraft = await data.create('core:neuron', { '@name': 'Topic', '@fields': { name: 'core:string', about: { '@extends': 'core:string', '@nullable': true } }, '@to': { 'core:string': 'name' } }, definition)
  const topic = await data.update(topicDraft.id, topicDraft.rev, { '@fields': { name: 'core:string', about: { '@extends': 'core:string', '@nullable': true }, under: { '@extends': topicDraft.id, '@nullable': true } } })
  const science = await data.create(topic.id, { name: 'Science', about: 'What we know, and how' })
  const physics = await data.create(topic.id, { name: 'Physics', about: 'Matter and motion', under: science.id })
  await data.create(topic.id, { name: 'Optics', about: 'Light', under: physics.id })
  await data.create(topic.id, { name: 'Biology', about: 'Living things', under: science.id })
  const topicTree = await data.create('core:neuron', {
    '@fields': { title: 'core:string', top: topic.id },
    title: 'Topics',
    top: science.id,
    '@to': {
      'core:string': 'title',
      'core:ui': { '@extends': 'core:ui-tree', '@of': '${top}', '@each': 'node', '@branches': { '@inverse': 'under' }, 'core:ui-expanded': { 'core:ui-text': { '@text': '${node.about}' } } },
    },
  })

  const menu = await data.create('core:list', {})
  for (const id of [front.id, family.id, today.id, living.id, marta.id, launch.id, errands.id, apollo.id, both.id, pau.id, lucia.id, closed.id, topicTree.id]) await data.add(menu.id, id)
  // a custom theme (§7 example): dark, with an orange accent and a variable of its own; the app's dark theme
  const orangeNight = await data.create('core:theme-dark', { '@title': 'Orange night', '@accent': '#FF8A3D', '@fields': { brand: 'core:color' }, brand: '#00b894' })
  const app = await data.read(core.ui.appId)
  if (app !== undefined) {
    await data.update(app.id, app.rev, {
      '@home': front.id,
      '@menu': menu.id,
      '@dark_theme': orangeNight.id,
      '@to': {
        'core:string': { '@extends': 'core:to-string-template', '@expression': 'Minderal showcase' },
        'core:ui': responsive({ 'core:area-threshold': { '@extends': layout.id }, 'core:area-threshold-md': { '@extends': layoutWide.id }, 'core:area-threshold-lg': { '@extends': layoutDesktop.id } }),
      },
    })
  }

  for (let index = 0; index < 12; index += 1) {
    const topic = topics[index % topics.length] ?? 'Misc'
    const verb = verbs[Math.floor(index / topics.length) % verbs.length] ?? 'Plan'
    await data.create('core:neuron', selfEvolved(`${verb} ${topic.toLowerCase()} ideas`, `Seeded neuron ${index + 1} about ${topic.toLowerCase()}.`, [topic.toLowerCase(), index % 3 === 0 ? 'pinned' : 'inbox']))
  }
}
