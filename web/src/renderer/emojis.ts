/**
 * The emojis of this core UI (dataset.md DS-23.58): the pictures it draws for the icons of widgets, minimalist colored
 * representations of an object or a concept, on a 32 × 32 grid. Their colors are their own, the same in every theme, as
 * an emoji's are. Each is its shapes, drawn as SVG elements: never markup to parse (core-ui.md UI-3.1).
 */
export interface Shape {
  readonly tag: 'path' | 'rect' | 'circle' | 'ellipse'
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
  // animals: a dog, tan, its ears brown and floppy, a dark nose
  dog: [
    { tag: 'circle', attrs: { cx: '16', cy: '17', r: '10', fill: '#D9A066' } },
    { tag: 'path', attrs: { d: 'M6.5 9c-2 3-2 8 0 11l3-2c-1-3-1-6 0-8zM25.5 9c2 3 2 8 0 11l-3-2c1-3 1-6 0-8z', fill: '#8B5A2B' } },
    { tag: 'ellipse', attrs: { cx: '16', cy: '22', rx: '5', ry: '3.5', fill: '#F2D2A9' } },
    { tag: 'circle', attrs: { cx: '12.5', cy: '15.5', r: '1.5', fill: '#2B1D10' } },
    { tag: 'circle', attrs: { cx: '19.5', cy: '15.5', r: '1.5', fill: '#2B1D10' } },
    { tag: 'ellipse', attrs: { cx: '16', cy: '20.5', rx: '2', ry: '1.4', fill: '#2B1D10' } },
  ],
  // animals: a fish, orange, its tail behind it, one eye
  fish: [
    { tag: 'path', attrs: { d: 'M22 16l7-6v12z', fill: '#E8873A' } },
    { tag: 'ellipse', attrs: { cx: '14', cy: '16', rx: '11', ry: '7.5', fill: '#F7A64A' } },
    { tag: 'path', attrs: { d: 'M12 9.5c2 2 2 11 0 13', stroke: '#E8873A', 'stroke-width': '1.6', fill: 'none' } },
    { tag: 'circle', attrs: { cx: '7.5', cy: '14.5', r: '1.6', fill: '#1F2A3A' } },
  ],
  // animals: a rabbit, white, its long ears pink inside
  rabbit: [
    { tag: 'ellipse', attrs: { cx: '11.5', cy: '8.5', rx: '3', ry: '7', fill: '#EDEDED' } },
    { tag: 'ellipse', attrs: { cx: '20.5', cy: '8.5', rx: '3', ry: '7', fill: '#EDEDED' } },
    { tag: 'ellipse', attrs: { cx: '11.5', cy: '8.5', rx: '1.4', ry: '5', fill: '#F7B6C8' } },
    { tag: 'ellipse', attrs: { cx: '20.5', cy: '8.5', rx: '1.4', ry: '5', fill: '#F7B6C8' } },
    { tag: 'circle', attrs: { cx: '16', cy: '20', r: '9', fill: '#F7F7F7', stroke: '#D5D5D5', 'stroke-width': '1' } },
    { tag: 'circle', attrs: { cx: '12.5', cy: '19', r: '1.4', fill: '#2B2B2B' } },
    { tag: 'circle', attrs: { cx: '19.5', cy: '19', r: '1.4', fill: '#2B2B2B' } },
    { tag: 'path', attrs: { d: 'M14.6 22.5h2.8L16 24z', fill: '#E8708E' } },
  ],
  // animals: a turtle, its shell green with lighter plates, its head and feet out
  turtle: [
    { tag: 'circle', attrs: { cx: '26', cy: '18', r: '3.2', fill: '#8FCB6B' } },
    { tag: 'ellipse', attrs: { cx: '9', cy: '24', rx: '2.5', ry: '2', fill: '#8FCB6B' } },
    { tag: 'ellipse', attrs: { cx: '21', cy: '24', rx: '2.5', ry: '2', fill: '#8FCB6B' } },
    { tag: 'path', attrs: { d: 'M4 22a11 10 0 0 1 22 0z', fill: '#4E9A3E' } },
    { tag: 'path', attrs: { d: 'M11 22l2-6h4l2 6M15 16v-3', stroke: '#7CC35E', 'stroke-width': '1.6', fill: 'none' } },
    { tag: 'circle', attrs: { cx: '27', cy: '17.2', r: '.8', fill: '#1F2A3A' } },
  ],
  // animals: a butterfly, its wings violet and pink, its body dark
  butterfly: [
    { tag: 'path', attrs: { d: 'M15.5 15C12 7 4 5 4 11s5 7 11.5 6z', fill: '#9B7BF0' } },
    { tag: 'path', attrs: { d: 'M16.5 15C20 7 28 5 28 11s-5 7-11.5 6z', fill: '#9B7BF0' } },
    { tag: 'path', attrs: { d: 'M15.5 17C10 17 6 20 8 24s6 1 7.5-5zM16.5 17c5.5 0 9.5 3 7.5 7s-6 1-7.5-5z', fill: '#F48FB1' } },
    { tag: 'rect', attrs: { x: '15', y: '9', width: '2', height: '16', rx: '1', fill: '#3B2F4A' } },
  ],
  // nature: a tree, its round crown two greens, its trunk brown
  tree: [
    { tag: 'rect', attrs: { x: '14.25', y: '17', width: '3.5', height: '11', rx: '1', fill: '#9A6A3F' } },
    { tag: 'circle', attrs: { cx: '16', cy: '12.5', r: '9', fill: '#4E9A3E' } },
    { tag: 'circle', attrs: { cx: '13', cy: '10', r: '4.5', fill: '#6DBA54' } },
  ],
  // nature: a flower, five pink petals around a yellow center, on a green stem with a leaf
  flower: [
    { tag: 'path', attrs: { d: 'M16 17v11M16 24c-1.5-3-4.5-4-7-3.5 1 3 4 4.5 7 3.5', stroke: '#4E9A3E', 'stroke-width': '2', fill: '#6DBA54', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' } },
    { tag: 'circle', attrs: { cx: '16', cy: '6.5', r: '3.8', fill: '#F48FB1' } },
    { tag: 'circle', attrs: { cx: '21.4', cy: '10.4', r: '3.8', fill: '#F48FB1' } },
    { tag: 'circle', attrs: { cx: '19.3', cy: '16.8', r: '3.8', fill: '#F48FB1' } },
    { tag: 'circle', attrs: { cx: '12.7', cy: '16.8', r: '3.8', fill: '#F48FB1' } },
    { tag: 'circle', attrs: { cx: '10.6', cy: '10.4', r: '3.8', fill: '#F48FB1' } },
    { tag: 'circle', attrs: { cx: '16', cy: '12', r: '3.2', fill: '#FFC83D' } },
  ],
  // nature: a leaf, green, its midrib and veins lighter
  leaf: [
    { tag: 'path', attrs: { d: 'M6 26C4 14 12 5 27 5c0 15-9 23-21 21z', fill: '#5CB85C' } },
    { tag: 'path', attrs: { d: 'M5 27L22 10M12 20h6M15 17l.5-5.5M18.5 13.5H23', stroke: '#A8E08A', 'stroke-width': '1.6', fill: 'none', 'stroke-linecap': 'round' } },
  ],
  // nature: a mountain, grey-blue, a smaller one behind, its peak snowy
  mountain: [
    { tag: 'path', attrs: { d: 'M15 27L22.5 12 31 27z', fill: '#8E9BB0' } },
    { tag: 'path', attrs: { d: 'M2 27L13 7l11 20z', fill: '#6B7A93' } },
    { tag: 'path', attrs: { d: 'M13 7l3.6 6.5-2.1-1.2-1.5 1.7-1.5-1.7-2.1 1.2z', fill: '#fff' } },
  ],
  // nature: a wave, blue, curling over, its foam white
  wave: [
    { tag: 'path', attrs: { d: 'M3 27V19C5 11 11 5 19 5c5 0 9 3 9 7.5 0 3.5-3 5.5-6 5-2.5-.4-3.5-2.5-2.5-4.5-4 0-7 4-6 8.5C14.5 24 18 26 22 26c3 0 5-1 7-2.5V27z', fill: '#3B8ED8' } },
    { tag: 'path', attrs: { d: 'M19.5 13c1-2 3.5-2.8 5.5-1.6', stroke: '#fff', 'stroke-width': '1.8', fill: 'none', 'stroke-linecap': 'round' } },
    { tag: 'path', attrs: { d: 'M3 27c4 0 6-1.5 8-3s4-1.5 6 0 4 3 8 3 4-1 4-1V29H3z', fill: '#7CC0F0' } },
  ],
  // people: a child, small, a yellow shirt, a tuft of hair
  child: [
    { tag: 'circle', attrs: { cx: '16', cy: '12', r: '5', fill: '#F2C29B' } },
    { tag: 'path', attrs: { d: 'M13 7.5c1-2 5-2 6 0-2-.8-4-.8-6 0z', fill: '#8B5A2B' } },
    { tag: 'path', attrs: { d: 'M9 28a7 8 0 0 1 14 0z', fill: '#F7C948' } },
  ],
  // people: an elder, gray hair, glasses, a purple coat
  elder: [
    { tag: 'path', attrs: { d: 'M10 10a6 6 0 0 1 12 0v1H10z', fill: '#C9CED6' } },
    { tag: 'circle', attrs: { cx: '16', cy: '11.5', r: '5', fill: '#EEC1A0' } },
    { tag: 'path', attrs: { d: 'M11.5 11.5h3.6M16.9 11.5h3.6M15.1 11.5h1.8', stroke: '#4A5568', 'stroke-width': '1.2', fill: 'none' } },
    { tag: 'path', attrs: { d: 'M6 28a10 10 0 0 1 20 0z', fill: '#9F7AEA' } },
  ],
  // people: a student, a mortarboard cap, a blue sweater
  student: [
    { tag: 'circle', attrs: { cx: '16', cy: '13', r: '5', fill: '#F2C29B' } },
    { tag: 'path', attrs: { d: 'M5 8l11-4 11 4-11 4z', fill: '#2D3748' } },
    { tag: 'path', attrs: { d: 'M24 9v5', stroke: '#F7C948', 'stroke-width': '1.4' } },
    { tag: 'path', attrs: { d: 'M6 28a10 10 0 0 1 20 0z', fill: '#4C8BF5' } },
  ],
  // people: a worker, a yellow hard hat, an orange vest
  worker: [
    { tag: 'circle', attrs: { cx: '16', cy: '12', r: '5', fill: '#E5B08A' } },
    { tag: 'path', attrs: { d: 'M9.5 10a6.5 6.5 0 0 1 13 0zM8 10h16v1.6H8z', fill: '#F7C948' } },
    { tag: 'path', attrs: { d: 'M6 28a10 10 0 0 1 20 0z', fill: '#F08A3E' } },
    { tag: 'path', attrs: { d: 'M10 22v6M22 22v6', stroke: '#FFE08A', 'stroke-width': '1.6' } },
  ],
  // people: a family, two grown-ups and a child between them
  family: [
    { tag: 'circle', attrs: { cx: '9', cy: '10', r: '3.6', fill: '#F2C29B' } },
    { tag: 'path', attrs: { d: 'M3 25a6 7 0 0 1 12 0z', fill: '#5CC8A8' } },
    { tag: 'circle', attrs: { cx: '23', cy: '10', r: '3.6', fill: '#E5B08A' } },
    { tag: 'path', attrs: { d: 'M17 25a6 7 0 0 1 12 0z', fill: '#7C8CF8' } },
    { tag: 'circle', attrs: { cx: '16', cy: '17', r: '2.8', fill: '#F2C29B' } },
    { tag: 'path', attrs: { d: 'M11.5 28a4.5 5 0 0 1 9 0z', fill: '#F7C948' } },
  ],
  // reactions: a heart, red
  heart: [{ tag: 'path', attrs: { d: 'M16 27S4 19.5 4 11.5A6 6 0 0 1 16 9a6 6 0 0 1 12 2.5C28 19.5 16 27 16 27z', fill: '#F05A6E' } }],
  // reactions: a thumb up, yellow, a blue cuff
  'thumbs-up': [
    { tag: 'path', attrs: { d: 'M12 14l4.5-9c2 0 3 1.5 2.5 3.5L18 13h6.5a2.5 2.5 0 0 1 2.4 3.1l-2.2 8.4A3 3 0 0 1 21.8 27H12z', fill: '#F7C948' } },
    { tag: 'rect', attrs: { x: '5', y: '13', width: '6', height: '14', rx: '1.5', fill: '#4C8BF5' } },
  ],
  // reactions: a smile, a yellow face
  smile: [
    { tag: 'circle', attrs: { cx: '16', cy: '16', r: '12', fill: '#F7C948' } },
    { tag: 'circle', attrs: { cx: '12', cy: '13', r: '1.6', fill: '#5A3E1B' } },
    { tag: 'circle', attrs: { cx: '20', cy: '13', r: '1.6', fill: '#5A3E1B' } },
    { tag: 'path', attrs: { d: 'M10.5 18.5a6 5.5 0 0 0 11 0', stroke: '#5A3E1B', 'stroke-width': '1.8', fill: 'none', 'stroke-linecap': 'round' } },
  ],
  // reactions: sad, a yellow face, its mouth down and a blue tear
  sad: [
    { tag: 'circle', attrs: { cx: '16', cy: '16', r: '12', fill: '#F7C948' } },
    { tag: 'circle', attrs: { cx: '12', cy: '13', r: '1.6', fill: '#5A3E1B' } },
    { tag: 'circle', attrs: { cx: '20', cy: '13', r: '1.6', fill: '#5A3E1B' } },
    { tag: 'path', attrs: { d: 'M11 22a6 5 0 0 1 10 0', stroke: '#5A3E1B', 'stroke-width': '1.8', fill: 'none', 'stroke-linecap': 'round' } },
    { tag: 'path', attrs: { d: 'M21.5 15.5c1.2 1.6 1.6 2.6 1.6 3.3a1.6 1.6 0 0 1-3.2 0c0-.7.4-1.7 1.6-3.3z', fill: '#6FB6F5' } },
  ],
  // reactions: fire, an orange flame, its heart yellow
  fire: [
    { tag: 'path', attrs: { d: 'M16 3c1 5 7 8 7 15a7 7 0 0 1-14 0c0-4 2-6 3-8 .5 2 1.5 3 2.5 3.5C14 10 15 6 16 3z', fill: '#F57C35' } },
    { tag: 'path', attrs: { d: 'M16 15c.6 3 4 4 4 7.5a4 4 0 0 1-8 0c0-2.5 2-3.5 2.5-5.5.5 1 1 1.5 1.5 1.5z', fill: '#FFD35A' } },
  ],
  // office: a briefcase, brown, its handle and clasp
  briefcase: [
    { tag: 'path', attrs: { d: 'M12 9V7a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2', stroke: '#6B4423', 'stroke-width': '2', fill: 'none' } },
    { tag: 'rect', attrs: { x: '4', y: '9', width: '24', height: '17', rx: '2.5', fill: '#A0673A' } },
    { tag: 'rect', attrs: { x: '4', y: '15', width: '24', height: '2', fill: '#8A552E' } },
    { tag: 'rect', attrs: { x: '14', y: '14', width: '4', height: '4', rx: '1', fill: '#F7C948' } },
  ],
  // office: a calendar, white, its top red, its rings dark
  calendar: [
    { tag: 'rect', attrs: { x: '5', y: '7', width: '22', height: '20', rx: '2.5', fill: '#F7F7F7', stroke: '#D5D5D5', 'stroke-width': '1' } },
    { tag: 'path', attrs: { d: 'M5 9.5A2.5 2.5 0 0 1 7.5 7h17A2.5 2.5 0 0 1 27 9.5V13H5z', fill: '#F05A6E' } },
    { tag: 'path', attrs: { d: 'M11 5v5M21 5v5', stroke: '#4A5568', 'stroke-width': '2', 'stroke-linecap': 'round' } },
    { tag: 'path', attrs: { d: 'M10 17h3M15 17h3M20 17h2M10 22h3M15 22h3', stroke: '#A0AEC0', 'stroke-width': '2', 'stroke-linecap': 'round' } },
  ],
  // office: a pencil, yellow, its tip sharpened, its eraser pink
  pencil: [
    { tag: 'path', attrs: { d: 'M21 5l6 6-14 14-6-6z', fill: '#F7C948' } },
    { tag: 'path', attrs: { d: 'M7 19l6 6-8 2z', fill: '#F2D2A9' } },
    { tag: 'path', attrs: { d: 'M5 27l1-3.5 2.5 2.5z', fill: '#4A5568' } },
    { tag: 'path', attrs: { d: 'M21 5l2-2a2 2 0 0 1 3 0l3 3a2 2 0 0 1 0 3l-2 2z', fill: '#F48FB1' } },
  ],
  // office: a paperclip, a silver wire
  paperclip: [{ tag: 'path', attrs: { d: 'M20 9l-8.5 8.5a3 3 0 0 0 4.2 4.2l9-9a5 5 0 0 0-7-7l-9.5 9.5a7 7 0 0 0 9.9 9.9L25 18', stroke: '#8A94A6', 'stroke-width': '2.4', fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' } }],
  // office: a chart, three bars rising, blue, green and violet, on a line
  chart: [
    { tag: 'rect', attrs: { x: '6', y: '17', width: '5', height: '9', rx: '1', fill: '#4C8BF5' } },
    { tag: 'rect', attrs: { x: '13.5', y: '11', width: '5', height: '15', rx: '1', fill: '#5CC8A8' } },
    { tag: 'rect', attrs: { x: '21', y: '6', width: '5', height: '20', rx: '1', fill: '#9F7AEA' } },
    { tag: 'path', attrs: { d: 'M4 27h24', stroke: '#4A5568', 'stroke-width': '2', 'stroke-linecap': 'round' } },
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
  // people: a person, a round head, a green shirt
  person: [
    { tag: 'circle', attrs: { cx: '16', cy: '10', r: '5.5', fill: '#F2C29B' } },
    { tag: 'path', attrs: { d: 'M6 28a10 10 0 0 1 20 0z', fill: '#5CC8A8' } },
  ],
  // people: people, one behind the other, violet and yellow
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
  // a favorite: a solid star, which an icon button that is on draws in its on color (DS-23.76)
  favorite: [solid('path', { d: 'M16 3.5l3.8 7.7 8.5 1.2-6.2 6 1.5 8.4L16 22.8l-7.6 4 1.5-8.4-6.2-6 8.5-1.2z' })],
  // edit: a pencil across, its body solid and its tip of the lighter tone
  edit: [solid('path', { d: 'M21.2 5.2a2.5 2.5 0 0 1 3.5 0l2.1 2.1a2.5 2.5 0 0 1 0 3.5L12.6 25 7 25l0-5.6z' }), solid('path', { d: 'M7 19.4L12.6 25 5 27z' }, true)],
  // trash: a bin, its lid and handle solid and its body of the lighter tone, two slats down it
  trash: [
    solid('rect', { x: '13', y: '3.5', width: '6', height: '3', rx: '1' }),
    solid('rect', { x: '5', y: '6', width: '22', height: '3.5', rx: '1.5' }),
    solid('path', { d: 'M7.5 11.5h17l-1.4 14.2a2.5 2.5 0 0 1-2.5 2.3h-9.2a2.5 2.5 0 0 1-2.5-2.3z' }, true),
    line('M13 15v9M19 15v9', '2.2'),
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

/** An emoji as an SVG node, built shape by shape, never from markup (core-ui.md UI-3.1); undefined for one not known. */
export function emojiNode(name: string | undefined): SVGSVGElement | undefined {
  const shapes = name === undefined ? undefined : EMOJIS[name]
  if (shapes === undefined) return undefined
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 32 32')
  svg.setAttribute('aria-hidden', 'true')
  svg.classList.add('emoji')
  for (const shape of shapes) {
    const one = document.createElementNS('http://www.w3.org/2000/svg', shape.tag)
    for (const [key, value] of Object.entries(shape.attrs)) one.setAttribute(key, value)
    svg.append(one)
  }
  return svg
}

