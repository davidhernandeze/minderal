import type { Core, Reads, Size } from '@minderal/core'
import { inject, onScopeDispose, type InjectionKey, type Ref } from 'vue'

/**
 * What every element of the renderer reaches: the core, and opening a neuron (core-ui.md UI-4.6). The
 * renderer draws what the core works out and decides nothing else (core-ui.md UI-4.1).
 */
export interface Renderer {
  readonly core: Core
  /**
   * Opening a neuron navigates a router to it (dataset.md DS-23.24, DS-29.7): the one given, else the router whose panel
   * the element is in, else the app's first.
   */
  openNeuron(id: string, router?: string): void
}

export const rendererKey: InjectionKey<Renderer> = Symbol('renderer')

/**
 * Where a modal is drawn (dataset.md DS-23.63): over the whole panel of the workspace it stands in, the nearest panel
 * above it; undefined outside any.
 */
export const modalHostKey: InjectionKey<() => HTMLElement | undefined> = Symbol('modal host')
/** The workspace whose panel an element is drawn in, if any: a modal inside it is drawn over that panel (DS-23.63). */
export const panelKey: InjectionKey<() => string | undefined> = Symbol('panel')

/**
 * The size, in rem, of the container of the nearest part that was asked for at one: the window, or the area of a
 * content. Lists inside it compare it with the range their items hold for (core-ui.md UI-5.7).
 */
export const spaceKey: InjectionKey<Ref<Size | undefined>> = Symbol('space')

/**
 * The settings of this device that the core places in the app (core-ui.md UI-2.2, UI-5.2, UI-7.1): zooming its base
 * size a step in or out, switching between light and dark, and whether the dataset is in a cluster, with the way to
 * start one. The view that draws the app keeps them.
 */
export interface Settings {
  zoom(direction: 'in' | 'out'): void
  canZoom(direction: 'in' | 'out'): boolean
  readonly mode: Ref<'light' | 'dark'>
  switchTheme(): void
  readonly clustered: Ref<boolean>
  /** UI-7.1: off, starts a cluster; on, opens it. */
  openCluster(): void
}

export const settingsKey: InjectionKey<Settings> = Symbol('settings')

export function useRenderer(): Renderer {
  const renderer = inject(rendererKey)
  if (renderer === undefined) throw new Error('An element is drawn outside the renderer')
  return renderer
}

/**
 * Asks for a part again when a neuron it read changes (core-ui.md UI-4.4), at most once every 16 ms, whether or not the
 * page is being painted: a window in the background, or a frame off screen, keeps up too. The caller keeps its UI
 * state, such as the page it shows, across each ask.
 */
export function useWatchedReads(core: Core, refresh: () => void): (reads: Reads) => void {
  let stop: (() => void) | undefined
  let pending = false
  const schedule = (): void => {
    if (pending) return
    pending = true
    setTimeout(() => {
      pending = false
      refresh()
    }, 16)
  }
  onScopeDispose(() => stop?.())
  return (reads) => {
    stop?.()
    stop = core.ui.watch(reads, schedule)
  }
}
