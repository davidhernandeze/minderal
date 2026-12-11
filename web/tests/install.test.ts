import { createDataset, type Core } from '@minderal/core'
import { afterEach, describe, expect, it } from 'vitest'
import { createApp, type App } from 'vue'
import AppView from '../src/renderer/AppView.vue'

/** Installing the app (app.md §12): what a browser reads to install it, and the window it draws in. */
const mounted: { app: App; host: HTMLElement }[] = []
const cores: Core[] = []
const metas: HTMLMetaElement[] = []
afterEach(async () => {
  for (const { app, host } of mounted.splice(0)) {
    app.unmount()
    host.remove()
  }
  for (const meta of metas.splice(0)) meta.remove()
  await Promise.all(cores.splice(0).map(async (core) => core.close()))
})

async function until(check: () => boolean, timeout = 15_000): Promise<void> {
  const started = performance.now()
  while (!check()) {
    if (performance.now() - started > timeout) throw new Error('timed out')
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

describe('app.md §12: installing', () => {
  it('APP-12.1, APP-12.6: the manifest names the app, opens it in a window of its own, and gives icons of every kind, each there', async () => {
    const response = await fetch('/manifest.webmanifest')
    expect(response.ok).toBe(true)
    const manifest = (await response.json()) as { name: string; start_url: string; scope: string; display: string; icons: { src: string; sizes: string; type: string; purpose?: string }[] }
    expect(manifest).toMatchObject({ name: 'Minderal', short_name: 'Minderal', start_url: '/', scope: '/', display: 'standalone' })
    expect(manifest.icons.map((icon) => `${icon.sizes} ${icon.purpose ?? 'any'}`)).toEqual(['any any', '192x192 any', '512x512 any', '512x512 maskable'])
    // APP-12.6: a shortcut that makes a note, and the target of what other apps share, at the app's routes
    expect((manifest as unknown as { shortcuts: unknown }).shortcuts).toEqual([expect.objectContaining({ name: 'New note', url: '/new?preset=core:widget-note' })])
    expect((manifest as unknown as { share_target: unknown }).share_target).toEqual({ action: '/share', method: 'GET', params: { title: 'title', text: 'text', url: 'url' } })
    for (const src of [...manifest.icons.map((icon) => icon.src), 'icons/apple-touch-icon.png']) {
      const icon = await fetch(`/${src}`)
      expect(icon.ok, src).toBe(true)
      expect(icon.headers.get('content-type'), src).toMatch(/^image\//)
    }
  })

  it('APP-12.2: the window around the app takes the background of the theme shown', async () => {
    for (const media of ['(prefers-color-scheme: light)', '(prefers-color-scheme: dark)']) {
      const meta = document.createElement('meta')
      meta.name = 'theme-color'
      meta.media = media
      meta.content = '#123456'
      document.head.append(meta)
      metas.push(meta)
    }
    const core = await createDataset({ home: `minderal-app-test-${crypto.randomUUID()}` })
    cores.push(core)
    await core.ui.app({ width: 80, height: 40 })
    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp(AppView, { core })
    app.mount(host)
    mounted.push({ app, host })
    // what the app's background is drawn in
    await until(() => host.querySelector<HTMLElement>('.app-view')?.style.getPropertyValue('--tc-background') !== '')
    const shown = host.querySelector<HTMLElement>('.app-view')!.style.getPropertyValue('--tc-background')
    expect(shown).toMatch(/^#[0-9a-f]{6}/)
    await until(() => metas.every((meta) => meta.content === shown))
  })
})
