import type { Element } from '@minderal/core'
import { afterEach, describe, expect, it } from 'vitest'
import { createApp, nextTick, type App } from 'vue'
import UiModal from '../src/renderer/UiModal.vue'

/** Modals over one workspace (dataset.md DS-23.63). */
const mounted: { app: App; host: HTMLElement }[] = []
afterEach(() => {
  for (const { app, host } of mounted.splice(0)) {
    app.unmount()
    host.remove()
  }
})

const modal = (title: string): Element => ({ key: title, ui: 'core:ui-modal', chain: ['core:ui-modal'], attributes: { '@title': title }, children: [], left_out: [] }) as unknown as Element

function open(title: string): HTMLElement {
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(UiModal, { element: modal(title) })
  app.mount(host)
  mounted.push({ app, host })
  return host
}

describe('core-ui.md UI-4.13: modals', () => {
  it('the one opened last stands over those open before it, wherever each is written', async () => {
    open('First')
    open('Second')
    await nextTick()
    const layer = (title: string): number => Number(document.querySelector<HTMLElement>(`.modal[aria-label="${title}"]`)!.style.zIndex)
    expect(layer('Second')).toBeGreaterThan(layer('First'))
  })
})
