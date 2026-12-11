import { createDataset, type Core } from '@minderal/core'
import { afterEach, describe, expect, it } from 'vitest'
import { createApp, type App } from 'vue'
import AppView from '../src/renderer/AppView.vue'
import { askToKeepOnFirstUse, deviceStorage, sizeText, storage, type StorageManagerLike } from '../src/storage'

/** What this device keeps, and whether the browser may clear it (app.md APP-12.5, core-ui.md UI-9.1). */
const mounted: { app: App; host: HTMLElement }[] = []
const cores: Core[] = []
afterEach(async () => {
  for (const { app, host } of mounted.splice(0)) {
    app.unmount()
    host.remove()
  }
  await Promise.all(cores.splice(0).map(async (core) => core.close()))
})

async function until(check: () => boolean, timeout = 15_000): Promise<void> {
  const started = performance.now()
  while (!check()) {
    if (performance.now() - started > timeout) throw new Error('timed out')
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

/** A storage manager a test plays: what it keeps, whether for good, and each time it is asked to. */
function played(kept: boolean, grants: boolean) {
  const asked: string[] = []
  const manager: StorageManagerLike = {
    estimate: async () => ({ usage: 3_250_000, quota: 1e9 }),
    persisted: async () => kept,
    persist: async () => {
      asked.push('persist')
      if (grants) kept = true
      return kept
    },
  }
  return { manager, asked }
}

describe('app.md APP-12.5: the datasets kept for good', () => {
  it('the first click or key asks the browser, once; what it answers is what is shown', async () => {
    const { manager, asked } = played(false, true)
    const device = deviceStorage(manager)
    const target = new EventTarget()
    askToKeepOnFirstUse(target, device)
    target.dispatchEvent(new Event('pointerdown'))
    target.dispatchEvent(new Event('keydown'))
    await until(() => device.persisted.value === true)
    expect(asked).toEqual(['persist'])
    expect(device.usage.value).toBe(3_250_000)
  })

  it('kept already, it asks nothing; a browser that says nothing of its storage is never asked', async () => {
    const kept = played(true, true)
    const device = deviceStorage(kept.manager)
    const target = new EventTarget()
    askToKeepOnFirstUse(target, device)
    target.dispatchEvent(new Event('pointerdown'))
    await until(() => device.persisted.value === true)
    expect(kept.asked).toEqual([])
    const none = deviceStorage(undefined)
    expect(none.supported).toBe(false)
    await none.keep()
    expect(none.persisted.value).toBeUndefined()
  })

  it('a size reads in B, KB, MB or GB', () => {
    expect([0, 999, 1_000, 3_250_000, 12_400_000, 2_000_000_000].map(sizeText)).toEqual(['0 B', '999 B', '1.0 KB', '3.3 MB', '12 MB', '2.0 GB'])
  })
})

describe('core-ui.md UI-9.1: what this device keeps, in the sidebar', () => {
  it('at the end of the line of the cloud: the space the app takes here, smaller, and a warning while the browser may clear it', async () => {
    const core = await createDataset({ home: `minderal-app-test-${crypto.randomUUID()}` })
    cores.push(core)
    await core.ui.app({ width: 80, height: 40 })
    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp(AppView, { core })
    app.mount(host)
    mounted.push({ app, host })
    await until(() => host.querySelector('button[aria-label="Menu"]') !== null)
    ;(host.querySelector('button[aria-label="Menu"]') as HTMLButtonElement).click()
    await until(() => host.querySelector('.storage') !== null)
    const shown = host.querySelector<HTMLElement>('.storage')!
    expect(shown.querySelector('.size')!.textContent).toMatch(/^\d+(\.\d)? (B|KB|MB|GB)$/)
    // in the line of the cloud, after it
    const switcher = host.querySelector('.cluster-switch')!
    expect(switcher.compareDocumentPosition(shown) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(Math.abs(switcher.getBoundingClientRect().top - shown.getBoundingClientRect().top)).toBeLessThan(16)
    // read, never clicked; smaller than the text around it; the warning follows what the browser says
    expect(shown.tagName).toBe('SPAN')
    expect(parseFloat(getComputedStyle(shown).fontSize)).toBeLessThan(parseFloat(getComputedStyle(switcher).fontSize))
    await storage.refresh()
    expect(shown.querySelector('.warning') !== null).toBe(storage.persisted.value === false)
  })
})
