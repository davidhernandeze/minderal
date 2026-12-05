import type { Address, Core, Element, Json, Size } from '@minderal/core'
import { brief, isObject } from './json.js'
import { explainRefusal, type ExplainedRefusal } from './refusals.js'

export interface PreviewOptions {
  /** The space it is drawn for, in rem (DS-23.40). */
  readonly size?: Size
  /** The UI key (`core:ui` by default). */
  readonly key?: string
  /** At most this many lines; the rest is cut. */
  readonly maxLines?: number
  /** How many routers, lists and trees inside one another it opens. */
  readonly follow?: number
  /** Items shown per list or tree level. */
  readonly items?: number
}

/** An element that reported what it left out, or that failed (DS-23.10–23.13). */
export interface UiProblem {
  readonly kind: 'left_out' | 'error'
  /** The neuron it shows, or null for a value. */
  readonly thing: string | null
  readonly ui: string | null
  /** Keys from the part's root to the element. */
  readonly path: string
  readonly refusals: readonly ExplainedRefusal[]
}

export interface PreviewResult {
  readonly text: string
  readonly lines: number
  readonly truncated: boolean
  readonly problems: readonly UiProblem[]
}

/** Attributes that only place or color an element: never shown. */
const LAYOUT = new Set([
  '@x_slots', '@y_slots', '@gap', '@padding', '@align_x', '@align_y', '@invert_x_direction', '@invert_y_direction', '@scroll_x', '@scroll_y',
  '@scrollbar_hidden', '@resizable', '@x_fixed_slots', '@y_fixed_slots', '@x_size', '@y_size', '@width', '@height', '@x', '@y', '@order',
  '@hidden', '@color', '@background', '@font_size', '@font_weight', '@severity', '@tab_max_width', '@page_size',
])

const DEFAULT_SIZE: Size = { width: 60, height: 40 }

/**
 * What a neuron's UI shows, as indented text: one line per element that shows something (layout grids are folded
 * away), with what it edits, what a click does, and every element that left something out or failed. Routers, lists
 * and trees are opened `follow` levels deep, `items` items each. With no target, the app neuron's UI.
 */
export async function preview(core: Core, target?: string, options: PreviewOptions = {}): Promise<PreviewResult> {
  const size = options.size ?? DEFAULT_SIZE
  const walker = new Walker(core, size, options.maxLines ?? 200, options.items ?? 5)
  const part = target === undefined ? await core.ui.app(size) : await core.ui.element(target, options.key ?? 'core:ui', size)
  await walker.element(part.element, 0, null, '', options.follow ?? 3)
  return { text: walker.lines.join('\n'), lines: walker.lines.length, truncated: walker.truncated, problems: walker.problems }
}

class Walker {
  readonly lines: string[] = []
  readonly problems: UiProblem[] = []
  truncated = false

  constructor(
    private readonly core: Core,
    private readonly size: Size,
    private readonly maxLines: number,
    private readonly itemLimit: number,
  ) {}

  private push(depth: number, text: string): boolean {
    if (this.lines.length >= this.maxLines) {
      this.truncated = true
      return false
    }
    this.lines.push(`${'  '.repeat(depth)}${text}`)
    return true
  }

  async element(element: Element, depth: number, parentThing: string | null, path: string, follow: number): Promise<void> {
    if (this.truncated) return
    const here = path === '' ? (element.key ?? '') : `${path}/${element.key ?? ''}`
    const thing = element.thing?.kind === 'neuron' ? element.thing.id : null
    let level = depth
    // a part of another neuron starts here: say which, unless it is UI state of this device (local:)
    if (thing !== null && thing !== parentThing && !thing.startsWith('local:') && parentThing !== null) {
      if (!this.push(level, `▸ ${thing}`)) return
      level += 1
    }
    this.record(element, thing, here)
    // UI state of this device (panes, tabs: local neurons, DS-29.16) is frame, not app
    const shown = thing !== null && thing.startsWith('local:') && element.left_out.length === 0 && element.error === null ? null : describe(element)
    if (shown !== null) {
      if (!this.push(level, shown)) return
      level += 1
    }
    for (const child of element.children) await this.element(child, level, thing ?? parentThing, here, follow)
    if (element.content !== undefined && follow > 0) await this.content(element.content, level, thing ?? parentThing, follow - 1)
    if (element.items !== undefined && follow > 0) await this.items(element.items.address, level, thing ?? parentThing, follow - 1)
    if (element.node !== undefined && !element.node.leaf && follow > 0) await this.items(element.node.branches, level, thing ?? parentThing, follow - 1)
  }

  private record(element: Element, thing: string | null, path: string): void {
    if (element.left_out.length > 0) this.problems.push({ kind: 'left_out', thing, ui: element.ui, path, refusals: element.left_out.map((one) => explainRefusal(one)) })
    if (element.error !== null && element.error.length > 0) this.problems.push({ kind: 'error', thing, ui: element.ui, path, refusals: element.error.map((one) => explainRefusal(one)) })
  }

  private async content(address: Address, depth: number, parentThing: string | null, follow: number): Promise<void> {
    try {
      const part = await this.core.ui.content(address, null, this.size)
      await this.element(part.element, depth, parentThing, '', follow)
    } catch (error) {
      this.push(depth, `✖ content: ${(error as Error).message}`)
    }
  }

  private async items(address: Address, depth: number, parentThing: string | null, follow: number): Promise<void> {
    try {
      const page = await this.core.ui.items(address, { limit: this.itemLimit }, this.size)
      if (page.error !== null) {
        this.record(page.error, null, 'items')
        this.push(depth, `✖ items: ${describe(page.error) ?? 'error'}`)
      }
      if (page.items.length === 0 && page.error === null) this.push(depth, '(no items)')
      for (const item of page.items) {
        const thing = item.element.thing?.kind === 'neuron' ? item.element.thing.id : null
        if (!this.push(depth, thing === null ? '-' : `- ${thing}`)) return
        await this.element(item.element, depth + 1, thing ?? parentThing, '', follow)
      }
      const flags = [page.next !== null ? 'more items' : '', page.missed ? 'some values outdated' : '', page.behind ? 'rows still being composed' : ''].filter((one) => one !== '')
      if (flags.length > 0) this.push(depth, `… ${flags.join(', ')}`)
    } catch (error) {
      this.push(depth, `✖ items: ${(error as Error).message}`)
    }
  }
}

/** One line for an element that shows something; null for a layout grid with nothing of its own. */
function describe(element: Element): string | null {
  const ui = element.ui ?? '(none)'
  const attributes = element.attributes
  const problems = [
    element.left_out.length > 0 ? `⚠ left out: ${element.left_out.map((one) => `${one.code} (${one.rule})`).join('; ')}` : '',
    element.error !== null && element.error.length > 0 ? `✖ ${element.error.map((one) => `${one.code} (${one.rule})${one.at.length === 0 ? '' : ` at ${one.at.join('.')}`}`).join('; ')}` : '',
    element.missing !== undefined && element.missing.length > 0 ? `✖ missing ${element.missing.map((one) => one.id).join(', ')}` : '',
  ].filter((one) => one !== '')
  const own = Object.entries(attributes).filter(([key, value]) => !LAYOUT.has(key) && value !== null && value !== false && !(typeof value === 'string' && value === ''))
  if (ui === 'core:ui-grid' && problems.length === 0 && own.length === 0) return null
  const parts: string[] = [ui.replace(/^core:ui-/, '')]
  if (element.label !== undefined) parts.push(`"${element.label}"`)
  for (const key of ['@text', '@title', '@value', '@placeholder', '@icon']) {
    const value = attributes[key]
    if (value === undefined || value === null || value === '' || (key === '@placeholder' && (attributes['@text'] || attributes['@value'] !== undefined))) continue
    parts.push(key === '@icon' ? `[${String(value)}]` : key === '@placeholder' ? `(${brief(value, 40)})` : brief(value, 60))
  }
  if (element.edits !== undefined) parts.push(`✎ ${element.edits.field}${element.edits.local === true ? ' (local)' : ''}${element.thing?.kind === 'neuron' && element.thing.id === element.edits.neuron ? '' : ` of ${element.edits.neuron}`}`)
  const click = clickOf(attributes['@click'])
  if (click !== null) parts.push(click)
  if (attributes['@disabled'] === true) parts.push('(disabled)')
  if (element.items !== undefined && element.items.columns !== undefined) parts.push(`columns: ${element.items.columns.map((column) => column.header ?? column.key).join(' | ')}`)
  if (element.thing?.kind === 'value' && ui !== 'core:ui-grid') parts.push(`of ${element.thing.type}`)
  return [...parts, ...problems].join(' ')
}

function clickOf(click: Json | undefined): string | null {
  if (!isObject(click)) return null
  if (typeof click['@open'] === 'string') return `→ open ${click['@open']}`
  const step = click['@run']
  if (typeof step === 'string') return `→ run ${step}`
  if (isObject(step)) return `→ run ${typeof step['@extends'] === 'string' ? step['@extends'] : 'steps'}`
  if (Array.isArray(step)) return `→ run ${step.length} steps`
  return '→ click'
}
