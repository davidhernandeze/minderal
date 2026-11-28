import { TAKES_CHILDREN } from '../library/definitions/ui.js'
import { isQueryValue, sourcePath } from '../library/code/ui.js'
import type { Json, JsonObject } from '../neurons/format.js'
import { idForm, parseRowKey } from '../neurons/ids.js'
import { isMemberName } from '../neurons/names.js'
import { isCollectionExpression } from '../neurons/types.js'
import { refusal, type Refusal } from '../neurons/refusals.js'
import { byCodePoint } from '../library/Library.js'
import { Lists, type PageRequest } from './lists.js'
import { bindQuery, runQuery, type BoundQuery } from './queries.js'
import { labelOf, lastCall, parseTemplate } from './paths.js'
import { Budget, Reading, type Scope, type Thing } from './represent.js'
import { calculate, type FixedChildInput, type GridChildInput, type GridOutput } from './grid.js'
import { bestFit, dictionaryKeys, steadyRange, type SpaceValue } from './area.js'
import { chainOf, type Missing } from './resolve.js'
import { output } from './definers.js'
import { entryProblems } from './uiCheck.js'
import type { Snapshot } from './Snapshot.js'

/**
 * Converting to a UI (§23): the elements a core works out and a core UI draws (core-ui.md UI-4.1). An
 * element is plain JSON, with no functions or classes, so it can cross to another runtime as it is.
 *
 * What an element shows is evaluated in **parts** (DS-23.30): an element and everything inside it, up to
 * the items of a list and the content of an app, which are parts of their own, each with a budget of its
 * own, evaluated only when a core UI asks for them. A part is named by its **address**: where it starts,
 * then the children and items that lead to it. Asking for it again evaluates it again, so a core UI that
 * keeps an address keeps its place when the neurons change (UI-4.4).
 */

/** A thing as an element names it: a neuron by its id, or a value with its type (DS-23.2). Drafts come with phase 11. */
export type ThingRef = { readonly kind: 'neuron'; readonly id: string } | { readonly kind: 'value'; readonly value: Json; readonly type: string }

/** The width and the height of the container a part fills, in rem (DS-23.40, core-ui.md UI-5.4). */
export interface Size {
  readonly width: number
  readonly height: number
}

/**
 * The sizes of the container a part fills for which the core gives the same part again: each bound in rem, or
 * null for none, the greatest bounds exclusive (core-ui.md UI-4.1, UI-5.7).
 */
export interface HoldsFor {
  readonly min_width: number | null
  readonly max_width: number | null
  readonly min_height: number | null
  readonly max_height: number | null
}

/**
 * One step of an address: a child by its key, an item of a list or a node of a tree, the content of an app with what
 * is open, and, after a node, its branches or what it shows open (DS-23.23). A fixed child of a grid is the step
 * `@fixed_children`, then its name. An item, a content and an open node MAY carry the size of the container they fill.
 */
export type AddressStep =
  | { readonly child: string }
  | { readonly item: string; readonly size?: Size }
  | { readonly content: string | null; readonly size?: Size }
  | { readonly branches: true }
  | { readonly expanded: true; readonly size?: Size }

/** Where a part starts: a thing converted to a UI key, then the steps that lead to the part, and the size it fills. */
export interface Address {
  readonly thing: ThingRef
  readonly key: string
  readonly steps: readonly AddressStep[]
  readonly size?: Size
}

/** A column of a table (DS-23.21): the child key of the rows' cells, and the text over it. */
export interface Column {
  readonly key: string
  readonly header: string | null
}

/** The items of a list or a table: where to ask for them, a page at a time (DS-23.20, DS-23.21). */
export interface ItemsOf {
  readonly address: Address
  readonly page_size: number
  /** For a table, its columns in order. */
  readonly columns?: readonly Column[]
}

/**
 * An element (DS-23.2): its UI definition, attributes with a value each, children in order, and the
 * thing it shows. `ui` is null for the generic element (DS-3.16, DS-13.9, DS-23.12), which says why in
 * `error` or `missing`.
 */
export interface Element {
  /** Its key among the children of the element that holds it; null for the first of a part. */
  readonly key: string | null
  readonly ui: string | null
  /** Its UI definition's chain, from itself to `core:ui`: where a core UI finds the nearest one it draws (core-ui.md UI-1.3). */
  readonly chain: readonly string[]
  readonly attributes: Readonly<Record<string, Json>>
  readonly children: readonly Element[]
  readonly thing: ThingRef | null
  /** What was left out of it, and reported (DS-23.10, DS-23.11, DS-23.13); a core UI MAY show it (UI-4.8). */
  readonly left_out: readonly Refusal[]
  readonly error: readonly Refusal[] | null
  /** The definitions an unresolved neuron misses (DS-3.16). */
  readonly missing?: readonly Missing[]
  /** The label of a field of a form (DS-23.28, gap 11 of docs/implementation.md). */
  readonly label?: string
  /** For an input: the neuron and the field it edits (DS-23.19). */
  readonly edits?: { readonly neuron: string; readonly field: string }
  readonly items?: ItemsOf
  /**
   * For a node of a tree (DS-23.23): where its branches are, a page at a time as items are, whether it has none, and,
   * when the tree shows `core:ui-expanded`, the part that shows it open.
   */
  readonly node?: { readonly branches: Address; readonly leaf: boolean; readonly expanded?: Address }
  /** For `core:ui-content`: the part that shows what is open, with null for nothing open (DS-23.32). */
  readonly content?: Address
  /**
   * For a grid: the output of the calculator (DS-23.48, DS-23.50), whose cells are keyed by the children's
   * keys. Its `children` are those of `@children` that are placed, or its content.
   */
  readonly layout?: GridOutput
  /** For a grid: its children of `@fixed_children` that are shown (DS-23.47). */
  readonly fixed?: readonly Element[]
  /** For a grid: the space it was worked out for, in rem, each length null for no limit (DS-23.40). */
  readonly space?: SpaceValue
}

/** The neurons a part read, and the parents whose children it read: what makes it change (UI-4.4). */
export interface Reads {
  readonly neurons: readonly string[]
  readonly parents: readonly string[]
  /** The definitions whose neurons a query read through the index: a change to any neuron may change its result (DS-25.14). */
  readonly definitions?: readonly string[]
}

export interface Part {
  readonly element: Element
  readonly address: Address
  /** For a part asked for at a size: the sizes for which it would be the same (core-ui.md UI-4.1). */
  readonly holds_for?: HoldsFor
}

/** The step budget of one part (DS-23.29). */
export const UI_BUDGET = 10_000
/** How deep the children of one element go, and how many an entry holds at each level (DS-23.29). */
export const MAX_DEPTH = 16
export const MAX_CHILDREN = 256
/** How many parts may be inside one another (DS-23.30). */
export const MAX_NESTED = 32

const isObject = (value: unknown): value is JsonObject => value !== null && typeof value === 'object' && !Array.isArray(value)
/** Fields only the core sets, which no input edits (DS-20.3). */
const CORE_SET = new Set(['@created_at', '@deleted_at', '@position', '@logs'])

/** Keys of an entry, a child or the root of a UI definition that are neither attributes nor children. */
const STRUCTURE = new Set(['@extends', '@children', '@fixed_children'])

/** The one parameter of `core:define-responsive-ui`, keyed by its type (DS-14.8, DS-26.11). */
const DICTIONARY = 'core:area-threshold-dictionary'
/** How many definer values MAY be inside one another (DS-26.5). */
const MAX_DEFINERS = 8

/**
 * One length of a space (DS-23.40): its value in rem, or null for no limit, and how it follows the size the part
 * was asked at, `factor × size + offset`, so that a bound on it maps back to that size (core-ui.md UI-4.1). A
 * length that does not follow that size has a factor of 0.
 */
interface Length {
  readonly value: number | null
  readonly factor: number
  readonly offset: number
}

/** The space of an element, worked out from the size its part was asked at (DS-23.40). */
interface Area {
  readonly width: Length
  readonly height: Length
}

const NO_LIMIT: Length = { value: null, factor: 0, offset: 0 }
const fixedLength = (value: number): Length => ({ value, factor: 0, offset: 0 })

/** The space of the first element of a part: the size it was asked at, or no limit. */
function rootArea(size: Size | undefined): Area {
  if (size === undefined) return { width: NO_LIMIT, height: NO_LIMIT }
  return { width: { value: size.width, factor: 1, offset: 0 }, height: { value: size.height, factor: 1, offset: 0 } }
}

/** A share of a length: `ratio × length + plus`, at least 0, still following the size of the part. */
function share(length: Length, ratio: number, plus: number): Length {
  if (length.value === null) return NO_LIMIT
  return { value: Math.max(0, length.value * ratio + plus), factor: length.factor * ratio, offset: length.offset * ratio + plus }
}

const valueOf = (area: Area): SpaceValue => ({ width: area.width.value, height: area.height.value })

/** A layer (DS-23.13): attributes and children, and where the paths of its values start (DS-23.14). */
interface Layer {
  readonly attributes: JsonObject
  /** Its keys that do not start with `@`: children, or the content of a grid (DS-23.7, DS-23.34). */
  readonly children: JsonObject
  /** A grid's `@children` and `@fixed_children` (DS-23.34, DS-23.47). */
  readonly grid: JsonObject
  readonly fixed: JsonObject
  readonly start: Thing
  readonly scope: Scope
  /** Layer 1 of an element that another UI answered: undeclared keys are dropped without a report (DS-23.17). */
  readonly quiet: boolean
}

/** What a list or a table needs to give its items later (DS-23.30). */
interface ListContext {
  readonly kind: 'list'
  /** The space of each item: the width of the list, and no limit down (DS-23.40). */
  readonly area: Area
  /** Whether the part holding it was asked at a size, so that its items say how long they hold. */
  readonly sized: boolean
  readonly thing: Thing
  readonly itemsUi: string
  readonly each: string | null
  readonly itemLayers: readonly Layer[]
  readonly columns: readonly Column[] | undefined
  readonly asking: readonly string[]
}

/** What the content of an app needs (DS-23.32). */
interface ContentContext {
  readonly kind: 'content'
  readonly area: Area
  readonly sized: boolean
  readonly of: Thing | null
  readonly ui: string
  readonly asking: readonly string[]
}

/**
 * What a tree needs to give its nodes later (DS-23.23, DS-23.30): its first nodes come from its thing, and the
 * branches of a node from that node, by `@branches` as written where it was.
 */
interface TreeContext {
  readonly kind: 'tree'
  readonly area: Area
  readonly sized: boolean
  /** The tree's thing, for its first nodes. */
  readonly thing: Thing
  /** The node whose branches these nodes are, or null for the first nodes. */
  readonly node: Thing | null
  readonly itemsUi: string
  readonly each: string | null
  readonly itemLayers: readonly Layer[]
  readonly expandedLayers: readonly Layer[]
  readonly branches: Json
  /** The layer that set `@branches`: where its paths start, and the names they see. */
  readonly branchesLayer: Layer | null
  readonly asking: readonly string[]
}

type Captured = ListContext | ContentContext | TreeContext

interface Context {
  readonly budget: Budget
  readonly asking: string[]
  readonly path: string[]
  readonly address: Address
  /** The space of the element being worked out (DS-23.40). */
  area: Area
  /** The lengths of the nearest grid that scrolls, or of the part: what a divided axis with no limit divides (DS-23.46). */
  visible: Area
  /** Whether the part was asked at a size; only then does it say how long it holds. */
  readonly sized: boolean
  /** The sizes of the part for which every choice made so far holds (core-ui.md UI-4.1). */
  readonly holds: { min_width: number | null; max_width: number | null; min_height: number | null; max_height: number | null }
  /** The child path whose list or content to capture, joined by `/`, when the part is evaluated to reach one. */
  readonly target: string | undefined
  captured: Captured | undefined
}

/** What building an element gives: the element, or nothing, with the report of why when there is one. */
type Built = { readonly element: Element } | { readonly leftOut: Refusal | null }

const leftOut = (report: Refusal | null): Built => ({ leftOut: report })

/** The attributes of a child of a grid that the grid holding it reads (DS-23.36, DS-23.49). */
const PLACEMENT = new Set(['@order', '@hidden', '@x_size', '@y_size', '@width', '@height', '@x', '@y'])

class Stop extends Error {}

export class Elements {
  private readonly ui: Reading

  constructor(reading: Reading) {
    this.ui = reading
  }

  /** The part at an address (DS-23.30), and the sizes for which it holds when it was asked at one. */
  async part(address: Address): Promise<{ element: Element; holds_for?: HoldsFor }> {
    // a custom UI named only by the address is read into the reading, as definitions its neurons name are
    if (idForm(address.key) === 'def') await this.ui.stored(address.key)
    const boundary = lastBoundary(address.steps)
    if (boundary === -1) {
      const thing = await this.thingOf(address.thing)
      return this.run(address, [], rootArea(address.size), address.size !== undefined, async (context) => {
        if (thing === null) return generic(null, address.thing, [refusal('nothing_there', 'DS-23.16', [], { thing: address.thing })])
        return this.root(thing, address.key, context)
      })
    }
    const step = address.steps[boundary] as AddressStep
    if ('expanded' in step) {
      // what an open node shows: a part of its own, from the node's level of the tree (DS-23.23, DS-23.30)
      const level = await this.capture(address, boundary - 1)
      if ('error' in level) return { element: level.error }
      const node = address.steps[boundary - 1]
      if (level.context.kind !== 'tree' || node === undefined || !('item' in node)) return { element: generic(null, null, [refusal('not_valid', 'DS-23.30', [], { reason: 'no node there' })]) }
      return this.expanded(level.context, node.item, address)
    }
    const captured = await this.capture(address, boundary)
    if ('error' in captured) return { element: captured.error }
    if ('item' in step) {
      if (captured.context.kind === 'content') return { element: generic(null, null, [refusal('not_valid', 'DS-23.30', [], { reason: 'no list there' })]) }
      return this.item(captured.context, step.item, address)
    }
    if ('content' in step) {
      if (captured.context.kind !== 'content') return { element: generic(null, null, [refusal('not_valid', 'DS-23.30', [], { reason: 'no content there' })]) }
      return this.content(captured.context, step.content, address)
    }
    return { element: generic(null, null, [refusal('not_valid', 'DS-23.30', [], { reason: 'an address ends at a part' })]) }
  }

  /** A page of the items of the list or table, or of the nodes of a tree, at an address (DS-23.20, DS-23.21, DS-23.23), each a part (DS-23.30). */
  async items(address: Address, request: PageRequest, size?: Size): Promise<{ items: Part[]; next: string | null; previous: string | null; missed: boolean; behind: boolean } | { error: Element }> {
    if (idForm(address.key) === 'def') await this.ui.stored(address.key)
    const captured = await this.capture(address, address.steps.length)
    if ('error' in captured) return captured
    const context = captured.context
    if (context.kind === 'content') return { error: generic(null, null, [refusal('not_valid', 'DS-23.30', [], { reason: 'no list there' })]) }
    const page = context.kind === 'list' ? await this.itemPage(context.thing, request) : await this.nodePage(context, request, address)
    if ('refusals' in page) return { error: generic(null, null, page.refusals) }
    const items: Part[] = []
    for (const id of page.ids) {
      const itemAddress: Address = { ...address, steps: [...address.steps, size === undefined ? { item: id } : { item: id, size }] }
      const one = await this.item(context, id, itemAddress)
      items.push(one.holds_for === undefined ? { address: itemAddress, element: one.element } : { address: itemAddress, element: one.element, holds_for: one.holds_for })
    }
    return { items, next: page.next, previous: page.previous, missed: page.missed === true, behind: page.behind === true }
  }

  /** Evaluates the part that holds the list or content at an address, to take its context (DS-23.30). */
  private async capture(address: Address, end: number): Promise<{ context: Captured } | { error: Element }> {
    const start = lastBoundary(address.steps.slice(0, end))
    if (nestedParts(address.steps) > MAX_NESTED) return { error: generic(null, null, [refusal('too_deep', 'DS-23.30', [], { limit: MAX_NESTED })]) }
    const opened = address.steps[start]
    if (opened !== undefined && 'branches' in opened) {
      // the branches of the node before it: its level of the tree, with that node as where the nodes come from
      const node = address.steps[start - 1]
      if (start !== end - 1 || node === undefined || !('item' in node)) return { error: generic(null, null, [refusal('not_valid', 'DS-23.30', [], { reason: 'an address ends at a part' })]) }
      const level = await this.capture(address, start - 1)
      if ('error' in level) return level
      if (level.context.kind !== 'tree') return { error: generic(null, null, [refusal('not_valid', 'DS-23.30', [], { reason: 'no tree there' })]) }
      const thing = await this.nodeThing(level.context, node.item, address)
      if (thing === null) return { error: generic(null, null, [refusal('nothing_there', 'DS-23.23', [], { node: node.item })]) }
      // a person opened it: what is inside starts again from it (DS-23.30)
      return { context: { ...level.context, node: thing, asking: [`${markerOf(thing)} → ${level.context.itemsUi}`] } }
    }
    const holder: Address = { ...address, steps: address.steps.slice(0, start + 1) }
    const target = address.steps.slice(start + 1, end)
    if (!target.every((step) => 'child' in step)) return { error: generic(null, null, [refusal('not_valid', 'DS-23.30', [], { reason: 'an address ends at a part' })]) }
    const path = target.map((step) => (step as { child: string }).child).join('/')
    let captured: Captured | undefined
    if (start === -1) {
      const thing = await this.thingOf(address.thing)
      const { element } = await this.run(holder, [], rootArea(holder.size), holder.size !== undefined, async (context) => {
        if (thing === null) return generic(null, address.thing, [refusal('nothing_there', 'DS-23.16', [], { thing: address.thing })])
        return this.root(thing, address.key, context)
      }, path, (found) => (captured = found))
      if (captured === undefined) return { error: element.error === null ? generic(null, null, [refusal('not_valid', 'DS-23.30', [], { reason: 'nothing at that address' })]) : element }
      return { context: captured }
    }
    // the holder is an item, a node, a content or an open node: evaluate it again, capturing inside it
    const step = address.steps[start] as AddressStep
    const outer = await this.capture(address, 'expanded' in step ? start - 1 : start)
    if ('error' in outer) return outer
    const size = 'size' in step ? step.size : undefined
    const area = size !== undefined ? rootArea(size) : outer.context.area
    const sized = size !== undefined || outer.context.sized
    const node = address.steps[start - 1]
    const { element } = await this.run(holder, outer.context.asking, area, sized, async (context) => {
      if ('item' in step && outer.context.kind === 'list') return this.itemElement(outer.context, step.item, context)
      if ('item' in step && outer.context.kind === 'tree') return this.nodeElement(outer.context, step.item, context)
      if ('content' in step && outer.context.kind === 'content') return this.contentElement(outer.context, step.content, context)
      if ('expanded' in step && outer.context.kind === 'tree' && node !== undefined && 'item' in node) return this.expandedElement(outer.context, node.item, context)
      return generic(null, null, [refusal('not_valid', 'DS-23.30', [], { reason: 'an address ends at a part' })])
    }, path, (found) => (captured = found))
    if (captured === undefined) return { error: element.error === null ? generic(null, null, [refusal('not_valid', 'DS-23.30', [], { reason: 'nothing at that address' })]) : element }
    return { context: captured }
  }

  /** One item of a list, as a part with a budget of its own (DS-23.30), in the space of the list or the size it was asked at. */
  private async item(context: ListContext | TreeContext, id: string, address: Address): Promise<{ element: Element; holds_for?: HoldsFor }> {
    const step = address.steps.at(-1)
    const size = step !== undefined && 'size' in step ? step.size : undefined
    return this.run(address, context.asking, size !== undefined ? rootArea(size) : context.area, size !== undefined || context.sized, async (inner) =>
      context.kind === 'list' ? this.itemElement(context, id, inner) : this.nodeElement(context, id, inner),
    )
  }

  private async itemElement(context: ListContext, id: string, inner: Context): Promise<Element> {
    const thing = await this.itemThing(context.thing, id)
    if (thing === null) return generic(null, null, [refusal('nothing_there', 'DS-23.20', [], { item: id })])
    const scope = (layer: Layer): Scope => (context.each === null ? layer.scope : new Map([...layer.scope, [context.each, thing]]))
    const layers = context.itemLayers.map((layer) => ({ ...layer, scope: scope(layer) }))
    const built = await this.ask(thing, context.itemsUi, layers, inner, null)
    if ('leftOut' in built) return generic(null, refOf(thing), built.leftOut === null ? [] : [built.leftOut])
    if (context.columns === undefined) return built.element
    // a child of a row that is no column is left out (DS-23.21)
    const columns = new Set(context.columns.map((column) => column.key))
    return { ...built.element, children: built.element.children.filter((child) => child.key !== null && columns.has(child.key)) }
  }

  /** The content of an app: what is open, or the thing of `@of` (DS-23.32), in the size it was asked at. */
  private async content(context: ContentContext, open: string | null, address: Address): Promise<{ element: Element; holds_for?: HoldsFor }> {
    const step = address.steps.at(-1)
    const size = step !== undefined && 'size' in step ? step.size : undefined
    return this.run(address, context.asking, size !== undefined ? rootArea(size) : context.area, size !== undefined || context.sized, async (inner) => this.contentElement(context, open, inner))
  }

  private async contentElement(context: ContentContext, open: string | null, inner: Context): Promise<Element> {
    const thing = open === null ? context.of : ((await this.ui.neuron(open)) ?? null)
    if (thing === null) {
      return open === null ? generic(null, null, [refusal('nothing_there', 'DS-23.32', [], { reason: 'nothing open' })]) : generic(null, { kind: 'neuron', id: open }, [refusal('nothing_there', 'DS-23.32', [], { id: open })])
    }
    return this.root(thing, context.ui, inner)
  }

  /**
   * Runs one part with its own budget (DS-23.29, DS-23.30): running out of it is an error in the whole part. A part
   * asked at a size says the sizes for which every choice it made holds.
   */
  private async run(address: Address, asking: readonly string[], area: Area, sized: boolean, evaluate: (context: Context) => Promise<Element>, target?: string, found?: (captured: Captured) => void): Promise<{ element: Element; holds_for?: HoldsFor }> {
    const holds = { min_width: null, max_width: null, min_height: null, max_height: null }
    const context: Context = { budget: new Budget(UI_BUDGET), asking: [...asking], path: [], address, area, visible: area, sized, holds, target, captured: undefined }
    // more than 32 parts inside one another is an error (DS-23.30)
    if (nestedParts(address.steps) > MAX_NESTED) return { element: generic(null, address.thing, [refusal('too_deep', 'DS-23.30', [], { limit: MAX_NESTED })]) }
    try {
      const element = await evaluate(context)
      if (context.captured !== undefined) found?.(context.captured)
      return sized ? { element, holds_for: { ...context.holds } } : { element }
    } catch (error) {
      if (Reading.outOfBudget(error)) return { element: generic(null, address.thing, [refusal('too_many_steps', 'DS-23.29', [], { limit: UI_BUDGET })]) }
      if (error instanceof Stop) return { element: generic(null, address.thing, [refusal('too_deep', 'DS-23.29', [], { limit: MAX_DEPTH })]) }
      throw error
    }
  }

  /**
   * Keeps in the part's range the bounds within which a choice made for one length stays the same: the range around
   * its value, mapped back to the size the part was asked at (core-ui.md UI-4.1). A length that does not follow that
   * size, or has no limit, keeps none.
   */
  private holdWithin(context: Context, axis: 'width' | 'height', length: Length, low: number | null, high: number | null): void {
    if (length.value === null || length.factor <= 0) return
    const holds = context.holds
    // a least bound of 0 or less holds for every length, which is never below 0
    if (low !== null && low > 0) {
      const at = (low - length.offset) / length.factor
      holds[`min_${axis}`] = holds[`min_${axis}`] === null ? at : Math.max(holds[`min_${axis}`] as number, at)
    }
    if (high !== null) {
      const at = (high - length.offset) / length.factor
      holds[`max_${axis}`] = holds[`max_${axis}`] === null ? at : Math.min(holds[`max_${axis}`] as number, at)
    }
  }

  /** Whether a value is a definer value: an object whose `@extends` implements `core:define` (DS-26.3). */
  private isDefinerValue(value: Json): value is JsonObject {
    if (!isObject(value) || typeof value['@extends'] !== 'string') return false
    const chain = chainOf(this.ui.snapshot, value['@extends'])
    return chain.ok && chain.chain.includes('core:define')
  }

  /**
   * The output of a definer value where it stands (DS-26.4). `core:define-responsive-ui` gives the entry of the
   * threshold that fits the space of that place best, or nothing when none fits (DS-23.41, DS-26.11). An output
   * MAY be a definer value again, up to 8 inside one another (DS-26.5). Custom definers come with phase 14.
   */
  private defined(value: JsonObject, context: Context, at: readonly (string | number)[], wanted = 'core:ui'): { output: Json } | { leftOut: Refusal } | { error: Refusal } {
    let current: Json = value
    for (let depth = 0; this.isDefinerValue(current); depth += 1) {
      if (depth >= MAX_DEFINERS) return { error: refusal('too_deep', 'DS-26.5', [...at], { limit: MAX_DEFINERS }) }
      this.ui.count(context.budget)
      const definer = current['@extends'] as string
      const chain = chainOf(this.ui.snapshot, definer)
      if (!chain.ok) return { error: refusal('missing_definition', 'DS-26.3', [...at], { id: definer }) }
      if (!chain.chain.includes('core:define-responsive-ui')) {
        // any other definer: its output for the key where it stands, which is valid there or an integrity error (DS-26.4, DS-26.5)
        const context = { snapshot: this.ui.snapshot, resolve: (id: string) => this.ui.judge.resolve(id), primitives: this.ui.judge.primitives }
        const given = output(context, current, wanted, at)
        if ('refusals' in given) return { error: given.refusals[0] as Refusal }
        if (isObject(given.output) && !this.isDefinerValue(given.output)) {
          const problems = entryProblems(given.output, wanted, at, this.ui.snapshot, this.ui.judge.primitives, context.resolve)
          if (problems.length > 0) return { error: refusal('integrity', 'DS-26.5', [...at], { definer, reason: 'an output that is not valid where it stands', refusals: problems as unknown as Json }) }
        }
        current = given.output
        continue
      }
      // its one parameter, as the value sets it, or else the nearest default of its chain (DS-26.4, DS-26.9)
      let dictionary: Json | undefined = current[DICTIONARY]
      for (const id of chain.chain) {
        if (dictionary !== undefined) break
        const fields = this.ui.snapshot.storedForm(id)?.['@fields']
        const declaration = isObject(fields) ? fields[DICTIONARY] : undefined
        if (isObject(declaration) && Object.hasOwn(declaration, '@default')) dictionary = declaration['@default'] as Json
      }
      if (!isObject(dictionary)) return { error: refusal('required', 'DS-26.11', [...at, DICTIONARY], { field: DICTIONARY }) }
      const keys = dictionaryKeys(this.ui.snapshot, dictionary)
      const area = context.area
      const chosen = bestFit(keys, valueOf(area))
      // every bound of the dictionary's thresholds is where the choice could change (core-ui.md UI-4.1)
      const bounds = keys.map((one) => one.bounds)
      if (area.width.value !== null) {
        const range = steadyRange(bounds, 'width', area.width.value)
        this.holdWithin(context, 'width', area.width, range.low, range.high)
      }
      if (area.height.value !== null) {
        const range = steadyRange(bounds, 'height', area.height.value)
        this.holdWithin(context, 'height', area.height, range.low, range.high)
      }
      if (chosen === undefined) return { leftOut: refusal('not_valid', 'DS-26.11', [...at], { reason: 'does_not_fit', space: valueOf(area) as unknown as Json }) }
      current = dictionary[chosen] as Json
    }
    return { output: current }
  }

  /** Whether a key of an entry is a name: a member name, or the id of a definition that is no UI definition (DS-23.7). */
  private named(key: string): boolean {
    if (isMemberName(key) || isCollectionExpression(key)) return true
    const form = idForm(key)
    return (form === 'core' || form === 'def') && !this.ui.isUi(key)
  }

  /** The first element of a part: a thing asked for a key (DS-23.17). */
  private async root(thing: Thing, key: string, context: Context): Promise<Element> {
    const built = await this.ask(thing, key, [], context, null)
    if ('element' in built) return built.element
    return generic(null, refOf(thing), built.leftOut === null ? [] : [built.leftOut])
  }

  /**
   * Asks a thing for a key (DS-23.17): its entries under the key, or under the definition the key extends,
   * and so on up to `core:ui`. A custom UI needs no key. A path entry gives the element its path gives,
   * and layer 1 goes over it (DS-23.6, DS-23.13).
   */
  private async ask(thing: Thing, key: string, layer1: readonly Layer[], context: Context, label: string | null): Promise<Built> {
    this.ui.count(context.budget)
    if (thing.kind === 'neuron' && thing.judged.state === 'unresolved') {
      // DS-3.16: the generic element in place of its UI, saying what it misses
      return { element: { ...generic(context.path.at(-1) ?? null, refOf(thing), null), missing: thing.judged.missing } }
    }
    const marker = `${markerOf(thing)} → ${key}`
    // the same thing under the same key inside itself is an error (DS-13.7, DS-23.30)
    if (context.asking.includes(marker)) return { element: generic(context.path.at(-1) ?? null, refOf(thing), [refusal('not_valid', 'DS-13.7', [], { reason: 'cycle', key })]) }
    context.asking.push(marker)
    try {
      const custom = idForm(key) === 'def'
      let answering = key
      let found = await this.entries(thing, key, context)
      while (found === undefined && !custom) {
        if (answering === 'core:ui') return { element: generic(context.path.at(-1) ?? null, refOf(thing), [refusal('not_valid', 'DS-16.15', [], { key, reason: 'no such key' })]) }
        const parent = this.extendsOf(answering)
        if (parent === undefined) return { element: generic(context.path.at(-1) ?? null, refOf(thing), [refusal('missing_definition', 'DS-23.17', [], { id: answering })]) }
        answering = parent
        found = await this.entries(thing, answering, context)
      }
      // a definer value that gives nothing for this space leaves the element out (DS-26.11); one in error shows it (DS-23.12)
      if (found !== undefined && 'leftOut' in found) return leftOut(found.leftOut)
      if (found !== undefined && 'error' in found) return { element: generic(context.path.at(-1) ?? null, refOf(thing), [found.error]) }
      if (found !== undefined && 'path' in found) return await this.byPath(thing, found.path, answering, layer1, context, label)
      let ui = answering
      // an entry MAY hold @extends, a UI definition that implements the key (DS-23.5)
      const extended = found?.objects.find((one) => typeof one.extends === 'string')?.extends
      if (extended !== undefined) {
        if (!this.implementsUi(extended, answering)) return { element: generic(context.path.at(-1) ?? null, refOf(thing), [refusal('not_valid', 'DS-23.5', ['@extends'], { id: extended, key: answering })]) }
        ui = extended
      }
      const quiet = ui !== key
      const nearest = quiet ? layer1.map((layer) => ({ ...layer, quiet: true })) : layer1
      const layer2 = (found?.objects ?? []).map((one) => one.layer)
      // an entry that sets @of shows the thing it names, asked for the same key (DS-23.16, DS-23.17)
      const of = layer2.find((layer) => Object.hasOwn(layer.attributes, '@of'))
      if (of !== undefined) {
        const reached = await this.of(of, context)
        if ('element' in reached) return reached
        if (reached.thing === null) return this.implementsUi(ui, 'core:ui-content') ? this.contentWithout(ui, [...nearest, ...layer2.map(withoutOf)], thing, context) : leftOut(null)
        return await this.ask(reached.thing, ui, [...nearest, ...layer2.map(withoutOf)], context, label)
      }
      return await this.build(ui, nearest, layer2, thing, context, label)
    } finally {
      context.asking.pop()
    }
  }

  /** A string entry: a path whose last segment is a UI definition (DS-23.6); the element it gives MUST implement the key. */
  private async byPath(thing: Thing, path: string, key: string, layer1: readonly Layer[], context: Context, label: string | null): Promise<Built> {
    const at = context.path.at(-1) ?? null
    const split = lastCall(path)
    // a custom UI that only a call names is read into the reading, as one an address names is
    if (split !== undefined && idForm(split.id) === 'def') await this.ui.stored(split.id)
    if (split === undefined || !this.ui.isUi(split.id) || !this.implementsUi(split.id, key)) return { element: generic(at, refOf(thing), [refusal('not_valid', 'DS-23.6', [], { path, key })]) }
    let target: Thing | null = thing
    if (split.prefix !== '' && split.prefix !== '@') {
      const reached = await this.ui.reach(thing, split.prefix, context.budget)
      if (!reached.ok) return { element: generic(at, refOf(thing), reached.refusals) }
      target = reached.value
    }
    if (target === null) return leftOut(null)
    // the space passes on, unless the call sets a length of its own: `width` and `height`, each a size or null (DS-23.6, DS-23.40)
    const args = await this.ui.args(thing, split.call, context.budget)
    if (!args.ok) return { element: generic(at, refOf(thing), args.refusals) }
    const saved = context.area
    let area = saved
    for (const [name, value] of args.value) {
      if (name !== 'width' && name !== 'height') return { element: generic(at, refOf(thing), [refusal('unknown_key', 'DS-23.6', [], { path, input: name, reason: 'a UI takes width and height' })]) }
      if (value !== null) {
        const checked = this.ui.judge.primitives.check(value, { '@extends': 'core:size' })
        if (!checked.ok) return { element: generic(at, refOf(thing), checked.refusals.map((one) => ({ ...one, values: { ...one.values, input: name } }))) }
      }
      area = { ...area, [name]: value === null ? NO_LIMIT : fixedLength(value as number) }
    }
    context.area = area
    try {
      return await this.ask(target, split.id, layer1.map((layer) => ({ ...layer, quiet: true })), context, label)
    } finally {
      context.area = saved
    }
  }

  /**
   * The entries of a thing under a key (DS-23.13, layer 2): its own, then those of its chain, nearest
   * first. Objects add up; a path counts only when no nearer one is an object; `null` and a path after an
   * object end them. A definer value counts as its output for the space where it stands (DS-26.4). Undefined
   * when it has none.
   */
  private async entries(thing: Thing, key: string, context: Context): Promise<{ objects: { layer: Layer; extends: string | undefined }[] } | { path: string } | { leftOut: Refusal } | { error: Refusal } | undefined> {
    const objects: { layer: Layer; extends: string | undefined }[] = []
    for (const raw of this.entriesOf(thing, key)) {
      let entry = raw
      if (this.isDefinerValue(entry)) {
        const defined = this.defined(entry, context, [...context.path, '@to', key], key)
        if (!('output' in defined)) return defined
        entry = defined.output
      }
      if (entry === null) break
      if (typeof entry === 'string') {
        if (objects.length === 0) return { path: entry }
        break
      }
      if (!isObject(entry)) break
      objects.push({ layer: layerOf(entry, thing, new Map()), extends: typeof entry['@extends'] === 'string' ? entry['@extends'] : undefined })
    }
    return objects.length === 0 ? undefined : { objects }
  }

  /** The raw entries under a key, nearest first (DS-9.6, DS-16.4, DS-16.5); a code entry is given here (DS-16.3). */
  private entriesOf(thing: Thing, key: string): Json[] {
    const found: Json[] = []
    let chain: readonly string[]
    if (thing.kind === 'neuron') {
      const isDefinition = idForm(thing.id) !== 'data' && parseRowKey(thing.id) === undefined
      const own = thing.stored['@to']
      if (!isDefinition && isObject(own) && Object.hasOwn(own, key)) found.push(own[key] as Json)
      chain = isDefinition ? ['core:def', 'core:neuron'] : thing.judged.chain
    } else {
      // the @to of a definition that is not inline applies to neurons, never to values (DS-16.5)
      const of = chainOf(this.ui.snapshot, thing.type)
      chain = of.ok ? of.chain.filter((id) => id !== 'core:neuron') : []
    }
    for (const id of chain) {
      const entries = this.ui.snapshot.storedForm(id)?.['@to']
      if (!isObject(entries) || !Object.hasOwn(entries, key)) continue
      const value = entries[key] as Json
      if (isObject(value) && Object.hasOwn(value, '@reads') && !Object.hasOwn(value, '@extends')) {
        const code = this.ui.snapshot.code(id)?.representations?.find((one) => one.key === key)
        if (code !== undefined) {
          found.push(code.give({ kind: thing.kind, value: thing.kind === 'neuron' ? (thing.stored as unknown as Json) : thing.value, definition: (wanted) => this.ui.snapshot.storedForm(wanted) }))
          continue
        }
      }
      found.push(value)
    }
    return found
  }

  /**
   * An element of a UI definition from its layers (DS-23.13): layer 1 and 2 as given, then the root of
   * each UI definition in its chain, then the defaults its attributes declare.
   */
  private async build(ui: string, layer1: readonly Layer[], layer2: readonly Layer[], thing: Thing, context: Context, label: string | null, preset?: Readonly<Record<string, Json>>): Promise<Built> {
    this.ui.count(context.budget)
    const key = context.path.at(-1) ?? null
    const chain = chainOf(this.ui.snapshot, ui)
    if (!chain.ok || !chain.chain.includes('core:ui')) {
      return { element: generic(key, refOf(thing), [refusal(chain.ok ? 'not_valid' : 'missing_definition', 'DS-23.4', [], { id: ui })]) }
    }
    const uiChain = chain.chain.slice(0, chain.chain.indexOf('core:inline'))
    const isGrid = uiChain.includes('core:ui-grid')
    const reports: Refusal[] = []
    const layer3 = uiChain.map((id) => rootLayer(this.ui.snapshot.storedForm(id) ?? {}, thing, isGrid))
    const layers = [...layer1, ...layer2, ...layer3]
    const declared = this.attributesOf(uiChain)
    for (const layer of layers) {
      for (const name of Object.keys(layer.attributes)) {
        // an attribute its UI definition does not declare is left out, and reported (DS-23.11)
        if (!declared.has(name) && !layer.quiet) reports.push(refusal('unknown_key', 'DS-23.11', [...context.path, name], { key: name, ui }))
      }
    }
    // the attributes the grid holding this one placed it by are read already (DS-23.49)
    const evaluated = await this.evaluate(ui, declared, layers, (name) => preset === undefined || !PLACEMENT.has(name), thing, context)
    if (!('attributes' in evaluated)) return evaluated
    const attributes: Record<string, Json> = { ...evaluated.attributes, ...preset }
    if (attributes['@hidden'] === true) return leftOut(null)

    const isList = uiChain.includes('core:ui-list') || uiChain.includes('core:ui-table')
    const takes = uiChain.some((id) => TAKES_CHILDREN.has(id))
    const element: { -readonly [K in keyof Element]: Element[K] } = { key, ui, chain: uiChain, attributes, children: [], thing: refOf(thing), left_out: reports, error: null }
    if (label !== null) element.label = label
    if (uiChain.includes('core:ui-input')) {
      const edits = await this.editsOf(layers, context)
      if (edits !== undefined) element.edits = edits
    }

    if (isGrid) return this.grid(element, layers, thing, context)
    if (uiChain.includes('core:ui-tree')) return this.tree(element, layers, thing, context)
    if (isList) return this.list(element, uiChain, layers, thing, context)
    if (uiChain.includes('core:ui-content')) {
      // the content is a part of its own (DS-23.30); with nothing open it shows the thing of @of (DS-23.32)
      if (context.target === context.path.join('/')) context.captured = { kind: 'content', area: context.area, sized: context.sized, of: thing, ui: attributes['@ui'] as string, asking: [...context.asking] }
      element.content = { ...context.address, steps: [...context.address.steps, ...context.path.map((child) => ({ child })), { content: null }] }
      for (const report of this.childReports(layers, ui, context, () => false)) reports.push(report)
      return { element }
    }
    const all = uiChain.includes('core:ui-form') && thing.kind === 'neuron' ? [...layers, this.formLayer(thing)] : layers
    if (!takes) {
      for (const report of this.childReports(all, ui, context, () => false)) reports.push(report)
      return { element }
    }
    // a child of an element that is not a grid has its width, and no limit down (DS-23.40)
    const saved = context.area
    context.area = { width: saved.width, height: NO_LIMIT }
    try {
      element.children = await this.children(all, thing, context, reports, uiChain.includes('core:ui-form') && thing.kind === 'neuron' ? thing : undefined)
    } finally {
      context.area = saved
    }
    return { element }
  }

  /**
   * What an input edits (DS-23.19): when its `@value` is exactly one `${path}` that ends at an inline field, or `${@}`
   * on a value that is in one, that field of that neuron. Not a field that only the core sets (DS-20.3), nor one of a
   * neuron that is not valid, unless all it lacks is what edits may lack on the way (DS-18.9).
   */
  private async editsOf(layers: readonly Layer[], context: Context): Promise<{ neuron: string; field: string } | undefined> {
    const layer = layers.find((one) => Object.hasOwn(one.attributes, '@value'))
    const value = layer?.attributes['@value']
    if (layer === undefined || typeof value !== 'string') return undefined
    const path = sourcePath(value)
    if (path === undefined) return undefined
    const reached = await this.ui.reach(layer.start, path, context.budget, layer.scope)
    const origin = reached.ok && reached.value?.kind === 'value' ? reached.value.origin : undefined
    if (origin === undefined || CORE_SET.has(origin.field)) return undefined
    const neuron = await this.ui.neuron(origin.neuron)
    if (neuron === undefined || neuron.judged.state === 'unresolved' || neuron.judged.broken.some((one) => one.code !== 'required')) return undefined
    return origin
  }

  /**
   * The attributes a UI definition declares, each from the nearest layer that sets it, else its declared
   * default (DS-23.13). Only those `wanted` are evaluated.
   */
  private async evaluate(ui: string, declared: ReadonlyMap<string, JsonObject>, layers: readonly Layer[], wanted: (name: string) => boolean, thing: Thing, context: Context): Promise<{ attributes: Record<string, Json> } | Built> {
    const key = context.path.at(-1) ?? null
    const attributes: Record<string, Json> = {}
    for (const [name, declaration] of declared) {
      if (name === '@of' || !wanted(name)) continue
      const layer = layers.find((one) => Object.hasOwn(one.attributes, name))
      let value: Json
      if (layer !== undefined) {
        this.ui.count(context.budget)
        const evaluated = await this.attribute(layer.attributes[name] as Json, declaration, layer, context.budget, thing)
        // a refused value, or an error in one attribute, shows the generic element in place of this one (DS-23.12)
        if ('refusals' in evaluated) return { element: generic(key, refOf(thing), evaluated.refusals.map((one) => ({ ...one, at: [...context.path, name, ...one.at] }))) }
        value = evaluated.value
      } else if (Object.hasOwn(declaration, '@default')) value = declaration['@default'] as Json
      else value = null
      // a required attribute that is missing or null leaves the element out (DS-23.10)
      if (value === null && declaration['@nullable'] !== true) return leftOut(refusal('required', 'DS-23.10', [...context.path, name], { field: name, ui }))
      attributes[name] = value
    }
    return { attributes }
  }

  /**
   * A grid (DS-23.34): its content, which fills it, or its children of `@children`, placed by the calculator
   * (DS-23.48) and each in the space of the cells it takes, and its fixed children over its area (DS-23.47).
   */
  private async grid(element: { -readonly [K in keyof Element]: Element[K] }, layers: readonly Layer[], thing: Thing, context: Context): Promise<Built> {
    const reports = element.left_out as Refusal[]
    const area = context.area
    const failed = (reason: string, rule = 'DS-23.34'): Built => ({ element: generic(element.key, refOf(thing), [refusal('not_valid', rule, [...context.path], { reason })]) })
    for (const layer of layers) {
      // an entry holds at most 256 children at each level, @children and @fixed_children included (DS-23.29)
      if (Object.keys(layer.children).length + Object.keys(layer.grid).length + Object.keys(layer.fixed).length > MAX_CHILDREN) throw new Stop()
    }
    if (depthOf(context.path) >= MAX_DEPTH) throw new Stop()
    const live = (of: 'children' | 'grid' | 'fixed'): string[] => {
      const keys: string[] = []
      for (const layer of layers) for (const child of Object.keys(layer[of])) if (!keys.includes(child)) keys.push(child)
      return keys.filter((child) => this.childLayers(layers, child, of !== 'children' || this.named(child), of).layers.length > 0)
    }
    const contents = live('children')
    const grids = live('grid')
    const fixed = live('fixed')
    // @children and content, or more than one content, is an error in that grid (DS-23.34)
    if (contents.length > 0 && grids.length > 0) return failed('both @children and content')
    if (contents.length > 1) return failed('more than one content')
    const attributes = element.attributes
    const gap = typeof attributes['@gap'] === 'number' ? attributes['@gap'] : 1
    const columns = typeof attributes['@x_slots'] === 'number' ? attributes['@x_slots'] : 1
    if (columns === 0 && attributes['@y_slots'] === 0) return failed('two counts of 0', 'DS-23.43')

    // the children of @children and @fixed_children, with what the calculator reads
    const placed = await this.placements(grids, 'grid', layers, thing, context, reports)
    const over = await this.placements(fixed, 'fixed', layers, thing, context, reports)
    const input = {
      '@x_slots': columns,
      '@y_slots': attributes['@y_slots'] as number,
      '@invert_x_direction': attributes['@invert_x_direction'] === true,
      '@invert_y_direction': attributes['@invert_y_direction'] === true,
      '@x_fixed_slots': attributes['@x_fixed_slots'] as number,
      '@y_fixed_slots': attributes['@y_fixed_slots'] as number,
      '@children': Object.fromEntries(placed.map((one) => [one.name, pick(one.placement, ['@order', '@x_size', '@y_size', '@width', '@height']) as GridChildInput])),
      '@fixed_children': Object.fromEntries(over.map((one) => [one.name, pick(one.placement, ['@order', '@x', '@y', '@x_size', '@y_size']) as FixedChildInput])),
    }
    const output = calculate(input)
    if (output === null) return failed('two counts of 0', 'DS-23.43')
    for (const name of Object.keys(output.left_out)) {
      const isFixed = over.some((one) => one.name === name) && output.fixed[name] === undefined
      reports.push(refusal('not_valid', isFixed ? 'DS-23.47' : 'DS-23.45', isFixed ? [...context.path, '@fixed_children', name] : [...context.path, name], { reason: 'does_not_fit' }))
    }
    // on a divided axis, a child's length is its cells less the gaps between them; on one that grows, its own length or no limit (DS-23.40)
    // a divided axis with no limit divides the visible length of the nearest grid that scrolls, or of the part (DS-23.46)
    const cell = (length: Length, visible: Length, tracks: number | readonly number[], span: number, own: Json): Length => {
      if (typeof tracks !== 'number') return typeof own === 'number' ? fixedLength(own) : NO_LIMIT
      return share(length.value === null ? visible : length, span / tracks, (span - 1) * gap - (span * gap * (tracks - 1)) / tracks)
    }
    const children: Element[] = []
    for (const one of placed) {
      const at = output.children[one.name]
      if (at === undefined) continue
      const space: Area = {
        width: cell(area.width, context.visible.width, output.x_tracks, at.x_span, one.placement['@width'] ?? null),
        height: cell(area.height, context.visible.height, output.y_tracks, at.y_span, one.placement['@height'] ?? null),
      }
      children.push(await this.placed(one, [one.name], space, context, reports))
    }
    const shown: Element[] = []
    for (const one of over) {
      const at = output.fixed[one.name]
      if (at === undefined) continue
      // a fixed child has its share of the area the grid shows, with no gaps (DS-23.47)
      const space: Area = { width: share(area.width, at.x_span / input['@x_fixed_slots'], 0), height: share(area.height, at.y_span / input['@y_fixed_slots'], 0) }
      shown.push(await this.placed(one, ['@fixed_children', one.name], space, context, reports))
    }
    if (contents.length === 1) {
      const key = contents[0] as string
      // the content fills the grid, with no limit on an axis that scrolls, whose visible length is the grid's (DS-23.40, DS-23.46)
      const visible = context.visible
      const scrollX = attributes['@scroll_x'] === true
      const scrollY = attributes['@scroll_y'] === true
      context.area = { width: scrollX ? NO_LIMIT : area.width, height: scrollY ? NO_LIMIT : area.height }
      context.visible = { width: scrollX && area.width.value !== null ? area.width : visible.width, height: scrollY && area.height.value !== null ? area.height : visible.height }
      context.path.push(key)
      try {
        const content = await this.child(key, layers, thing, context, null)
        if ('element' in content) children.push(content.element)
        else if (content.leftOut !== null) reports.push(content.leftOut)
      } finally {
        context.path.pop()
        context.area = area
        context.visible = visible
      }
    }
    element.children = children
    element.fixed = shown
    element.layout = output
    element.space = valueOf(area)
    return { element }
  }

  /**
   * What the calculator reads of each child of `@children` or `@fixed_children` (DS-23.49), from its layers and
   * the roots of its UI definitions. A hidden child takes no cell; a child that is not a grid, a definer value
   * included, is left out, and reported (DS-23.35).
   */
  private async placements(names: readonly string[], of: 'grid' | 'fixed', layers: readonly Layer[], thing: Thing, context: Context, reports: Refusal[]): Promise<Placement[]> {
    const found: Placement[] = []
    for (const name of names) {
      const at = of === 'fixed' ? ['@fixed_children', name] : [name]
      context.path.push(...at)
      try {
        const { layers: own, extends: extended } = this.childLayers(layers, name, true, of)
        const quiet = own.every((layer) => layer.quiet)
        // a child that holds no @extends in any layer is a core:ui-grid (DS-23.35)
        const ui = extended ?? 'core:ui-grid'
        const uiChain = uiChainOf(this.ui.snapshot, ui)
        if (uiChain === undefined || !uiChain.includes('core:ui-grid')) {
          if (!quiet) reports.push(refusal('not_valid', 'DS-23.35', [...context.path, '@extends'], { id: ui, reason: 'not a grid' }))
          continue
        }
        let shown = thing
        let rest = own
        const ofLayer = own.find((layer) => Object.hasOwn(layer.attributes, '@of'))
        if (ofLayer !== undefined) {
          // a grid child with @of shows what it reaches (DS-23.16); one that reaches nothing is left out
          const reached = await this.of(ofLayer, context)
          if ('element' in reached) {
            found.push({ name, ui, layers: [], thing, placement: {}, error: reached.element })
            continue
          }
          if (reached.thing === null) continue
          shown = reached.thing
          rest = own.map(withoutOf)
        }
        const roots = uiChain.map((id) => rootLayer(this.ui.snapshot.storedForm(id) ?? {}, shown, true))
        const all = [...rest, ...roots]
        const evaluated = await this.evaluate(ui, uiAttributes(this.ui.snapshot, uiChain), all, (attribute) => PLACEMENT.has(attribute), shown, context)
        if ('element' in evaluated) {
          // an error in one attribute: the generic element in its place, placed as a child that sets nothing (DS-23.12)
          found.push({ name, ui, layers: [], thing: shown, placement: {}, error: evaluated.element })
          continue
        }
        if ('leftOut' in evaluated) {
          if (evaluated.leftOut !== null) reports.push(evaluated.leftOut)
          continue
        }
        if (evaluated.attributes['@hidden'] === true) continue
        found.push({ name, ui, layers: rest, thing: shown, placement: evaluated.attributes })
      } finally {
        context.path.splice(context.path.length - at.length, at.length)
      }
    }
    return found
  }

  /** A placed child of a grid, in the space of its cells (DS-23.40). */
  private async placed(one: Placement, at: readonly string[], area: Area, context: Context, reports: Refusal[]): Promise<Element> {
    context.path.push(...at)
    const saved = context.area
    context.area = area
    try {
      if (one.error !== undefined) return one.error
      const built = await this.build(one.ui, one.layers, [], one.thing, context, null, one.placement)
      if ('element' in built) return built.element
      if (built.leftOut !== null) reports.push(built.leftOut)
      return generic(one.name, refOf(one.thing), built.leftOut === null ? [] : [built.leftOut])
    } finally {
      context.area = saved
      context.path.splice(context.path.length - at.length, at.length)
    }
  }

  /** A list or a table (DS-23.20, DS-23.21): it takes only the child its items take as layer 1. */
  private async list(element: { -readonly [K in keyof Element]: Element[K] }, uiChain: readonly string[], layers: readonly Layer[], thing: Thing, context: Context): Promise<Built> {
    const itemsUi = element.attributes['@items_ui'] as string
    const each = (element.attributes['@each'] as string | null) ?? null
    const reports = element.left_out as Refusal[]
    for (const report of this.childReports(layers, element.ui as string, context, (child) => child === itemsUi)) reports.push(report)
    const isListThing = (thing.kind === 'neuron' && Lists.isList(thing)) || (thing.kind === 'value' && (Array.isArray(thing.value) || thing.type === 'core:query'))
    if (!isListThing) return { element: generic(element.key, refOf(thing), [refusal('not_valid', 'DS-23.20', [...context.path], { reason: 'not a list' })]) }
    const itemLayers = this.childLayers(layers, itemsUi, false).layers
    let columns: Column[] | undefined
    if (uiChain.includes('core:ui-table')) {
      columns = []
      const headers = isObject(element.attributes['@headers']) ? element.attributes['@headers'] : {}
      const keys = new Map<string, number>()
      for (const layer of itemLayers) {
        for (const [child, value] of Object.entries(layer.children)) {
          if (keys.has(child) || value === null) continue
          const order = isObject(value) ? (value['@order'] ?? 0) : 0
          // the @order of a column MUST be a literal (DS-23.21)
          if (typeof order !== 'number') return { element: generic(element.key, refOf(thing), [refusal('not_valid', 'DS-23.21', [...context.path, itemsUi, child, '@order'], { reason: 'a literal' })]) }
          keys.set(child, order)
        }
      }
      for (const [child] of [...keys].sort((a, b) => a[1] - b[1] || byCodePoint(a[0], b[0]))) columns.push({ key: child, header: typeof headers[child] === 'string' ? (headers[child] as string) : null })
      // a table without columns is left out, and reported (DS-23.21)
      if (columns.length === 0) return leftOut(refusal('not_valid', 'DS-23.21', [...context.path], { reason: 'no columns' }))
    }
    // each item has the width of the list, and no limit down (DS-23.40)
    if (context.target === context.path.join('/')) context.captured = { kind: 'list', area: { width: context.area.width, height: NO_LIMIT }, sized: context.sized, thing, itemsUi, each, itemLayers, columns, asking: [...context.asking] }
    const address: Address = { ...context.address, steps: [...context.address.steps, ...context.path.map((child) => ({ child }))] }
    const pageSize = typeof element.attributes['@page_size'] === 'number' ? element.attributes['@page_size'] : 50
    element.items = columns === undefined ? { address, page_size: pageSize } : { address, page_size: pageSize, columns }
    return { element }
  }

  /**
   * A tree (DS-23.23): its first nodes, a page at a time as items are, each a part (DS-23.30). It takes the child its
   * nodes take as layer 1, and `core:ui-expanded`.
   */
  private async tree(element: { -readonly [K in keyof Element]: Element[K] }, layers: readonly Layer[], thing: Thing, context: Context): Promise<Built> {
    const itemsUi = element.attributes['@items_ui'] as string
    const each = (element.attributes['@each'] as string | null) ?? null
    const reports = element.left_out as Refusal[]
    for (const report of this.childReports(layers, element.ui as string, context, (child) => child === itemsUi || child === EXPANDED)) reports.push(report)
    const branchesLayer = layers.find((layer) => Object.hasOwn(layer.attributes, '@branches')) ?? null
    const branches = (element.attributes['@branches'] as Json | undefined) ?? null
    const itemLayers = this.childLayers(layers, itemsUi, false).layers
    const expandedLayers = this.childLayers(layers, EXPANDED, false).layers
    // each node has the width of the tree, and no limit down (DS-23.40)
    if (context.target === context.path.join('/')) {
      context.captured = { kind: 'tree', area: { width: context.area.width, height: NO_LIMIT }, sized: context.sized, thing, node: null, itemsUi, each, itemLayers, expandedLayers, branches, branchesLayer, asking: [...context.asking] }
    }
    element.items = { address: { ...context.address, steps: [...context.address.steps, ...context.path.map((child) => ({ child }))] }, page_size: 50 }
    return { element }
  }

  /**
   * Where the nodes of a level come from (DS-23.23): the first nodes are the items of the tree's thing when it is a list,
   * or else the thing itself; a node's branches follow `@branches`.
   */
  private async level(context: TreeContext, use: Context): Promise<Level | { refusals: readonly Refusal[] }> {
    const node = context.node
    if (node === null) return isListThing(context.thing) ? { kind: 'list', of: context.thing } : { kind: 'ids', ids: [context.thing.kind === 'neuron' ? context.thing.id : SELF] }
    const branches = context.branches
    // null: its items when it is a list, and otherwise its children (DS-20.12)
    if (branches === null) return isListThing(node) ? { kind: 'list', of: node } : node.kind === 'neuron' ? { kind: 'children', parent: node.id } : { kind: 'ids', ids: [] }
    if (isObject(branches) && typeof branches['@inverse'] === 'string') {
      if (node.kind !== 'neuron') return { kind: 'ids', ids: [] }
      const name = branches['@inverse']
      // by @position under @parent (DS-20.15), and otherwise by _id
      if (name === '@parent') return { kind: 'children', parent: node.id }
      const rows = (await this.ui.lookups?.holders(node.id, name)) ?? []
      return { kind: 'ids', ids: [...new Set(rows.filter((row) => !row.deleted).map((row) => row.holder))].sort(byCodePoint) }
    }
    // a source, read where @branches was written, with the node under the name of @each
    const written = context.branchesLayer
    const scope = new Map(written?.scope ?? [])
    if (context.each !== null) scope.set(context.each, node)
    const source: Layer = { attributes: { '@of': branches }, children: {}, grid: {}, fixed: {}, start: written?.start ?? node, scope, quiet: false }
    const reached = await this.of(source, use)
    if ('element' in reached) return { refusals: reached.element.error ?? [] }
    const thing = reached.thing
    if (thing === null) return { kind: 'ids', ids: [] }
    if (isListThing(thing)) return { kind: 'list', of: thing }
    return { kind: 'ids', ids: thing.kind === 'neuron' ? [thing.id] : [] }
  }

  /** A page of the nodes of a level, by their ids. */
  private async nodePage(context: TreeContext, request: PageRequest, address: Address): Promise<{ ids: string[]; next: string | null; previous: string | null; missed?: boolean; behind?: boolean } | { refusals: readonly Refusal[] }> {
    const level = await this.level(context, scratch(address))
    if ('refusals' in level) return level
    if (level.kind === 'list') return this.itemPage(level.of, request)
    const limit = Math.max(1, Math.min(request.limit ?? 50, 1000))
    if (level.kind === 'children') {
      if (this.ui.lists === undefined) return { ids: [], next: null, previous: null }
      const page = await this.ui.lists.children(level.parent, { ...request, limit })
      return { ids: page.items.map((row) => row.child), next: page.next, previous: page.previous }
    }
    const ids = level.ids
    let start = request.after !== undefined ? Number(request.after) + 1 : request.before !== undefined ? Math.max(0, Number(request.before) - limit) : request.from === 'end' ? Math.max(0, ids.length - limit) : 0
    if (!Number.isInteger(start) || start < 0) start = 0
    const end = Math.min(ids.length, request.before !== undefined ? Number(request.before) : start + limit)
    return { ids: ids.slice(start, end), next: end < ids.length && end > start ? String(end - 1) : null, previous: start > 0 && end > start ? String(start) : null }
  }

  /** The thing of a node of a level, by the id its page gave. */
  private async nodeThing(context: TreeContext, id: string, address: Address): Promise<Thing | null> {
    const level = await this.level(context, scratch(address))
    if ('refusals' in level) return null
    if (level.kind === 'list') return this.itemThing(level.of, id)
    if (id === SELF) return context.node === null && context.thing.kind !== 'neuron' ? context.thing : null
    if (level.kind === 'ids' && !level.ids.includes(id)) return null
    return (await this.ui.neuron(id)) ?? null
  }

  /** One node: the item it is asked for (DS-23.23), and where its branches and what it shows open are. */
  private async nodeElement(context: TreeContext, id: string, inner: Context): Promise<Element> {
    const thing = await this.nodeThing(context, id, inner.address)
    if (thing === null) return generic(null, null, [refusal('nothing_there', 'DS-23.23', [], { node: id })])
    const scope = (layer: Layer): Scope => (context.each === null ? layer.scope : new Map([...layer.scope, [context.each, thing]]))
    const built = await this.ask(thing, context.itemsUi, context.itemLayers.map((layer) => ({ ...layer, scope: scope(layer) })), inner, null)
    if ('leftOut' in built) return generic(null, refOf(thing), built.leftOut === null ? [] : [built.leftOut])
    // a node in error opens nothing
    if (built.element.error !== null || built.element.ui === null) return built.element
    const address = inner.address
    const branches = await this.level({ ...context, node: thing }, inner)
    const leaf = 'refusals' in branches || (await this.levelEmpty(branches))
    const node = {
      branches: { ...address, steps: [...address.steps, { branches: true as const }] },
      leaf,
      ...(context.expandedLayers.length > 0 ? { expanded: { ...address, steps: [...address.steps, { expanded: true as const }] } } : {}),
    }
    return { ...built.element, node }
  }

  private async levelEmpty(level: Level): Promise<boolean> {
    if (level.kind === 'ids') return level.ids.length === 0
    if (level.kind === 'children') return this.ui.lists === undefined || (await this.ui.lists.children(level.parent, { limit: 1 })).items.length === 0
    const page = await this.itemPage(level.of, { limit: 1 })
    return 'refusals' in page || page.ids.length === 0
  }

  /** What an open node shows, as a part of its own (DS-23.23, DS-23.30), in the space of the tree or the size it was asked at. */
  private async expanded(context: TreeContext, id: string, address: Address): Promise<{ element: Element; holds_for?: HoldsFor }> {
    const step = address.steps.at(-1)
    const size = step !== undefined && 'size' in step ? step.size : undefined
    return this.run(address, [], size !== undefined ? rootArea(size) : context.area, size !== undefined || context.sized, async (inner) => this.expandedElement(context, id, inner))
  }

  /** The node's own `core:ui-expanded` with the tree's child as its layer 1, or the child alone when it has none. */
  private async expandedElement(context: TreeContext, id: string, inner: Context): Promise<Element> {
    const thing = await this.nodeThing(context, id, inner.address)
    if (thing === null) return generic(null, null, [refusal('nothing_there', 'DS-23.23', [], { node: id })])
    if (context.expandedLayers.length === 0) return generic(null, refOf(thing), [refusal('not_valid', 'DS-23.23', [], { reason: 'the tree shows no core:ui-expanded' })])
    // a person opened it: inside, what counts is from it on, and the node under its key again is a cycle (DS-23.30)
    inner.asking.splice(0, inner.asking.length, `${markerOf(thing)} → ${context.itemsUi}`)
    const scope = (layer: Layer): Scope => (context.each === null ? layer.scope : new Map([...layer.scope, [context.each, thing]]))
    const layers = context.expandedLayers.map((layer) => ({ ...layer, scope: scope(layer) }))
    const own = await this.entries(thing, EXPANDED, inner)
    const built = own !== undefined ? await this.ask(thing, EXPANDED, layers, inner, null) : await this.build(EXPANDED, layers, [], thing, inner, null)
    if ('element' in built) return built.element
    return generic(null, refOf(thing), built.leftOut === null ? [] : [built.leftOut])
  }

  /** The farthest layer of a form: a child for each author field, named as the field (DS-23.28). */
  private formLayer(thing: Thing & { kind: 'neuron' }): Layer {
    const children: Record<string, Json> = {}
    for (const field of thing.judged.fields.values()) {
      if (field.name.startsWith('@') || (field.kind !== 'inline' && field.kind !== 'relation')) continue
      children[field.name] = { '@extends': field.kind === 'inline' ? 'core:ui-input' : 'core:ui-row', '@of': `\${${field.name}}` }
    }
    return { attributes: {}, children, grid: {}, fixed: {}, start: thing, scope: new Map(), quiet: false }
  }

  /** Children that an element does not take, reported (DS-23.11), except what `keep` accepts. */
  private childReports(layers: readonly Layer[], ui: string, context: Context, keep: (child: string) => boolean): Refusal[] {
    const reports: Refusal[] = []
    const seen = new Set<string>()
    for (const layer of layers) {
      for (const child of Object.keys(layer.children)) {
        if (keep(child) || seen.has(child) || layer.quiet) continue
        seen.add(child)
        reports.push(refusal('unknown_key', 'DS-23.11', [...context.path, child], { key: child, ui, reason: 'takes no such child' }))
      }
    }
    return reports
  }

  /**
   * The layers of one child (DS-23.13): its value in each layer that holds it, in their order. `null`, or
   * an `@extends` unlike the nearest one that a named child holds, ends them.
   */
  private childLayers(layers: readonly Layer[], child: string, named: boolean, of: 'children' | 'grid' | 'fixed' = 'children'): { layers: Layer[]; extends: string | undefined } {
    const found: Layer[] = []
    let nearest: string | undefined
    for (const layer of layers) {
      if (!Object.hasOwn(layer[of], child)) continue
      const value = layer[of][child]
      if (!isObject(value)) break
      const extended = typeof value['@extends'] === 'string' ? value['@extends'] : undefined
      if (named && extended !== undefined) {
        if (nearest === undefined) nearest = extended
        else if (extended !== nearest) break
      }
      found.push({ ...layerOf(value, layer.start, layer.scope), quiet: layer.quiet })
    }
    return { layers: found, extends: nearest }
  }

  /** The children of an element, from every layer, in the order of `@order` then key (DS-23.7, DS-23.8). */
  private async children(layers: readonly Layer[], thing: Thing, context: Context, reports: Refusal[], form: (Thing & { kind: 'neuron' }) | undefined): Promise<Element[]> {
    const keys: string[] = []
    for (const layer of layers) {
      const own = Object.keys(layer.children)
      if (own.length > MAX_CHILDREN) throw new Stop()
      for (const child of own) if (!keys.includes(child)) keys.push(child)
    }
    if (depthOf(context.path) >= MAX_DEPTH) throw new Stop()
    const built: Element[] = []
    for (const child of keys) {
      context.path.push(child)
      try {
        const field = form?.judged.fields.get(child)
        // a field keyed by a type is labelled by the text of each definition in it: its @name, or else its id (DS-16.20, DS-16.21)
        const textOf = (id: string): string | undefined => {
          const name = this.ui.snapshot.storedForm(id)?.['@name']
          return typeof name === 'string' ? name : undefined
        }
        const label = field !== undefined && !child.startsWith('@') ? labelOf(child, field.declaration, textOf) : null
        const result = await this.child(child, layers, thing, context, label)
        if ('element' in result) built.push(result.element)
        else if (result.leftOut !== null) reports.push(result.leftOut)
      } finally {
        context.path.pop()
      }
    }
    return built.sort((a, b) => orderOf(a) - orderOf(b) || byCodePoint(a.key ?? '', b.key ?? ''))
  }

  /** One child (DS-23.7): of the UI its key names, or of its nearest `@extends`; asked of its `@of`, or showing the same thing (DS-23.16). */
  private async child(child: string, given: readonly Layer[], thing: Thing, context: Context, label: string | null): Promise<Built> {
    const named = this.named(child)
    // a named child that is a definer value is its output for the space where it stands (DS-26.4)
    const nearest = given.findIndex((layer) => Object.hasOwn(layer.children, child))
    let layers = given
    const value = nearest === -1 ? undefined : (given[nearest] as Layer).children[child]
    if (named && value !== undefined && this.isDefinerValue(value as Json)) {
      const defined = this.defined(value as JsonObject, context, [...context.path])
      if ('leftOut' in defined) return leftOut(defined.leftOut)
      if ('error' in defined) return { element: generic(child, refOf(thing), [defined.error]) }
      // a child is an object (DS-23.7): an output that is a path has no place there
      if (!isObject(defined.output)) return { element: generic(child, refOf(thing), [refusal('not_valid', 'DS-26.5', [...context.path], { reason: 'a child is an object' })]) }
      const layer = given[nearest] as Layer
      layers = given.map((one, index) => (index === nearest ? { ...layer, children: { ...layer.children, [child]: defined.output } } : one))
    }
    const { layers: own, extends: extended } = this.childLayers(layers, child, named)
    if (own.length === 0) return leftOut(null)
    const quiet = own.every((layer) => layer.quiet)
    let ui: string
    if (named) {
      // a named child that holds no @extends in any layer is left out, and reported (DS-23.13)
      if (extended === undefined) return leftOut(quiet ? null : refusal('required', 'DS-23.13', [...context.path, '@extends'], { field: '@extends' }))
      ui = extended
    } else {
      if (!this.ui.isUi(child)) return leftOut(quiet ? null : refusal('not_valid', 'DS-23.7', [...context.path], { reason: 'neither a name nor a UI definition' }))
      ui = child
    }
    const of = own.find((layer) => Object.hasOwn(layer.attributes, '@of'))
    if (of === undefined) return this.build(ui, own, [], thing, context, label)
    const reached = await this.of(of, context)
    if ('element' in reached) return reached
    const rest = own.map(withoutOf)
    if (this.implementsUi(ui, 'core:ui-content')) {
      // the content of an app is not asked of its @of: its own part asks what it shows for @ui (DS-23.32)
      return reached.thing === null ? this.contentWithout(ui, rest, thing, context) : this.build(ui, rest, [], reached.thing, context, label)
    }
    // a @of that stops before it reaches anything leaves the element out (DS-23.16)
    if (reached.thing === null) return leftOut(null)
    return this.ask(reached.thing, ui, rest, context, label)
  }

  /** What the `@of` of a layer reaches, from where the layer's paths start (DS-23.14, DS-23.16, DS-23.25). */
  private async of(layer: Layer, context: Context): Promise<{ thing: Thing | null } | { element: Element }> {
    this.ui.count(context.budget)
    const key = context.path.at(-1) ?? null
    const source = layer.attributes['@of'] as Json
    if (isQueryValue(source)) {
      // a query goes wherever a list does, bound where it is written (DS-25.14, DS-25.7)
      const bound = await bindQuery(this.ui, source, layer.start, layer.scope, context.budget)
      if (!bound.ok) return { element: generic(key, refOf(layer.start), bound.refusals.map((one) => ({ ...one, at: [...context.path, '@of', ...one.at] }))) }
      return { thing: { kind: 'value', value: bound.value as unknown as Json, type: 'core:query', declaration: { '@extends': 'core:query' } } }
    }
    const path = sourcePath(source)
    if (path === undefined) return { element: generic(key, refOf(layer.start), [refusal('not_valid', 'DS-23.25', [...context.path, '@of'], { type: 'core:source' })]) }
    const reached = await this.ui.reach(layer.start, path, context.budget, layer.scope)
    if (!reached.ok) return { element: generic(key, refOf(layer.start), reached.refusals.map((one) => ({ ...one, at: [...context.path, '@of', ...one.at] }))) }
    return { thing: reached.value }
  }

  /** A content whose `@of` reaches nothing: it shows what is open, and nothing when nothing is (DS-23.32). */
  private async contentWithout(ui: string, layers: readonly Layer[], thing: Thing, context: Context): Promise<Built> {
    const built = await this.build(ui, layers, [], thing, context, null)
    if ('element' in built) {
      if (context.captured?.kind === 'content' && context.target === context.path.join('/')) context.captured = { ...context.captured, of: null }
      return { element: { ...built.element, thing: null } }
    }
    return built
  }

  /**
   * The value of an attribute (DS-23.9): a template, whose single `${path}` gives its result where the type
   * is no text; a conversion; or JSON as it is. A source gives what it reaches, an event keeps its step
   * and opens a neuron by its id. The result is parsed into the declaration (DS-23.10).
   */
  private async attribute(value: Json, declaration: JsonObject, layer: Layer, budget: Budget, shows?: Thing): Promise<{ value: Json } | { refusals: readonly Refusal[] }> {
    const type = typeof declaration['@extends'] === 'string' ? declaration['@extends'] : 'core:primitive'
    const typeChain = chainOf(this.ui.snapshot, type)
    const chain = typeChain.ok ? typeChain.chain : []
    let result: Json
    if (chain.includes('core:event')) {
      if (isObject(value) && Object.hasOwn(value, '@open')) {
        const path = sourcePath(value['@open'] as Json)
        if (path === undefined) return { refusals: [refusal('not_valid', 'DS-23.24', ['@open'], { type: 'core:source' })] }
        const reached = await this.ui.reach(layer.start, path, budget, layer.scope)
        if (!reached.ok) return reached
        // opening a neuron writes nothing (DS-23.24); a value is no neuron to open
        return { value: { '@open': reached.value?.kind === 'neuron' ? reached.value.id : null } }
      }
      // a step, with where its paths start (DS-23.14), the names it sees (DS-23.22), and what fills the one input it
      // does not set: the innermost item, or else the thing the element shows (DS-23.24)
      const names: Record<string, Json> = {}
      let innermost: Thing | null | undefined
      for (const [name, item] of layer.scope) {
        if (innermost === undefined) innermost = item
        names[name] = boundJson(item)
      }
      return { value: { '@run': value, '@on': boundJson(layer.start), '@names': names, '@fill': boundJson(innermost === undefined ? (shows ?? null) : innermost) } }
    } else if (chain.includes('core:branches')) {
      // never a template: kept as written, and read at each node (DS-23.23, DS-23.9)
      result = value
    } else if (typeof value === 'string') {
      const parts = parseTemplate(value)
      if (!parts.ok) return { refusals: [refusal('not_valid', 'DS-16.19', [], { type: 'core:string-template', reason: parts.reason })] }
      const [only] = parts.value
      if (parts.value.length === 1 && only?.kind === 'path' && !chain.includes('core:string')) {
        const reached = await this.ui.reach(layer.start, only.path, budget, layer.scope)
        if (!reached.ok) return reached
        result = jsonOf(reached.value)
      } else {
        const rendered = await this.ui.template(layer.start, value, budget, layer.scope)
        if (!rendered.ok) return rendered
        result = rendered.value
      }
    } else if (isObject(value) && typeof value['@extends'] === 'string') {
      const converted = await this.ui.conversion(layer.start, value, budget, layer.scope)
      if ('refusals' in converted) return converted
      result = 'thing' in converted ? jsonOf(converted.thing) : converted.json
    } else result = value
    if (result === null) return { value: null }
    const parsed = this.ui.judge.primitives.parse(result, declaration)
    return parsed.ok ? { value: parsed.value } : { refusals: parsed.refusals }
  }

  private attributesOf(uiChain: readonly string[]): Map<string, JsonObject> {
    return uiAttributes(this.ui.snapshot, uiChain)
  }

  private implementsUi(id: string, key: string): boolean {
    const chain = chainOf(this.ui.snapshot, id)
    return chain.ok && chain.chain.includes(key)
  }

  private extendsOf(id: string): string | undefined {
    const chain = chainOf(this.ui.snapshot, id)
    return chain.ok ? chain.chain[1] : undefined
  }

  private async thingOf(ref: ThingRef): Promise<Thing | null> {
    if (ref.kind === 'neuron') return (await this.ui.neuron(ref.id)) ?? null
    return { kind: 'value', value: ref.value, type: ref.type, declaration: { '@extends': ref.type } }
  }

  /** The ids of a page of items: neurons of a list (DS-22.15), indexes of an inline list. */
  private async itemPage(list: Thing, request: PageRequest): Promise<{ ids: string[]; next: string | null; previous: string | null; missed?: boolean; behind?: boolean } | { refusals: readonly Refusal[] }> {
    const limit = Math.max(1, Math.min(request.limit ?? 50, 1000))
    if (list.kind === 'value' && list.type === 'core:query') {
      // a query's result, a page at a time, from an offset (DS-25.14)
      const after = request.after !== undefined ? Number(request.after) + 1 : undefined
      const before = request.before !== undefined ? Number(request.before) : undefined
      const offset = after ?? (before !== undefined ? Math.max(0, before - limit) : 0)
      const page = await runQuery(this.ui, this.ui.lookups, list.value as unknown as BoundQuery, { offset, limit: before !== undefined ? before - offset : limit })
      if (!page.ok) return { refusals: page.refusals }
      const ids = page.value.ids
      return {
        ids: [...ids],
        next: page.value.more && ids.length > 0 ? String(offset + ids.length - 1) : null,
        previous: offset > 0 ? String(offset) : null,
        missed: page.value.missed,
        behind: page.value.behind,
      }
    }
    if (list.kind === 'neuron') {
      if (this.ui.lists === undefined) return { ids: [], next: null, previous: null }
      const page = await this.ui.lists.items(list, { ...request, limit })
      return { ids: page.items.map((item) => item.id), next: page.next, previous: page.previous }
    }
    const items = list.value as readonly Json[]
    let start = request.after !== undefined ? Number(request.after) + 1 : request.before !== undefined ? Math.max(0, Number(request.before) - limit) : request.from === 'end' ? Math.max(0, items.length - limit) : 0
    if (!Number.isInteger(start) || start < 0) start = 0
    const end = Math.min(items.length, request.before !== undefined ? Number(request.before) : start + limit)
    const ids = Array.from({ length: Math.max(0, end - start) }, (_, index) => String(start + index))
    return { ids, next: end < items.length && ids.length > 0 ? (ids.at(-1) as string) : null, previous: start > 0 && ids.length > 0 ? (ids[0] as string) : null }
  }

  private async itemThing(list: Thing, id: string): Promise<Thing | null> {
    if (list.kind === 'neuron' || list.type === 'core:query') return (await this.ui.neuron(id)) ?? null
    const items = list.value as readonly Json[]
    const index = Number(id)
    if (!Number.isInteger(index) || index < 0 || index >= items.length) return null
    const configured = this.ui.judge.primitives.configure(list.declaration)
    const extendsArg = configured.ok ? configured.value.args.get('@items_extend') : undefined
    const type = typeof extendsArg === 'string' ? extendsArg : 'core:primitive'
    return { kind: 'value', value: items[index] as Json, type, declaration: { '@extends': type } }
  }
}

/** The attributes a UI definition declares (DS-23.1), the nearest declaration of each name. */
export function uiAttributes(snapshot: Snapshot, uiChain: readonly string[]): Map<string, JsonObject> {
  const declared = new Map<string, JsonObject>()
  for (const id of uiChain) {
    const fields = snapshot.storedForm(id)?.['@fields']
    if (!isObject(fields)) continue
    for (const [name, declaration] of Object.entries(fields)) {
      if (declared.has(name)) continue
      declared.set(name, typeof declaration === 'string' ? { '@extends': declaration } : isObject(declaration) ? declaration : {})
    }
  }
  return declared
}

/** The UI chain of a definition, from itself to `core:ui`, or undefined when it is no UI definition in the copy. */
export function uiChainOf(snapshot: Snapshot, id: string): string[] | undefined {
  const chain = chainOf(snapshot, id)
  if (!chain.ok || !chain.chain.includes('core:ui')) return undefined
  return chain.chain.slice(0, chain.chain.indexOf('core:inline'))
}

/** The key of what an open node shows (DS-23.23). */
const EXPANDED = 'core:ui-expanded'
/** The id of a first node that is the tree's thing itself, when that is a value. */
const SELF = '@'

/** Where the nodes of a level come from: the items of a list, the children of a parent, or ids. */
type Level = { readonly kind: 'list'; readonly of: Thing } | { readonly kind: 'children'; readonly parent: string } | { readonly kind: 'ids'; readonly ids: readonly string[] }

function isListThing(thing: Thing): boolean {
  return (thing.kind === 'neuron' && Lists.isList(thing)) || (thing.kind === 'value' && (Array.isArray(thing.value) || thing.type === 'core:query'))
}

/** A context to evaluate a source with, outside an element, with a budget of its own. */
function scratch(address: Address): Context {
  const area = rootArea(undefined)
  return { budget: new Budget(UI_BUDGET), asking: [], path: [], address, area, visible: area, sized: false, holds: { min_width: null, max_width: null, min_height: null, max_height: null }, target: undefined, captured: undefined }
}

/** How many parts an address goes through: items, nodes, contents and open nodes (DS-23.30); branches are none. */
function nestedParts(steps: readonly AddressStep[]): number {
  return steps.filter((step) => !('child' in step) && !('branches' in step)).length
}

function lastBoundary(steps: readonly AddressStep[]): number {
  for (let index = steps.length - 1; index >= 0; index -= 1) if (!('child' in (steps[index] as AddressStep))) return index
  return -1
}

/** A layer whose `@of` was followed, so it is not followed again. */
function withoutOf(layer: Layer): Layer {
  if (!Object.hasOwn(layer.attributes, '@of')) return layer
  const { '@of': _of, ...attributes } = layer.attributes
  return { ...layer, attributes }
}

/** An entry or a child as a layer: its `@` keys are attributes, the others children (DS-23.7). */
function layerOf(value: JsonObject, start: Thing, scope: Scope): Layer {
  const attributes: Record<string, Json> = {}
  const children: Record<string, Json> = {}
  for (const [key, inner] of Object.entries(value)) {
    if (key.startsWith('@')) {
      if (!STRUCTURE.has(key)) attributes[key] = inner as Json
    } else children[key] = inner as Json
  }
  const object = (key: string): JsonObject => (isObject(value[key]) ? (value[key] as JsonObject) : {})
  return { attributes, children, grid: object('@children'), fixed: object('@fixed_children'), start, scope, quiet: false }
}

/** Keys that `core:neuron` and `core:def` declare: what the root of a UI definition holds besides attributes (DS-23.3). */
const DEFINITION_KEYS = new Set(['_id', '_rev', '@extends', '@fields', '@to', '@functions', '@indexed_by', '@created_at', '@deleted_at', '@parent', '@position', '@logs', '@name', '@description', '@unique', '@from', '@children', '@fixed_children'])

/**
 * The root of a UI definition as layer 3 (DS-23.3, DS-23.14): its attributes and its `@children`, read from
 * the thing shown. A custom grid holds no content: its `@children` are grids, and it MAY hold
 * `@fixed_children` (DS-23.34, DS-23.47).
 */
function rootLayer(definition: JsonObject, thing: Thing, grid: boolean): Layer {
  const attributes: Record<string, Json> = {}
  for (const [key, value] of Object.entries(definition)) if (key.startsWith('@') && !DEFINITION_KEYS.has(key)) attributes[key] = value as Json
  const object = (key: string): JsonObject => (isObject(definition[key]) ? (definition[key] as JsonObject) : {})
  if (!grid) return { attributes, children: object('@children'), grid: {}, fixed: {}, start: thing, scope: new Map(), quiet: false }
  return { attributes, children: {}, grid: object('@children'), fixed: object('@fixed_children'), start: thing, scope: new Map(), quiet: false }
}

/** How deep a child is: each key is one level, and the step into `@fixed_children` is none (DS-23.29). */
function depthOf(path: readonly string[]): number {
  return path.filter((step) => step !== '@fixed_children').length
}

/** What a grid reads of one of its children, with what it needs to build it later (DS-23.49). */
interface Placement {
  readonly name: string
  readonly ui: string
  readonly layers: readonly Layer[]
  readonly thing: Thing
  readonly placement: Readonly<Record<string, Json>>
  /** The generic element in its place, when one of its attributes is an error (DS-23.12). */
  readonly error?: Element
}

function pick(object: Readonly<Record<string, Json>>, keys: readonly string[]): Record<string, Json> {
  const picked: Record<string, Json> = {}
  for (const key of keys) if (Object.hasOwn(object, key)) picked[key] = object[key] as Json
  return picked
}

function generic(key: string | null, thing: ThingRef | null, error: readonly Refusal[] | null): Element {
  return { key, ui: null, chain: [], attributes: {}, children: [], thing, left_out: [], error }
}

function refOf(thing: Thing): ThingRef {
  return thing.kind === 'neuron' ? { kind: 'neuron', id: thing.id } : { kind: 'value', value: thing.value, type: thing.type }
}

function markerOf(thing: Thing): string {
  return thing.kind === 'neuron' ? thing.id : `${thing.type} ${JSON.stringify(thing.value)}`
}

/** A path's result as an attribute takes it: a value as it is, a neuron by its id (DS-17.22). */
/** A thing as an event carries it to a run: a neuron by its id, a value with the field it was read from. */
function boundJson(thing: Thing | null): Json {
  if (thing === null) return null
  if (thing.kind === 'neuron') return { kind: 'neuron', id: thing.id }
  return thing.origin === undefined ? { kind: 'value', value: thing.value, type: thing.type } : { kind: 'value', value: thing.value, type: thing.type, origin: { ...thing.origin } }
}

function jsonOf(thing: Thing | null): Json {
  if (thing === null) return null
  return thing.kind === 'neuron' ? thing.id : thing.value
}

function orderOf(element: Element): number {
  const order = element.attributes['@order']
  return typeof order === 'number' ? order : 0
}
