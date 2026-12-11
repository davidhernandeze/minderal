import { createDataset, type Core } from '@minderal/core'
import { afterEach, describe, expect, it } from 'vitest'
import { createApp, type App } from 'vue'
import { install, manualWay, watchInstall } from '../src/install'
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

/** A prompt to install, as Chromium offers it, whose person answers `outcome`. */
function offer(outcome: 'accepted' | 'dismissed'): Event & { shown: number } {
  const event = new Event('beforeinstallprompt', { cancelable: true }) as Event & { shown: number; prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }
  event.shown = 0
  event.prompt = async () => {
    event.shown += 1
  }
  event.userChoice = Promise.resolve({ outcome })
  return event
}

const CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

describe('app.md APP-12.7: installing from within the app', () => {
  it('Safari, which has no prompt, is told how by hand, on iOS and iPadOS and on macOS; other browsers there, or the app installed, are not', () => {
    const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'
    const ipad = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15'
    const chromeOnIos = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1'
    const firefox = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:133.0) Gecko/20100101 Firefox/133.0'
    const way = (userAgent: string, maxTouchPoints = 0, standalone = false) => manualWay({ userAgent, maxTouchPoints, standalone })
    expect([way(iphone, 5), way(ipad, 5), way(ipad, 0), way(chromeOnIos, 5), way(CHROME), way(firefox), way(iphone, 5, true)]).toEqual(['ios', 'ios', 'mac-safari', undefined, undefined, undefined, undefined])
  })

  it('a browser with a prompt shows it when asked, once; installed, nothing more is offered', async () => {
    const target = new EventTarget() as unknown as Window
    const one = watchInstall(target, { userAgent: CHROME, maxTouchPoints: 0, standalone: false })
    expect(one.way.value).toBeUndefined()
    const dismissed = offer('dismissed')
    target.dispatchEvent(dismissed)
    // kept for the person to ask, not shown by the browser
    expect([dismissed.defaultPrevented, one.way.value]).toEqual([true, 'prompt'])
    expect(await one.prompt()).toBe(false)
    expect([dismissed.shown, one.way.value]).toEqual([1, undefined])
    const accepted = offer('accepted')
    target.dispatchEvent(accepted)
    expect(await one.prompt()).toBe(true)
    target.dispatchEvent(offer('accepted'))
    expect(one.way.value).toBeUndefined()
    // installed another way, from the browser's own menu
    const other = watchInstall(target, { userAgent: CHROME, maxTouchPoints: 0, standalone: false })
    target.dispatchEvent(offer('accepted'))
    target.dispatchEvent(new Event('appinstalled'))
    expect(other.way.value).toBeUndefined()
  })
})

describe('core-ui.md UI-9.2: the install button, in the sidebar', () => {
  it('none until the browser offers to install; then an icon button beside the theme, whose click shows its prompt, gone once installed', async () => {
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
    await until(() => host.querySelector('.zoom-in') !== null)
    const button = (): HTMLButtonElement | null => host.querySelector('button[aria-label="Install the app"]')
    expect(button()).toBeNull()
    const offered = offer('accepted')
    window.dispatchEvent(offered)
    await until(() => button() !== null)
    expect(button()!.querySelector('svg')?.getAttribute('data-icon')).toBe('install')
    button()!.click()
    await until(() => button() === null)
    expect(offered.shown).toBe(1)
    expect(install.way.value).toBeUndefined()
  })
})

