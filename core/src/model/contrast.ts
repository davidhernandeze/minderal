/**
 * Contrast (core-ui.md UI-2.5): the WCAG 2.2 contrast ratio of two sRGB colors, and which of a theme's `@text` and
 * `@background` reads best over a color. Colors are `core:color` values: `#rrggbb` or `#rrggbbaa` (DS-21.13).
 */

interface Rgba {
  readonly r: number
  readonly g: number
  readonly b: number
  readonly a: number
}

/** A `core:color` as channels from 0 to 1, or undefined for any other text. */
export function parseColor(color: string): Rgba | undefined {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})?$/.exec(color)
  if (match === null) return undefined
  const channel = (hex: string | undefined): number => (hex === undefined ? 1 : Number.parseInt(hex, 16) / 255)
  return { r: channel(match[1]), g: channel(match[2]), b: channel(match[3]), a: channel(match[4]) }
}

/** A color that is not opaque, blended over another (UI-2.5). */
function over(top: Rgba, under: Rgba): Rgba {
  const mix = (a: number, b: number): number => a * top.a + b * (1 - top.a)
  return { r: mix(top.r, under.r), g: mix(top.g, under.g), b: mix(top.b, under.b), a: 1 }
}

/** The relative luminance of an opaque color, as WCAG 2.2 defines it. */
function luminance(color: Rgba): number {
  const linear = (value: number): number => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
  return 0.2126 * linear(color.r) + 0.7152 * linear(color.g) + 0.0722 * linear(color.b)
}

/** The WCAG 2.2 contrast ratio of two colors, from 1 to 21, each blended over `background` first when it is not opaque. */
export function contrastRatio(one: string, other: string, background = '#ffffff'): number {
  const base = parseColor(background) ?? { r: 1, g: 1, b: 1, a: 1 }
  const opaque = { ...base, a: 1 }
  const a = parseColor(one)
  const b = parseColor(other)
  if (a === undefined || b === undefined) return 1
  const [first, second] = [luminance(over(a, opaque)), luminance(over(b, opaque))]
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05)
}

/**
 * What to draw over a color with no `@color` of its own (UI-2.5): the theme's `@text` or `@background`, whichever has
 * the higher contrast with it, and `@text` when they are equal. A color that is not opaque is blended over the
 * theme's `@background` first.
 */
export function readableOn(color: string, theme: { readonly variables: Readonly<Record<string, string>> }): string {
  const text = theme.variables['@text'] ?? '#000000'
  const background = theme.variables['@background'] ?? '#ffffff'
  return contrastRatio(background, color, background) > contrastRatio(text, color, background) ? background : text
}
