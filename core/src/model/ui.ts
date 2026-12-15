import { EMOJI_ICONS, TAKES_CHILDREN } from '../library/definitions/ui.js'
import { SPACING } from '../library/definitions/app.js'
import { isQueryValue, sourcePath } from '../library/code/ui.js'
import type { Json, JsonObject } from '../neurons/format.js'
import { idForm, isLocalId, parseRowKey, singletonId } from '../neurons/ids.js'
import { isMemberName } from '../neurons/names.js'
import { isCollectionExpression } from '../neurons/types.js'
import { refusal, type Refusal } from '../neurons/refusals.js'
import { byCodePoint } from '../library/Library.js'
import { Lists, type PageRequest } from './lists.js'
import { bindQuery, runQuery, type BoundQuery } from './queries.js'
import { labelOf, lastCall, parseTemplate } from './paths.js'
import { markOf, parseNeuronString } from './mentions.js'
import { Budget, Reading, type NeuronThing, type Scope, type Thing } from './represent.js'
import { calculate, type FixedChildInput, type GridChildInput, type GridOutput, type Track } from './grid.js'
import { bestFit, dictionaryKeys, steadyRange, type SpaceValue } from './area.js'
import { chainOf, type Field, type Missing } from './resolve.js'
import { fieldElement, fieldLabel, fieldTarget, fieldTypeText, output } from './definers.js'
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

/** A thing as an element names it: a neuron by its id, or a value with its type (DS-23.2). */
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
  /** The label of the field it shows or edits (DS-23.28, DS-26.21). */
  readonly label?: string
  /** For an input: the neuron and the field it edits (DS-23.19). */
  /** What it edits (DS-23.19); a local field is set with `@set_local`, within the workspace it stands in (DS-29.14). */
  readonly edits?: { readonly neuron: string; readonly field: string; readonly local?: true; readonly workspace?: string }
  readonly items?: ItemsOf
  /**
   * For a node of a tree (DS-23.23): where its branches are, a page at a time as items are, whether it has none, and,
   * when the tree shows `core:ui-expanded`, the part that shows it open.
   */
  readonly node?: { readonly branches: Address; readonly leaf: boolean; readonly expanded?: Address }
  /** For `core:ui-router`: the part that shows what is open, with null for nothing open (DS-23.32). */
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

/** The one parameter of `core:define-ui-responsive`, keyed by its type (DS-14.8, DS-26.11). */
const DICTIONARY = 'core:area-threshold-dictionary'
/** How many definer values MAY be inside one another (DS-26.5). */
const MAX_DEFINERS = 8
/** DS-30.11: the sizes a markdown text is shown at on a device, and the step A− and A+ take. */
const MARKDOWN_SIZES = [0.75, 2] as const
const MARKDOWN_SIZE_STEP = 0.125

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
  /** DS-29.14: the workspace it stands in, whose local values its parts read. */
  readonly workspace?: string | undefined
  readonly kind: 'list'
  /** The space of each item: the width of the list, and no limit down (DS-23.40). */
  readonly area: Area
  /** Whether the part holding it was asked at a size, so that its items say how long they hold. */
  readonly sized: boolean
  readonly thing: Thing
  readonly itemsUi: string
  /** For a grid list: its entry draws each item, reading that item, whatever the item's own entries (DS-23.20). */
  readonly shaped: boolean
  readonly each: string | null
  readonly itemLayers: readonly Layer[]
  readonly columns: readonly Column[] | undefined
  readonly asking: readonly string[]
}

/** What the content of an app needs (DS-23.32). */
interface ContentContext {
  /** DS-29.14: the workspace it stands in, whose local values its parts read. */
  readonly workspace?: string | undefined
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
  /** DS-29.14: the workspace it stands in, whose local values its parts read. */
  readonly workspace?: string | undefined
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
const PLACEMENT = new Set(['@order', '@hidden', '@x_size', '@y_size', '@width', '@fold_width', '@height', '@x', '@y'])

class Stop extends Error {}

export class Elements {
  private readonly ui: Reading
  /** The text of the search box of the list whose items are asked for (DS-23.52); `""` otherwise. */
  private search = ''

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
      this.ui.workspace = level.context.workspace
      return this.expanded(level.context, node.item, address)
    }
    const captured = await this.capture(address, boundary)
    if ('error' in captured) return { element: captured.error }
    // its parts are read within the workspace it stands in (DS-29.14)
    this.ui.workspace = captured.context.workspace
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
    // the text of its search box, which its query reads as @search (DS-23.52, DS-23.53)
    this.search = request.search ?? ''
    const captured = await this.capture(address, address.steps.length).finally(() => (this.search = ''))
    if ('error' in captured) return captured
    const context = captured.context
    this.ui.workspace = context.workspace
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
    // what it holds is evaluated within the workspace it stands in (DS-29.14)
    this.ui.workspace = outer.context.workspace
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
    // a grid list's entry reads the item it draws, or, when @each names the item, where it is written (DS-23.14, DS-23.20);
    // a table asks each item for its row
    const layers = context.itemLayers.map((layer) => ({ ...layer, scope: scope(layer), ...(context.shaped && context.each === null ? { start: thing } : {}) }))
    const built = context.shaped ? await this.build(context.itemsUi, layers, [], thing, inner, null) : await this.ask(thing, context.itemsUi, layers, inner, null)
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
   * The output of a definer value where it stands (DS-26.4). `core:define-ui-responsive` gives the entry of the
   * threshold that fits the space of that place best, or nothing when none fits (DS-23.41, DS-26.11). An output
   * MAY be a definer value again, up to 8 inside one another (DS-26.5).
   */
  private defined(value: JsonObject, context: Context, at: readonly (string | number)[], wanted = 'core:ui'): { output: Json } | { leftOut: Refusal } | { error: Refusal } {
    let current: Json = value
    for (let depth = 0; this.isDefinerValue(current); depth += 1) {
      if (depth >= MAX_DEFINERS) return { error: refusal('too_deep', 'DS-26.5', [...at], { limit: MAX_DEFINERS }) }
      this.ui.count(context.budget)
      const definer = current['@extends'] as string
      const chain = chainOf(this.ui.snapshot, definer)
      if (!chain.ok) return { error: refusal('missing_definition', 'DS-26.3', [...at], { id: definer }) }
      if (!chain.chain.includes('core:define-ui-responsive')) {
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
      const router = this.implementsUi(ui, 'core:ui-router')
      // a router reads its @of, or its core:data-neuron-id, as the id of the neuron it shows (DS-23.32)
      const layer2 = (found?.objects ?? []).map((one) => (router ? routedLayer(one.layer) : one.layer))
      // an entry that sets @of shows the thing it names: asked for its own core:ui, or drawn by the entry (DS-23.16, DS-23.17)
      const of = layer2.find((layer) => Object.hasOwn(layer.attributes, '@of'))
      if (of !== undefined) {
        const reached = await this.of(of, context)
        if ('element' in reached) return reached
        if (reached.thing === null) return router ? this.contentWithout(ui, [...nearest, ...layer2.map(withoutOf)], thing, context) : leftOut(null)
        if (ui === 'core:ui' && !router) return await this.ask(reached.thing, ui, [...nearest, ...layer2.map(withoutOf)], context, label)
        return await this.build(ui, nearest, layer2.map(withoutOf), reached.thing, context, label)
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
    for (const raw of this.combined(this.entriesOf(thing, key))) {
      let entry = raw
      if (this.isDefinerValue(entry)) {
        const read = await this.readWhereItStands(entry as JsonObject, thing, context)
        if ('error' in read) return read
        entry = read.value
        const defined = this.defined(entry as JsonObject, context, [...context.path, '@to', key], key)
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

  /**
   * DS-26.18: a value of a definer that implements `core:define-reading`, each parameter set to exactly one `${path}`
   * read where it stands, a neuron as its id, so its output is made from what it reads. Any other is as it is.
   */
  private async readWhereItStands(value: JsonObject, thing: Thing, context: Context): Promise<{ value: Json } | { error: Refusal }> {
    const chain = chainOf(this.ui.snapshot, value['@extends'] as string)
    if (!chain.ok || !chain.chain.includes('core:define-reading')) return { value }
    const read: Record<string, Json> = {}
    // a `core:def-id` it declares and is not given is the definition of what it stands on (DS-26.21)
    const declares = chain.chain.some((id) => {
      const fields = this.ui.snapshot.storedForm(id)?.['@fields']
      return isObject(fields) && Object.hasOwn(fields, 'core:def-id')
    })
    if (declares && !Object.hasOwn(value, 'core:def-id') && thing.kind === 'neuron') read['core:def-id'] = thing.judged.extends
    // and the fields it declares of its own, those of a data neuron (DS-24.30)
    const own = chain.chain.some((id) => {
      const fields = this.ui.snapshot.storedForm(id)?.['@fields']
      return isObject(fields) && Object.hasOwn(fields, 'own_fields')
    })
    if (own && !Object.hasOwn(value, 'own_fields') && thing.kind === 'neuron' && idForm(thing.id) === 'data') read['own_fields'] = (thing.stored['@fields'] as Json | undefined) ?? null
    for (const [name, raw] of Object.entries(value)) {
      const path = name === '@extends' ? undefined : sourcePath(raw as Json)
      if (path === undefined) {
        read[name] = raw as Json
        continue
      }
      const reached = await this.ui.reach(thing, path, context.budget)
      if (!reached.ok) return { error: (reached.refusals[0] as Refusal) ?? refusal('not_valid', 'DS-26.18', [...context.path, name], {}) }
      const found = reached.value
      read[name] = found === null ? null : found.kind === 'neuron' ? found.id : found.value
    }
    return { value: read }
  }

  /**
   * DS-26.20: a definer value and the farther ones of its chain that are values of the same definer, or of one its
   * definer extends, are one value: the farther give the parameters the nearer do not set, so a definition sets only
   * what it changes of the UI its chain gives, such as a widget's content (DS-26.19).
   */
  private combined(raws: readonly Json[]): Json[] {
    const out: Json[] = []
    for (const raw of raws) {
      const last = out.at(-1)
      if (last !== undefined && this.isDefinerValue(last) && this.isDefinerValue(raw)) {
        const chain = chainOf(this.ui.snapshot, (last as JsonObject)['@extends'] as string)
        if (chain.ok && chain.chain.includes((raw as JsonObject)['@extends'] as string)) {
          out[out.length - 1] = { ...(raw as JsonObject), ...(last as JsonObject) }
          continue
        }
      }
      out.push(raw)
    }
    return out
  }

  /** The raw entries under a key, nearest first (DS-9.6, DS-16.4, DS-16.5); a code entry is given here (DS-16.3). */
  private entriesOf(thing: Thing, key: string): Json[] {
    const found: Json[] = []
    let chain: readonly string[]
    if (thing.kind === 'neuron') {
      const isDefinition = idForm(thing.id) !== 'data' && !isLocalId(thing.id) && parseRowKey(thing.id) === undefined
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
    // DS-29.14: what a workspace shows is read within it, its local values those kept there
    if (thing.kind !== 'neuron' || !thing.judged.chain.includes('core:workspace')) return this.built(ui, layer1, layer2, thing, context, label, preset)
    const outer = this.ui.workspace
    this.ui.workspace = thing.id
    try {
      return await this.built(ui, layer1, layer2, thing, context, label, preset)
    } finally {
      this.ui.workspace = outer
    }
  }

  private async built(ui: string, layer1: readonly Layer[], layer2: readonly Layer[], thing: Thing, context: Context, label: string | null, preset?: Readonly<Record<string, Json>>): Promise<Built> {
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

    const isList = uiChain.includes('core:ui-grid-list') || uiChain.includes('core:ui-table')
    const takes = uiChain.some((id) => TAKES_CHILDREN.has(id))
    const element: { -readonly [K in keyof Element]: Element[K] } = { key, ui, chain: uiChain, attributes, children: [], thing: refOf(thing), left_out: reports, error: null }
    if (label !== null) element.label = label
    if (uiChain.includes('core:ui-input')) {
      const edits = await this.editsOf(layers, context)
      if (edits !== undefined) element.edits = edits
      this.labelEdited(element, thing)
    }
    // DS-23.78: a markdown text as this device shows it, and what changes that
    let owner: { neuron: string; field: string } | undefined = element.edits !== undefined && element.edits.local !== true ? element.edits : undefined
    if (uiChain.includes('core:ui-markdown')) {
      // DS-30.13: a text kept in sections is the widget's, which saves it by its event; its text, theirs put together
      if (owner === undefined && attributes['@save'] !== null && attributes['@save'] !== undefined && thing.kind === 'neuron') {
        owner = { neuron: thing.id, field: '@sections' }
        attributes['@value'] = await this.sectionsText(attributes['@sections'] ?? null)
      }
      Object.assign(attributes, await this.markdownOf(owner, context))
    }
    if (uiChain.includes('core:ui-neuron-text')) {
      // DS-23.65: its parts, each mark a link, and what puts a mark in it, with the neurons a mark may name
      const list = await this.neuronText(attributes, owner, context)
      if (list !== undefined) element.children = [list]
      return { element }
    }
    if (uiChain.includes('core:ui-title-input')) {
      const edits = await this.titleInput(attributes, context)
      if (edits !== undefined) element.edits = edits
    }
    // DS-23.68, DS-23.69: a value read, and a graph of neurons, which the core works out
    if (uiChain.includes('core:ui-readonly')) attributes['@value'] = await this.readonlyValue(attributes, context)
    if (uiChain.includes('core:ui-query-title')) attributes['@text'] = await this.queryTitle(attributes['@query'] ?? null, context)
    if (uiChain.includes('core:ui-graph')) attributes['@graph'] = await this.graphOf(attributes, context)
    // DS-23.67: the emojis an icon selector offers, each with its category
    if (uiChain.includes('core:ui-icon-selector')) attributes['@icons'] = EMOJI_ICONS.map(([name, category]) => ({ name, category }))
    // DS-29.15: the tabs of the app, each with the name of what its workspace shows, the one shown marked
    if (uiChain.includes('core:ui-tabs')) attributes['@tabs'] = await this.tabs(attributes['@pane'] ?? null, context)
    // DS-23.74, DS-23.75: the kinds a neuron is as chips; a widget being consolidated, its parents and its fields
    if (uiChain.includes('core:ui-chips')) {
      const given = attributes['@definitions']
      const chips = Array.isArray(given) ? await Promise.all(given.filter((one): one is string => typeof one === 'string').map(async (one) => this.kindOf(one, context))) : await this.chipsOf(attributes['@neuron'] ?? null, context)
      attributes['@chips'] = await this.chipsOpening(chips, context)
    }
    // DS-23.76: whether a neuron is a favorite, and the step that adds it or takes it out
    if (uiChain.includes('core:ui-favorite')) Object.assign(attributes, await this.favoriteOf(attributes['@neuron'] ?? null, context))
    if (uiChain.includes('core:ui-consolidation')) Object.assign(attributes, await this.consolidationOf(attributes['@neuron'] ?? null, context))
    // DS-23.77: a preset's fields by definition, its own to change unless it is the library's
    if (uiChain.includes('core:ui-definition-fields')) Object.assign(attributes, await this.definitionFieldsOf(attributes['@definition'] ?? null, context))
    // DS-23.61: the ready-made kinds of a definition as the options of a choice, each with its name and icon
    if (uiChain.includes('core:ui-choice') && typeof attributes['@kinds_of'] === 'string') Object.assign(attributes, await this.kindsOf(attributes['@kinds_of'], context))
    // DS-23.73: a value of a relation is a neuron to pick, as a picker picks it; any other an input of its kind
    if (uiChain.includes('core:ui-value-input') && attributes['@kind'] === 'relation') {
      const picked = await this.picker({ ...attributes, '@implements': attributes['@implements'] ?? 'core:widget-preset' }, context, attributes)
      if (picked.edits !== undefined) element.edits = picked.edits
      if (picked.list !== undefined) element.children = [picked.list]
      return { element }
    }
    if (uiChain.includes('core:ui-neuron-picker')) {
      // DS-23.62: what it names, and the list to choose from, its one child
      const picked = await this.picker(attributes, context)
      if (picked.edits !== undefined) element.edits = picked.edits
      if (picked.list !== undefined) element.children = [picked.list]
      this.labelEdited(element, thing)
      return { element }
    }
    if (uiChain.includes('core:ui-breadcrumb')) {
      // DS-29.10: a breadcrumb shows from its second crumb on
      const { crumbs, rooted } = await this.breadcrumb(attributes['@router'] ?? null, context)
      // one neuron alone says what its title says; a root alone says where it is
      if (crumbs.length < (rooted ? 1 : 2)) return leftOut(null)
      attributes['@crumbs'] = crumbs
    }

    if (isGrid) return this.grid(element, layers, thing, context)
    if (uiChain.includes('core:ui-tree')) return this.tree(element, layers, thing, context)
    if (isList) return this.list(element, uiChain, layers, thing, context)
    if (uiChain.includes('core:ui-router')) {
      // the content is a part of its own (DS-23.30); with nothing open it shows the thing of @of (DS-23.32)
      if (context.target === context.path.join('/')) context.captured = { kind: 'content', workspace: this.ui.workspace, area: context.area, sized: context.sized, of: thing, ui: attributes['@ui'] as string, asking: [...context.asking] }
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
   * An element that edits a field of the neuron it shows, with no label of its own, is labelled by that field (DS-26.21),
   * so what reads it aloud names what it edits.
   */
  private labelEdited(element: { -readonly [K in keyof Element]: Element[K] }, thing: Thing): void {
    const edits = element.edits
    if (element.label !== undefined || edits === undefined || edits.local === true || thing.kind !== 'neuron' || thing.id !== edits.neuron) return
    const field = thing.judged.fields.get(edits.field)
    if (field !== undefined) element.label = fieldLabel(field)
  }

  /**
   * What an input edits (DS-23.19): when its `@value` is exactly one `${path}` that ends at an inline field, or `${@}`
   * on a value that is in one, that field of that neuron. Not a field that only the core sets (DS-20.3), nor one of a
   * neuron that is not valid, unless all it lacks is what edits may lack on the way (DS-18.9).
   */
  private async editsOf(layers: readonly Layer[], context: Context): Promise<{ neuron: string; field: string; local?: true; workspace?: string } | undefined> {
    const layer = layers.find((one) => Object.hasOwn(one.attributes, '@value'))
    const value = layer?.attributes['@value']
    if (layer === undefined || typeof value !== 'string') return undefined
    const path = sourcePath(value)
    if (path === undefined) return undefined
    const reached = await this.ui.reach(layer.start, path, context.budget, layer.scope)
    return this.editable(reached.ok && reached.value?.kind === 'value' ? reached.value.origin : undefined)
  }

  /** A field a person may edit (DS-23.19): not one only the core sets, nor one of a neuron that is not valid. */
  private async editable(origin: { neuron: string; field: string } | undefined): Promise<{ neuron: string; field: string; local?: true; workspace?: string } | undefined> {
    // nor one of the library's definitions, which are never written (DS-28.16)
    if (origin === undefined || CORE_SET.has(origin.field) || origin.neuron.startsWith('core:')) return undefined
    const neuron = await this.ui.neuron(origin.neuron)
    if (neuron === undefined || neuron.judged.state === 'unresolved' || neuron.judged.broken.some((one) => one.code !== 'required')) return undefined
    // a local field is the device's, set with @set_local, within the workspace it is read in (DS-29.6, DS-29.14); so is
    // every field of a local neuron, which the device keeps whole (DS-29.12)
    if (neuron.judged.fields.get(origin.field)?.declaration['@local'] === true || isLocalId(origin.neuron)) {
      return { neuron: origin.neuron, field: origin.field, local: true, ...(this.ui.workspace === undefined ? {} : { workspace: this.ui.workspace }) }
    }
    return { neuron: origin.neuron, field: origin.field }
  }

  /**
   * The crumbs of a router (DS-29.10): each neuron of its breadcrumb that is still there,
   * each with what it is called now (DS-29.10), or the name it was kept with.
   */
  private async breadcrumb(id: Json, context: Context): Promise<{ crumbs: Json[]; rooted: boolean }> {
    const router = typeof id === 'string' ? await this.ui.neuron(id) : undefined
    if (router === undefined) return { crumbs: [], rooted: false }
    const crumbs: Json[] = []
    // each with its icon, when it has one (DS-23.58)
    const crumbOf = async (thing: Thing & { kind: 'neuron' }): Promise<Json> => {
      const icon = thing.judged.values.get('@icon')?.value
      return { id: thing.id, name: await this.ui.label(thing, context.budget), ...(typeof icon === 'string' ? { icon } : {}) }
    }
    const kept = router.judged.values.get('core:breadcrumb')?.value
    // a breadcrumb whose first crumb is a root shows even with that crumb alone (DS-29.10)
    const head = Array.isArray(kept) ? kept[0] : undefined
    const rooted = head !== null && typeof head === 'object' && !Array.isArray(head) && head.root === 'true'
    for (const crumb of Array.isArray(kept) ? kept : []) {
      if (crumb === null || typeof crumb !== 'object' || Array.isArray(crumb)) continue
      // a query's crumb: the query, which opening it navigates to again, and the name it was given (DS-29.10)
      if (typeof crumb.query === 'string') {
        let query: Json = null
        try {
          query = JSON.parse(crumb.query) as Json
        } catch {
          continue
        }
        crumbs.push({ query, name: typeof crumb.name === 'string' ? crumb.name : '' })
        continue
      }
      if (typeof crumb.id !== 'string') continue
      const thing = await this.ui.neuron(crumb.id)
      if (thing !== undefined) crumbs.push(await crumbOf(thing))
    }
    return { crumbs, rooted }
  }

  /**
   * The tabs of a pane (DS-29.15, DS-29.16): for each tab still there, in order, its id, its workspace, the name of what
   * that workspace shows (DS-29.10), the app's title for its start page, and whether it is the one the pane shows.
   */
  private async tabs(id: Json, context: Context): Promise<Json[]> {
    const pane = typeof id === 'string' ? await this.ui.neuron(id) : undefined
    if (pane === undefined) return []
    const ids = pane.judged.values.get('core:tab-id[]')?.value
    const shown = pane.judged.values.get('core:workspace-id')?.value
    const tabs: Json[] = []
    for (const id of Array.isArray(ids) ? ids : []) {
      const tab = typeof id === 'string' ? await this.ui.neuron(id) : undefined
      const workspace = tab?.judged.values.get('core:workspace-id')?.value
      const space = typeof workspace === 'string' ? await this.ui.neuron(workspace) : undefined
      if (tab === undefined || space === undefined) continue
      const page = space.judged.values.get('core:data-neuron-id')?.value
      const neuron = typeof page === 'string' ? await this.ui.neuron(page) : undefined
      // with nothing open, its start page, called by the app's title (DS-23.32)
      const start = page === null && (space.judged.values.get('@query')?.value ?? null) === null ? await this.ui.neuron(singletonId('core:app')) : undefined
      const named = neuron ?? start
      // a query, as a kind's table, called as its crumb is (DS-29.10), with the icon of the definition it reads
      const table = page === null && start === undefined ? await this.tableOf(space, context.budget) : undefined
      const name = named === undefined ? (table?.name ?? '') : await this.ui.label(named, context.budget)
      // with the icon of what it shows, when it has one (DS-23.58)
      const icon = neuron === undefined ? table?.icon : neuron.judged.values.get('@icon')?.value
      tabs.push({ id: tab.id, workspace: space.id, name, ...(typeof icon === 'string' ? { icon } : {}), selected: space.id === shown })
    }
    return tabs
  }

  /**
   * What a workspace showing a query is called (DS-29.15): the name of the query's crumb, the last of its breadcrumb
   * (DS-29.10), and the icon of the definition it reads, when it has one.
   */
  private async tableOf(space: Thing & { kind: 'neuron' }, budget: Budget): Promise<{ name: string; icon?: Json } | undefined> {
    const kept = space.judged.values.get('core:breadcrumb')?.value
    const last = Array.isArray(kept) ? kept[kept.length - 1] : undefined
    if (last === null || typeof last !== 'object' || Array.isArray(last) || typeof last.query !== 'string') return undefined
    const query = space.judged.values.get('@query')?.value
    const from = query !== null && typeof query === 'object' && !Array.isArray(query) ? (query as JsonObject)['@from'] : undefined
    // a definition of the library's is read as a neuron like the dataset's own (DS-25.26)
    if (typeof from === 'string' && from.startsWith('core:')) this.ui.includeCoreDefinitions()
    const read = typeof from === 'string' ? await this.ui.neuron(from) : undefined
    const icon = read === undefined ? undefined : await this.ui.represent(read, 'core:icon', budget)
    const value = icon?.ok === true && icon.value?.kind === 'value' ? icon.value.value : undefined
    return { name: typeof last.name === 'string' ? last.name : '', ...(typeof value === 'string' ? { icon: value } : {}) }
  }

  /**
   * A neuron picker (DS-23.62): `@target` is the neuron the field `@field` of `@neuron` names, with its name and icon,
   * or null; it edits that field when a person may (DS-23.19). Its one child, `choices`, is a searchable list of the
   * neurons that implement `@implements`, each a row of its icon and text whose click sets the field to it.
   */
  private async picker(given: Record<string, Json>, context: Context, out: Record<string, Json> = given): Promise<{ edits?: { neuron: string; field: string; local?: true; workspace?: string }; list?: Element }> {
    const attributes = given
    const id = attributes['@neuron']
    const field = attributes['@field']
    const neuron = typeof id === 'string' ? await this.ui.neuron(id) : undefined
    out['@target'] = null
    out['@create'] = null
    if (neuron === undefined || typeof field !== 'string') return {}
    const declared = neuron.judged.fields.get(field)
    if (declared === undefined) return {}
    // DS-23.62: a picker that adds to a list: what the list holds is what it picks, and it names nothing itself
    const adds = attributes['@adds'] === true
    const value = adds ? undefined : neuron.judged.values.get(field)?.value
    const target = typeof value === 'string' ? await this.ui.neuron(value) : undefined
    const implementsId = typeof attributes['@implements'] === 'string' ? attributes['@implements'] : 'core:neuron'
    // DS-23.62: Create, where a name alone makes a neuron of what it picks
    if (await this.creatable(implementsId)) out['@create'] = implementsId
    if (target !== undefined) {
      const icon = await this.ui.represent(target, 'core:icon', context.budget)
      out['@target'] = { id: target.id, name: await this.ui.label(target, context.budget), ...(icon.ok && icon.value?.kind === 'value' && typeof icon.value.value === 'string' ? { icon: icon.value.value } : {}) }
    }
    const edits = await this.editable({ neuron: neuron.id, field })
    // the choices: a relation is set to the neuron, an id field to its id, a local one on this device; a list adds it
    const chosen = declared.kind === 'relation' && !adds ? '${picked}' : '${picked.core:neuron-id()}'
    const click: JsonObject = adds
      ? { '@extends': '@add_item()', '@field': field, '@item': '${picked.core:neuron-id()}' }
      : edits?.local === true
        ? { '@extends': '@set_local()', '@neuron': neuron.id, '@values': { [field]: chosen } }
        : { '@extends': '@set()', '@values': { [field]: chosen } }
    const entry: JsonObject = {
      '@search': true,
      '@each': 'picked',
      '@of': { '@extends': 'core:query-table', '@from': implementsId, '@where': { 'core:string()': { '@contains': '${@search}' } } },
      'core:ui-grid-row': {
        // the step runs on the neuron whose field it is: the layer starts there
        '@click': click,
        // its icon and its name, as a widget list's rows show them (DS-28.5)
        'core:ui-icon': { '@icon': '${picked.core:icon()}', '@text': '' },
        'core:ui-title-input': { '@order': 1, '@neuron': '${picked.core:neuron-id()}', '@font_size': 1, '@font_weight': 'normal', '@disabled': true },
      },
    }
    const layer: Layer = { attributes: {}, children: { choices: { '@extends': 'core:ui-grid-list', ...entry } }, grid: {}, fixed: {}, start: neuron, scope: new Map(), quiet: false }
    context.path.push('choices')
    try {
      const built = await this.child('choices', [layer], neuron, context, null)
      return { ...(edits === undefined ? {} : { edits }), ...('element' in built ? { list: built.element } : {}) }
    } finally {
      context.path.pop()
    }
  }

  /**
   * A neuron text (DS-23.65): `@parts` is its value in parts, a text as it is and a mark as the neuron it names, its id, its
   * name or the field the mark reads, its icon, and an event that opens it in a new tab of the pane in focus; a neuron
   * that is not there is unknown. Where it edits a field (DS-23.19), `@mention` is the step that puts a mark in it, which
   * a core UI runs with `@target` and `@at`, and its one child, `choices`, is a searchable list of the data neurons a
   * mark may name, those with an `@name` other than the app, each row its icon and name. `@neuron_fields` lists the fields
   * of the neuron it edits, as a mark of its name lists them, but the field it edits.
   */
  private async neuronText(attributes: Record<string, Json>, edits: { neuron: string; field: string } | undefined, context: Context): Promise<Element | undefined> {
    const value = attributes['@value']
    const parsed = parseNeuronString(typeof value === 'string' ? value : '')
    const app = await this.ui.neuron(singletonId('core:app'))
    const parts: Json[] = []
    for (const part of parsed.ok ? parsed.value : [{ kind: 'text' as const, text: typeof value === 'string' ? value : '' }]) {
      if (part.kind === 'text') {
        parts.push({ text: part.text })
        continue
      }
      const mark = markOf(part.id, part.field)
      const target = await this.ui.neuron(part.id)
      if (target === undefined) {
        parts.push({ mark, id: part.id, name: null })
        continue
      }
      const name = await this.ui.label(target, context.budget)
      const icon = await this.ui.represent(target, 'core:icon', context.budget)
      const opened = app === undefined ? undefined : await this.attribute({ '@extends': 'open_in_tab()', neuron: target.id }, { '@extends': 'core:event' }, this.startingAt(app), context.budget)
      const common = {
        mark,
        id: target.id,
        name,
        ...(icon.ok && icon.value?.kind === 'value' && typeof icon.value.value === 'string' ? { icon: icon.value.value } : {}),
        open: opened !== undefined && 'value' in opened ? opened.value : { '@open': target.id },
      }
      if (part.field === null) {
        parts.push({ ...common, fields: await this.markFields(target, context) })
        continue
      }
      // a mark that reads a field: its value as text, or null when it has none
      const declared = target.judged.fields.get(part.field)
      const read = declared === undefined ? undefined : await this.ui.template(target, `\${${part.field}}`, context.budget)
      const value = read !== undefined && read.ok && read.value !== null && read.value !== '' ? read.value : null
      parts.push({ ...common, field: part.field, label: declared === undefined ? part.field : fieldLabel(declared), value })
    }
    attributes['@parts'] = parts
    attributes['@mention'] = null
    attributes['@neuron_fields'] = null
    if (edits === undefined || attributes['@disabled'] === true) return undefined
    const neuron = await this.ui.neuron(edits.neuron)
    if (neuron === undefined) return undefined
    // the fields of the neuron it edits, which a mark of it may read: not the one it edits
    attributes['@neuron_fields'] = (await this.markFields(neuron, context)).filter((field) => (field as JsonObject).name !== edits.field)
    // a mark put in a field of it; a text it saves by an event has none
    if (neuron.judged.fields.has(edits.field)) {
      const mention = await this.attribute({ '@extends': '@mention()', '@field': edits.field }, { '@extends': 'core:event' }, this.startingAt(neuron), context.budget)
      if ('value' in mention) attributes['@mention'] = mention.value
    }
    const entry: JsonObject = {
      '@search': true,
      '@each': 'picked',
      // by their @name: a neuron with none is not one a person names, and nor is the app
      '@of': { '@extends': 'core:query-table', '@from': 'core:neuron', '@where': { '@name': { '@contains': '${@search}' }, '@none': [{ 'core:chain()': { '@contains': 'core:app' } }] } },
      'core:ui-grid-row': {
        'core:ui-icon': { '@icon': '${picked.core:icon()}', '@text': '${picked.@name}' },
      },
    }
    const layer: Layer = { ...this.startingAt(neuron), children: { choices: { '@extends': 'core:ui-grid-list', ...entry } } }
    context.path.push('choices')
    try {
      const built = await this.child('choices', [layer], neuron, context, null)
      return 'element' in built ? built.element : undefined
    } finally {
      context.path.pop()
    }
  }

  /**
   * The fields a mark of a neuron may read (DS-23.65): its own and its definition's, by name, not core names nor local
   * ones, each with its label and, for a value of one line, the value as text; 64 at most. A relation, or a data neuron
   * id, names a neuron instead: it has `target`, that neuron, with its name as its value and its icon, and one that
   * names none on this copy is left out.
   */
  private async markFields(target: Thing & { kind: 'neuron' }, context: Context): Promise<Json[]> {
    const fields: Json[] = []
    for (const [name, field] of target.judged.fields) {
      if (fields.length >= 64) break
      if (!isMemberName(name) || field.declaration['@local'] === true || (field.kind !== 'inline' && field.kind !== 'relation')) continue
      const value = target.judged.values.get(name)?.value
      const types = chainOf(this.ui.snapshot, field.type)
      const names = field.kind === 'relation' || (types.ok && types.chain.includes('core:data-neuron-id'))
      if (names) {
        const named = typeof value === 'string' && idForm(value) === 'data' ? await this.ui.neuron(value) : undefined
        if (named === undefined) continue
        const icon = await this.ui.represent(named, 'core:icon', context.budget)
        fields.push({
          name,
          label: fieldLabel(field),
          value: await this.ui.label(named, context.budget),
          target: named.id,
          ...(icon.ok && icon.value?.kind === 'value' && typeof icon.value.value === 'string' ? { icon: icon.value.value } : {}),
        })
        continue
      }
      const shown = typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? String(value).split('\n')[0]!.slice(0, 80) : null
      fields.push({ name, label: fieldLabel(field), value: shown === '' ? null : shown })
    }
    return fields
  }

  /**
   * DS-23.68: the value a read-only element shows, as text: how many neurons implement `@count_of`, `1000+` past that; or
   * the field `@field` of `@neuron`, a relation as the text of the neuron it names, and its text with no field; or null.
   */
  private async readonlyValue(attributes: Record<string, Json>, context: Context): Promise<Json> {
    const counted = attributes['@count_of']
    if (typeof counted === 'string') {
      const ids = await this.neuronsOf(counted, 1001, context)
      return ids === undefined ? null : ids.length > 1000 ? '1000+' : String(ids.length)
    }
    const id = attributes['@neuron']
    const neuron = typeof id === 'string' ? await this.ui.neuron(id) : undefined
    if (neuron === undefined) return null
    const field = attributes['@field']
    if (typeof field !== 'string') return await this.ui.label(neuron, context.budget)
    if (!neuron.judged.fields.has(field)) return null
    const read = await this.ui.template(neuron, `\${${field}}`, context.budget)
    return read.ok && read.value !== null && read.value !== '' ? read.value : null
  }

  /**
   * DS-23.79: the title of a table query's result: "Table", the name of the definition it reads, and how many neurons
   * it gives, `1000+` past a thousand, as DS-23.68 counts; "Table" alone for a query it cannot read.
   */
  private async queryTitle(query: Json, context: Context): Promise<string> {
    const app = await this.ui.neuron(singletonId('core:app'))
    if (app === undefined) return 'Table'
    const bound = await bindQuery(this.ui, query, app, new Map(), context.budget)
    if (!bound.ok || bound.value.kind !== 'table' || bound.value.from === null) return 'Table'
    if (bound.value.from.startsWith('core:')) this.ui.includeCoreDefinitions()
    const from = await this.ui.neuron(bound.value.from)
    const name = from === undefined ? bound.value.from : await this.ui.label(from, context.budget)
    const page = await runQuery(this.ui, this.ui.lookups, bound.value, { offset: 0, limit: 1001 })
    const count = !page.ok ? '?' : page.value.ids.length > 1000 ? '1000+' : String(page.value.ids.length)
    return `Table · ${name} · ${count} total`
  }

  /**
   * DS-23.69: a graph: `@center`, by its id, name and icon, and the neurons that implement `@nodes_of`, 64 at most, each
   * the same, and its `node_id` when it has one, which a core UI with `@presence` shows the status of (core-ui.md UI-7.2).
   */
  private async graphOf(attributes: Record<string, Json>, context: Context): Promise<Json> {
    const describe = async (neuron: Thing & { kind: 'neuron' }): Promise<JsonObject> => {
      const icon = await this.ui.represent(neuron, 'core:icon', context.budget)
      const node = neuron.judged.values.get('node_id')?.value
      return {
        id: neuron.id,
        name: await this.ui.label(neuron, context.budget),
        ...(icon.ok && icon.value?.kind === 'value' && typeof icon.value.value === 'string' ? { icon: icon.value.value } : {}),
        ...(typeof node === 'string' ? { node_id: node } : {}),
      }
    }
    const centerId = attributes['@center']
    const center = typeof centerId === 'string' ? await this.ui.neuron(centerId) : undefined
    const kind = attributes['@nodes_of']
    const nodes: JsonObject[] = []
    for (const id of typeof kind === 'string' ? ((await this.neuronsOf(kind, 64, context)) ?? []) : []) {
      const neuron = await this.ui.neuron(id)
      if (neuron !== undefined) nodes.push(await describe(neuron))
    }
    return { center: center === undefined ? null : await describe(center), nodes }
  }

  /** The ids of the neurons that implement a definition, up to `limit`, as a query of the app gives them (DS-25.14). */
  private async neuronsOf(definition: string, limit: number, context: Context): Promise<string[] | undefined> {
    const app = await this.ui.neuron(singletonId('core:app'))
    if (app === undefined) return undefined
    const bound = await bindQuery(this.ui, { '@extends': 'core:query-table', '@from': definition }, app, new Map(), context.budget)
    if (!bound.ok) return undefined
    const page = await runQuery(this.ui, this.ui.lookups, bound.value, { offset: 0, limit })
    return page.ok ? [...page.value.ids] : undefined
  }

  /**
   * DS-23.62: whether a name alone makes a neuron of a definition: a widget, which has a name, whose every field of its
   * own is nullable or has a default.
   */
  private async creatable(definition: string): Promise<boolean> {
    await this.ui.neuron(definition)
    const chain = chainOf(this.ui.snapshot, definition)
    if (!chain.ok || !chain.chain.includes('core:widget')) return false
    const resolved = this.ui.judge.resolve(definition)
    if (resolved === undefined) return false
    for (const [name, field] of resolved.fields) {
      if (name.startsWith('@') || field.declaredBy === 'core:neuron' || field.declaration['@local'] === true || field.declaration['@nullable'] === true) continue
      const configured = field.kind === 'inline' ? this.ui.judge.primitives.configure(field.declaration) : undefined
      if (configured?.ok === true && configured.value.default !== undefined) continue
      return false
    }
    return true
  }

  /**
   * DS-23.76: whether a neuron is among the app's favorites (DS-28.8), and the event of the list that adds it, or takes
   * it out.
   */
  private async favoriteOf(id: Json, context: Context): Promise<Record<string, Json>> {
    const none = { '@on': false, '@label': 'Add to favorites', '@click': null, '@disabled': true }
    const app = await this.ui.neuron(singletonId('core:app'))
    const favorites = app?.judged.values.get('core:widget-favorites')?.value
    const widget = typeof favorites === 'string' ? await this.ui.neuron(favorites) : undefined
    const listId = widget?.judged.values.get('core:list')?.value
    const list = typeof listId === 'string' ? await this.ui.neuron(listId) : undefined
    if (typeof id !== 'string' || list === undefined) return none
    // its items, as the sidebar reads them: a short list, read through to the end
    let on = false
    let after: string | undefined
    for (let pages = 0; this.ui.lists !== undefined && pages < 16 && !on; pages += 1) {
      const page = await this.ui.lists.items(list, { limit: 64, ...(after === undefined ? {} : { after }) })
      on = page.items.some((item) => item.id === id)
      if (page.next === null) break
      after = page.next
    }
    const made = await this.attribute({ '@extends': on ? '@remove()' : '@add()', '@item': id }, { '@extends': 'core:event' }, this.startingAt(list), context.budget)
    return { '@on': on, '@label': on ? 'Remove from favorites' : 'Add to favorites', '@click': 'value' in made ? made.value : null, '@disabled': false }
  }

  /** A definition by its id, its name and its icon (DS-23.58). */
  private async kindOf(id: string, context: Context): Promise<JsonObject> {
    const kind = await this.ui.neuron(id)
    if (kind === undefined) return { id, name: id }
    const icon = await this.ui.represent(kind, 'core:icon', context.budget)
    return { id, name: await this.ui.label(kind, context.budget), ...(icon.ok && icon.value?.kind === 'value' && typeof icon.value.value === 'string' ? { icon: icon.value.value } : {}) }
  }

  /** The kinds a neuron is (DS-28.14), nearest first, from its definition: what a widget, as it is stored, extends. */
  private kindsOf_(neuron: NeuronThing): string[] {
    const extendsId = neuron.stored['@extends']
    const chain = typeof extendsId === 'string' ? chainOf(this.ui.snapshot, extendsId) : undefined
    return chain?.ok === true ? chain.chain.filter((id) => !['core:neuron', 'core:widget', 'core:widget-preset'].includes(id)) : []
  }

  /**
   * DS-23.74: each chip of a preset (DS-28.16) with `open`, the event that opens it in the preset editor of the workspace
   * it is shown in; with none, the workspace in focus.
   */
  private async chipsOpening(chips: readonly Json[], context: Context): Promise<Json[]> {
    const workspace = this.ui.workspace === undefined ? undefined : await this.ui.neuron(this.ui.workspace)
    const app = await this.ui.neuron(singletonId('core:app'))
    const on = workspace ?? app
    if (on === undefined) return [...chips]
    return Promise.all(
      chips.map(async (chip) => {
        const id = (chip as JsonObject)['id']
        const chain = typeof id === 'string' ? chainOf(this.ui.snapshot, id) : undefined
        if (chain?.ok !== true || !chain.chain.includes('core:widget-preset')) return chip
        const step: JsonObject = { '@extends': workspace === undefined ? 'edit_preset()' : 'open_preset()', preset: id as string }
        const made = await this.attribute(step, { '@extends': 'core:event' }, this.startingAt(on), context.budget)
        return { ...(chip as JsonObject), open: 'value' in made ? made.value : null }
      }),
    )
  }

  /** DS-23.74: the kinds a neuron is, nearest first, each its id, name and icon. */
  private async chipsOf(id: Json, context: Context): Promise<Json[]> {
    const neuron = typeof id === 'string' ? await this.ui.neuron(id) : undefined
    if (neuron === undefined) return []
    return Promise.all(this.kindsOf_(neuron).map(async (kind) => this.kindOf(kind, context)))
  }

  /** What a person reads for the type of a field (DS-28.7): its kind, and for a relation or a list, what it names. */
  private async typeLabel(field: Field, context: Context): Promise<string> {
    const target = fieldTarget(field, this.ui.snapshot)
    const named = field.kind !== 'relation' ? '' : target === undefined ? 'anything' : String((await this.kindOf(target, context))['name'])
    return fieldTypeText(field, this.ui.snapshot, field.kind !== 'relation' && target !== undefined ? String((await this.kindOf(target, context))['name']) : named)
  }

  /**
   * DS-23.78, DS-30.11: how a markdown text is shown on this device, read from the widget whose field it edits: line
   * numbers, the size, and the lines of that field folded. Each change is an event of the widget: line numbers switched,
   * the size a step smaller or larger, at most and at least as far as it goes; and a line folded or opened, the line as
   * the person's fold gives it with the field's key before it, as "text\n## Day 1". Text of no widget shows as its
   * defaults, and nothing changes them.
   */
  private async markdownOf(edits: { neuron: string; field: string } | undefined, context: Context): Promise<Record<string, Json>> {
    const shown: Record<string, Json> = { '@fold_key': edits?.field ?? null, '@line_numbers': false, '@size': 1, '@folds': [], '@toggle_line_numbers': null, '@smaller': null, '@larger': null, '@fold': null, '@unfold': null }
    const widget = edits === undefined ? undefined : await this.ui.neuron(edits.neuron)
    if (widget === undefined || edits === undefined) return shown
    const extendsId = widget.stored['@extends']
    const chain = typeof extendsId === 'string' ? chainOf(this.ui.snapshot, extendsId) : undefined
    if (chain?.ok !== true || !chain.chain.includes('core:widget')) return shown
    const values = widget.judged.values
    const on = values.get('@markdown_line_numbers')?.value === true
    const sizeValue = values.get('@markdown_size')?.value
    const size = typeof sizeValue === 'number' ? sizeValue : 1
    const foldsValue = values.get('@markdown_folds')?.value
    const prefix = `${edits.field} `
    const folds = (Array.isArray(foldsValue) ? foldsValue : []).filter((one): one is string => typeof one === 'string' && one.startsWith(prefix)).map((one) => one.slice(prefix.length))
    const event = async (step: JsonObject): Promise<Json> => {
      const made = await this.attribute(step, { '@extends': 'core:event' }, this.startingAt(widget), context.budget)
      return 'value' in made ? made.value : null
    }
    const sized = async (to: number): Promise<Json> => (to < MARKDOWN_SIZES[0] || to > MARKDOWN_SIZES[1] ? null : event({ '@extends': '@set_local()', '@neuron': widget.id, '@values': { '@markdown_size': to } }))
    return {
      '@fold_key': edits.field,
      '@line_numbers': on,
      '@size': size,
      '@folds': folds,
      '@toggle_line_numbers': await event({ '@extends': '@set_local()', '@neuron': widget.id, '@values': { '@markdown_line_numbers': !on } }),
      '@smaller': await sized(size - MARKDOWN_SIZE_STEP),
      '@larger': await sized(size + MARKDOWN_SIZE_STEP),
      '@fold': await event({ '@extends': '@push_local()', '@neuron': widget.id, '@field': '@markdown_folds' }),
      '@unfold': await event({ '@extends': '@remove_local()', '@neuron': widget.id, '@field': '@markdown_folds' }),
    }
  }

  /** DS-30.13: the text of the sections of a list, in order, put back together (DS-30.8); a section with none is empty. */
  private async sectionsText(id: Json): Promise<string> {
    const list = typeof id === 'string' ? await this.ui.neuron(id) : undefined
    if (list === undefined || this.ui.lists === undefined) return ''
    const sections: string[] = []
    let after: string | undefined
    while (true) {
      const page = await this.ui.lists.items(list, { limit: 500, ...(after === undefined ? {} : { after }) })
      for (const item of page.items) {
        const section = await this.ui.neuron(item.id)
        if (section === undefined || section.stored['@parent'] !== list.id) continue
        const value = section.judged.values.get('core:markdown')?.value
        sections.push(typeof value === 'string' ? value : '')
      }
      if (page.next === null) return sections.join('\n')
      after = page.next
    }
  }

  /**
   * DS-23.75: a widget being consolidated: its kinds, nearest first, each on or off, the first `@consolidation_off` off;
   * the nearest one on may be switched off, and the farthest one off back on. Its fields, by definition: the new one's
   * first, its own and those of the kinds off, each removable and with Required to switch; then each kind on, locked.
   */
  private async consolidationOf(id: Json, context: Context): Promise<{ '@parents': Json[]; '@groups': Json[] }> {
    const widget = typeof id === 'string' ? await this.ui.neuron(id) : undefined
    if (widget === undefined) return { '@parents': [], '@groups': [] }
    const values = widget.judged.values
    const list = (name: string): string[] => {
      const value = values.get(name)?.value
      return Array.isArray(value) ? value.filter((one): one is string => typeof one === 'string') : []
    }
    const kinds = this.kindsOf_(widget)
    const offValue = values.get('@consolidation_off')?.value
    const off = Math.min(typeof offValue === 'number' ? offValue : 0, kinds.length)
    const removed = list('@consolidation_removed')
    const required = list('@consolidation_required')
    // each step bound as an event of the widget, which a core UI runs (DS-23.24)
    const event = async (step: JsonObject): Promise<Json> => {
      const made = await this.attribute(step, { '@extends': 'core:event' }, this.startingAt(widget), context.budget)
      return 'value' in made ? made.value : null
    }
    const setOff = async (n: number): Promise<Json> => event({ '@extends': '@set_local()', '@neuron': widget.id, '@values': { '@consolidation_off': n } })
    const parents: Json[] = []
    for (const [index, kind] of kinds.entries()) {
      const on = index >= off
      const toggle = index === off ? await setOff(off + 1) : index === off - 1 ? await setOff(off - 1) : null
      parents.push({ ...(await this.kindOf(kind, context)), on, toggle })
    }
    const dropped = new Set(kinds.slice(0, off))
    const local = async (step: string, field: string, value: string): Promise<Json> => event({ '@extends': step, '@neuron': widget.id, '@field': field, '@value': value })
    const fresh: Json[] = []
    const byKind = new Map<string, Json[]>(kinds.slice(off).map((kind) => [kind, []]))
    for (const [key, field] of widget.judged.fields) {
      if (key.startsWith('@') || field.declaration['@local'] === true) continue
      const mine = field.declaredBy === widget.id
      const row = { key, label: fieldLabel(field), type: await this.typeLabel(field, context) }
      if (mine || dropped.has(field.declaredBy)) {
        const isRemoved = mine && removed.includes(key)
        const isRequired = required.includes(key)
        const value = values.get(key)?.value
        fresh.push({
          ...row,
          removed: isRemoved,
          required: isRequired,
          invalid: isRequired && (value === null || value === undefined || value === ''),
          // a field of a kind left out is the new definition's, never removed: it is what that kind gave it
          remove: !mine ? null : isRemoved ? await local('@remove_local()', '@consolidation_removed', key) : await local('@push_local()', '@consolidation_removed', key),
          require: isRemoved ? null : isRequired ? await local('@remove_local()', '@consolidation_required', key) : await local('@push_local()', '@consolidation_required', key),
        })
        continue
      }
      byKind.get(field.declaredBy)?.push({ ...row, required: field.declaration['@nullable'] !== true })
    }
    const groups: Json[] = [{ id: null, name: 'New definition', locked: false, fields: fresh }]
    for (const [kind, fields] of byKind) if (fields.length > 0) groups.push({ ...(await this.kindOf(kind, context)), locked: true, fields })
    return { '@parents': parents, '@groups': groups }
  }

  /**
   * DS-23.77: the fields a definition gives its neurons, by the definition that declares each: its own first, each with
   * Remove, and Required to switch off, when it is the dataset's; then each definition it extends, nearest first, locked.
   */
  private async definitionFieldsOf(id: Json, context: Context): Promise<{ '@parents': Json[]; '@groups': Json[] }> {
    const definition = typeof id === 'string' ? await this.ui.neuron(id) : undefined
    const resolved = definition === undefined ? undefined : this.ui.judge.resolve(definition.id)
    if (definition === undefined || resolved === undefined) return { '@parents': [], '@groups': [] }
    // the library's definitions are never written (DS-28.16)
    const locked = !definition.id.startsWith('def:')
    const event = async (step: JsonObject): Promise<Json> => {
      const made = await this.attribute(step, { '@extends': 'core:event' }, this.startingAt(definition), context.budget)
      return 'value' in made ? made.value : null
    }
    const kinds = resolved.chain.filter((one) => one !== definition.id && !['core:neuron', 'core:widget', 'core:widget-preset'].includes(one))
    const own: Json[] = []
    const byKind = new Map<string, Json[]>(kinds.map((kind) => [kind, []]))
    for (const [key, field] of resolved.fields) {
      if (key.startsWith('@') || field.declaration['@local'] === true) continue
      const row = { key, label: fieldLabel(field), type: await this.typeLabel(field, context), required: field.declaration['@nullable'] !== true }
      if (field.declaredBy !== definition.id) {
        byKind.get(field.declaredBy)?.push(row)
        continue
      }
      own.push({
        ...row,
        remove: locked ? null : await event({ '@extends': '@remove_field()', '@definition': definition.id, '@field': key }),
        // a field is made optional, never required: the neurons it has would have no value for it (DS-14.17)
        require: locked || !row.required ? null : await event({ '@extends': '@set_field_required()', '@definition': definition.id, '@field': key, '@required': false }),
      })
    }
    const groups: Json[] = [{ ...(await this.kindOf(definition.id, context)), locked, fields: own }]
    for (const [kind, fields] of byKind) if (fields.length > 0) groups.push({ ...(await this.kindOf(kind, context)), locked: true, fields })
    return { '@parents': [], '@groups': groups }
  }

  /** DS-23.61: the definitions whose chain holds one but it, by name: as options, each with its name and its icon. */
  private async kindsOf(definition: string, context: Context): Promise<{ '@options': Json[]; '@labels': Json[]; '@icons': Json[] }> {
    const none = { '@options': [], '@labels': [], '@icons': [] }
    const app = await this.ui.neuron(singletonId('core:app'))
    if (app === undefined) return none
    const query = { '@extends': 'core:query-table', '@from': 'core:def', '@where': { 'core:chain()': { '@contains': definition }, 'core:neuron-id()': { '@not': definition } }, '@order_by': ['@name'] }
    const bound = await bindQuery(this.ui, query, app, new Map(), context.budget)
    if (!bound.ok) return none
    const page = await runQuery(this.ui, this.ui.lookups, bound.value, { offset: 0, limit: 64 })
    if (!page.ok) return none
    const result: { '@options': Json[]; '@labels': Json[]; '@icons': Json[] } = { '@options': [], '@labels': [], '@icons': [] }
    for (const id of page.value.ids) {
      const kind = await this.ui.neuron(id)
      if (kind === undefined) continue
      const icon = await this.ui.represent(kind, 'core:icon', context.budget)
      result['@options'].push(id)
      result['@labels'].push(await this.ui.label(kind, context.budget))
      result['@icons'].push(icon.ok && icon.value?.kind === 'value' && typeof icon.value.value === 'string' ? icon.value.value : null)
    }
    return result
  }

  /** A layer of nothing but where its paths start. */
  private startingAt(start: Thing): Layer {
    return { attributes: {}, children: {}, grid: {}, fixed: {}, start, scope: new Map(), quiet: false }
  }

  /**
   * A title input (DS-23.57): `@text` is the text of the field, or empty, `@field` of the neuron `@neuron`, and it edits that
   * field as DS-23.19 says when it is an inline field. With no `@placeholder`, it is the name of the nearest named
   * definition in the neuron's chain (DS-16.11); either shows only while the field is empty.
   */
  private async titleInput(attributes: Record<string, Json>, context: Context): Promise<{ neuron: string; field: string; local?: true; workspace?: string } | undefined> {
    const id = attributes['@neuron']
    const field = attributes['@field']
    const neuron = typeof id === 'string' ? await this.ui.neuron(id) : undefined
    if (neuron === undefined || typeof field !== 'string') {
      attributes['@text'] = ''
      return undefined
    }
    const reached = await this.ui.reach(neuron, field, context.budget)
    // a field that is empty on purpose has no stand-in: it shows nothing (DS-28.1)
    const empty = reached.ok && reached.value?.kind === 'value' && reached.value.value === ''
    if (attributes['@placeholder'] === null && !empty) {
      // DS-28.1: a widget's name reads "Unnamed" while it has none; any other neuron's, the name of its kind
      const extendsId = neuron.stored['@extends']
      const chain = typeof extendsId === 'string' ? chainOf(this.ui.snapshot, extendsId) : undefined
      const named = await this.ui.represent(neuron, 'core:def-name', context.budget)
      attributes['@placeholder'] =
        field === '@name' && neuron.id.startsWith('data:') && chain?.ok === true && chain.chain.includes('core:widget')
          ? 'Unnamed'
          : named.ok && named.value?.kind === 'value' && typeof named.value.value === 'string'
            ? named.value.value
            : null
    }
    const text = await this.ui.text(reached.ok ? reached.value : null, context.budget)
    attributes['@text'] = text.ok ? (text.value ?? '') : ''
    // a disabled one is shown as it is, and edits nothing
    if (attributes['@disabled'] === true) return undefined
    return this.editable(reached.ok && reached.value?.kind === 'value' ? reached.value.origin : undefined)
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
      if (layer !== undefined && declaration['@extends'] === 'core:source' && isQueryValue(layer.attributes[name] as Json)) {
        // a query a source holds is the query, never a conversion (DS-25.14, DS-23.79)
        value = layer.attributes[name] as Json
      } else if (layer !== undefined) {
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
    // a grid with @padding lays out inside the theme's standard padding (DS-23.54); its fixed children stay over it all
    const whole = context.area
    const padding = element.attributes['@padding']
    const padX = padding === 'x' || padding === 'both' ? SPACING['@padding_x'] * 2 : 0
    const padY = padding === 'y' || padding === 'both' ? SPACING['@padding_y'] * 2 : 0
    // a grid with @max_width is never wider, centered across what it is given (DS-23.64); its answer holds on the same
    // side of that width as it was asked
    const most = element.attributes['@max_width']
    const capped = (length: Length): Length => (typeof most === 'number' && (length.value === null || length.value > most) ? fixedLength(most) : length)
    if (typeof most === 'number' && whole.width.value !== null) {
      if (whole.width.value > most) this.holdWithin(context, 'width', whole.width, most, null)
      else this.holdWithin(context, 'width', whole.width, null, most)
    }
    const area: Area = { width: share(capped(whole.width), 1, -padX), height: share(whole.height, 1, -padY) }
    const inside: Area = { width: share(capped(context.visible.width), 1, -padX), height: share(context.visible.height, 1, -padY) }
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
    // DS-23.70: a grid that grows across and folds lays its children across at their widths while they and its gaps fit
    // the width it is given; else across with each child that sets @fold_width at that width, while that fits; else one
    // under another, each as wide as it. Its answer holds on the same side of those widths
    let folded = false
    if (attributes['@fold'] === true && columns === 0 && area.width.value !== null) {
      const sum = (width: (one: (typeof placed)[number]) => unknown) => placed.reduce((total, one) => total + (typeof width(one) === 'number' ? (width(one) as number) : 0), 0) + gap * Math.max(placed.length - 1, 0)
      const least = sum((one) => one.placement['@width'])
      const narrow = sum((one) => one.placement['@fold_width'] ?? one.placement['@width'])
      if (area.width.value >= least) this.holdWithin(context, 'width', area.width, least, null)
      else if (narrow < least && area.width.value >= narrow) {
        this.holdWithin(context, 'width', area.width, narrow, least)
        // narrowed, a child that sets @fold_width is that wide, for the calculator and for what it holds, which may fold
        for (const one of placed) {
          const fold = one.placement['@fold_width']
          if (typeof fold === 'number') (one.placement as Record<string, Json>)['@width'] = fold
        }
      } else {
        folded = true
        this.holdWithin(context, 'width', area.width, null, Math.min(narrow, least))
      }
    }
    const inverted = attributes['@invert_x_direction'] === true
    const input = {
      '@x_slots': folded ? 1 : columns,
      '@y_slots': folded ? 0 : (attributes['@y_slots'] as number),
      // folded, an order read from the end across reads from the end down, so the children keep their order
      '@invert_x_direction': folded ? false : inverted,
      '@invert_y_direction': folded ? inverted : attributes['@invert_y_direction'] === true,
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
    const cell = (length: Length, visible: Length, tracks: number | readonly Track[], span: number, own: Json, first: number): Length => {
      if (typeof tracks !== 'number') {
        // a track that fills takes the grid's length less the others' and the gaps, when the grid's is known (DS-23.44)
        if (tracks[first] === 'fill') {
          const full = length.value === null ? visible : length
          if (full.value === null) return NO_LIMIT
          const others = tracks.reduce<number>((sum, one, index) => sum + (index === first || one === 'fill' ? 0 : one), 0)
          return fixedLength(Math.max(0, full.value - others - gap * (tracks.length - 1)))
        }
        return typeof own === 'number' ? fixedLength(own) : NO_LIMIT
      }
      return share(length.value === null ? visible : length, span / tracks, (span - 1) * gap - (span * gap * (tracks - 1)) / tracks)
    }
    const children: Element[] = []
    for (const one of placed) {
      const at = output.children[one.name]
      if (at === undefined) continue
      const space: Area = {
        width: cell(area.width, inside.width, output.x_tracks, at.x_span, one.placement['@width'] ?? null, at.x),
        height: cell(area.height, inside.height, output.y_tracks, at.y_span, one.placement['@height'] ?? null, at.y),
      }
      children.push(await this.placed(one, [one.name], space, context, reports))
    }
    const shown: Element[] = []
    for (const one of over) {
      const at = output.fixed[one.name]
      if (at === undefined) continue
      // a fixed child has its share of the area the grid shows, with no gaps (DS-23.47)
      const space: Area = { width: share(whole.width, at.x_span / input['@x_fixed_slots'], 0), height: share(whole.height, at.y_span / input['@y_fixed_slots'], 0) }
      shown.push(await this.placed(one, ['@fixed_children', one.name], space, context, reports))
    }
    if (contents.length === 1) {
      const key = contents[0] as string
      // the content fills the grid, with no limit on an axis that scrolls, whose visible length is the grid's (DS-23.40, DS-23.46)
      const visible = context.visible
      const scrollX = attributes['@scroll_x'] === true
      const scrollY = attributes['@scroll_y'] === true
      context.area = { width: scrollX ? NO_LIMIT : area.width, height: scrollY ? NO_LIMIT : area.height }
      context.visible = { width: scrollX && area.width.value !== null ? area.width : inside.width, height: scrollY && area.height.value !== null ? area.height : inside.height }
      context.path.push(key)
      try {
        const content = await this.child(key, layers, thing, context, null)
        if ('element' in content) children.push(content.element)
        else if (content.leftOut !== null) reports.push(content.leftOut)
      } finally {
        context.path.pop()
        context.area = whole
        context.visible = visible
      }
    }
    element.children = children
    element.fixed = shown
    element.layout = output
    element.space = valueOf(whole)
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

  /** The key of a grid list's item entry: its first child keyed by a UI definition (DS-23.20). */
  private itemEntryKey(layers: readonly Layer[]): string | undefined {
    for (const layer of layers) {
      for (const key of Object.keys(layer.children)) {
        const chain = chainOf(this.ui.snapshot, key)
        if (chain.ok && chain.chain.includes('core:ui')) return key
      }
    }
    return undefined
  }

  /** A list or a table (DS-23.20, DS-23.21): it takes only the child its items take as layer 1. */
  private async list(element: { -readonly [K in keyof Element]: Element[K] }, uiChain: readonly string[], layers: readonly Layer[], thing: Thing, context: Context): Promise<Built> {
    // a grid list's one child, keyed by a UI definition, is the entry that draws each item (DS-23.20)
    const shaped = uiChain.includes('core:ui-grid-list')
    const itemsUi = shaped ? this.itemEntryKey(layers) : (element.attributes['@items_ui'] as string)
    if (itemsUi === undefined) return { element: generic(element.key, refOf(thing), [refusal('not_valid', 'DS-23.20', [...context.path], { reason: 'no item entry' })]) }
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
    if (context.target === context.path.join('/')) context.captured = { kind: 'list', workspace: this.ui.workspace, area: { width: context.area.width, height: NO_LIMIT }, sized: context.sized, thing, itemsUi, shaped, each, itemLayers, columns, asking: [...context.asking] }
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
      context.captured = { kind: 'tree', workspace: this.ui.workspace, area: { width: context.area.width, height: NO_LIMIT }, sized: context.sized, thing, node: null, itemsUi, each, itemLayers, expandedLayers, branches, branchesLayer, asking: [...context.asking] }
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
      // the element that fits its type, as in a widget's form; an input edits it (DS-23.19). The layer's paths start at
      // the neuron
      const element = fieldElement(field, this.ui.snapshot)
      if (element === undefined) continue
      // a cell's content is keyed by its UI (DS-23.34); a child says it by @extends, a grid of cells being a grid
      const keys = Object.keys(element)
      const only = keys.length === 1 && !keys[0]!.startsWith('@') ? keys[0]! : undefined
      children[field.name] = only === undefined ? { '@extends': 'core:ui-grid', ...element } : { '@extends': only, ...(element[only] as JsonObject) }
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
      // a definer that reads where it stands reads here first (DS-26.18)
      const read = await this.readWhereItStands(value as JsonObject, thing, context)
      if ('error' in read) return { element: generic(child, refOf(thing), [read.error]) }
      const defined = this.defined(read.value as JsonObject, context, [...context.path])
      if ('leftOut' in defined) return leftOut(defined.leftOut)
      if ('error' in defined) return { element: generic(child, refOf(thing), [defined.error]) }
      // a child is an object (DS-23.7): an output that is a path has no place there
      if (!isObject(defined.output)) return { element: generic(child, refOf(thing), [refusal('not_valid', 'DS-26.5', [...context.path], { reason: 'a child is an object' })]) }
      const layer = given[nearest] as Layer
      layers = given.map((one, index) => (index === nearest ? { ...layer, children: { ...layer.children, [child]: defined.output } } : one))
    }
    let { layers: own, extends: extended } = this.childLayers(layers, child, named)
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
    // a router names what it shows by core:data-neuron-id, which it reads as @of (DS-23.32)
    if (this.implementsUi(ui, 'core:ui-router')) own = own.map(routedLayer)
    const of = own.find((layer) => Object.hasOwn(layer.attributes, '@of'))
    if (of === undefined) return this.build(ui, own, [], thing, context, label)
    const reached = await this.of(of, context)
    if ('element' in reached) return reached
    const rest = own.map(withoutOf)
    if (this.implementsUi(ui, 'core:ui-router')) {
      // the content of an app is not asked of its @of: its own part asks what it shows for @ui (DS-23.32)
      return reached.thing === null ? this.contentWithout(ui, rest, thing, context) : this.build(ui, rest, [], reached.thing, context, label)
    }
    // a @of that stops before it reaches anything leaves the element out (DS-23.16); what it reaches is asked for its own
    // core:ui, and drawn by the entry for any other UI (DS-23.17)
    if (reached.thing === null) return leftOut(null)
    return ui === 'core:ui' ? this.ask(reached.thing, ui, rest, context, label) : this.build(ui, rest, [], reached.thing, context, label)
  }

  /** What the `@of` of a layer reaches, from where the layer's paths start (DS-23.14, DS-23.16, DS-23.25). */
  private async of(layer: Layer, context: Context): Promise<{ thing: Thing | null } | { element: Element }> {
    this.ui.count(context.budget)
    const key = context.path.at(-1) ?? null
    const source = layer.attributes['@of'] as Json
    if (isQueryValue(source)) {
      // a query goes wherever a list does, bound where it is written (DS-25.14, DS-25.7)
      const scope = new Map(layer.scope ?? [])
      scope.set('@search', { kind: 'value', value: this.search, type: 'core:string', declaration: { '@extends': 'core:string' } })
      const bound = await bindQuery(this.ui, source, layer.start, scope, context.budget)
      if (!bound.ok) return { element: generic(key, refOf(layer.start), bound.refusals.map((one) => ({ ...one, at: [...context.path, '@of', ...one.at] }))) }
      return { thing: { kind: 'value', value: bound.value as unknown as Json, type: 'core:query', declaration: { '@extends': 'core:query' } } }
    }
    // a router given an id as it is shows that neuron
    if (typeof source === 'string' && (idForm(source) === 'data' || isLocalId(source))) return { thing: (await this.ui.neuron(source)) ?? null }
    const path = sourcePath(source)
    if (path === undefined) return { element: generic(key, refOf(layer.start), [refusal('not_valid', 'DS-23.25', [...context.path, '@of'], { type: 'core:source' })]) }
    const reached = await this.ui.reach(layer.start, path, context.budget, layer.scope)
    if (!reached.ok) return { element: generic(key, refOf(layer.start), reached.refusals.map((one) => ({ ...one, at: [...context.path, '@of', ...one.at] }))) }
    // a router's path gives the id of the neuron it shows (DS-23.32)
    const value = reached.value
    if (routed.has(layer) && value?.kind === 'value') return { thing: typeof value.value === 'string' && (idForm(value.value) === 'data' || isLocalId(value.value)) ? ((await this.ui.neuron(value.value)) ?? null) : null }
    return { thing: value }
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
      // an event set to null is none: a layer above takes away the one below (DS-23.13)
      if (value === null) return { value: null }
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
      // made inside a workspace, it runs within it (DS-29.14)
      const workspace: JsonObject = this.ui.workspace === undefined ? {} : { '@workspace': this.ui.workspace }
      return { value: { '@run': value, '@on': boundJson(layer.start), '@names': names, '@fill': boundJson(innermost === undefined ? (shows ?? null) : innermost), ...workspace } }
    } else if (chain.includes('core:branches')) {
      // never a template: kept as written, and read at each node (DS-23.23, DS-23.9)
      result = value
    } else if (typeof value === 'string') {
      const parts = parseTemplate(value)
      if (!parts.ok) return { refusals: [refusal('not_valid', 'DS-16.19', [], { type: 'core:string-template', reason: parts.reason })] }
      const [only] = parts.value
      const alone = parts.value.length === 1 && only?.kind === 'path'
      if (alone && !chain.includes('core:string')) {
        const reached = await this.ui.reach(layer.start, only.path, budget, layer.scope)
        if (!reached.ok) return reached
        result = jsonOf(reached.value)
      } else if (alone && declaration['@nullable'] === true && (await this.reachesNull(layer, only.path, budget))) {
        // DS-23.10: a nullable text that one path gives is null when the path reaches nothing, not empty text
        result = null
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

  /** Whether a path reaches nothing: a `null`, or no value at all. */
  private async reachesNull(layer: Layer, path: string, budget: Budget): Promise<boolean> {
    const reached = await this.ui.reach(layer.start, path, budget, layer.scope)
    return reached.ok && (reached.value === null || (reached.value.kind === 'value' && reached.value.value === null))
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

/** The layers of routers: what their @of gives is an id, of the neuron they show. */
const routed = new WeakSet<object>()

/** A layer of a router, its core:data-neuron-id read as @of (DS-23.32): a key that is no attribute (DS-23.7). */
function routedLayer(layer: Layer): Layer {
  // a router's @of gives the id of the neuron it shows
  if (Object.hasOwn(layer.attributes, '@of')) {
    routed.add(layer)
    return layer
  }
  if (!Object.hasOwn(layer.children, 'core:data-neuron-id')) return layer
  const { 'core:data-neuron-id': target, ...children } = layer.children
  const made: Layer = { ...layer, children, attributes: { ...layer.attributes, '@of': target as Json } }
  routed.add(made)
  return made
}
