import { childBounds, childKey, HIGHEST, type ChildRow, type Lookups } from '../dataset/Lookups.js'
import type { Json } from '../neurons/format.js'
import { idForm, listEntryId } from '../neurons/ids.js'
import { positionBetween } from './positions.js'
import { bindQuery, runQuery } from './queries.js'
import type { NeuronThing, Reading } from './represent.js'

/** The most items one page holds (DS-22.15). */
export const MAX_PAGE = 1000
/** How many children a scan reads from the records at a time. */
const CHUNK = 200

/** An item of a list: the neuron, and the entry that puts it there, or null for a child (DS-22.3). */
export interface ListItem {
  readonly id: string
  readonly entry: string | null
  readonly position: string | null
}

/** Why a child of a list is not one of its items (DS-22.3). */
export type LeftOutReason =
  /** a definition: items are data neurons */
  | 'definition'
  /** a neuron whose definitions are missing, so it cannot be told whether it fits */
  | 'unresolved'
  /** it does not implement the list's `@items_extend` (DS-22.2, DS-22.7) */
  | 'does_not_fit'
  /** an entry whose `@item` is missing from the copy or deleted */
  | 'dangling'
  /** an entry whose id is not the one DS-11.5 derives */
  | 'not_its_entry'
  /** an entry for a neuron that is a child of the list too: it counts as the child */
  | 'child_too'

export interface LeftOut {
  readonly child: string
  readonly item: string | null
  readonly reason: LeftOutReason
}

/**
 * A page of a list or of a parent's children (DS-22.15): its items in order, and the entry or child
 * to read the next page after, or the one before, null at that end.
 */
export interface Page<Item> {
  readonly items: readonly Item[]
  readonly next: string | null
  readonly previous: string | null
}

/** Where a page starts: from either end, or after or before an entry or child. */
export interface PageRequest {
  /** What a person wrote in the search box of a searchable list, table or tree (DS-23.52). */
  readonly search?: string
  readonly limit?: number
  readonly after?: string
  readonly before?: string
  readonly from?: 'start' | 'end'
}

/** A place among the children of a parent that an author asks for (DS-20.14). */
export type Place = 'first' | 'last' | { readonly before: string } | { readonly after: string }

type Resolved = { readonly item: ListItem } | { readonly leftOut: LeftOut }

/**
 * Lists and the children of a parent (§22, DS-20.12–20.15), read from the system records a page at a
 * time, so nothing reads every item (DS-22.15). Each child read is checked against the list: what is not
 * an item is left out and takes no place (DS-22.3, DS-22.14).
 */
export class Lists {
  private readonly reading: Reading
  private readonly lookups: Lookups

  constructor(reading: Reading, lookups: Lookups) {
    this.reading = reading
    this.lookups = lookups
  }

  /** Whether a neuron is a list: it implements `core:list` (DS-14.27). */
  static isList(thing: NeuronThing): boolean {
    return idForm(thing.id) === 'data' && thing.judged.chain.includes('core:list')
  }

  /** The definition a list's items implement (DS-22.1). */
  static itemsExtend(list: NeuronThing): string {
    const value = list.judged.values.get('@items_extend')?.value
    return typeof value === 'string' ? value : 'core:neuron'
  }

  /** A page of the children of a parent, in order (DS-20.15). */
  async children(parent: string, request: PageRequest = {}): Promise<Page<ChildRow>> {
    return this.page(parent, request, async (row) => ({ row }), (one) => one.row)
  }

  /** A page of the items of a list, in order (DS-22.14, DS-22.15); of a live list, the result of its query (DS-25.16). */
  async items(list: NeuronThing, request: PageRequest = {}): Promise<Page<ListItem>> {
    if (list.judged.chain.includes('core:live-list')) return this.live(list, request)
    const itemsExtend = Lists.itemsExtend(list)
    return this.page(
      list.id,
      request,
      async (row) => {
        const resolved = await this.resolve(list.id, itemsExtend, row)
        return 'item' in resolved ? resolved.item : undefined
      },
      (item) => item,
    )
  }

  /**
   * DS-25.16: a live list's items are the result of its query, read when the list is, bound at the list, a page at a
   * time from an offset. A query that fails gives no items.
   */
  private async live(list: NeuronThing, request: PageRequest): Promise<Page<ListItem>> {
    const limit = Math.max(1, Math.min(request.limit ?? 50, 1000))
    const query = list.judged.values.get('@query')?.value ?? null
    const bound = await bindQuery(this.reading, query, list)
    if (!bound.ok) return { items: [], next: null, previous: null }
    const after = request.after !== undefined ? Number(request.after) + 1 : undefined
    const before = request.before !== undefined ? Number(request.before) : undefined
    const offset = Number.isInteger(after) ? (after as number) : Number.isInteger(before) ? Math.max(0, (before as number) - limit) : 0
    const page = await runQuery(this.reading, this.lookups, bound.value, { offset, limit: Number.isInteger(before) ? (before as number) - offset : limit })
    if (!page.ok) return { items: [], next: null, previous: null }
    const items = page.value.ids.map((id) => ({ id, entry: null, position: null }))
    return { items, next: page.value.more && items.length > 0 ? String(offset + items.length - 1) : null, previous: offset > 0 ? String(offset) : null }
  }

  /** Every item of a live list, as its query gives them. */
  private async liveAll(list: NeuronThing): Promise<ListItem[]> {
    const items: ListItem[] = []
    let after: string | undefined
    while (true) {
      const page = await this.live(list, after === undefined ? { limit: 1000 } : { limit: 1000, after })
      items.push(...page.items)
      if (page.next === null || items.length > 10_000) return items
      after = page.next
    }
  }

  /** The item at an index: `0` the first, `-1` the last; null when there is none (DS-16.17). */
  async itemAt(list: NeuronThing, index: number): Promise<ListItem | null> {
    if (list.judged.chain.includes('core:live-list')) {
      const all = await this.liveAll(list)
      return all[index < 0 ? all.length + index : index] ?? null
    }
    const wanted = index < 0 ? -index : index + 1
    let found = 0
    const itemsExtend = Lists.itemsExtend(list)
    for await (const row of this.scan(list.id, index < 0)) {
      const resolved = await this.resolve(list.id, itemsExtend, row)
      if (!('item' in resolved)) continue
      found += 1
      if (found === wanted) return resolved.item
    }
    return null
  }

  /** How many items a list has, counting up to `stop` when given. */
  async count(list: NeuronThing, stop: number = Number.POSITIVE_INFINITY): Promise<number> {
    if (list.judged.chain.includes('core:live-list')) return Math.min((await this.liveAll(list)).length, stop)
    let count = 0
    const itemsExtend = Lists.itemsExtend(list)
    for await (const row of this.scan(list.id, false)) {
      if (count >= stop) break
      if ('item' in (await this.resolve(list.id, itemsExtend, row))) count += 1
    }
    return count
  }

  /**
   * What a list's children leave out, and why (DS-22.3). With `itemsExtend`, what they would leave out
   * once the list's `@items_extend` is that definition (DS-22.7).
   */
  async leftOut(list: NeuronThing, itemsExtend: string = Lists.itemsExtend(list)): Promise<LeftOut[]> {
    const found: LeftOut[] = []
    for await (const row of this.scan(list.id, false)) {
      const resolved = await this.resolve(list.id, itemsExtend, row)
      if ('leftOut' in resolved) found.push(resolved.leftOut)
    }
    return found
  }

  /** The lists a neuron is an item of (DS-22.16): through its entries, and as a child. */
  async listsOf(id: string): Promise<string[]> {
    const neuron = await this.reading.neuron(id)
    if (neuron === undefined) return []
    const candidates: { list: string; row: ChildRow }[] = []
    for (const holder of await this.lookups.holders(id, '@item')) {
      if (holder.deleted) continue
      const entry = await this.reading.neuron(holder.holder)
      const parent = entry?.stored['@parent']
      if (entry === undefined || typeof parent !== 'string') continue
      candidates.push({ list: parent, row: this.rowOf(parent, entry) })
    }
    const parent = neuron.stored['@parent']
    if (typeof parent === 'string') candidates.push({ list: parent, row: this.rowOf(parent, neuron) })
    const lists = new Set<string>()
    for (const { list, row } of candidates) {
      const thing = await this.reading.neuron(list)
      if (thing === undefined || !Lists.isList(thing)) continue
      if ('item' in (await this.resolve(list, Lists.itemsExtend(thing), row))) lists.add(list)
    }
    return [...lists].sort()
  }

  /**
   * The position a neuron gets at a place among a parent's children (DS-20.14, DS-20.16), counting only
   * those that hold one. `moving` is left out of its neighbours. Undefined when it would be longer than
   * 256 characters, or the child it is placed by is not a child of the parent.
   */
  async positionFor(parent: string, place: Place, moving?: string): Promise<string | undefined | { readonly notAChild: string }> {
    const { first } = childBounds(parent)
    const positioned = `c/${parent}/~`
    const neighbour = async (range: { after?: string; before?: string; descending?: boolean }): Promise<string | null> => {
      const rows = await this.lookups.children(parent, { ...range, limit: 2 })
      const row = rows.find((one) => one.child !== moving)
      return row?.position ?? null
    }
    if (place === 'first') return positionBetween(null, await neighbour({ after: first }))
    if (place === 'last') return positionBetween(await neighbour({ before: positioned, descending: true }), null)
    const by = 'before' in place ? place.before : place.after
    const child = await this.reading.neuron(by)
    if (child === undefined || child.stored['@parent'] !== parent) return { notAChild: by }
    const position = typeof child.stored['@position'] === 'string' ? child.stored['@position'] : null
    // a child with no position comes after every one that holds one, and only those count: by it is last
    if (position === null) return positionBetween(await neighbour({ before: positioned, descending: true }), null)
    // placed by a position others share, a neuron goes before or after all that share it (DS-20.16)
    if ('before' in place) return positionBetween(await neighbour({ before: `c/${parent}/${position}/`, descending: true }), position)
    return positionBetween(position, await neighbour({ after: `c/${parent}/${position}/${HIGHEST}`, before: positioned }))
  }

  /** Whether a neuron is in a list already (DS-22.5): its live entry, or as a child. */
  async contains(list: string, item: NeuronThing): Promise<boolean> {
    if (item.stored['@parent'] === list) return true
    const entry = await this.reading.neuron(listEntryId(list, item.id))
    return entry !== undefined
  }

  /** Reads one page: rows from a bound, up or down, until it holds `limit` items. */
  private async page<One, Item>(parent: string, request: PageRequest, take: (row: ChildRow) => Promise<One | undefined>, item: (one: One) => Item): Promise<Page<Item>> {
    const limit = Math.max(1, Math.min(MAX_PAGE, request.limit ?? 50))
    const descending = request.before !== undefined || (request.after === undefined && request.from === 'end')
    const bound = request.after ?? request.before
    const from = bound === undefined ? undefined : await this.keyOf(parent, bound)
    const found: { row: ChildRow; item: Item }[] = []
    let last: ChildRow | undefined
    for await (const row of this.scan(parent, descending, from)) {
      if (found.length >= limit) break
      last = row
      const one = await take(row)
      if (one !== undefined) found.push({ row, item: item(one) })
    }
    if (descending) found.reverse()
    const firstRow = descending ? last : found[0]?.row
    const lastRow = descending ? found[found.length - 1]?.row : last
    const beyond = async (row: ChildRow | undefined, down: boolean): Promise<string | null> => {
      if (row === undefined) return null
      const more = await this.lookups.children(parent, down ? { before: row.key, descending: true, limit: 1 } : { after: row.key, limit: 1 })
      return more.length > 0 ? row.child : null
    }
    return { items: found.map((one) => one.item), next: await beyond(lastRow, false), previous: await beyond(firstRow, true) }
  }

  /** The key a child has among its parent's children: from its own content, deleted or moved since included. */
  private async keyOf(parent: string, child: string): Promise<string | undefined> {
    const document = await this.reading.stored(child)
    if (document === undefined) return undefined
    const position = typeof document['@position'] === 'string' ? document['@position'] : null
    return childKey(parent, position, child)
  }

  private rowOf(parent: string, thing: NeuronThing): ChildRow {
    const position = typeof thing.stored['@position'] === 'string' ? thing.stored['@position'] : null
    return { key: childKey(parent, position, thing.id), position, child: thing.id }
  }

  /** The children of a parent from a key, a chunk of records at a time. */
  private async *scan(parent: string, descending: boolean, from?: string): AsyncGenerator<ChildRow> {
    let bound = from
    while (true) {
      const rows = await this.lookups.children(parent, descending ? { before: bound, descending: true, limit: CHUNK } : { after: bound, limit: CHUNK })
      for (const row of rows) yield row
      if (rows.length < CHUNK) return
      bound = rows[rows.length - 1]?.key
    }
  }

  /** Whether a child of a list puts an item in it, and which (DS-22.3), or why it is left out. */
  private async resolve(list: string, itemsExtend: string, row: ChildRow): Promise<Resolved> {
    const left = (reason: LeftOutReason, item: string | null = null): Resolved => ({ leftOut: { child: row.child, item, reason } })
    const child = await this.reading.neuron(row.child)
    if (child === undefined) return left('dangling')
    if (idForm(child.id) !== 'data') return left('definition')
    if (child.judged.state === 'unresolved') return left('unresolved')
    if (!child.judged.chain.includes('core:list-entry')) {
      return fits(child, itemsExtend) ? { item: { id: child.id, entry: null, position: row.position } } : left('does_not_fit', child.id)
    }
    const target = child.stored['@item'] as Json
    if (typeof target !== 'string') return left('dangling')
    if (child.id !== listEntryId(list, target)) return left('not_its_entry', target)
    const item = await this.reading.neuron(target)
    if (item === undefined) return left('dangling', target)
    if (idForm(item.id) !== 'data') return left('definition', target)
    if (item.judged.state === 'unresolved') return left('unresolved', target)
    if (!fits(item, itemsExtend)) return left('does_not_fit', target)
    // in the list both ways, it counts as a child (DS-22.3)
    if (item.stored['@parent'] === list) return left('child_too', target)
    return { item: { id: item.id, entry: child.id, position: row.position } }
  }
}

/** Whether a neuron implements a definition, which is what a list's items do (DS-22.3). */
export function fits(thing: NeuronThing, definition: string): boolean {
  return definition === 'core:neuron' || thing.judged.chain.includes(definition)
}
