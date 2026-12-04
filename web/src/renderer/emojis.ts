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
}
