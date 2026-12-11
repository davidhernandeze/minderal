import type { EntryRange, EntryRow } from '../dataset/IndexRecords.js'
import type { Lookups } from '../dataset/Lookups.js'
import { isQueryValue, sourcePath } from '../library/code/ui.js'
import { checkJson, type Json, type JsonObject } from '../neurons/format.js'
import { idForm } from '../neurons/ids.js'
import { refusal, type Refusal } from '../neurons/refusals.js'
import { canonicalJson } from '../util/canonicalJson.js'
import { searchForm } from '../util/search.js'
import { compareCodePoints } from '../util/unicode.js'
import { conditionHolds } from './conditions.js'
import { isDefinerValue, output } from './definers.js'
import { encodeIndexed, kindOfType, pathKind } from './emission.js'
import { Lists } from './lists.js'
import { parseTemplate } from './paths.js'
import { Budget, type NeuronThing, type Reading, type Scope, type Thing } from './represent.js'
import { chainOf } from './resolve.js'

/**
 * Queries (dataset.md §25): which neurons to take, under what conditions, in which order and how many. A query is
 * bound where it is written, its values and inputs evaluated there (DS-25.7), and then run: a list query reads the
 * items of a list in memory, a table query the neurons of a definition through the index (DS-25.3, DS-25.10).
 */

/** A query with its values bound where it was written: what running it needs, and nothing of where it stands. */
export interface BoundQuery {
  readonly kind: 'list' | 'table'
  /** The list a list query reads, or the definition a table query reads; null when its source reached nothing. */
  readonly from: string | null
  readonly where: Json | null
  readonly order: readonly OrderEntry[]
  readonly limit: number | null
  readonly offset: number
}

export interface OrderEntry {
  readonly path: string
  readonly descending: boolean
}

/** A part of a query's result: the neurons, whether there are more, and whether it may have missed some or be behind (DS-25.14). */
export interface QueryPage {
  readonly ids: readonly string[]
  readonly more: boolean
  readonly missed: boolean
  readonly behind: boolean
}

export type Queried<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly refusals: readonly Refusal[] }

/** The most items a list query reads (DS-25.3), and a query gives without `@limit` (DS-25.5). */
export const MAX_LIST_ITEMS = 10_000
export const MAX_RESULT = 10_000
/** The most candidates a table query examines that the index did not rule out (DS-25.12). */
export const MAX_EXAMINED = 100_000

/** The query kinds and what they extend, which set no parameters of their own. */
const QUERY_KINDS = new Set(['core:neuron', 'core:inline', 'core:query', 'core:query-list', 'core:query-table'])

const isObject = (value: unknown): value is JsonObject => value !== null && typeof value === 'object' && !Array.isArray(value)
const failed = (...refusals: Refusal[]): { ok: false; refusals: readonly Refusal[] } => ({ ok: false, refusals })

/**
 * Binds a query where it is written (DS-25.1, DS-25.7): its kind and parameters, a custom query's root parameters and
 * the inputs set where it is used, and every value of `@where` and the source of a list query evaluated from `start`.
 */
export async function bindQuery(reading: Reading, given: Json, start: Thing, scope: Scope = new Map(), budget: Budget = new Budget()): Promise<Queried<BoundQuery>> {
  if (!isQueryValue(given)) return failed(refusal('not_valid', 'DS-25.1', [], { reason: 'a query is an object with @extends' }))
  // a query is JSON with no forbidden key at any depth (DS-5.4, DS-5.5), whether stored or given
  const broken = checkJson(given)
  if (broken.length > 0) return failed(...broken)
  // a definer value means its output, a query (DS-26.3)
  const value = await definedAs(reading, given, 'core:query')
  if ('refusals' in value) return failed(...value.refusals)
  const object = value.value as JsonObject
  if (!isQueryValue(object)) return failed(refusal('not_valid', 'DS-25.1', [], { reason: 'a query is an object with @extends' }))
  const kindId = object['@extends'] as string
  if (idForm(kindId) === 'def') await reading.stored(kindId)
  const chain = chainOf(reading.snapshot, kindId)
  if (!chain.ok) return failed(refusal('missing_definition', 'DS-25.1', ['@extends'], { id: kindId }))
  const kind = chain.chain.includes('core:query-list') ? 'list' : chain.chain.includes('core:query-table') ? 'table' : undefined
  if (kind === undefined) return failed(refusal('not_valid', 'DS-25.1', ['@extends'], { id: kindId, reason: 'a query kind' }))
  // a custom query, of the dataset's or of the library's, sets parameters at its root, nearest last (DS-25.1)
  const parameters = new Map<string, Json>()
  for (const member of [...chain.chain].reverse()) {
    const stored = reading.snapshot.storedForm(member)
    if (stored === undefined || QUERY_KINDS.has(member)) continue
    for (const [key, one] of Object.entries(stored)) if (key.startsWith('@') && !['@extends', '@fields', '@name', '@description', '@created_at'].includes(key)) parameters.set(key, one as Json)
  }
  for (const [key, one] of Object.entries(object)) if (key.startsWith('@') && key !== '@extends') parameters.set(key, one as Json)
  // its inputs, set where it is used, are names its paths start with
  const names = new Map(scope)
  for (const field of reading.judge.resolve(kindId)?.fields.values() ?? []) {
    if (field.name.startsWith('@')) continue
    const given = Object.hasOwn(object, field.name) ? await bindValue(reading, object[field.name] as Json, start, scope, budget) : undefined
    if (given !== undefined && !given.ok) return given
    const configured = field.kind === 'inline' ? reading.judge.primitives.configure(field.declaration) : undefined
    const fallback = configured?.ok === true ? (configured.value.default ?? null) : null
    const bound = given?.value ?? fallback
    names.set(field.name, bound === null ? null : typeof bound === 'string' && idForm(bound) === 'data' && field.kind === 'relation' ? ((await reading.neuron(bound)) ?? null) : { kind: 'value', value: bound, type: field.type, declaration: field.declaration })
  }
  let from: string | null = null
  const source = parameters.get('@from')
  if (kind === 'list') {
    const path = sourcePath(source ?? null)
    if (path === undefined) return failed(refusal('not_valid', 'DS-25.2', ['@from'], { type: 'core:source' }))
    const reached = await reading.reach(start, path, budget, names)
    if (!reached.ok) return failed(...reached.refusals)
    from = reached.value?.kind === 'neuron' ? reached.value.id : null
  } else {
    // one ${path}, as an input or where the query is written, gives the definition (DS-25.2)
    const resolved = typeof source === 'string' && source.includes('${') ? await bindValue(reading, source, start, names, budget) : { ok: true as const, value: source ?? null }
    if (!resolved.ok) return resolved
    const id = resolved.value
    if (typeof id !== 'string' || (idForm(id) !== 'def' && idForm(id) !== 'core')) return failed(refusal('not_valid', 'DS-25.2', ['@from'], { type: 'core:def-id' }))
    from = id
  }
  const where = parameters.get('@where') ?? null
  const bound = where === null ? { ok: true as const, value: null } : await bindCondition(reading, where, start, names, budget)
  if (!bound.ok) return bound
  const order: OrderEntry[] = []
  const orderBy = parameters.get('@order_by')
  if (Array.isArray(orderBy)) {
    for (const entry of orderBy) {
      if (typeof entry === 'string') order.push({ path: entry, descending: false })
      else if (isObject(entry) && typeof entry['@path'] === 'string') order.push({ path: entry['@path'], descending: entry['@descending'] === true })
    }
  }
  const limit = parameters.get('@limit')
  const offset = parameters.get('@offset')
  if (limit !== undefined && limit !== null && (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > MAX_RESULT)) return failed(refusal('out_of_range', 'DS-25.2', ['@limit'], { min: 1, max: MAX_RESULT }))
  const maxOffset = kind === 'list' ? MAX_LIST_ITEMS : MAX_EXAMINED
  if (offset !== undefined && offset !== null && (typeof offset !== 'number' || !Number.isInteger(offset) || offset < 0 || offset > maxOffset)) return failed(refusal('out_of_range', 'DS-25.2', ['@offset'], { min: 0, max: maxOffset }))
  return { ok: true, value: { kind, from, where: bound.value, order, limit: typeof limit === 'number' ? limit : null, offset: typeof offset === 'number' ? offset : 0 } }
}

/**
 * A table query as JSON, its values bound where it is written (DS-25.7), so it reads the same wherever it is kept and
 * run later, as a router keeps one (DS-29.7): its `@from` and its inputs each a value, the values of `@where` bound and
 * its paths kept; the rest as given.
 */
export async function bindQueryValue(reading: Reading, given: Json, start: Thing, scope: Scope = new Map(), budget: Budget = new Budget()): Promise<Queried<JsonObject>> {
  // checked as a query first: its kind, its parameters and its inputs
  const checked = await bindQuery(reading, given, start, scope, budget)
  if (!checked.ok) return checked
  if (checked.value.kind !== 'table') return failed(refusal('not_valid', 'DS-29.7', ['@query'], { reason: 'a table query' }))
  const out: Record<string, Json> = {}
  for (const [key, value] of Object.entries(given as JsonObject)) {
    const bound = key === '@where' ? await bindCondition(reading, value as Json, start, scope, budget) : key === '@extends' || key === '@order_by' ? { ok: true as const, value: value as Json } : await bindValue(reading, value as Json, start, scope, budget)
    if (!bound.ok) return bound
    out[key] = bound.value
  }
  return { ok: true, value: out }
}

/** The values of a condition bound where it is written (DS-25.7): each a template, a path or JSON; its paths stay. */
async function bindCondition(reading: Reading, condition: Json, start: Thing, scope: Scope, budget: Budget): Promise<Queried<Json>> {
  if (!isObject(condition)) return { ok: true, value: condition }
  const out: Record<string, Json> = {}
  for (const [key, wanted] of Object.entries(condition)) {
    if ((key === '@any' || key === '@none') && Array.isArray(wanted)) {
      const inner: Json[] = []
      for (const one of wanted) {
        const bound = await bindCondition(reading, one as Json, start, scope, budget)
        if (!bound.ok) return bound
        inner.push(bound.value)
      }
      out[key] = inner
      continue
    }
    if (isObject(wanted)) {
      const operators: Record<string, Json> = {}
      for (const [operator, operand] of Object.entries(wanted)) {
        const bound = await bindValue(reading, operand as Json, start, scope, budget)
        if (!bound.ok) return bound
        operators[operator] = bound.value
      }
      out[key] = operators
      continue
    }
    const bound = await bindValue(reading, wanted as Json, start, scope, budget)
    if (!bound.ok) return bound
    out[key] = bound.value
  }
  return { ok: true, value: out }
}

/** A value as DS-23.9 says: a single `${path}` gives its result, a neuron by its id; any other template its text. */
async function bindValue(reading: Reading, value: Json, start: Thing, scope: Scope, budget: Budget): Promise<Queried<Json>> {
  if (Array.isArray(value)) {
    const out: Json[] = []
    for (const one of value) {
      const bound = await bindValue(reading, one as Json, start, scope, budget)
      if (!bound.ok) return bound
      out.push(bound.value)
    }
    return { ok: true, value: out }
  }
  if (typeof value !== 'string' || !value.includes('${')) return { ok: true, value }
  const parts = parseTemplate(value)
  if (!parts.ok) return failed(refusal('not_valid', 'DS-16.19', [], { reason: parts.reason }))
  const [only] = parts.value
  if (parts.value.length === 1 && only?.kind === 'path') {
    const reached = await reading.reach(start, only.path, budget, scope)
    if (!reached.ok) return reached
    const thing = reached.value
    return { ok: true, value: thing === null ? null : thing.kind === 'neuron' ? thing.id : thing.value }
  }
  const rendered = await reading.template(start, value, budget, scope)
  return rendered.ok ? { ok: true, value: rendered.value } : rendered
}

/**
 * Runs a bound query (DS-25.3–25.5, DS-25.10–25.13), for a window of its result: from its `@offset`, `window.offset`
 * more, at most `window.limit` and what its `@limit` leaves. Without either limit, a result over 10,000 is an error.
 */
export async function runQuery(reading: Reading, lookups: Lookups | undefined, query: BoundQuery, window?: { readonly offset: number; readonly limit: number }): Promise<Queried<QueryPage>> {
  const skip = query.offset + (window?.offset ?? 0)
  const remaining = query.limit === null ? null : Math.max(0, query.limit - (window?.offset ?? 0))
  const wanted = window === undefined ? (remaining ?? MAX_RESULT + 1) : Math.min(window.limit, remaining ?? window.limit)
  if (query.from === null) return { ok: true, value: { ids: [], more: false, missed: false, behind: false } }
  const found = query.kind === 'list' ? await listCandidates(reading, query) : await tableCandidates(reading, lookups, query, skip + wanted + 1)
  if (!found.ok) return found
  const matched = found.value.ids
  if (window === undefined && query.limit === null && matched.length > MAX_RESULT) return failed(refusal('too_long', 'DS-25.5', [], { limit: MAX_RESULT }))
  const ids = matched.slice(skip, skip + wanted)
  const more = matched.length > skip + wanted && (remaining === null || remaining > wanted)
  // the rows of a composed definition may wait to be emitted again: the query says so (DS-25.24)
  const composed = query.kind === 'table' && chainOf(reading.snapshot, query.from).ok && (chainOf(reading.snapshot, query.from) as { chain: readonly string[] }).chain.includes('core:composed')
  const behind = composed && lookups !== undefined ? await lookups.behind(query.from) : false
  // rows left out after 1,000 of one neuron are reported as missed (DS-25.20)
  const cut = composed && lookups !== undefined ? await lookups.cut(query.from) : false
  return { ok: true, value: { ids, more, missed: found.value.missed || cut, behind } }
}

/** DS-25.3: the items of a list, at most 10,000, met and ordered in memory. */
async function listCandidates(reading: Reading, query: BoundQuery): Promise<Queried<{ ids: string[]; missed: boolean }>> {
  const list = await reading.neuron(query.from as string)
  if (list === undefined || !Lists.isList(list) || reading.lists === undefined) return failed(refusal('not_valid', 'DS-25.3', ['@from'], { reason: 'a list' }))
  const ids: string[] = []
  let after: string | undefined
  while (true) {
    const page = await reading.lists.items(list, after === undefined ? { limit: 1000 } : { limit: 1000, after })
    ids.push(...page.items.map((item) => item.id))
    if (ids.length > MAX_LIST_ITEMS) return failed(refusal('too_long', 'DS-25.3', ['@from'], { limit: MAX_LIST_ITEMS, reason: 'a table query from their definition' }))
    if (page.next === null) break
    after = page.next
  }
  const met = await meeting(reading, ids, query)
  // without @order_by the items keep the list's order (DS-25.9)
  const ordered = query.order.length === 0 ? met.things : await ordered_(reading, met.things, query.order)
  return { ok: true, value: { ids: ordered.map((thing) => thing.id), missed: met.missed } }
}

/**
 * DS-25.3, DS-25.10–25.12: the neurons of a definition, read through the index. A condition on an indexed path rules
 * candidates out; an order by one is read in its order; otherwise the definition's neurons by id. Examining more than
 * 100,000 is `needs_index`.
 */
async function tableCandidates(reading: Reading, lookups: Lookups | undefined, query: BoundQuery, enough: number): Promise<Queried<{ ids: string[]; missed: boolean }>> {
  if (lookups === undefined) return failed(refusal('not_valid', 'DS-25.3', [], { reason: 'no index to read' }))
  const definition = query.from as string
  if (idForm(definition) === 'def') await reading.stored(definition)
  // DS-25.26: the definitions are the dataset's and the library's, these found in memory, with no index
  if (definition === 'core:def') {
    const ids: string[] = []
    for await (const id of membersOf(lookups, definition)) {
      ids.push(id)
      if (ids.length > MAX_EXAMINED) return failed(refusal('needs_index', 'DS-25.12', [], { paths: notIndexed(query, new Set()), limit: MAX_EXAMINED }))
    }
    const all = [...ids, ...reading.includeCoreDefinitions()]
    const met = await meeting(reading, all, query)
    const ordered = query.order.length === 0 ? met.things.sort((a, b) => compareCodePoints(a.id, b.id)) : await ordered_(reading, met.things, query.order)
    return { ok: true, value: { ids: ordered.map((thing) => thing.id), missed: met.missed } }
  }
  const indexed = indexedPaths(reading, definition)
  const tooMany = (): { ok: false; refusals: readonly Refusal[] } => failed(refusal('needs_index', 'DS-25.12', [], { paths: notIndexed(query, indexed), limit: MAX_EXAMINED }))

  // a condition the index answers: the candidates are its entries
  const driving = drivingRanges(reading, definition, query.where, indexed)
  // a path the index answers for may lack values read through another neuron (DS-25.13)
  const unemitted = async (path: string): Promise<boolean> => lookups.unemitted(definition, path)
  if (driving !== undefined) {
    const ids = new Set<string>()
    for (const range of driving.ranges) {
      for await (const row of entriesOf(lookups, definition, driving.path, range)) {
        ids.add(row.id)
        if (ids.size > MAX_EXAMINED) return tooMany()
      }
    }
    const met = await meeting(reading, [...ids].sort(compareCodePoints), query)
    const ordered = query.order.length === 0 ? met.things : await ordered_(reading, met.things, query.order)
    return { ok: true, value: { ids: ordered.map((thing) => thing.id), missed: met.missed || (await unemitted(driving.path)) } }
  }

  // an order the index holds: read in that order, and stop once there are enough
  const first = query.order[0]
  if (first !== undefined && indexed.has(first.path)) {
    const seen = new Set<string>()
    const things: NeuronThing[] = []
    let missed = false
    let examined = 0
    // once there are enough, the values equal to the last one are still read: the index does not settle their order
    let boundary: string | undefined
    for await (const row of entriesOf(lookups, definition, first.path, { descending: first.descending, limit: 500 })) {
      if (boundary !== undefined && row.value !== boundary) break
      if (seen.has(row.id)) continue
      seen.add(row.id)
      examined += 1
      if (examined > MAX_EXAMINED) return tooMany()
      const met = await meeting(reading, [row.id], query)
      missed ||= met.missed
      things.push(...met.things)
      if (boundary === undefined && things.length >= enough) boundary = row.value
    }
    if (things.length < enough) {
      // neurons with no entry for the path come last (DS-25.8)
      for await (const id of membersOf(lookups, definition)) {
        if (seen.has(id)) continue
        examined += 1
        if (examined > MAX_EXAMINED) return tooMany()
        const met = await meeting(reading, [id], query)
        things.push(...met.things)
      }
    }
    const ordered = await ordered_(reading, things, query.order)
    return { ok: true, value: { ids: ordered.map((thing) => thing.id), missed: missed || (await unemitted(first.path)) } }
  }

  // every neuron of the definition, by id
  const ids: string[] = []
  for await (const id of membersOf(lookups, definition)) {
    ids.push(id)
    if (ids.length > MAX_EXAMINED) return tooMany()
  }
  const met = await meeting(reading, ids, query)
  const ordered = query.order.length === 0 ? met.things : await ordered_(reading, met.things, query.order)
  return { ok: true, value: { ids: ordered.map((thing) => thing.id), missed: met.missed } }
}

/** The paths a definition's neurons emit (DS-20.24, DS-20.25). */
function indexedPaths(reading: Reading, definition: string): Set<string> {
  if (definition === 'core:def') return new Set(['@name'])
  // a composed definition's own @indexed_by is all that applies to its rows (DS-25.22)
  const chain = chainOf(reading.snapshot, definition)
  if (chain.ok && chain.chain.includes('core:composed')) {
    const own = reading.snapshot.storedForm(definition)?.['@indexed_by']
    return new Set(Array.isArray(own) ? own.filter((path): path is string => typeof path === 'string') : [])
  }
  return new Set(reading.judge.resolve(definition)?.indexedBy ?? [])
}

/** The paths of a query's condition and order that no index of its definition holds, for `needs_index` (DS-25.12). */
function notIndexed(query: BoundQuery, indexed: ReadonlySet<string>): string[] {
  const paths = new Set<string>()
  const visit = (condition: Json): void => {
    if (!isObject(condition)) return
    for (const [key, wanted] of Object.entries(condition)) {
      if ((key === '@any' || key === '@none') && Array.isArray(wanted)) wanted.forEach((one) => visit(one as Json))
      else if (!indexed.has(key)) paths.add(key)
    }
  }
  visit(query.where)
  for (const entry of query.order) if (!indexed.has(entry.path)) paths.add(entry.path)
  return [...paths]
}

/**
 * A top-level entry of the condition on an indexed path that the index answers by itself: a value, one of several,
 * a range, a search form or a prefix of one. Its ranges, or undefined when there is none.
 */
function drivingRanges(reading: Reading, definition: string, where: Json | null, indexed: ReadonlySet<string>): { path: string; ranges: EntryRange[] } | undefined {
  if (!isObject(where)) return undefined
  for (const [path, wanted] of Object.entries(where)) {
    if (path === '@any' || path === '@none' || !indexed.has(path)) continue
    const kind = pathKind(reading, definition, path)
    const encode = (value: Json): string | undefined => (value === null ? undefined : encodeIndexed(value, kind))
    if (!isObject(wanted)) {
      const value = encode(wanted as Json)
      if (value === undefined) continue
      return { path, ranges: [{ equal: value, limit: 500 }] }
    }
    const operators = Object.entries(wanted)
    if (operators.length !== 1) continue
    const [operator, operand] = operators[0] as [string, Json]
    if (operator === '@is' || operator === '@matches') {
      const value = encode(operator === '@matches' && typeof operand === 'string' ? searchForm(operand) : operand)
      if (value !== undefined) return { path, ranges: [{ equal: value, limit: 500 }] }
    }
    if (operator === '@one_of' && Array.isArray(operand)) {
      const values = operand.map((one) => encode(one as Json)).filter((one): one is string => one !== undefined)
      return { path, ranges: values.map((value) => ({ equal: value, limit: 500 })) }
    }
    if (operator === '@starts_with' && typeof operand === 'string' && kind === 'text') {
      const form = searchForm(operand)
      if (form !== '') return { path, ranges: [{ prefix: `s${form}`, limit: 500 }] }
    }
    // a text and a number never compare (DS-25.6): only a range of the operand's own kind
    if (['@under', '@over', '@at_least', '@at_most'].includes(operator) && operand !== null && kind !== 'text') {
      const value = encode(operand)
      if (value === undefined) continue
      const type = value.slice(0, 1)
      const range: EntryRange =
        operator === '@under' || operator === '@at_most'
          ? { from: { value: type, inclusive: true }, to: { value, inclusive: operator === '@at_most' }, limit: 500 }
          : { from: { value, inclusive: operator === '@at_least' }, to: { value: `${type}￿`, inclusive: true }, limit: 500 }
      return { path, ranges: [range] }
    }
  }
  return undefined
}

async function* entriesOf(lookups: Lookups, definition: string, path: string, range: EntryRange): AsyncGenerator<EntryRow> {
  let after: string | undefined
  while (true) {
    const rows = await lookups.entries(definition, path, after === undefined ? range : { ...range, after })
    for (const row of rows) yield row
    if (rows.length < range.limit) return
    after = rows.at(-1)?.key
  }
}

async function* membersOf(lookups: Lookups, definition: string): AsyncGenerator<string> {
  let after: string | undefined
  while (true) {
    const ids = await lookups.members(definition, after === undefined ? { limit: 1000 } : { limit: 1000, after })
    for (const id of ids) yield id
    if (ids.length < 1000) return
    after = ids.at(-1)
  }
}

/**
 * The candidates that are valid neurons and meet the condition (DS-25.4, DS-25.6), each path starting at the
 * candidate. A value outdated by a neuron it names may have been missed by the index (DS-25.13).
 */
async function meeting(reading: Reading, ids: readonly string[], query: BoundQuery): Promise<{ things: NeuronThing[]; missed: boolean }> {
  const things: NeuronThing[] = []
  let missed = false
  for (const id of ids) {
    const thing = await reading.neuron(id)
    if (thing === undefined || thing.judged.state !== 'valid') continue
    for (const read of thing.judged.values.values()) if (read.from === 'outdated' && read.readsNeuron === true) missed = true
    if (query.where !== null) {
      const holds = await conditionHolds(query.where, async (path) => reading.reach(thing, path, new Budget()))
      if ('refusals' in holds || !holds.value) continue
    }
    things.push(thing)
  }
  return { things, missed }
}

type Sortable = { readonly kind: 'null' } | { readonly kind: 'number'; readonly value: number } | { readonly kind: 'boolean'; readonly value: boolean } | { readonly kind: 'text'; readonly form: string; readonly value: string } | { readonly kind: 'other'; readonly value: string }

/**
 * DS-25.8: by each entry, then by `_id`. Numbers and decimals as numbers, booleans `false` first, texts by search form
 * and then by code point, any other value by its JSON text. `null`, and a value of a type unlike the first one found,
 * come last in either direction.
 */
async function ordered_(reading: Reading, things: readonly NeuronThing[], order: readonly OrderEntry[]): Promise<NeuronThing[]> {
  const keys = new Map<string, Sortable[]>()
  for (const thing of things) {
    const values: Sortable[] = []
    for (const entry of order) {
      const reached = await reading.reach(thing, entry.path, new Budget())
      values.push(sortable(reading, reached.ok ? reached.value : null))
    }
    keys.set(thing.id, values)
  }
  const firstKinds = order.map((_, index) => things.map((thing) => (keys.get(thing.id) as Sortable[])[index]?.kind).find((kind) => kind !== undefined && kind !== 'null'))
  return [...things].sort((a, b) => {
    const left = keys.get(a.id) as Sortable[]
    const right = keys.get(b.id) as Sortable[]
    for (const [index, entry] of order.entries()) {
      const compared = compareSortable(left[index] as Sortable, right[index] as Sortable, firstKinds[index], entry.descending)
      if (compared !== 0) return compared
    }
    return compareCodePoints(a.id, b.id)
  })
}

function sortable(reading: Reading, thing: Thing | null): Sortable {
  if (thing === null) return { kind: 'null' }
  if (thing.kind === 'neuron') return { kind: 'other', value: JSON.stringify(thing.id) }
  const value = thing.value
  if (value === null) return { kind: 'null' }
  if (typeof value === 'number') return { kind: 'number', value }
  if (typeof value === 'boolean') return { kind: 'boolean', value }
  const kind = kindOfType(reading.snapshot, thing.type)
  if (kind === 'decimal' && typeof value === 'string') return { kind: 'number', value: Number(value) }
  if (kind === 'text' && typeof value === 'string') return { kind: 'text', form: searchForm(value), value }
  return { kind: 'other', value: canonicalJson(value) }
}

function compareSortable(a: Sortable, b: Sortable, first: Sortable['kind'] | undefined, descending: boolean): number {
  const rank = (one: Sortable): number => (one.kind === 'null' ? 2 : one.kind !== first ? 1 : 0)
  if (rank(a) !== rank(b)) return rank(a) - rank(b)
  if (rank(a) !== 0) return 0
  let compared = 0
  if (a.kind === 'number' && b.kind === 'number') compared = a.value - b.value
  else if (a.kind === 'boolean' && b.kind === 'boolean') compared = Number(a.value) - Number(b.value)
  else if (a.kind === 'text' && b.kind === 'text') compared = compareCodePoints(a.form, b.form) || compareCodePoints(a.value, b.value)
  else if (a.kind === 'other' && b.kind === 'other') compared = compareCodePoints(a.value, b.value)
  return descending ? -compared : compared
}

/**
 * A value as an inline definition expects it where it stands: a definer value's output for it (DS-26.3, DS-26.4), and
 * any other value as it is.
 */
export async function definedAs(reading: Reading, value: Json, wanted: string): Promise<{ value: Json } | { refusals: readonly Refusal[] }> {
  if (!isObject(value) || typeof value['@extends'] !== 'string') return { value }
  if (idForm(value['@extends']) === 'def') await reading.stored(value['@extends'])
  if (!isDefinerValue(reading.snapshot, value)) return { value }
  const given = output({ snapshot: reading.snapshot, resolve: (id) => reading.judge.resolve(id), primitives: reading.judge.primitives }, value, wanted)
  if ('refusals' in given) return given
  if (isDefinerValue(reading.snapshot, given.output)) return { refusals: [refusal('not_valid', 'DS-26.11', [], { reason: 'a definer that reads the space, where there is none' })] }
  return { value: given.output }
}
