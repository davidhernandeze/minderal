import { idForm } from '../neurons/ids.js'
import type { StoredDocument } from '../dataset/Documents.js'
import type { NeuronThing, Reading } from './represent.js'
import { chainOf } from './resolve.js'

/**
 * Themes (dataset.md §7, core-ui.md §2): which one applies on a device, and the value of each of its variables.
 * Every value is a `core:color` as it parses, or `#808080` (DS-21.13, core-ui.md UI-2.4, UI-3.4), so nothing else
 * from a dataset reaches a style.
 */

/** A theme as a core UI applies it. */
export interface Theme {
  /** The theme: `core:theme-light`, `core:theme-dark`, or the id of a custom theme (DS-7.3, DS-7.4). */
  readonly id: string
  readonly title: string
  /** What a core UI does not draw itself follows it (core-ui.md UI-2.6). */
  readonly mode: 'light' | 'dark'
  /** Each theme variable by its name, such as `@accent` or `brand`, with its color (DS-7.7). */
  readonly variables: Readonly<Record<string, string>>
  /** Whether it is the theme the device picked, rather than the one that follows the system (DS-7.5). */
  readonly picked: boolean
}

/** What a device says about its theme: the one it picked, or none, and its system setting, or none (DS-7.5). */
export interface ThemeChoice {
  readonly picked: string | null
  readonly system: 'light' | 'dark' | null
}

/** The default of `core:color`, shown for a variable that a theme lacks (DS-21.13, core-ui.md UI-2.4). */
export const DEFAULT_COLOR = '#808080'

/** The core's themes, which are definitions (DS-7.3, DS-7.8). */
export const CORE_THEMES = ['core:theme-light', 'core:theme-dark'] as const

/** A data id that no neuron has, at which a core theme is read as a neuron of its defaults (DS-7.8, DS-8.16). */
const VIRTUAL = 'data:00000000-0000-4000-8000-000000000000'

/**
 * A theme by its id, as it applies: a core theme with its defaults, or a custom theme that is in the copy, valid and
 * not deleted. Undefined for anything else, a `def:` that extends a theme included (DS-7.4, DS-7.5).
 */
export async function themeOf(reading: Reading, id: string): Promise<Omit<Theme, 'picked'> | undefined> {
  let thing: NeuronThing | undefined
  if ((CORE_THEMES as readonly string[]).includes(id)) thing = reading.thingOf({ _id: VIRTUAL, _rev: '', '@created_at': '1970-01-01T00:00:00.000Z', '@extends': id } as unknown as StoredDocument)
  else if (idForm(id) === 'data') thing = await reading.neuron(id)
  if (thing === undefined || thing.judged.state !== 'valid' || !thing.judged.chain.includes('core:theme')) return undefined
  const variables: Record<string, string> = {}
  for (const field of thing.judged.fields.values()) {
    const chain = chainOf(reading.snapshot, field.type)
    // the variables are the fields whose type implements core:color (DS-7.7)
    if (!chain.ok || !chain.chain.includes('core:color')) continue
    variables[field.name] = color(reading, thing.judged.values.get(field.name)?.value)
  }
  const mode = thing.judged.values.get('@mode')?.value
  const title = thing.judged.values.get('@title')?.value
  return { id, title: typeof title === 'string' ? title : id, mode: mode === 'dark' ? 'dark' : 'light', variables }
}

/** A value as a color: what `core:color` parses it into, or its default when it does not parse (UI-3.3, UI-3.4, T6). */
function color(reading: Reading, value: unknown): string {
  if (typeof value !== 'string') return DEFAULT_COLOR
  const parsed = reading.judge.primitives.parse(value, { '@extends': 'core:color' })
  return parsed.ok && typeof parsed.value === 'string' ? parsed.value : DEFAULT_COLOR
}

/**
 * The theme a device applies (DS-7.5): the one it picked, when it is there and valid; else, by its system setting or
 * light, the app's `@light_theme` or `@dark_theme`, when it is there and valid; else the core's light or dark.
 */
export async function chooseTheme(reading: Reading, appId: string, choice: ThemeChoice): Promise<Theme> {
  if (choice.picked !== null) {
    const picked = await themeOf(reading, choice.picked)
    if (picked !== undefined) return { ...picked, picked: true }
  }
  const mode = choice.system ?? 'light'
  const app = await reading.neuron(appId)
  const own = app?.judged.values.get(mode === 'dark' ? '@dark_theme' : '@light_theme')?.value
  if (typeof own === 'string') {
    const theme = await themeOf(reading, own)
    if (theme !== undefined) return { ...theme, picked: false }
  }
  return { ...((await themeOf(reading, mode === 'dark' ? 'core:theme-dark' : 'core:theme-light')) as Omit<Theme, 'picked'>), picked: false }
}

/** Every theme a device MAY pick (core-ui.md UI-2.2): the core's, then each custom theme that is valid, by id. */
export async function pickableThemes(reading: Reading, ids: readonly string[]): Promise<Omit<Theme, 'picked'>[]> {
  const themes: Omit<Theme, 'picked'>[] = []
  for (const id of [...CORE_THEMES, ...[...ids].filter((one) => idForm(one) === 'data').sort()]) {
    const theme = await themeOf(reading, id)
    if (theme !== undefined) themes.push(theme)
  }
  return themes
}
