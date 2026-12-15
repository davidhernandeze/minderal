import type { Json, JsonObject } from '../neurons/format.js'
import { refusal, type PathStep, type Refusal } from '../neurons/refusals.js'
import type { Primitives } from '../parsing/primitives.js'
import { canonicalJson } from '../util/canonicalJson.js'
import { singletonId } from '../neurons/ids.js'
import { compareCodePoints } from '../util/unicode.js'
import { EMOJI_ICONS, fieldEditor, smallLabel } from '../library/definitions/ui.js'
import { chainOf, type Field, type Resolved } from './resolve.js'
import type { Snapshot } from './Snapshot.js'

/**
 * Definers (dataset.md §26): a definition made from a few parameters. A definer value means its output, where it stands
 * (DS-26.4): its output template with `${@params.<name>}` replaced, or what a core definer's code gives.
 * `core:define-ui-responsive`, which reads the space where it stands, is evaluated by the elements (`ui.ts`).
 */

/** How many definer values MAY be inside one another (DS-26.5). */
export const MAX_DEFINERS = 8

/** What reading definers needs: the copy's definitions, resolved, and how values are parsed. */
export interface DefinerContext {
  readonly snapshot: Snapshot
  resolve(id: string): Resolved | undefined
  readonly primitives: Primitives
}

const isObject = (value: unknown): value is JsonObject => value !== null && typeof value === 'object' && !Array.isArray(value)
const PARAM = /\$\{@params\.([a-z][a-z0-9_]*)\}/g
const SOLE_PARAM = /^\$\{@params\.([a-z][a-z0-9_]*)\}$/
/** A value that is exactly one path, as a parameter that is bound where the output stands. */
const SOLE_PATH = /^\$\{[^${}]+\}$/

/** Whether a value is a definer value: an object whose `@extends` implements `core:define` (DS-26.3). */
export function isDefinerValue(snapshot: Snapshot, value: unknown): value is JsonObject {
  if (!isObject(value) || typeof value['@extends'] !== 'string') return false
  const chain = chainOf(snapshot, value['@extends'])
  return chain.ok && chain.chain.includes('core:define')
}

/** Whether a definer reads the space where it stands (DS-26.11): its output holds for one space only. */
export function readsSpace(snapshot: Snapshot, definer: string): boolean {
  const chain = chainOf(snapshot, definer)
  return chain.ok && chain.chain.includes('core:define-ui-responsive')
}

/**
 * The key of a definer's `@to` that a value of `wanted` is read from (DS-26.3): `wanted` itself, or the one key that
 * implements it. None, or several and not `wanted`, is an error.
 */
export function definedKey(context: DefinerContext, definer: string, wanted: string): string | Refusal {
  const keys = [...templatesOf(context, definer).keys()]
  if (keys.includes(wanted)) return wanted
  const implementing = keys.filter((key) => {
    const chain = chainOf(context.snapshot, key)
    return chain.ok && chain.chain.includes(wanted)
  })
  if (implementing.length === 1) return implementing[0] as string
  return refusal('not_valid', 'DS-26.3', [], { definer, wanted, reason: implementing.length === 0 ? 'it defines nothing that implements it' : 'it defines several that implement it' })
}

/**
 * What a definer defines (DS-26.2): the keys of the `@to` of its chain down to `core:define`, the nearest winning, each
 * with its output template. What `core:neuron` gives every neuron is not defined by a definer.
 */
export function templatesOf(context: DefinerContext, definer: string): Map<string, Json> {
  const chain = chainOf(context.snapshot, definer)
  const members = chain.ok ? chain.chain.slice(0, chain.chain.indexOf('core:define') + 1) : []
  const templates = new Map<string, Json>()
  for (const id of members) {
    const to = context.snapshot.storedForm(id)?.['@to']
    if (!isObject(to)) continue
    for (const [key, template] of Object.entries(to)) if (!templates.has(key)) templates.set(key, template as Json)
  }
  return templates
}

/** The parameters of a definer: its fields from `core:define` down, with their defaults (DS-26.1, DS-26.9). */
export function parametersOf(context: DefinerContext, definer: string): Map<string, Field> {
  return new Map([...(context.resolve(definer)?.fields ?? new Map<string, Field>())].filter(([, field]) => field.declaredBy !== 'core:neuron'))
}

/**
 * The parameter values of a definer value (DS-26.3, DS-26.4): each it sets, parsed into its declaration, or its
 * default. A parameter it does not declare, a value refused, or a required one unset, is a refusal.
 */
export function parameterValues(context: DefinerContext, value: JsonObject, at: readonly PathStep[] = []): { values: Map<string, Json> } | { refusals: Refusal[] } {
  const definer = value['@extends'] as string
  const parameters = parametersOf(context, definer)
  const refusals: Refusal[] = []
  const values = new Map<string, Json>()
  for (const [name, given] of Object.entries(value)) {
    if (name === '@extends') continue
    const parameter = parameters.get(name)
    if (parameter === undefined) {
      refusals.push(refusal('unknown_key', 'DS-26.3', [...at, name], { key: name, definer }))
      continue
    }
    // exactly one ${path} is read where the output stands, not here (DS-26.4)
    if (parameter.kind !== 'inline' || (typeof given === 'string' && SOLE_PATH.test(given))) {
      values.set(name, given as Json)
      continue
    }
    const parsed = context.primitives.parse(given as Json, parameter.declaration)
    if (parsed.ok) values.set(name, parsed.value)
    else refusals.push(...parsed.refusals.map((one) => ({ ...one, at: [...at, name, ...one.at] })))
  }
  for (const [name, parameter] of parameters) {
    if (values.has(name) || Object.hasOwn(value, name)) continue
    const configured = parameter.kind === 'inline' ? context.primitives.configure(parameter.declaration) : undefined
    if (configured?.ok === true && configured.value.default !== undefined) values.set(name, configured.value.default)
    else if (parameter.declaration['@nullable'] === true) values.set(name, null)
    else refusals.push(refusal('required', 'DS-14.15', [...at, name], { field: name }))
  }
  return refusals.length > 0 ? { refusals } : { values }
}

/**
 * The output of a definer value for a value of `wanted` (DS-26.4, DS-26.5), its `@extends` the definition it defines:
 * again and again while the output is itself a definer value, at most 8 deep, and never one that reaches itself.
 * A value of `core:define-ui-responsive` is given back as it is: it reads the space where it stands.
 */
export function output(context: DefinerContext, value: JsonObject, wanted: string, at: readonly PathStep[] = []): { output: Json } | { refusals: Refusal[] } {
  let current: Json = value
  const seen: string[] = []
  for (let depth = 0; isDefinerValue(context.snapshot, current); depth += 1) {
    if (depth >= MAX_DEFINERS) return { refusals: [refusal('too_deep', 'DS-26.5', [...at], { limit: MAX_DEFINERS })] }
    const definer = (current as JsonObject)['@extends'] as string
    if (seen.includes(definer)) return { refusals: [refusal('not_valid', 'DS-13.7', [...at], { reason: 'a definer that reaches itself', definer })] }
    seen.push(definer)
    // a definer that reads the space where it stands is given back: only what shows it evaluates it (DS-26.11)
    if (readsSpace(context.snapshot, definer)) return { output: current }
    const key = definedKey(context, definer, wanted)
    if (typeof key !== 'string') return { refusals: [{ ...key, at: [...at] }] }
    const parameters = parameterValues(context, current as JsonObject, at)
    if ('refusals' in parameters) return parameters
    const code = CODE.get(nearestCode(context, definer) ?? '')
    // code is given the attributes the value sets (DS-26.10), and every parameter; a template reads defaults too (DS-26.4)
    const set = new Map([...parameters.values].filter(([name]) => Object.hasOwn(current as JsonObject, name)))
    const given = code !== undefined ? code(set, parameters.values, context) : substitute(templatesOf(context, definer).get(key) ?? null, parameters.values)
    current = isObject(given) && !isDefinerValue(context.snapshot, given) && !Object.hasOwn(given, '@extends') ? { '@extends': key, ...(given as JsonObject) } : given
  }
  return { output: current }
}

/** The nearest core definer of a definer's chain that gives its output from code. */
function nearestCode(context: DefinerContext, definer: string): string | undefined {
  const chain = chainOf(context.snapshot, definer)
  if (!chain.ok) return undefined
  // a custom definer with a @to of its own gives that template, not its parent's code (DS-26.9)
  for (const id of chain.chain) {
    if (CODE.has(id)) return id
    if (isObject(context.snapshot.storedForm(id)?.['@to'])) return undefined
  }
  return undefined
}

/**
 * An output template with its parameters (DS-26.4): a string that is exactly one `${@params.<name>}` gives the value,
 * whatever its JSON form; a longer one holds its text. Every other part is kept as written.
 */
function substitute(template: Json, parameters: ReadonlyMap<string, Json>): Json {
  if (typeof template === 'string') {
    const sole = SOLE_PARAM.exec(template)
    if (sole !== null) return parameters.get(sole[1] as string) ?? null
    return template.replace(PARAM, (_, name: string) => textOf(parameters.get(name) ?? null))
  }
  if (Array.isArray(template)) return template.map((one) => substitute(one as Json, parameters))
  if (isObject(template)) return Object.fromEntries(Object.entries(template).map(([key, one]) => [key, substitute(one as Json, parameters)]))
  return template
}

function textOf(value: Json): string {
  if (value === null) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return canonicalJson(value)
}

/**
 * DS-26.10: a grid with `@x_slots` 2 and `@y_slots` 2 that holds the cells in `@children`, each with `@x_size` 1,
 * `@y_size` 1 and `@order` 0 to 3 in the order of DS-23.8, and the attributes it was given.
 */
function twoByTwo(parameters: ReadonlyMap<string, Json>): Json {
  const cells = parameters.get('@cells')
  const out: Record<string, Json> = { '@extends': 'core:ui-grid', '@x_slots': 2, '@y_slots': 2 }
  for (const [name, value] of parameters) if (name !== '@cells' && value !== null) out[name] = value
  const children: Record<string, Json> = {}
  if (isObject(cells)) {
    const ordered = Object.entries(cells).sort(([a, one], [b, other]) => orderOf(one as Json) - orderOf(other as Json) || compareCodePoints(a, b))
    for (const [index, [name, cell]] of ordered.entries()) {
      const { '@order': _order, ...rest } = isObject(cell) ? cell : {}
      children[name] = { ...(index > 0 ? { '@order': index } : {}), '@x_size': 1, '@y_size': 1, ...rest }
    }
  }
  out['@children'] = children
  return out
}

function orderOf(value: Json): number {
  return isObject(value) && typeof value['@order'] === 'number' ? value['@order'] : 0
}

type Code = (set: ReadonlyMap<string, Json>, all: ReadonlyMap<string, Json>, context: DefinerContext) => Json

const array = (value: Json | undefined): Json[] => (Array.isArray(value) ? (value as Json[]) : [])
const text = (value: Json | undefined): string | null => (typeof value === 'string' ? value : null)
/** A value of an element: one that is a grid takes cells itself; any other is the content of a grid (DS-23.34). */
const isGrid = (value: Json): boolean => isObject(value) && (value['@extends'] === undefined || value['@extends'] === 'core:ui-grid')
const cell = (value: Json, order: number): JsonObject => ({ ...(order > 0 ? { '@order': order } : {}), ...(isGrid(value) && isObject(value) ? withoutExtends(value) : { content: value }) })
function withoutExtends(value: JsonObject): JsonObject {
  const { '@extends': _grid, ...rest } = value
  return rest
}

/** DS-26.12: its items one after another along an axis that grows, each as long as what it holds. */
/**
 * DS-26.12: items one after another. Across, with `itemWidth`, each item that wide and the stack folding one under
 * another, each as wide as it, when they do not fit (DS-23.70), behind a chevron that opens them, so the narrowest space
 * shows them all.
 */
function stack(items: readonly Json[], direction: string, gap: Json, align: string, itemWidth: number | null = null): JsonObject {
  const x = direction !== 'y'
  // at the end, the direction is inverted: the items are placed last first, so they read in their order
  const placed = align === 'end' ? [...items].reverse() : items
  const folds = x && itemWidth !== null
  return {
    '@extends': 'core:ui-grid',
    '@x_slots': x ? 0 : 1,
    '@y_slots': x ? 1 : 0,
    '@gap': gap ?? 1,
    // folded, a row of buttons hides behind a chevron until a person opens it (DS-23.70)
    ...(folds ? { '@fold': true, '@fold_toggle': true } : {}),
    ...(align === 'end' ? { [x ? '@invert_x_direction' : '@invert_y_direction']: true } : {}),
    '@children': Object.fromEntries(placed.map((item, index) => [`item_${String(index).padStart(2, '0')}`, { ...cell(item, index), ...(folds ? { '@width': itemWidth } : {}) }])),
  }
}

/** How wide a stack of items of a width is across, with its gaps: what it needs not to fold (DS-23.70). */
const stackWidth = (count: number, itemWidth: number, gap: number): number => count * itemWidth + Math.max(count - 1, 0) * gap

const stackCode: Code = (_set, all) => {
  const width = all.get('@item_width')
  return stack(array(all.get('@items')), text(all.get('@direction') ?? null) ?? 'x', all.get('@gap') ?? 1, text(all.get('@align') ?? null) ?? 'start', typeof width === 'number' ? width : null)
}

/** DS-26.19: how wide an option is in a widget's top line at most, its text cut past it; and the least of its title there. */
const ACTION_WIDTH = 10
/** DS-26.19: how wide an option that is an icon alone is in a widget's top line. */
const ICON_WIDTH = 2.5
const TITLE_WIDTH = 10
/** The size of a widget's name, larger than any field's (DS-26.19). */
const TITLE_SIZE = 1.75

const responsive = (dictionary: JsonObject): JsonObject => ({ '@extends': 'core:define-ui-responsive', 'core:area-threshold-dictionary': dictionary })

/**
 * DS-26.19: a widget as a UI. On top, its name as a title input (DS-23.57), and its actions at the end of that line
 * while they fit, else under it, in a row or one under another (DS-23.70). Below, its content, the form of its fields by default, with the standard
 * padding, filling the rest and scrolling down unless `@scroll_y` is false. From `md` the aside stands beside the
 * content, a third of the width, and below it under `md`.
 */
/** A definition's id, of the library or of the dataset: what a field may be declared by but its neuron. */
const KIND = /^(core|def):/


/**
 * DS-28.7: Add field, below a widget's content, and the field editor it opens over the widget's workspace: the name of
 * the field, in focus; its kind; for a relation or a list, the ready-made kind it names, or anything; whether it is
 * required, and then its value; Cancel and Add.
 */
const addField = {
  button: { '@height': 2.5, '@align_x': 'start', '@align_y': 'center', 'core:ui-text-button': { '@text': 'Add field', '@click': { '@extends': '@set_local()', '@neuron': '${@}', '@values': { '@field_form_hidden': false } } } } as JsonObject,
  // its locals are the widget's own (DS-28.7), and a required field has its value from the start
  cell: fieldEditor(
    { hidden: '@field_form_hidden', name: '@new_field_name', kind: '@new_field_kind', target: '@new_field_target', invalid: '@new_field_invalid', required: '@new_field_required', value: '@new_field_value' },
    { close: 'close_field_form()', add: 'add_field()' },
  ),
}

/**
 * DS-28.15: Consolidate, an option of a ready-made widget, and the consolidation editor it opens over the widget's
 * workspace: the name of the new definition, in focus; its icon; its parents and its fields by definition
 * (`core:ui-consolidation`); Add field, which opens the field editor over it; Cancel and Consolidate.
 */
const consolidation = {
  action: { '@extends': 'core:ui-text-button', '@text': 'Consolidate', '@click': { '@extends': 'open_consolidation()' } } as JsonObject,
  // Add field among its parts only where the widget has the field editor (DS-28.7)
  cell: (adds: boolean): JsonObject => ({
    '@x': 0,
    '@y': 0,
    '@x_size': 0,
    '@y_size': 0,
    '@hidden': '${@consolidation_open.core:not()}',
    'core:ui-modal': {
      '@title': 'Consolidate',
      '@close': { '@extends': 'close_consolidation()' },
      name: {
        '@extends': 'core:ui-title-input',
        '@neuron': '${core:neuron-id()}',
        '@field': '@consolidation_name',
        '@placeholder': 'Definition name',
        '@open': '${@consolidation_open}',
        '@invalid': '${@consolidation_invalid}',
        '@enter': { '@extends': 'consolidate()' },
      },
      body: {
        '@extends': 'core:ui-grid',
        '@order': 1,
        '@x_slots': 1,
        '@y_slots': 0,
        '@gap': 1,
        '@children': {
          icon: {
            '@x_slots': 1,
            '@y_slots': 0,
            '@gap': 0.5,
            '@children': {
              label: smallLabel('Icon'),
              icons: { '@order': 1, '@height': 10, '@scroll_y': true, 'core:ui-choice': { '@value': '${@consolidation_icon}', '@options': EMOJI_ICONS.map(([name]) => name), '@icons': EMOJI_ICONS.map(([name]) => name), '@labels': EMOJI_ICONS.map(() => ''), '@buttons': true } },
            },
          },
          definition: { '@order': 1, 'core:ui-consolidation': { '@neuron': '${core:neuron-id()}' } },
          ...(adds ? { add_field: { '@order': 2, ...addField.button } } : {}),
          actions: {
            '@order': 3,
            'core:ui-flex': {
              '@align': 'end',
              cancel: { '@extends': 'core:ui-button', '@text': 'Cancel', '@click': { '@extends': 'close_consolidation()' } },
              consolidate: { '@extends': 'core:ui-button', '@order': 1, '@severity': 'info', '@text': 'Consolidate', '@click': { '@extends': 'consolidate()' } },
            },
          },
        },
      },
    },
  }),
}

/**
 * DS-28.19: Delete, a widget's last option, and the confirmation it opens over the widget's workspace: what goes, and
 * what stays; Cancel, and Delete, which deletes the widget alone and goes back to where the workspace was before.
 */
const deletion = {
  action: { '@extends': 'core:ui-icon-button', '@icon': 'trash', '@text': '', '@label': 'Delete', '@click': { '@extends': 'open_delete()' } } as JsonObject,
  cell: {
    '@x': 0,
    '@y': 0,
    '@x_size': 0,
    '@y_size': 0,
    '@hidden': '${@delete_hidden}',
    'core:ui-modal': {
      '@title': 'Delete',
      '@close': { '@extends': 'close_delete()' },
      body: {
        '@extends': 'core:ui-grid',
        '@x_slots': 1,
        '@y_slots': 0,
        '@gap': 1,
        '@children': {
          text: { 'core:ui-text': { '@text': '${core:string()} leaves its folders and the favorites. What it relates to, and what it holds, stay.' } },
          actions: {
            '@order': 1,
            'core:ui-flex': {
              '@align': 'end',
              cancel: { '@extends': 'core:ui-button', '@text': 'Cancel', '@click': { '@extends': 'close_delete()' } },
              delete: { '@extends': 'core:ui-danger-button', '@order': 1, '@text': 'Delete', '@click': { '@extends': 'delete_widget()' } },
            },
          },
        },
      },
    },
  } as JsonObject,
}

/**
 * DS-28.10: the icon selector of every widget, over its workspace while `@icon_selector_hidden` is false on this
 * device; a click on the widget's icon opens it, choosing one runs `set_icon`, and its close button closes it.
 */
const hideIcons = (hidden: boolean): JsonObject => ({ '@extends': '@set_local()', '@neuron': '${@}', '@values': { '@icon_selector_hidden': hidden } })
const iconSelector = {
  open: hideIcons(false),
  cell: {
    '@x': 0,
    '@y': 0,
    '@x_size': 0,
    '@y_size': 0,
    '@hidden': '${@icon_selector_hidden}',
    'core:ui-icon-selector': { '@title': 'Icon', '@selected': { '@extends': 'set_icon()' }, '@close': hideIcons(true) },
  } as JsonObject,
}

/**
 * DS-26.22: a neuron as a widget is laid out, any neuron: on top its icon and its title, and its options at the end of
 * that line while they fit, else on a line of their own under it, a flex (DS-23.72); below, its content, and from md its
 * aside beside it. `fixed` lies over all of it, as a widget's icon selector does.
 */
function viewLayout(parts: { readonly icon: Json; readonly title: Json; readonly actions: readonly Json[]; readonly content: Json; readonly aside: Json | null; readonly scroll: boolean; readonly fixed?: JsonObject; readonly chips?: boolean }): Json {
  const { actions, content, aside, scroll } = parts
  // its icon (DS-23.58), then its title
  const heading = {
    '@x_slots': 0,
    '@y_slots': 1,
    '@gap': 0.5,
    '@align_y': 'center',
    '@children': { icon: parts.icon, name: { '@order': 1, '@x_size': 0, content: isObject(parts.title) ? { ...parts.title, '@font_size': TITLE_SIZE } : parts.title } },
  }
  // mobile first (DS-23.70): its title and its options on one line while they fit, each 7 rem at most; else the options
  // on a line of their own under the title, a flex that wraps them at its end, each its own width (DS-23.72)
  const options: JsonObject = {
    '@extends': 'core:ui-flex',
    '@item_max_width': ACTION_WIDTH,
    '@gap': 0.5,
    '@align': 'end',
    ...Object.fromEntries(actions.map((action, index) => [`option_${String(index).padStart(2, '0')}`, { ...(isObject(action) ? action : {}), '@order': index }])),
  }
  // an option that is an icon alone takes the width of one; a text, about as wide as it reads, 10 rem at most (DS-26.19)
  const widthOf = (action: Json): number => {
    if (isObject(action) && ['core:ui-favorite', 'core:ui-icon-button'].includes(String(action['@extends']))) return ICON_WIDTH
    const text = isObject(action) && typeof action['@text'] === 'string' ? action['@text'] : ''
    return text === '' ? ACTION_WIDTH : Math.min(ACTION_WIDTH, Math.ceil(text.length * 0.55 + 1.5))
  }
  const width = actions.reduce<number>((sum, action) => sum + widthOf(action), 0) + Math.max(actions.length - 1, 0) * 0.5
  const row: JsonObject = actions.length === 0 ? {} : { actions: { '@order': 1, '@align_y': 'center', '@width': width, actions: options } }
  // 3.5 rem at least, which a core UI draws taller when it folds (core-ui.md UI-6.2)
  // DS-28.14: the kinds it is, as small chips, below its name; none for a widget of no kind but a widget
  const kinds: JsonObject = parts.chips === true ? { kinds: { '@order': 1, '@height': 1.5, '@align_y': 'start', '@hidden': '${core:kinds().core:empty()}', 'core:ui-chips': { '@neuron': '${core:neuron-id()}' } } } : {}
  const title: JsonObject = { '@x_slots': 1, '@y_slots': 0, '@gap': 0, '@align_y': 'center', '@children': { name: { ...heading, '@height': 2.5 }, ...kinds } }
  const top = (): JsonObject => ({ '@height': 3.5, '@padding': 'both', '@x_slots': 0, '@y_slots': 1, '@gap': 0.5, '@fold': true, '@children': { title: { ...title, '@x_size': 0, '@width': TITLE_WIDTH, '@height': 2.5 }, ...row } })
  const layout = (beside: boolean): JsonObject => ({
    '@extends': 'core:ui-grid',
    '@x_slots': beside ? 3 : 1,
    '@y_slots': 0,
    '@gap': 0,
    ...(parts.fixed === undefined ? {} : { '@fixed_children': parts.fixed }),
    '@children': {
      top: { ...top(), ...(beside ? { '@x_size': 3 } : {}) },
      content: { '@order': 2, '@y_size': 0, '@scroll_y': scroll, '@padding': 'x', ...(beside ? { '@x_size': 2 } : {}), content },
      ...(aside === null ? {} : { aside: { '@order': 3, '@padding': 'x', ...(beside ? { '@x_size': 1, '@y_size': 0, '@scroll_y': scroll } : {}), aside } }),
    },
  })
  return responsive({
    'core:area-threshold': layout(false),
    ...(aside === null ? {} : { 'core:area-threshold-md': layout(true) }),
  })
}

/** DS-26.22: any neuron as a widget is laid out, its icon and its title read where the output stands, never edited. */
const viewCode: Code = (_set, all) => {
  const icon = all.get('@icon') ?? null
  const title = all.get('@title') ?? null
  return viewLayout({
    icon: icon === null ? { '@width': 0 } : { 'core:ui-icon': { '@icon': icon, '@text': '' } },
    title: { '@extends': 'core:ui-title', '@text': title ?? '' },
    actions: array(all.get('@actions')),
    content: all.get('@content') ?? { '@extends': 'core:ui-grid' },
    aside: all.get('@aside') ?? null,
    scroll: all.get('@scroll_y') !== false,
  })
}

/** DS-26.19: a widget, as a view (DS-26.22) of its own: its icon opens the icon selector, its name is edited in place. */
const widgetCode: Code = (_set, all) => {
  // Add field below its content, and the field editor it opens, unless it is turned off, as a list turns it off (DS-28.7)
  const adds = all.get('@add_field') !== false
  const hidden = all.get('@add_field_hidden') ?? false
  // DS-28.15: Consolidate last among its options, hidden while Add field is
  const consolidates = all.get('@consolidate') === true
  // DS-23.76: whether it is a favorite, a button that adds it or takes it out, first
  const favorite: Json = { '@extends': 'core:ui-favorite', '@neuron': '${core:neuron-id()}' }
  // Consolidate, hidden while Add field is, and on a widget that is not `@consolidable` (DS-28.15)
  const consolidate: Json = { '@extends': 'core:ui-grid-row', ...(hidden === false ? {} : { '@hidden': hidden }), consolidate: { ...consolidation.action, '@hidden': '${@consolidable.core:not()}' } }
  // DS-28.19: Delete last, unless it is turned off
  const deletes = all.get('@deletable') !== false
  const actions = [favorite, ...array(all.get('@actions')), ...(consolidates ? [consolidate] : []), ...(deletes ? [deletion.action] : [])]
  // the form of its editable fields, by default (DS-26.21); a content of its own, with the fields a person added to the
  // widget below it (DS-28.7)
  const given = all.get('@content') ?? null
  // a form shows them already, its own fields among them (DS-26.21)
  const form = isObject(given) && given['@extends'] === 'core:define-ui-widget-form'
  const content =
    given === null
      ? { '@extends': 'core:define-ui-widget-form' }
      : form
        ? given
        : { '@extends': 'core:ui-grid', '@x_slots': 1, '@y_slots': 0, '@gap': 1, '@children': { own: { own: given }, added: { '@order': 1, added: { '@extends': 'core:define-ui-widget-form', added_only: true } } } }
  // DS-28.7: Add field below the fields, last
  const shown: Json = adds ? { '@extends': 'core:ui-grid', '@x_slots': 1, '@y_slots': 0, '@gap': 0.75, '@children': { fields: { fields: content }, add_field: { '@order': 1, ...addField.button, ...(hidden === false ? {} : { '@hidden': hidden }) } } } : content
  return viewLayout({
    // DS-28.10: a click on its icon opens the icon selector
    icon: { 'core:ui-icon': { '@icon': '${@icon}', '@text': 'Change icon', '@click': iconSelector.open } },
    title: isObject(all.get('@title')) ? (all.get('@title') as Json) : { '@extends': 'core:ui-title-input', '@neuron': '${core:neuron-id()}' },
    actions,
    content: shown,
    aside: all.get('@aside') ?? null,
    scroll: all.get('@scroll_y') !== false,
    // the consolidation editor under the field editor, which Add field opens over it
    fixed: { icons: iconSelector.cell, ...(consolidates ? { consolidation: consolidation.cell(adds) } : {}), ...(adds ? { fields: addField.cell } : {}), ...(deletes ? { deletion: deletion.cell } : {}) },
    chips: true,
  })
}

/**
 * DS-26.23: what a table query gives, as a view laid out as a widget's (DS-26.19): the icon of the definition it reads,
 * its title, "Table", that definition's name and how many, and a row for each, its icon and name, which opens it.
 */
const queryCode: Code = (_set, all, context) => {
  const query = all.get('@query') ?? null
  if (!isObject(query)) return { '@extends': 'core:ui-grid', '@x_slots': 1, '@y_slots': 0, '@children': {} }
  const kind = typeof query['@from'] === 'string' ? query['@from'] : undefined
  const from = kind === undefined ? undefined : context.resolve(kind)
  const icon = from?.fields.get('@icon')?.declaration['@default']
  // a kind of widget: New and its name, which makes one, of no folder, and opens it
  const chain = kind === undefined ? undefined : chainOf(context.snapshot, kind)
  const widgets = chain?.ok === true && chain.chain.includes('core:widget-preset')
  const name = kind === undefined ? undefined : context.snapshot.storedForm(kind)?.['@name']
  // and, for a kind that may be consolidated, Create subpreset, a new preset that extends it (DS-28.18)
  const consolidable = from?.fields.get('@consolidable')?.declaration['@default'] !== false
  const actions: Json[] =
    widgets && kind !== undefined && typeof name === 'string'
      ? [
          { '@extends': 'core:ui-text-button', '@text': `New ${name}`, '@click': { '@extends': 'new_of_kind()', kind } },
          ...(consolidable ? [{ '@extends': 'core:ui-text-button', '@text': 'Create subpreset', '@click': { '@extends': 'create_subpreset()', kind } }] : []),
        ]
      : []
  return viewLayout({
    icon: { 'core:ui-icon': { '@icon': typeof icon === 'string' ? icon : 'list', '@text': '' } },
    title: { '@extends': 'core:ui-query-title', '@query': query },
    actions,
    content: {
      '@extends': 'core:ui-grid',
      '@x_slots': 1,
      '@y_slots': 0,
      '@children': {
        items: {
          'core:ui-grid-list': {
            '@of': query,
            'core:ui-grid-row': {
              '@click': { '@open': '${@}' },
              'core:ui-icon': { '@icon': '${core:icon()}', '@text': '' },
              'core:ui-title-input': { '@order': 1, '@neuron': '${core:neuron-id()}', '@font_size': 1, '@font_weight': 'normal', '@disabled': true },
            },
          },
        },
      },
    },
    aside: null,
    scroll: true,
  })
}

/** What a person reads for a field: its `@label`, else its name in words, `due_date` as "Due date" (DS-26.21). */
export function fieldLabel(field: Field): string {
  const label = field.declaration['@label']
  if (typeof label === 'string' && label !== '') return label
  const words = field.name.replace(/[_-]+/g, ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/**
 * DS-26.21: the cell of one editable field of a widget's form, its element the one that fits its type, its paths starting
 * at the widget; undefined for a field the form does not show.
 */
/** DS-26.21: what a form reads for a field: its label, or for one keyed by its type, that type as a person reads it. */
function formLabel(field: Field, snapshot: Snapshot): string {
  if (typeof field.declaration['@label'] === 'string' && field.declaration['@label'] !== '') return field.declaration['@label']
  if (!/^(core|def):/.test(field.name)) return fieldLabel(field)
  const target = fieldTarget(field, snapshot)
  const named = target === undefined ? 'anything' : String(snapshot.storedForm(target)?.['@name'] ?? target)
  return fieldTypeText(field, snapshot, named)
}

/** DS-26.21: a field's type and where it is defined, as `Text - defined on Person`; one of its own, on this widget. */
function fieldTooltip(field: Field, snapshot: Snapshot): string {
  const nameOf = (id: string): string => {
    const name = snapshot.storedForm(id)?.['@name']
    return typeof name === 'string' && name !== '' ? name : id
  }
  const target = fieldTarget(field, snapshot)
  const type = fieldTypeText(field, snapshot, target === undefined ? 'anything' : nameOf(target))
  return `${type} - defined on ${KIND.test(field.declaredBy) ? nameOf(field.declaredBy) : 'this widget'}`
}

/**
 * What a person reads for the type of a field (DS-28.7): its kind, and for a relation or a list, `named`, the name of
 * what it names.
 */
export function fieldTypeText(field: Field, snapshot: Snapshot, named: string): string {
  const chain = chainOf(snapshot, field.type)
  const has = (id: string): boolean => chain.ok && chain.chain.includes(id)
  if (field.kind === 'relation') return has('core:list') ? `List of ${named}` : `Relation to ${named}`
  if (has('core:boolean')) return 'Yes / no'
  if (has('core:number')) return 'Number'
  if (has('core:date')) return 'Date'
  if (has('core:year-date')) return 'Day and month'
  if (has('core:location')) return 'Location'
  if (has('core:data-neuron-id')) return 'Relation'
  if (has('core:string')) return field.declaration['@multiline'] === true ? 'Long text' : 'Text'
  return named
}

/** What a field names, for its type's text (DS-28.7): what a list holds, or a relation's type; undefined for anything. */
export function fieldTarget(field: Field, snapshot: Snapshot): string | undefined {
  if (field.kind !== 'relation') return field.type
  const chain = chainOf(snapshot, field.type)
  if (!chain.ok || !chain.chain.includes('core:list')) return field.type
  const holds = field.declaration['@items_extend']
  return typeof holds === 'string' ? holds : undefined
}

function fieldCell(field: Field, order: number, context: DefinerContext): JsonObject | undefined {
  const content = fieldElement(field, context.snapshot)
  if (content === undefined) return undefined
  // a box to check names itself beside it; any other field has its label above it, small and bold
  if (Object.hasOwn(content, 'core:ui-checkbox')) return { '@order': order, ...content }
  return {
    '@order': order,
    '@x_slots': 1,
    '@y_slots': 0,
    '@gap': 0.25,
    '@children': {
      // its label, which says on hover its type and where it is defined (DS-26.21)
      // a step less visible than the value under it: in the theme's neutral color
      label: { 'core:ui-text': { '@text': formLabel(field, context.snapshot), '@font_size': 0.75, '@font_weight': 'bold', '@color': '@neutral', '@tooltip': fieldTooltip(field, context.snapshot) } },
      field: { '@order': 1, ...content },
    },
  }
}

/**
 * DS-23.28, DS-26.21: the element that fits a field's type, its paths starting at the neuron that has it: an input for an
 * inline field, a picker for a relation, a list's items, a widget nested below its picker. A form and a widget's form
 * show each field so.
 */
/** What an empty field of a widget's form shows (DS-26.21). */
const EMPTY_VALUE = 'No value yet'

export function fieldElement(field: Field, snapshot: Snapshot): JsonObject | undefined {
  const path = `\${${field.name}}`
  const chainOfType = chainOf(snapshot, field.type)
  const chain = chainOfType.ok ? chainOfType.chain : []
  if (field.kind === 'relation') {
    // in a form, each picker a small button that opens its choices (DS-26.21)
    const picker = { 'core:ui-neuron-picker': { '@neuron': '${core:neuron-id()}', '@field': field.name, '@implements': field.type, '@compact': true } }
    // a list: its items, nested, each a row of its icon and name that opens it, as a folder shows its own (DS-28.5);
    // below them, a picker of what it holds, which adds one, the list made the first time (DS-24.33)
    if (chain.includes('core:list')) {
      const holds = field.declaration['@items_extend']
      return {
        '@x_slots': 1,
        '@y_slots': 0,
        '@gap': 0.25,
        '@children': {
          items: {
            'core:ui-grid-list': {
              '@of': path,
              '@dense': true,
              'core:ui-grid-row': {
                '@click': { '@open': '${@}' },
                'core:ui-icon': { '@icon': '${core:icon()}', '@text': '' },
                'core:ui-title-input': { '@order': 1, '@neuron': '${core:neuron-id()}', '@font_size': 1, '@font_weight': 'normal', '@disabled': true },
              },
            },
          },
          add: { '@order': 1, 'core:ui-neuron-picker': { '@neuron': '${core:neuron-id()}', '@field': field.name, '@implements': typeof holds === 'string' ? holds : 'core:neuron', '@adds': true, '@compact': true, '@placeholder': 'Add…' } },
        },
      }
    }
    // any other neuron, a widget too: a picker of those it may name (DS-23.62)
    return picker
  }
  if (field.kind !== 'inline') return undefined
  // an id of a data neuron is a neuron to pick, of any definition
  if (chain.includes('core:data-neuron-id')) return { 'core:ui-neuron-picker': { '@neuron': '${core:neuron-id()}', '@field': field.name, '@compact': true } }
  if (chain.includes('core:boolean')) return { 'core:ui-checkbox': { '@value': path, '@placeholder': formLabel(field, snapshot) } }
  // DS-26.21: each drawn as its value alone, edited in place, No value yet while empty
  const bare = { '@bare': true, '@placeholder': EMPTY_VALUE }
  if (chain.includes('core:number')) return { 'core:ui-number-input': { '@value': path, ...bare } }
  if (chain.includes('core:date')) return { 'core:ui-date-input': { '@value': path, ...bare } }
  if (chain.includes('core:year-date')) return { 'core:ui-year-date-input': { '@value': path, ...bare } }
  // DS-21.28: a place, written or pasted, which opens in a map
  if (chain.includes('core:location')) return { 'core:ui-location': { '@value': path, '@href': `\${${field.name}.core:url()}`, ...bare } }
  const options = field.declaration['@options']
  if (Array.isArray(options)) return { 'core:ui-choice': { '@value': path, '@options': options, ...bare } }
  // DS-23.65: a text that names neurons, each mark a link
  // DS-30.10: markdown is written in its editor
  if (chain.includes('core:markdown')) return { 'core:ui-markdown': { '@value': path } }
  if (chain.includes('core:neuron-string')) return { 'core:ui-neuron-text': { '@value': path } }
  if (chain.includes('core:string')) return { [field.declaration['@multiline'] === true ? 'core:ui-text-area' : 'core:ui-text-input']: { '@value': path, ...bare } }
  // any other inline value: what it is, as text, not edited here
  return { 'core:ui-text': { '@text': path } }
}

/**
 * DS-26.21: the form of a widget: each editable field its author declared, in order, as the element that fits its type,
 * one under another. `inputs` gives a field the cell to show it in instead; a hidden one shows none.
 */
const widgetFormCode: Code = (_set, all, context) => {
  const definition = text(all.get('core:def-id') ?? null)
  const resolved = definition === null ? undefined : context.resolve(definition)
  const given = all.get('inputs')
  const overrides = isObject(given) ? given : {}
  const children: Record<string, Json> = {}
  let order = 0
  // the fields its definition declares, then those it declares of its own (DS-24.30); only those a person added, below
  // a content of its own: those of the dataset's definitions it is, which consolidating made (DS-24.34), and its own
  const declared = [...(resolved?.fields.values() ?? [])]
  const fields: Field[] = all.get('added_only') === true ? declared.filter((field) => !field.declaredBy.startsWith('core:')) : declared
  const own = all.get('own_fields')
  for (const [name, declaration] of Object.entries(isObject(own) ? own : {})) {
    if (fields.some((field) => field.name === name)) continue
    const given: JsonObject = typeof declaration === 'string' ? { '@extends': declaration } : isObject(declaration) ? declaration : {}
    // keyed by its type, the key gives it (DS-14.8): a list of a definition as T[]
    const keyed = typeof given['@extends'] !== 'string' && /^(core|def):/.test(name)
    const written: JsonObject = !keyed ? given : name.endsWith('[]') ? { ...given, '@extends': 'core:list', '@items_extend': name.slice(0, -2) } : { ...given, '@extends': name }
    const type = typeof written['@extends'] === 'string' ? written['@extends'] : 'core:primitive'
    const typeChain = chainOf(context.snapshot, type)
    const inline = !typeChain.ok || typeChain.chain.includes('core:primitive') || typeChain.chain.includes('core:inline')
    fields.push({ name, declaration: written, type, kind: inline ? 'inline' : 'relation', declaredBy: 'own' } as Field)
  }
  for (const field of fields) {
    // the fields the core declares and the core-reserved ones are no author's (DS-20.3)
    if (field.name.startsWith('@') || field.declaredBy === 'core:neuron') continue
    if (field.declaration['@local'] === true) continue
    order += 1
    if (Object.hasOwn(overrides, field.name)) {
      const own = overrides[field.name] as Json
      if (isObject(own)) children[field.name] = { '@order': order, ...own }
      continue
    }
    const cell = fieldCell(field, order, context)
    if (cell !== undefined) children[field.name] = cell
  }
  return { '@extends': 'core:ui-grid', '@x_slots': 1, '@y_slots': 0, '@gap': 1, '@children': children }
}

/**
 * DS-26.17: the router element, given the neuron it shows and the UI it asks it for; both read where it stands. Given a
 * query, what it gives in its place (DS-26.23).
 */
// with nothing open, the app's start page (DS-23.32)
const routerCode: Code = (set, all, context) => isObject(all.get('@query') ?? null) ? queryCode(set, all, context) : text(all.get('core:data-neuron-id') ?? null) === null
  ? { '@extends': 'core:ui-router', '@ui': 'core:ui-start', '@of': singletonId('core:app') }
  : { '@extends': 'core:ui-router', '@ui': text(all.get('core:ui-id') ?? null) ?? 'core:ui', '@of': text(all.get('core:data-neuron-id') ?? null) as string }

/**
 * DS-23.31: the frame of the app. On top, a line with the button that opens the sidebar, at its start; below it, the
 * panes, each a cell that asks its pane for its UI: one fills it; two are side by side; three are one over two; four are
 * two over two. With more than one, a person may drag the lines between them (DS-23.59). Below `md` the sidebar lies
 * over all of them, a fixed child (DS-23.47); from `md` it is a column of the frame, 16 rem, at the start. It holds the
 * settings of this device, its button to close, and the app's favorites, each opened in the workspace in focus, on a
 * new tab or on a new pane.
 */
/** DS-23.31: the name of a section of the sidebar, small, bold, muted and in capitals, above its items. */
const sectionLabel = (text: string, order: number): JsonObject => ({ '@order': order, '@height': 1, '@align_y': 'end', 'core:ui-text': { '@text': text, '@font_size': 0.5, '@font_weight': 'bold', '@color': '@neutral' } })

const panesCode: Code = (_set, all) => {
  const ids = array(all.get('core:pane-id[]')).filter((one): one is string => typeof one === 'string').slice(0, 4)
  const count = Math.max(ids.length, 1)
  const children = Object.fromEntries(ids.map((id, index) => [`pane_${index}`, { '@order': index, ...(count === 3 && index === 0 ? { '@x_size': 2 } : {}), 'core:ui': { '@of': id } }]))
  const panes = { '@x_slots': count === 1 ? 1 : 2, '@y_slots': count > 2 ? 2 : 1, '@gap': 0, '@resizable': count > 1, '@children': children }
  const sidebarHidden = (hidden: boolean): JsonObject => ({ '@extends': '@set_local()', '@neuron': '${core:neuron-id()}', '@values': { '@sidebar_hidden': hidden } })
  const sidebarOf = (): JsonObject => {
    const opening = (step: string): JsonObject => ({ '@extends': step, neuron: '${favorite}' })
    const opens = (step: string, icon: string, text: string, label: string, order: number): JsonObject => ({ '@extends': 'core:ui-icon-button', '@order': order, '@icon': icon, '@text': text, '@label': label, '@click': opening(step) })
    return {
      '@padding': 'both',
      '@x_slots': 1,
      '@y_slots': 0,
      '@gap': 0.75,
      '@children': {
        // the settings of this device (core-ui.md UI-2.2, UI-5.2, UI-9.2), and the button that closes the sidebar at the end
        head: {
          '@height': 1.75,
          '@x_slots': 0,
          '@y_slots': 1,
          '@gap': 0.5,
          '@align_y': 'center',
          '@children': {
            zoom_out: { 'core:ui-zoom': { '@direction': 'out' } },
            zoom_in: { '@order': 1, 'core:ui-zoom': { '@direction': 'in' } },
            theme: { '@order': 2, 'core:ui-theme-switch': {} },
            // the way to install the app, where it can be (core-ui.md UI-9.2)
            install: { '@order': 3, 'core:ui-install': {} },
            space: { '@order': 4, '@x_size': 0 },
            close: { '@order': 5, 'core:ui-icon-button': { '@icon': 'times', '@label': 'Close', '@click': sidebarHidden(true) } },
          },
        },
        // DS-23.31: its sections one after another, each its name, small and in capitals, then its items, as tall as they
        // take; they scroll down together
        lists: {
          '@order': 1,
          '@y_size': 0,
          '@scroll_y': true,
          '@x_slots': 1,
          '@y_slots': 0,
          '@gap': 0.5,
          '@children': {
            favorites_label: sectionLabel('FAVORITES', 0),
            // the favorites: a click opens one in the workspace in focus; its name takes what its buttons leave, which open
            // it on a new tab or on a new pane, and take it out of the favorites (DS-23.76)
            favorites: {
              '@order': 1,
              'core:ui-grid-list': {
                '@of': '${core:widget-favorites.core:list}',
                '@each': 'favorite',
                'core:ui-grid-row': {
                  '@click': opening('open()'),
                  // its icon, by what any neuron converts to (DS-23.58): a favorite need not be a widget, nor have an @icon
                  'core:ui-icon': { '@icon': '${favorite.core:icon()}', '@text': '' },
                  'core:ui-title-input': { '@order': 1, '@grow': true, '@neuron': '${favorite.core:neuron-id()}', '@font_size': 0.75, '@font_weight': 'normal', '@disabled': true },
                  // its options together at the end, close to each other (DS-23.26)
                  options: {
                    '@extends': 'core:ui-row-options',
                    '@order': 2,
                    tab: opens('open_in_tab()', 'tab', '', 'Open in a new tab', 0),
                    pane: opens('open_in_pane()', 'pane', '+', 'Open in a new pane', 1),
                    favorite: { '@extends': 'core:ui-favorite', '@order': 2, '@neuron': '${favorite.core:neuron-id()}' },
                  },
                },
              },
            },
            // DS-28.16: every ready-made kind, the empty one too, by name: a click shows its widgets as a table, its pencil
            // opens the dataset's own in the preset editor, and its + makes a widget of it, of no folder
            presets_label: sectionLabel('PRESETS', 2),
            presets: {
              '@order': 3,
              'core:ui-grid-list': {
                '@of': { '@extends': 'core:query-table', '@from': 'core:def', '@where': { 'core:chain()': { '@contains': 'core:widget-preset' } }, '@order_by': ['@name'] },
                '@each': 'preset',
                'core:ui-grid-row': {
                  // its widgets, every one, as a table the workspace in focus shows (DS-26.23)
                  '@click': { '@extends': 'open_kind()', kind: '${preset.core:neuron-id()}' },
                  'core:ui-icon': { '@icon': '${preset.core:icon()}', '@text': '' },
                  'core:ui-text': { '@order': 1, '@grow': true, '@text': '${preset.@name}', '@font_size': 0.75 },
                  options: {
                    '@extends': 'core:ui-row-options',
                    '@order': 2,
                    // none for a preset of the library's, which is never written (DS-28.16)
                    edit: { '@extends': 'core:ui-icon-button', '@hidden': '${preset.core:neuron-id().core:library()}', '@icon': 'edit', '@label': 'Edit the kind', '@click': { '@extends': 'edit_preset()', preset: '${preset.core:neuron-id()}' } },
                    new: { '@extends': 'core:ui-icon-button', '@order': 1, '@text': '+', '@label': 'New widget of it', '@click': { '@extends': 'new_of_preset()', preset: '${preset.core:neuron-id()}' } },
                  },
                },
              },
            },
            // DS-28.18: a new preset from scratch, below them
            create_preset: { '@order': 4, '@height': 1.5, '@align_x': 'start', '@align_y': 'center', 'core:ui-text-button': { '@icon': 'plus', '@text': 'Create preset', '@click': { '@extends': 'create_preset()' } } },
          },
        },
        // at the bottom, the cloud and its switch: on while the dataset is in a cluster; off, it starts one (core-ui.md UI-7.1);
        // at its end, what this device keeps (core-ui.md UI-9.1)
        cloud: {
          '@order': 2,
          '@height': 1.75,
          '@x_slots': 0,
          '@y_slots': 1,
          '@gap': 0.5,
          '@align_y': 'center',
          '@children': {
            switch: { 'core:ui-cluster-switch': {} },
            space: { '@order': 1, '@x_size': 0 },
            storage: { '@order': 2, 'core:ui-storage': {} },
          },
        },
      },
    }
  }
  const menu: JsonObject = { '@extends': 'core:ui-button', '@icon': 'menu', '@text': '', '@click': sidebarHidden(false) }
  // below md, the line with the menu on top, and the panes below it, filling the rest
  const main: JsonObject = {
    '@x_slots': 1,
    '@y_slots': 0,
    '@gap': 0,
    '@children': {
      top: { '@height': 2, '@padding': 'x', '@align_x': 'start', '@align_y': 'center', open: menu },
      panes: { '@order': 1, '@y_size': 0, ...panes },
    },
  }
  // from md, the panes fill it, and the menu lies over them at the bottom left, where scrolling never moves it (DS-23.47)
  const mainWide: JsonObject = {
    '@x_slots': 1,
    '@y_slots': 0,
    '@gap': 0,
    '@children': { panes: { '@y_size': 0, ...panes } },
    '@fixed_children': { menu: { '@x': 0, '@y': 11, '@x_size': 2, '@y_size': 1, '@padding': 'both', '@align_x': 'start', '@align_y': 'end', open: menu } },
  }
  const shown: JsonObject = { '@hidden': '${@sidebar_hidden}', '@background': '@surface', ...sidebarOf() }
  // below md, the sidebar lies over all of the frame, a fixed child (DS-23.47)
  const narrow: JsonObject = { '@extends': 'core:ui-grid', ...main, '@fixed_children': { sidebar: { '@x': 0, '@y': 0, '@x_size': 0, '@y_size': 0, ...shown } } }
  // from md, it is a column of the frame, 16 rem, at the start: closed, it takes no space (DS-23.35)
  const wide: JsonObject = {
    '@extends': 'core:ui-grid',
    '@x_slots': 0,
    '@y_slots': 1,
    '@gap': 0,
    '@children': { sidebar: { '@width': 14, ...shown }, main: { '@order': 1, '@x_size': 0, ...mainWide } },
  }
  return responsive({ 'core:area-threshold': narrow, 'core:area-threshold-md': wide })
}

/**
 * DS-29.16: a pane: its tab bar on top, 2.5 rem, when it has more than one tab, and below it the workspace it shows,
 * which asks that workspace for its UI (DS-23.32), filling the rest.
 */
const tabbedCode: Code = (_set, all) => {
  const shown = text(all.get('core:workspace-id') ?? null)
  return {
    '@extends': 'core:ui-grid',
    '@x_slots': 1,
    '@y_slots': 0,
    '@gap': 0,
    '@children': {
      tabs: { '@height': 2, '@hidden': array(all.get('core:tab-id[]')).length < 2 && all.get('@tab_bar') !== true, 'core:ui-tabs': { '@pane': '${core:neuron-id()}' } },
      ...(shown === null ? {} : { workspace: { '@order': 1, '@y_size': 0, 'core:ui': { '@of': shown } } }),
    },
  }
}

/** The core definers that give their output from code (DS-26.2), besides the responsive one. */
const CODE: ReadonlyMap<string, Code> = new Map<string, Code>([
  ['core:define-ui-grid-two-by-two', (set) => twoByTwo(set)],
  ['core:define-ui-grid-stack', stackCode],
  ['core:define-ui-router', routerCode],
  ['core:define-ui-panes', panesCode],
  ['core:define-ui-tabbed', tabbedCode],
  ['core:define-ui-widget', widgetCode],
  ['core:define-ui-view', viewCode],
  ['core:define-ui-widget-form', widgetFormCode],
  ['core:define-ui-query', queryCode],
])
