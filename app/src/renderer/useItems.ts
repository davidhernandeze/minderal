import type { Element, UiPage } from '@minderal/core'
import { inject, ref, watch, type Ref } from 'vue'
import { spaceKey, useRenderer, useWatchedReads } from './context'
import { useEditors } from './editing'
import { within } from './sizes'

/** The most items one page shows here; a table asks for its own `@page_size` up to this (dataset.md DS-23.21). */
const MOST = 20

/**
 * The items of a list or a table, a page at a time (dataset.md DS-23.20, DS-23.21, DS-23.30). Which page
 * is shown is UI state, kept when the items are asked for again (core-ui.md UI-4.4, UI-4.5).
 */
export function useItems(element: Ref<Element>): {
  page: Ref<UiPage | undefined>
  failure: Ref<string | undefined>
  turn: (to: { after?: string; before?: string }) => void
} {
  const { core } = useRenderer()
  const page = ref<UiPage>()
  const failure = ref<string>()
  let cursor: { after?: string; before?: string } = {}
  const follow = useWatchedReads(core, () => void load())
  const editors = useEditors()

  async function load(): Promise<void> {
    const items = element.value.items
    if (items === undefined) return
    try {
      const next = await core.ui.items(items.address, { limit: Math.min(items.page_size, MOST), ...cursor }, undefined, { overlay: editors?.overlay.value ?? [] })
      page.value = next
      failure.value = undefined
      follow(next.reads)
    } catch (error) {
      failure.value = error instanceof Error ? error.message : String(error)
    }
  }

  // the items hold as the part that holds the list does: past their range, they are asked for again (core-ui.md UI-5.7)
  const space = inject(spaceKey, ref(undefined))
  watch(space, (size) => {
    if (size === undefined || page.value === undefined) return
    if (page.value.items.some((item) => item.holds_for !== undefined && !within(size, item.holds_for))) void load()
  })

  if (editors !== undefined) watch(editors.version, () => void load())

  watch(
    () => JSON.stringify(element.value.items?.address),
    () => {
      cursor = {}
      void load()
    },
    { immediate: true },
  )

  return {
    page,
    failure,
    turn(to) {
      cursor = to
      void load()
    },
  }
}
