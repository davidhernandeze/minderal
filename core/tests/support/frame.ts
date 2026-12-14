import type { Core, Element } from '@minderal/core'

/**
 * Reading the app's frame as a core UI asks for it (dataset.md DS-23.31): its panes, the workspace each shows, and what
 * that workspace shows, a widget laid out by `core:define-ui-widget` (DS-26.19).
 */

export const wide = { width: 80, height: 50 }

/** An element and every element inside it, in order. */
export const all = (element: Element): Element[] => [element, ...element.children.flatMap(all), ...(element.fixed ?? []).flatMap(all)]

/** The workspace the focused pane shows on this device: a local neuron, made when the app is first shown (DS-29.16). */
export async function workspaceOf(core: Core): Promise<string> {
  return (await core.ui.panes()).workspace as string
}

/** The folder named Home the recommended template writes, a place to start, the first of the app's favorites (DS-28.6). */
export async function homeOf(core: Core): Promise<string> {
  const favorites = (await core.dataset.read(core.ui.appId))?.stored['core:widget-favorites'] as string
  const kept = (await core.dataset.read(favorites))?.stored['core:list'] as string
  return (await core.dataset.items(kept, { limit: 1 })).items[0]!.id
}

/** What each workspace the app shows shows now, as the core UI asks for it, below its 4 rem of tabs and breadcrumb. */
export async function shownAll(core: Core, size = wide): Promise<Element[]> {
  const app = (await core.ui.app(size)).element
  const shown: Element[] = []
  for (const router of all(app).filter((one) => one.content !== undefined)) shown.push((await core.ui.content(router.content!, null, { width: size.width, height: size.height - 4 })).element)
  return shown
}

/** What the focused workspace shows now. */
export async function shown(core: Core, size = wide): Promise<Element> {
  const [first] = await shownAll(core, size)
  if (first === undefined) throw new Error('no workspace in the frame')
  return first
}

/** Shows a neuron in the focused workspace, or its home with `null` (DS-29.7). */
export async function go(core: Core, neuron: string | null, options: { trace?: boolean } = {}): Promise<void> {
  const workspace = await workspaceOf(core)
  const run = await core.dataset.runStep(workspace, { '@extends': '@navigate()', '@router': workspace, '@neuron': neuron, ...(options.trace === true ? { '@trace': true } : {}) })
  if (!run.ok) throw new Error(JSON.stringify(run.failed))
}

/** The title of what the focused workspace shows: the title input of its widget (DS-26.19). */
export async function titleOf(core: Core): Promise<Element | undefined> {
  return all(await shown(core)).find((one) => one.ui === 'core:ui-title-input')
}

/** The button of an element with a text: a button, or a text button (DS-23.71). */
export function buttonOf(element: Element, text: string): Element {
  const found = all(element).find((one) => (one.ui === 'core:ui-button' || one.ui === 'core:ui-text-button') && one.attributes['@text'] === text)
  if (found === undefined) throw new Error(`no button ${text}`)
  return found
}

/** The icon button of an element with an icon, or read as a label (DS-23.66). */
export function iconButtonOf(element: Element, icon: string): Element {
  const found = all(element).find((one) => one.ui === 'core:ui-icon-button' && (one.attributes['@icon'] === icon || one.attributes['@label'] === icon))
  if (found === undefined) throw new Error(`no icon button ${icon}`)
  return found
}

/** The field of a widget's form under a label (DS-26.21): the element its cell holds below that label. */
export function fieldOf(element: Element, label: string): Element | undefined {
  const cell = all(element).find((one) => one.ui === 'core:ui-grid' && one.children.some((child) => child.key === 'label' && all(child).some((text) => text.ui === 'core:ui-text' && text.attributes['@text'] === label)))
  const field = cell?.children.find((child) => child.key === 'field')
  return field === undefined ? undefined : all(field).find((one) => one.ui !== 'core:ui-grid')
}

/** The keys of a widget list's content: its selector while it is open, and its items (DS-28.5). */
export function listKeys(element: Element): (string | null)[] | undefined {
  return all(element).find((one) => one.ui === 'core:ui-grid' && one.children.some((child) => child.key === 'items'))?.children.map((one) => one.key)
}

/** Adds a new widget of a definition to a widget list, its id the result (DS-28.5). */
/**
 * Adds a widget to a folder (DS-28.5, DS-28.9), as a person does: + adds one not shaped yet, which a ready-made kind
 * shapes; a kind that is not ready-made is added to the folder's list as it is, the list made first when it has none.
 */
export async function addWidget(core: Core, into: string, definition: string): Promise<string> {
  const ok = <T>(run: { ok: boolean; result?: unknown; failed?: unknown }): T => {
    if (!run.ok) throw new Error(JSON.stringify(run.failed))
    return run.result as unknown as T
  }
  if (['core:widget-preset', 'core:widget-note', 'core:widget-folder'].includes(definition)) {
    const id = ok<string>(await core.dataset.runStep(into, { '@extends': 'add_widget()' }))
    ok(await core.dataset.runStep(id, { '@extends': '@set()', '@values': { '@extends': definition, '@shaped': true } }))
    return id
  }
  if (typeof (await core.dataset.read(into))?.stored['core:list'] !== 'string') {
    const list = await core.dataset.create('core:list', { '@items_extend': 'core:widget' })
    await core.dataset.update(into, (await core.dataset.read(into))!.rev, { 'core:list': list.id })
  }
  const made = ok<{ id?: string } | string>(await core.dataset.runStep(into, { '@extends': 'core:list.@add_new()', '@definition': definition }))
  return typeof made === 'string' ? made : (made as { id: string }).id
}
