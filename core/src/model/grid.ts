import { byCodePoint } from '../library/Library.js'

/**
 * The calculator (dataset.md DS-23.48–23.51): where the children of a grid are, in cells. A pure function
 * of the grid after its layers, so every core gives the same output for the same input
 * (`docs/grid-cases.json`). It knows no lengths, no content and no width.
 */

/** A child of `@children` as the calculator reads it (DS-23.49). A missing attribute reads its default (DS-23.36). */
export interface GridChildInput {
  readonly '@order'?: number
  readonly '@x_size'?: number
  readonly '@y_size'?: number
  readonly '@width'?: number | null
  readonly '@height'?: number | null
}

/** A child of `@fixed_children` as the calculator reads it (DS-23.47, DS-23.49). */
export interface FixedChildInput {
  readonly '@order'?: number
  readonly '@x'?: number
  readonly '@y'?: number
  readonly '@x_size'?: number
  readonly '@y_size'?: number
}

/** The input of the calculator (DS-23.49): shown children only, each a grid. */
export interface GridInput {
  readonly '@x_slots'?: number
  readonly '@y_slots'?: number
  readonly '@invert_x_direction'?: boolean
  readonly '@invert_y_direction'?: boolean
  readonly '@x_fixed_slots'?: number
  readonly '@y_fixed_slots'?: number
  readonly '@children'?: Readonly<Record<string, GridChildInput>>
  readonly '@fixed_children'?: Readonly<Record<string, FixedChildInput>>
}

/** The cells a child takes: its first column and line from 0, from the left and the top, and how many it takes. */
export interface Cell {
  readonly x: number
  readonly y: number
  readonly x_span: number
  readonly y_span: number
}

/**
 * The output of the calculator (DS-23.50). A divided axis gives its count; an axis that grows gives the least
 * length in rem of each of its tracks, from the first.
 */
/** A track of an axis that grows: its least length in rem, or `fill`, the length the other tracks leave (DS-23.44). */
export type Track = number | 'fill'

export interface GridOutput {
  readonly x_tracks: number | readonly Track[]
  readonly y_tracks: number | readonly Track[]
  readonly children: Readonly<Record<string, Cell>>
  readonly fixed: Readonly<Record<string, Cell>>
  readonly left_out: Readonly<Record<string, 'does_not_fit'>>
}

const REST = 0
/** The size of a child of `@children` that sets none (DS-23.36). */
const ONE = 1

/** In the order of DS-23.8: `@order`, then the names by code point. */
function ordered<T extends { readonly '@order'?: number }>(children: Readonly<Record<string, T>> | undefined): [string, T][] {
  return Object.entries(children ?? {}).sort(([a, one], [b, other]) => (one['@order'] ?? 0) - (other['@order'] ?? 0) || byCodePoint(a, b))
}

/** Gives where the children of a grid are (DS-23.48), or null when the grid is an error (DS-23.43, DS-23.12). */
export function calculate(input: GridInput): GridOutput | null {
  const columns = input['@x_slots'] ?? 1
  const lines = input['@y_slots'] ?? 1
  const growX = columns === 0
  const growY = lines === 0
  // a grid whose two counts are 0 is an error in that grid (DS-23.43)
  if (growX && growY) return null

  const taken = new Set<string>()
  const at = (x: number, y: number): string => `${x},${y}`
  const free = (x: number, y: number): boolean => (growX || x < columns) && (growY || y < lines) && !taken.has(at(x, y))
  const placed: [string, Cell][] = []
  const leftOut: Record<string, 'does_not_fit'> = {}
  const xLeast: number[] = []
  const yLeast: number[] = []
  let usedX = 0
  let usedY = 0
  const xFill = new Set<number>()
  const yFill = new Set<number>()

  /** Where a child fits from (x, y), with its size on each axis; a size of 0 takes the rest (DS-23.44). */
  const fit = (x: number, y: number, xSize: number, ySize: number): Cell | undefined => {
    if (!free(x, y)) return undefined
    const block = (spanX: number, spanY: number): boolean => {
      for (let dy = 0; dy < spanY; dy += 1) for (let dx = 0; dx < spanX; dx += 1) if (!free(x + dx, y + dy)) return false
      return true
    }
    let spanX = xSize === REST ? 1 : xSize
    let spanY = ySize === REST ? 1 : ySize
    if (!block(spanX, spanY)) return undefined
    // the rest: the free columns, or lines, from where it starts up to the edge or to the next one taken
    if (xSize === REST) while (block(spanX + 1, spanY)) spanX += 1
    if (ySize === REST) while (block(spanX, spanY + 1)) spanY += 1
    return { x, y, x_span: spanX, y_span: spanY }
  }

  for (const [name, child] of ordered(input['@children'])) {
    // on an axis that grows, a child takes one track; a size of 0 there makes that track fill (DS-23.44)
    const xSize = growX ? 1 : Math.min(child['@x_size'] ?? ONE, columns)
    const ySize = growY ? 1 : Math.min(child['@y_size'] ?? ONE, lines)
    let cell: Cell | undefined
    if (!growX) {
      // the lines from the first, and in each line the columns from the first (DS-23.45)
      const lastLine = growY ? usedY : lines - 1
      for (let y = 0; y <= lastLine && cell === undefined; y += 1) for (let x = 0; x < columns && cell === undefined; x += 1) cell = fit(x, y, xSize, ySize)
    } else {
      // with @x_slots 0, the columns from the first, and in each column the lines from the first
      for (let x = 0; x <= usedX && cell === undefined; x += 1) for (let y = 0; y < lines && cell === undefined; y += 1) cell = fit(x, y, xSize, ySize)
    }
    if (cell === undefined) {
      // a child that does not fit in a grid with no axis that grows is left out, and reported (DS-23.45)
      leftOut[name] = 'does_not_fit'
      continue
    }
    for (let dy = 0; dy < cell.y_span; dy += 1) for (let dx = 0; dx < cell.x_span; dx += 1) taken.add(at(cell.x + dx, cell.y + dy))
    usedX = Math.max(usedX, cell.x + cell.x_span)
    usedY = Math.max(usedY, cell.y + cell.y_span)
    // a track on an axis that grows is at least the largest length a child in it sets (DS-23.44, DS-23.50)
    if (growX) xLeast[cell.x] = Math.max(xLeast[cell.x] ?? 0, child['@width'] ?? 0)
    if (growY) yLeast[cell.y] = Math.max(yLeast[cell.y] ?? 0, child['@height'] ?? 0)
    if (growX && child['@x_size'] === REST) xFill.add(cell.x)
    if (growY && child['@y_size'] === REST) yFill.add(cell.y)
    placed.push([name, cell])
  }

  const countX = growX ? usedX : columns
  const countY = growY ? usedY : lines
  // the first track a child fills is the one that takes what the others leave; any other is its least length
  const track = (least: readonly number[], fill: ReadonlySet<number>, index: number): Track => (index === Math.min(...fill) ? 'fill' : (least[index] ?? 0))
  const xTracks = growX ? Array.from({ length: countX }, (_, index) => track(xLeast, xFill, index)) : columns
  const yTracks = growY ? Array.from({ length: countY }, (_, index) => track(yLeast, yFill, index)) : lines
  const invertX = input['@invert_x_direction'] === true
  const invertY = input['@invert_y_direction'] === true
  // inverting puts the first column on the right, the first line at the bottom, and mirrors the tracks (DS-23.45)
  const children: Record<string, Cell> = {}
  for (const [name, cell] of placed) {
    children[name] = {
      x: invertX ? countX - cell.x - cell.x_span : cell.x,
      y: invertY ? countY - cell.y - cell.y_span : cell.y,
      x_span: cell.x_span,
      y_span: cell.y_span,
    }
  }

  // fixed children lie over the area, from @x and @y, ignoring inverting (DS-23.47)
  const fixedColumns = input['@x_fixed_slots'] ?? 12
  const fixedLines = input['@y_fixed_slots'] ?? 12
  const fixed: Record<string, Cell> = {}
  for (const [name, child] of ordered(input['@fixed_children'])) {
    const x = child['@x'] ?? 0
    const y = child['@y'] ?? 0
    if (x >= fixedColumns || y >= fixedLines) {
      leftOut[name] = 'does_not_fit'
      continue
    }
    const xSize = child['@x_size'] ?? ONE
    const ySize = child['@y_size'] ?? ONE
    // 0 takes the rest up to the edge, and a size is at most what is left
    fixed[name] = { x, y, x_span: xSize === REST ? fixedColumns - x : Math.min(xSize, fixedColumns - x), y_span: ySize === REST ? fixedLines - y : Math.min(ySize, fixedLines - y) }
  }

  return {
    x_tracks: Array.isArray(xTracks) && invertX ? [...xTracks].reverse() : xTracks,
    y_tracks: Array.isArray(yTracks) && invertY ? [...yTracks].reverse() : yTracks,
    children,
    fixed,
    left_out: leftOut,
  }
}
