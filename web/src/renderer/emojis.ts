/**
 * The emojis of this core UI (dataset.md DS-23.58): the pictures it draws for the icons of widgets, minimalist colored
 * representations of an object or a concept, on a 32 × 32 grid. Their colors are their own, the same in every theme, as
 * an emoji's are. Each is its shapes, drawn as SVG elements: never markup to parse (core-ui.md UI-3.1).
 */
export interface Shape {
  readonly tag: 'path' | 'rect' | 'circle'
  readonly attrs: Readonly<Record<string, string>>
}

export const EMOJIS: Readonly<Record<string, readonly Shape[]>> = {
  // a star: a favorite, golden, its center lighter
  star: [
    { tag: 'path', attrs: { d: 'M16 3.5l3.8 7.7 8.5 1.2-6.2 6 1.5 8.4L16 22.8l-7.6 4 1.5-8.4-6.2-6 8.5-1.2z', fill: '#FFC83D', stroke: '#F0A818', 'stroke-width': '1.4', 'stroke-linejoin': 'round' } },
    { tag: 'path', attrs: { d: 'M16 9.5l2 4.1 4.5.6-3.3 3.2.8 4.5-4-2.1z', fill: '#FFE08A' } },
  ],
  // a brain: two pink halves, their folds a darker pink
  brain: [
    { tag: 'path', attrs: { d: 'M16 6c-2-2.5-6.5-2.3-8.2.6C4.6 7.2 3 10.2 4 13c-1.8 1.6-2 4.6-.3 6.4-.6 3 1.6 5.8 4.6 6 1.2 2.4 4.4 3.2 6.6 1.6L16 26z', fill: '#F6A9C4' } },
    { tag: 'path', attrs: { d: 'M16 6c2-2.5 6.5-2.3 8.2.6 3.2.6 4.8 3.6 3.8 6.4 1.8 1.6 2 4.6.3 6.4.6 3-1.6 5.8-4.6 6-1.2 2.4-4.4 3.2-6.6 1.6L16 26z', fill: '#EF8BB0' } },
    { tag: 'path', attrs: { d: 'M16 7.5v18.5M10.2 10c1.5.2 2.6 1.3 2.8 2.8M7.6 15.6c1.8-.6 3.6 0 4.6 1.5M10 21.2c1-.9 2.6-1.1 3.8-.4M21.8 10c-1.5.2-2.6 1.3-2.8 2.8M24.4 15.6c-1.8-.6-3.6 0-4.6 1.5M22 21.2c-1-.9-2.6-1.1-3.8-.4', fill: 'none', stroke: '#C4507A', 'stroke-width': '1.5', 'stroke-linecap': 'round' } },
  ],
  // a widget: four tiles of four colors, one of them round
  widget: [
    { tag: 'rect', attrs: { x: '5', y: '5', width: '10', height: '10', rx: '2.5', fill: '#7C8CF8' } },
    { tag: 'rect', attrs: { x: '17', y: '5', width: '10', height: '10', rx: '2.5', fill: '#F7B955' } },
    { tag: 'rect', attrs: { x: '5', y: '17', width: '10', height: '10', rx: '2.5', fill: '#5CC8A8' } },
    { tag: 'circle', attrs: { cx: '22', cy: '22', r: '5', fill: '#F27C8C' } },
  ],
  // a note: a yellow sticky note, its corner folded, three lines written
  note: [
    { tag: 'path', attrs: { d: 'M6 5h20a1 1 0 0 1 1 1v14l-7 7H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z', fill: '#FFD95A' } },
    { tag: 'path', attrs: { d: 'M20 27v-6a1 1 0 0 1 1-1h6z', fill: '#E6B52E' } },
    { tag: 'path', attrs: { d: 'M10 11h12M10 15.5h12M10 20h6', stroke: '#A87A12', 'stroke-width': '1.6', 'stroke-linecap': 'round', opacity: '.6' } },
  ],
  // a task: done, a white check on green
  task: [
    { tag: 'circle', attrs: { cx: '16', cy: '16', r: '11', fill: '#4CC38A' } },
    { tag: 'path', attrs: { d: 'M10.5 16.5l3.6 3.6 7.4-8', fill: 'none', stroke: '#fff', 'stroke-width': '2.6', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' } },
  ],
  // a checklist: a blue clipboard, a page with two checked lines
  checklist: [
    { tag: 'rect', attrs: { x: '6', y: '5', width: '20', height: '23', rx: '2.5', fill: '#8AB4F8' } },
    { tag: 'rect', attrs: { x: '11', y: '3', width: '10', height: '5', rx: '1.5', fill: '#4F7FD6' } },
    { tag: 'rect', attrs: { x: '9', y: '10', width: '14', height: '15', rx: '1', fill: '#fff' } },
    { tag: 'path', attrs: { d: 'M11 14l1.4 1.4 2.4-2.6M11 20l1.4 1.4 2.4-2.6', fill: 'none', stroke: '#4CC38A', 'stroke-width': '1.6', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' } },
    { tag: 'path', attrs: { d: 'M17 14h4M17 20h4', stroke: '#9AA3B2', 'stroke-width': '1.6', 'stroke-linecap': 'round' } },
  ],
  // a list: a violet card, three items one under another
  list: [
    { tag: 'rect', attrs: { x: '5', y: '6', width: '22', height: '20', rx: '3', fill: '#B79CF7' } },
    { tag: 'circle', attrs: { cx: '10', cy: '11.5', r: '1.6', fill: '#fff' } },
    { tag: 'circle', attrs: { cx: '10', cy: '16', r: '1.6', fill: '#fff' } },
    { tag: 'circle', attrs: { cx: '10', cy: '20.5', r: '1.6', fill: '#fff' } },
    { tag: 'path', attrs: { d: 'M14 11.5h9M14 16h9M14 20.5h6', stroke: '#fff', 'stroke-width': '2', 'stroke-linecap': 'round' } },
  ],
  // a folder: amber, its tab on top, its front a shade lighter
  folder: [
    { tag: 'path', attrs: { d: 'M4 9a2.5 2.5 0 0 1 2.5-2.5h6l2.5 3h10.5A2.5 2.5 0 0 1 28 12v12.5a2.5 2.5 0 0 1-2.5 2.5h-19A2.5 2.5 0 0 1 4 24.5z', fill: '#E9A23B' } },
    { tag: 'path', attrs: { d: 'M4 13.5A2.5 2.5 0 0 1 6.5 11h19a2.5 2.5 0 0 1 2.5 2.5v11a2.5 2.5 0 0 1-2.5 2.5h-19A2.5 2.5 0 0 1 4 24.5z', fill: '#FFC861' } },
  ],
  // animals: a cat, orange, its ears pointed and pink inside
  cat: [
    { tag: 'path', attrs: { d: 'M6.5 15L8 4.5l6.5 5h3l6.5-5 1.5 10.5A9.5 9.5 0 1 1 6.5 15z', fill: '#F4A340' } },
    { tag: 'path', attrs: { d: 'M9.5 8.5l.6 4 3-2.2zM22.5 8.5l-.6 4-3-2.2z', fill: '#FFC2D1' } },
    { tag: 'circle', attrs: { cx: '12.5', cy: '17', r: '1.6', fill: '#3B2A1A' } },
    { tag: 'circle', attrs: { cx: '19.5', cy: '17', r: '1.6', fill: '#3B2A1A' } },
    { tag: 'path', attrs: { d: 'M14.6 20.5h2.8L16 22z', fill: '#E8708E' } },
  ],
  // animals: a bird, round and blue, a pale belly, a yellow beak
  bird: [
    { tag: 'circle', attrs: { cx: '15', cy: '17', r: '10', fill: '#5BA4F0' } },
    { tag: 'path', attrs: { d: 'M9 21a7 6 0 0 0 12 0c0-2-3-3.5-6-3.5S9 19 9 21z', fill: '#D6EBFF' } },
    { tag: 'path', attrs: { d: 'M7 15c3-1 6 0 7.5 3-3.5 1-6 0-7.5-3z', fill: '#3F7FCC' } },
    { tag: 'circle', attrs: { cx: '19', cy: '13', r: '1.6', fill: '#1F2A3A' } },
    { tag: 'path', attrs: { d: 'M24.5 14l5 2.2-5 2.2z', fill: '#F7B955' } },
  ],
  // technology: a laptop, its screen blue, its base gray
  laptop: [
    { tag: 'rect', attrs: { x: '6', y: '7', width: '20', height: '14', rx: '2', fill: '#4A5568' } },
    { tag: 'rect', attrs: { x: '8', y: '9', width: '16', height: '10', rx: '1', fill: '#8AB4F8' } },
    { tag: 'path', attrs: { d: 'M3 23h26l-2 3H5z', fill: '#A0AEC0' } },
  ],
  // technology: a phone, dark, its screen blue, a button below it
  phone: [
    { tag: 'rect', attrs: { x: '9', y: '3', width: '14', height: '26', rx: '3', fill: '#2D3748' } },
    { tag: 'rect', attrs: { x: '11', y: '6', width: '10', height: '17', rx: '1', fill: '#8AB4F8' } },
    { tag: 'circle', attrs: { cx: '16', cy: '26', r: '1.4', fill: '#A0AEC0' } },
  ],
  // technology: a cluster, a violet hub and four green nodes around it, linked
  cluster: [
    { tag: 'path', attrs: { d: 'M16 16L7 7M16 16l9-9M16 16l-9 9M16 16l9 9', stroke: '#9AA3B2', 'stroke-width': '2', 'stroke-linecap': 'round' } },
    { tag: 'circle', attrs: { cx: '16', cy: '16', r: '5.5', fill: '#7C8CF8' } },
    { tag: 'circle', attrs: { cx: '7', cy: '7', r: '3.5', fill: '#5CC8A8' } },
    { tag: 'circle', attrs: { cx: '25', cy: '7', r: '3.5', fill: '#5CC8A8' } },
    { tag: 'circle', attrs: { cx: '7', cy: '25', r: '3.5', fill: '#5CC8A8' } },
    { tag: 'circle', attrs: { cx: '25', cy: '25', r: '3.5', fill: '#5CC8A8' } },
  ],
  // buildings: a house, a red roof, warm walls, a door and a window
  house: [
    { tag: 'path', attrs: { d: 'M7 15h18v12H7z', fill: '#FFE3B3' } },
    { tag: 'path', attrs: { d: 'M3.5 16L16 5l12.5 11z', fill: '#E8615A' } },
    { tag: 'rect', attrs: { x: '13.5', y: '19', width: '5', height: '8', rx: '1', fill: '#A0643C' } },
    { tag: 'rect', attrs: { x: '19.5', y: '17.5', width: '3.5', height: '3.5', rx: '.6', fill: '#8AB4F8' } },
  ],
  // buildings: an office, a tall gray block, rows of pale windows
  office: [
    { tag: 'rect', attrs: { x: '7', y: '3', width: '18', height: '25', rx: '1.5', fill: '#8A9BB0' } },
    { tag: 'path', attrs: { d: 'M10 7h3v3h-3zM14.5 7h3v3h-3zM19 7h3v3h-3zM10 12h3v3h-3zM14.5 12h3v3h-3zM19 12h3v3h-3zM10 17h3v3h-3zM19 17h3v3h-3z', fill: '#DCEBFF' } },
    { tag: 'rect', attrs: { x: '14', y: '21', width: '4', height: '7', fill: '#4A5568' } },
  ],
  // humans: a person, a round head, a green shirt
  person: [
    { tag: 'circle', attrs: { cx: '16', cy: '10', r: '5.5', fill: '#F2C29B' } },
    { tag: 'path', attrs: { d: 'M6 28a10 10 0 0 1 20 0z', fill: '#5CC8A8' } },
  ],
  // humans: people, one behind the other, violet and yellow
  people: [
    { tag: 'circle', attrs: { cx: '21', cy: '9', r: '4.5', fill: '#E5B08A' } },
    { tag: 'path', attrs: { d: 'M13 24a8 8 0 0 1 16 0z', fill: '#7C8CF8' } },
    { tag: 'circle', attrs: { cx: '12', cy: '13', r: '5', fill: '#F2C29B' } },
    { tag: 'path', attrs: { d: 'M3 29a9 9 0 0 1 18 0z', fill: '#F7B955' } },
  ],
}

/** A solid shape in the color of the icon: `soft` draws it as a lighter tone of that color, behind the rest. */
const solid = (tag: Shape['tag'], attrs: Record<string, string>, soft = false): Shape => ({ tag, attrs: { fill: 'currentColor', ...(soft ? { opacity: '.35' } : {}), ...attrs } })
const line = (d: string, width: string, soft = false): Shape => ({ tag: 'path', attrs: { d, fill: 'none', stroke: 'currentColor', 'stroke-width': width, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', ...(soft ? { opacity: '.55' } : {}) } })
/** A magnifier: a lens of the lighter tone in a ring, and its handle. */
const magnifier: readonly Shape[] = [solid('circle', { cx: '13', cy: '13', r: '8.5' }, true), { tag: 'circle', attrs: { cx: '13', cy: '13', r: '8.5', fill: 'none', stroke: 'currentColor', 'stroke-width': '3' } }, line('M19.8 19.8l6.7 6.7', '4')]

/**
 * The UI icons of this core UI (dataset.md DS-23.58): the pictures of what a person does to the UI, such as zooming or
 * opening a tab. Solid, in tones of one color, the color of where they stand, so they merge with the UI: an icon button
 * draws them in the theme's `@icon`, `@icon_hover` under the pointer, and `@icon_on` while it is on (DS-23.66). On a 32
 * × 32 grid, as the emojis. `widget` is the UI form of that emoji, for a button that adds one.
 */
export const UI_ICONS: Readonly<Record<string, readonly Shape[]>> = {
  // zoom in and out: a magnifier, a plus or a minus in its lens
  'zoom-in': [...magnifier, line('M9.3 13h7.4M13 9.3v7.4', '2.4')],
  'zoom-out': [...magnifier, line('M9.3 13h7.4', '2.4')],
  // light: a sun, its rays a lighter tone
  sun: [line('M16 3v3.5M16 25.5V29M3 16h3.5M25.5 16H29M6.8 6.8l2.5 2.5M22.7 22.7l2.5 2.5M6.8 25.2l2.5-2.5M22.7 9.3l2.5-2.5', '2.4', true), solid('circle', { cx: '16', cy: '16', r: '6' })],
  // dark: a crescent moon and a star of a lighter tone
  moon: [solid('path', { d: 'M19 4.5A11.5 11.5 0 1 0 27.5 20.5 9 9 0 0 1 19 4.5z' }), solid('circle', { cx: '25', cy: '8', r: '1.8' }, true)],
  // a tab: open in a new one, a square of the lighter tone, an arrow out of its corner
  tab: [solid('rect', { x: '4', y: '8', width: '20', height: '20', rx: '3' }, true), line('M14 18L25.5 6.5', '3'), solid('path', { d: 'M18 4h9a1 1 0 0 1 1 1v9z' })],
  // a pane: a window of the lighter tone, one side of it solid
  pane: [solid('rect', { x: '4', y: '6', width: '24', height: '20', rx: '2.5' }, true), solid('path', { d: 'M6.5 6H15v20H6.5A2.5 2.5 0 0 1 4 23.5v-15A2.5 2.5 0 0 1 6.5 6z' })],
  // a cloud: where a cluster keeps the dataset, three puffs on a flat base, the one behind of the lighter tone
  cloud: [
    solid('circle', { cx: '20', cy: '12.5', r: '6' }, true),
    solid('circle', { cx: '10', cy: '19', r: '5' }),
    solid('circle', { cx: '16', cy: '15.5', r: '6.5' }),
    solid('circle', { cx: '23', cy: '19.5', r: '4.5' }),
    solid('rect', { x: '10', y: '19', width: '13', height: '5', rx: '0' }),
  ],
  // a widget: four tiles, two solid and two of the lighter tone, one round
  widget: [solid('rect', { x: '5', y: '5', width: '10', height: '10', rx: '2.5' }), solid('rect', { x: '17', y: '5', width: '10', height: '10', rx: '2.5' }, true), solid('rect', { x: '5', y: '17', width: '10', height: '10', rx: '2.5' }, true), solid('circle', { cx: '22', cy: '22', r: '5' })],
}

/** The controls of DS-23.58, as lines in the color of the text, on a 16 × 16 grid. */
export const LINES: Readonly<Record<string, string>> = {
  check: 'M3 8.5 6.5 12 13 4.5',
  times: 'M4 4l8 8M12 4l-8 8',
  plus: 'M8 3v10M3 8h10',
  minus: 'M3 8h10',
  menu: 'M2.5 4h11M2.5 8h11M2.5 12h11',
}
