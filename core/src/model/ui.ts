import { TAKES_CHILDREN } from '../library/definitions/ui.js'
import { sourcePath } from '../library/code/ui.js'
import type { Json, JsonObject } from '../neurons/format.js'
import { idForm } from '../neurons/ids.js'
import { isMemberName } from '../neurons/names.js'
import { refusal, type Refusal } from '../neurons/refusals.js'
import { byCodePoint } from '../library/Library.js'
import { Lists, type PageRequest } from './lists.js'
import { labelOf, parseTemplate } from './paths.js'
import { Budget, Reading, type Scope, type Thing } from './represent.js'
import { chainOf, type Missing } from './resolve.js'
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

/** One step of an address: a child by its key, an item of a list, or the content of an app with what is open. */
export type AddressStep = { readonly child: string } | { readonly item: string } | { readonly content: string | null }

/** Where a part starts: a thing converted to a UI key, then the steps that lead to the part. */
export interface Address {
  readonly thing: ThingRef
  readonly key: string
  readonly steps: readonly AddressStep[]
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
  readonly items?: ItemsOf
  /** For `core:ui-content`: the part that shows what is open, with null for nothing open (DS-23.32). */
  readonly content?: Address
}

/** The neurons a part read, and the parents whose children it read: what makes it change (UI-4.4). */
export interface Reads {
  readonly neurons: readonly string[]
  readonly parents: readonly string[]
}

export interface Part {
  readonly element: Element
  readonly address: Address
}

/** The step budget of one part (DS-23.29). */
export const UI_BUDGET = 10_000
/** How deep the children of one element go, and how many an entry holds at each level (DS-23.29). */
export const MAX_DEPTH = 16
export const MAX_CHILDREN = 256
/** How many parts may be inside one another (DS-23.30). */
export const MAX_NESTED = 32

const isObject = (value: unknown): value is JsonObject => value !== null && typeof value === 'object' && !Array.isArray(value)

/** Keys of an entry, a child or the root of a UI definition that are neither attributes nor children. */
const STRUCTURE = new Set(['@extends', '@children', '@fixed_children', '@to'])

/** A layer (DS-23.13): attributes and children, and where the paths of its values start (DS-23.14). */
interface Layer {
  readonly attributes: JsonObject
  readonly children: JsonObject
  readonly start: Thing
  readonly scope: Scope
  /** Layer 1 of an element that another UI answered: undeclared keys are dropped without a report (DS-23.17). */
  readonly quiet: boolean
}

/** What a list or a table needs to give its items later (DS-23.30). */
interface ListContext {
  readonly kind: 'list'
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
  readonly of: Thing | null
  readonly ui: string
  readonly asking: readonly string[]
}

type Captured = ListContext | ContentContext

interface Context {
  readonly budget: Budget
  readonly asking: string[]
  readonly path: string[]
  readonly address: Address
  /** The child path whose list or content to capture, joined by `/`, when the part is evaluated to reach one. */
  readonly target: string | undefined
  captured: Captured | undefined
}

/** What building an element gives: the element, or nothing, with the report of why when there is one. */
type Built = { readonly element: Element } | { readonly leftOut: Refusal | null }

const leftOut = (report: Refusal | null): Built => ({ leftOut: report })

class Stop extends Error {}

export class Elements {
  private readonly ui: Reading

  constructor(reading: Reading) {
    this.ui = reading
  }

  /** The part at an address (DS-23.30). */
  async part(address: Address): Promise<Element> {
    // a custom UI named only by the address is read into the reading, as definitions its neurons name are
    if (idForm(address.key) === 'def') await this.ui.stored(address.key)
    const boundary = lastBoundary(address.steps)
    if (boundary === -1) {
      const thing = await this.thingOf(address.thing)
      return this.run(address, [], async (context) => {
        if (thing === null) return generic(null, address.thing, [refusal('nothing_there', 'DS-23.16', [], { thing: address.thing })])
        return this.root(thing, address.key, context)
      })
    }
    const step = address.steps[boundary] as AddressStep
    const captured = await this.capture(address, boundary)
    if ('error' in captured) return captured.error
    if ('item' in step) {
      if (captured.context.kind !== 'list') return generic(null, null, [refusal('not_valid', 'DS-23.30', [], { reason: 'no list there' })])
      return this.item(captured.context, step.item, address)
    }
    if ('content' in step) {
      if (captured.context.kind !== 'content') return generic(null, null, [refusal('not_valid', 'DS-23.30', [], { reason: 'no content there' })])
      return this.content(captured.context, step.content, address)
    }
    return generic(null, null, [refusal('not_valid', 'DS-23.30', [], { reason: 'an address ends at a part' })])
  }

  /** A page of the items of the list or table at an address (DS-23.20, DS-23.21), each a part (DS-23.30). */
  async items(address: Address, request: PageRequest): Promise<{ items: Part[]; next: string | null; previous: string | null } | { error: Element }> {
    if (idForm(address.key) === 'def') await this.ui.stored(address.key)
    const captured = await this.capture(address, address.steps.length)
    if ('error' in captured) return captured
    const context = captured.context
    if (context.kind !== 'list') return { error: generic(null, null, [refusal('not_valid', 'DS-23.30', [], { reason: 'no list there' })]) }
    const page = await this.itemPage(context.thing, request)
    const items: Part[] = []
    for (const id of page.ids) {
      const itemAddress: Address = { ...address, steps: [...address.steps, { item: id }] }
      items.push({ address: itemAddress, element: await this.item(context, id, itemAddress) })
    }
    return { items, next: page.next, previous: page.previous }
  }

  /** Evaluates the part that holds the list or content at an address, to take its context (DS-23.30). */
  private async capture(address: Address, end: number): Promise<{ context: Captured } | { error: Element }> {
    const start = lastBoundary(address.steps.slice(0, end))
    const holder: Address = { ...address, steps: address.steps.slice(0, start + 1) }
    const target = address.steps.slice(start + 1, end)
    if (!target.every((step) => 'child' in step)) return { error: generic(null, null, [refusal('not_valid', 'DS-23.30', [], { reason: 'an address ends at a part' })]) }
    if (address.steps.filter((step) => !('child' in step)).length > MAX_NESTED) {
      return { error: generic(null, null, [refusal('too_deep', 'DS-23.30', [], { limit: MAX_NESTED })]) }
    }
    const path = target.map((step) => (step as { child: string }).child).join('/')
    let captured: Captured | undefined
    const evaluate = async (context: Context): Promise<Element> => {
      const thing = start === -1 ? await this.thingOf(address.thing) : undefined
      if (start === -1) {
        if (thing === null || thing === undefined) return generic(null, address.thing, [refusal('nothing_there', 'DS-23.16', [], { thing: address.thing })])
        return this.root(thing, address.key, context)
      }
      return this.part(holder)
    }
    if (start === -1) {
      const element = await this.run(holder, [], evaluate, path, (found) => (captured = found))
      if (captured === undefined) return { error: element.error === null ? generic(null, null, [refusal('not_valid', 'DS-23.30', [], { reason: 'nothing at that address' })]) : element }
      return { context: captured }
    }
    // the holder is an item or a content: evaluate it again, capturing inside it
    const step = address.steps[start] as AddressStep
    const outer = await this.capture(address, start)
    if ('error' in outer) return outer
    const element = await this.run(holder, outer.context.asking, async (context) => {
      if ('item' in step && outer.context.kind === 'list') return this.itemElement(outer.context, step.item, context)
      if ('content' in step && outer.context.kind === 'content') return this.contentElement(outer.context, step.content, context)
      return generic(null, null, [refusal('not_valid', 'DS-23.30', [], { reason: 'an address ends at a part' })])
    }, path, (found) => (captured = found))
    if (captured === undefined) return { error: element.error === null ? generic(null, null, [refusal('not_valid', 'DS-23.30', [], { reason: 'nothing at that address' })]) : element }
    return { context: captured }
  }

  /** One item of a list, as a part with a budget of its own (DS-23.30). */
  private async item(context: ListContext, id: string, address: Address): Promise<Element> {
    return this.run(address, context.asking, async (inner) => this.itemElement(context, id, inner))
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

  /** The content of an app: what is open, or the thing of `@of` (DS-23.32). */
  private async content(context: ContentContext, open: string | null, address: Address): Promise<Element> {
    return this.run(address, context.asking, async (inner) => this.contentElement(context, open, inner))
  }

  private async contentElement(context: ContentContext, open: string | null, inner: Context): Promise<Element> {
    const thing = open === null ? context.of : ((await this.ui.neuron(open)) ?? null)
    if (thing === null) {
      return open === null ? generic(null, null, [refusal('nothing_there', 'DS-23.32', [], { reason: 'nothing open' })]) : generic(null, { kind: 'neuron', id: open }, [refusal('nothing_there', 'DS-23.32', [], { id: open })])
    }
    return this.root(thing, context.ui, inner)
  }

  /** Runs one part with its own budget (DS-23.29, DS-23.30): running out of it is an error in the whole part. */
  private async run(address: Address, asking: readonly string[], evaluate: (context: Context) => Promise<Element>, target?: string, found?: (captured: Captured) => void): Promise<Element> {
    const context: Context = { budget: new Budget(UI_BUDGET), asking: [...asking], path: [], address, target, captured: undefined }
    // more than 32 parts inside one another is an error (DS-23.30)
    if (address.steps.filter((step) => !('child' in step)).length > MAX_NESTED) return generic(null, address.thing, [refusal('too_deep', 'DS-23.30', [], { limit: MAX_NESTED })])
    try {
      const element = await evaluate(context)
      if (context.captured !== undefined) found?.(context.captured)
      return element
    } catch (error) {
      if (Reading.outOfBudget(error)) return generic(null, address.thing, [refusal('too_many_steps', 'DS-23.29', [], { limit: UI_BUDGET })])
      if (error instanceof Stop) return generic(null, address.thing, [refusal('too_deep', 'DS-23.29', [], { limit: MAX_DEPTH })])
      throw error
    }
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
      let found = this.entries(thing, key)
      while (found === undefined && !custom) {
        if (answering === 'core:ui') return { element: generic(context.path.at(-1) ?? null, refOf(thing), [refusal('not_valid', 'DS-16.15', [], { key, reason: 'no such key' })]) }
        const parent = this.extendsOf(answering)
        if (parent === undefined) return { element: generic(context.path.at(-1) ?? null, refOf(thing), [refusal('missing_definition', 'DS-23.17', [], { id: answering })]) }
        answering = parent
        found = this.entries(thing, answering)
      }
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
    const cut = path.lastIndexOf('.')
    const last = cut === -1 ? path : path.slice(cut + 1)
    const prefix = cut === -1 ? '' : path.slice(0, cut)
    const at = context.path.at(-1) ?? null
    if (!this.ui.isUi(last) || !this.implementsUi(last, key)) return { element: generic(at, refOf(thing), [refusal('not_valid', 'DS-23.6', [], { path, key })]) }
    let target: Thing | null = thing
    if (prefix !== '' && prefix !== '@') {
      const reached = await this.ui.reach(thing, prefix, context.budget)
      if (!reached.ok) return { element: generic(at, refOf(thing), reached.refusals) }
      target = reached.value
    }
    if (target === null) return leftOut(null)
    return this.ask(target, last, layer1.map((layer) => ({ ...layer, quiet: true })), context, label)
  }

  /**
   * The entries of a thing under a key (DS-23.13, layer 2): its own, then those of its chain, nearest
   * first. Objects add up; a path counts only when no nearer one is an object; `null` and a path after an
   * object end them. Undefined when it has none.
   */
  private entries(thing: Thing, key: string): { objects: { layer: Layer; extends: string | undefined }[] } | { path: string } | undefined {
    const objects: { layer: Layer; extends: string | undefined }[] = []
    for (const entry of this.entriesOf(thing, key)) {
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
      const isDefinition = idForm(thing.id) !== 'data'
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
  private async build(ui: string, layer1: readonly Layer[], layer2: readonly Layer[], thing: Thing, context: Context, label: string | null): Promise<Built> {
    this.ui.count(context.budget)
    const key = context.path.at(-1) ?? null
    const chain = chainOf(this.ui.snapshot, ui)
    if (!chain.ok || !chain.chain.includes('core:ui')) {
      return { element: generic(key, refOf(thing), [refusal(chain.ok ? 'not_valid' : 'missing_definition', 'DS-23.4', [], { id: ui })]) }
    }
    const uiChain = chain.chain.slice(0, chain.chain.indexOf('core:inline'))
    const layer3 = uiChain.map((id) => rootLayer(this.ui.snapshot.storedForm(id) ?? {}, thing))
    const layers = [...layer1, ...layer2, ...layer3]
    const declared = this.attributesOf(uiChain)
    const reports: Refusal[] = []
    for (const layer of layers) {
      for (const name of Object.keys(layer.attributes)) {
        // an attribute its UI definition does not declare is left out, and reported (DS-23.11)
        if (!declared.has(name) && !layer.quiet) reports.push(refusal('unknown_key', 'DS-23.11', [...context.path, name], { key: name, ui }))
      }
    }
    const attributes: Record<string, Json> = {}
    for (const [name, declaration] of declared) {
      if (name === '@of') continue
      const layer = layers.find((one) => Object.hasOwn(one.attributes, name))
      let value: Json
      if (layer !== undefined) {
        this.ui.count(context.budget)
        const evaluated = await this.attribute(layer.attributes[name] as Json, declaration, layer, context.budget)
        // a refused value, or an error in one attribute, shows the generic element in place of this one (DS-23.12)
        if ('refusals' in evaluated) return { element: generic(key, refOf(thing), evaluated.refusals.map((one) => ({ ...one, at: [...context.path, name, ...one.at] }))) }
        value = evaluated.value
      } else if (Object.hasOwn(declaration, '@default')) value = declaration['@default'] as Json
      else value = null
      // a required attribute that is missing or null leaves the element out (DS-23.10)
      if (value === null && declaration['@nullable'] !== true) return leftOut(refusal('required', 'DS-23.10', [...context.path, name], { field: name, ui }))
      attributes[name] = value
    }
    if (attributes['@hidden'] === true) return leftOut(null)

    const isList = uiChain.includes('core:ui-list') || uiChain.includes('core:ui-table')
    const takes = uiChain.some((id) => TAKES_CHILDREN.has(id))
    const element: { -readonly [K in keyof Element]: Element[K] } = { key, ui, chain: uiChain, attributes, children: [], thing: refOf(thing), left_out: reports, error: null }
    if (label !== null) element.label = label

    if (isList) return this.list(element, uiChain, layers, thing, context)
    if (uiChain.includes('core:ui-content')) {
      // the content is a part of its own (DS-23.30); with nothing open it shows the thing of @of (DS-23.32)
      if (context.target === context.path.join('/')) context.captured = { kind: 'content', of: thing, ui: attributes['@ui'] as string, asking: [...context.asking] }
      element.content = { ...context.address, steps: [...context.address.steps, ...context.path.map((child) => ({ child })), { content: null }] }
      for (const report of this.childReports(layers, ui, context, () => false)) reports.push(report)
      return { element }
    }
    const all = uiChain.includes('core:ui-form') && thing.kind === 'neuron' ? [...layers, this.formLayer(thing)] : layers
    if (!takes) {
      for (const report of this.childReports(all, ui, context, () => false)) reports.push(report)
      return { element }
    }
    element.children = await this.children(all, thing, context, reports, uiChain.includes('core:ui-form') && thing.kind === 'neuron' ? thing : undefined)
    return { element }
  }

  /** A list or a table (DS-23.20, DS-23.21): it takes only the child its items take as layer 1. */
  private async list(element: { -readonly [K in keyof Element]: Element[K] }, uiChain: readonly string[], layers: readonly Layer[], thing: Thing, context: Context): Promise<Built> {
    const itemsUi = element.attributes['@items_ui'] as string
    const each = (element.attributes['@each'] as string | null) ?? null
    const reports = element.left_out as Refusal[]
    for (const report of this.childReports(layers, element.ui as string, context, (child) => child === itemsUi)) reports.push(report)
    const isListThing = (thing.kind === 'neuron' && Lists.isList(thing)) || (thing.kind === 'value' && Array.isArray(thing.value))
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
    if (context.target === context.path.join('/')) context.captured = { kind: 'list', thing, itemsUi, each, itemLayers, columns, asking: [...context.asking] }
    const address: Address = { ...context.address, steps: [...context.address.steps, ...context.path.map((child) => ({ child }))] }
    const pageSize = typeof element.attributes['@page_size'] === 'number' ? element.attributes['@page_size'] : 50
    element.items = columns === undefined ? { address, page_size: pageSize } : { address, page_size: pageSize, columns }
    return { element }
  }

  /** The farthest layer of a form: a child for each author field, named as the field (DS-23.28). */
  private formLayer(thing: Thing & { kind: 'neuron' }): Layer {
    const children: Record<string, Json> = {}
    for (const field of thing.judged.fields.values()) {
      if (field.name.startsWith('@') || (field.kind !== 'inline' && field.kind !== 'relation')) continue
      children[field.name] = { '@extends': field.kind === 'inline' ? 'core:ui-input' : 'core:ui-row', '@of': `\${${field.name}}` }
    }
    return { attributes: {}, children, start: thing, scope: new Map(), quiet: false }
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
  private childLayers(layers: readonly Layer[], child: string, named: boolean): { layers: Layer[]; extends: string | undefined } {
    const found: Layer[] = []
    let nearest: string | undefined
    for (const layer of layers) {
      if (!Object.hasOwn(layer.children, child)) continue
      const value = layer.children[child]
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
    if (context.path.length >= MAX_DEPTH) throw new Stop()
    const built: Element[] = []
    for (const child of keys) {
      context.path.push(child)
      try {
        const field = form?.judged.fields.get(child)
        const label = field !== undefined && !child.startsWith('@') ? labelOf(child, field.declaration) : null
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
  private async child(child: string, layers: readonly Layer[], thing: Thing, context: Context, label: string | null): Promise<Built> {
    const named = isMemberName(child)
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
    const path = sourcePath(layer.attributes['@of'] as Json)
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
  private async attribute(value: Json, declaration: JsonObject, layer: Layer, budget: Budget): Promise<{ value: Json } | { refusals: readonly Refusal[] }> {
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
  private async itemPage(list: Thing, request: PageRequest): Promise<{ ids: string[]; next: string | null; previous: string | null }> {
    const limit = Math.max(1, Math.min(request.limit ?? 50, 1000))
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
    if (list.kind === 'neuron') return (await this.ui.neuron(id)) ?? null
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
  return { attributes, children, start, scope, quiet: false }
}

/** Keys that `core:neuron` and `core:def` declare: what the root of a UI definition holds besides attributes (DS-23.3). */
const DEFINITION_KEYS = new Set(['_id', '_rev', '@extends', '@fields', '@to', '@functions', '@indexed_by', '@created_at', '@deleted_at', '@parent', '@position', '@logs', '@name', '@description', '@unique', '@from', '@children', '@fixed_children'])

/** The root of a UI definition as layer 3 (DS-23.3, DS-23.14): its attributes, its `@children`, read from the thing shown. */
function rootLayer(definition: JsonObject, thing: Thing): Layer {
  const attributes: Record<string, Json> = {}
  for (const [key, value] of Object.entries(definition)) if (key.startsWith('@') && !DEFINITION_KEYS.has(key)) attributes[key] = value as Json
  const children = isObject(definition['@children']) ? definition['@children'] : {}
  return { attributes, children, start: thing, scope: new Map(), quiet: false }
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
function jsonOf(thing: Thing | null): Json {
  if (thing === null) return null
  return thing.kind === 'neuron' ? thing.id : thing.value
}

function orderOf(element: Element): number {
  const order = element.attributes['@order']
  return typeof order === 'number' ? order : 0
}
