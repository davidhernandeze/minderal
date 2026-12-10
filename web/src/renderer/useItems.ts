import type { Element, UiPage } from '@minderal/core'
import { inject, ref, watch, type Ref } from 'vue'
import { spaceKey, useRenderer, useWatchedReads } from './context'
import { isGone, within } from './sizes'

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
  /** What a person wrote in the search box of a searchable list (DS-23.52): UI state, never a neuron. */
  search: Ref<string>
} {
  const search = ref('')
  const { core } = useRenderer()
  const page = ref<UiPage>()
  const failure = ref<string>()
  let cursor: { after?: string; before?: string } = {}
  const follow = useWatchedReads(core, () => void load())

  // only the latest ask is shown: an older one that answers after it would show what was before (core-ui.md UI-4.4)
  let asked = 0
  async function load(): Promise<void> {
    const items = element.value.items
    if (items === undefined) return
    const ask = ++asked
    try {
      const next = await core.ui.items(items.address, { limit: Math.min(items.page_size, MOST), ...cursor, ...(search.value === '' ? {} : { search: search.value }) })
      if (ask !== asked) return
      // what held the list changed under it: it keeps what it shows until it is drawn again, or no more
      if (isGone(next.error)) return
      page.value = next
      failure.value = undefined
      follow(next.reads)
    } catch (error) {
      if (ask === asked) failure.value = error instanceof Error ? error.message : String(error)
    }
  }

  // the items hold as the part that holds the list does: past their range, they are asked for again (core-ui.md UI-5.7)
  const space = inject(spaceKey, ref(undefined))
  watch(space, (size) => {
    if (size === undefined || page.value === undefined) return
    if (page.value.items.some((item) => item.holds_for !== undefined && !within(size, item.holds_for))) void load()
  })

  watch(
    () => JSON.stringify(element.value.items?.address),
    () => {
      cursor = {}
      void load()
    },
    { immediate: true },
  )

  // a new text asks for the items again, from the first page (DS-23.53)
  let typing: ReturnType<typeof setTimeout> | undefined
  watch(search, () => {
    clearTimeout(typing)
    typing = setTimeout(() => {
      cursor = {}
      void load()
    }, 150)
  })

  return {
    page,
    failure,
    search,
    turn(to) {
      cursor = to
      void load()
    },
  }
}
