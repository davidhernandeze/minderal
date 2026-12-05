import { DEFAULT_COLOR, readableOn, type Theme } from '@minderal/core'
import { inject, ref, type InjectionKey, type Ref } from 'vue'

/**
 * The active theme in CSS (core-ui.md §2): each variable a custom property of the stage, and the colors an element
 * sets read from them by name. A value reaches a style only as a color that `core:color` parsed (UI-3.3), and a name
 * only as a CSS name of the variable, so nothing else from a dataset does.
 */

export const themeKey: InjectionKey<Ref<Theme | undefined>> = Symbol('theme')

/** The active theme, for elements that work out a color from it, such as text over their background (UI-2.5). */
export function useTheme(): Ref<Theme | undefined> {
  return inject(themeKey, ref(undefined))
}

const NAME = /^@?[a-z][a-z0-9]*(_[a-z0-9]+)*$/
const COLOR = /^#[0-9a-f]{6}([0-9a-f]{2})?$/

/** The custom property of a variable: `@accent` is `--tc-accent`, a custom `brand` is `--tv-brand`; undefined for any other text. */
export function themeProperty(name: unknown): string | undefined {
  if (typeof name !== 'string' || !NAME.test(name)) return undefined
  return name.startsWith('@') ? `--tc-${name.slice(1)}` : `--tv-${name}`
}

/** A variable as a CSS color: its value in the theme, or the default of `core:color` when the theme has none (UI-2.4). */
export function themeColor(name: unknown): string | undefined {
  const property = themeProperty(name)
  return property === undefined ? undefined : `var(${property}, ${DEFAULT_COLOR})`
}

/** The value a theme gives a variable, or the default of `core:color` (UI-2.4). */
export function themeValue(theme: Theme | undefined, name: string): string {
  const value = theme?.variables[name]
  return typeof value === 'string' && COLOR.test(value) ? value : DEFAULT_COLOR
}

/**
 * The style of the stage for a theme: every variable as a custom property, and the renderer's own colors mapped to
 * the theme's (UI-2.7), with its mode for what the browser draws itself (UI-2.6).
 */
export function themeStyle(theme: Theme): Record<string, string> {
  const style: Record<string, string> = {}
  for (const [name, value] of Object.entries(theme.variables)) {
    const property = themeProperty(name)
    // a value that is no parsed color never reaches a style (UI-3.3, T6)
    if (property !== undefined && COLOR.test(value)) style[property] = value
  }
  const core = (name: string): string => themeColor(name) as string
  Object.assign(style, {
    '--bg': core('@background'),
    '--canvas': core('@background'),
    '--surface': core('@surface'),
    '--chip': core('@surface'),
    '--flash': core('@surface'),
    '--text': core('@text'),
    '--muted': core('@neutral'),
    '--border': core('@border'),
    '--border-strong': core('@border'),
    '--accent': core('@accent'),
    // the tones UI icons are drawn in, at rest, under the pointer and on (dataset.md DS-23.58)
    '--icon': core('@icon'),
    '--icon-hover': core('@icon_hover'),
    '--icon-on': core('@icon_on'),
    // what is drawn over the accent, with no color of its own (UI-2.5)
    '--on-accent': readableOn(themeValue(theme, '@accent'), theme),
    '--info': core('@info'),
    '--ok': core('@success'),
    '--warn': core('@warning'),
    '--danger': core('@danger'),
    'color-scheme': theme.mode,
    background: core('@background'),
    color: core('@text'),
  })
  return style
}

/**
 * The colors an element sets (dataset.md DS-23.26): `@color` for its text and icons, `@background` behind them. Over a
 * background with no `@color`, its text is the theme's `@text` or `@background`, whichever contrasts more (UI-2.5).
 */
export function elementLook(attributes: Readonly<Record<string, unknown>>, theme: Theme | undefined): Record<string, string> {
  const style: Record<string, string> = {}
  const color = themeColor(attributes['@color'])
  const background = themeColor(attributes['@background'])
  if (background !== undefined) {
    style.background = background
    if (color === undefined && theme !== undefined) style.color = readableOn(themeValue(theme, attributes['@background'] as string), theme)
  }
  if (color !== undefined) style.color = color
  return style
}
