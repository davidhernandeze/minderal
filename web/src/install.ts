import { computed, ref, type ComputedRef, type Ref } from 'vue'

/** Chromium's prompt to install the app, which it offers once, early, as an event the page keeps to show later. */
interface InstallPrompt extends Event {
  prompt(): Promise<void>
  readonly userChoice: Promise<{ readonly outcome: 'accepted' | 'dismissed' }>
}

/** How this browser installs the app, if it can and the app is not installed already (app.md APP-12.7). */
export type InstallWay = 'prompt' | 'ios' | 'mac-safari'

export interface Install {
  /** How it installs here; none where it is installed already or cannot be. */
  readonly way: ComputedRef<InstallWay | undefined>
  /** Shows the browser's prompt, where it has one; says whether the person installed it. */
  prompt(): Promise<boolean>
}

/** Where a browser has no prompt: what a person does to install it by hand. */
export const HINTS: Readonly<Record<Exclude<InstallWay, 'prompt'>, string>> = {
  ios: 'Tap Share, then Add to Home Screen.',
  'mac-safari': 'In the menu bar, choose File, then Add to Dock.',
}

/** What the page tells of the browser it runs in. */
export interface Browser {
  readonly userAgent: string
  readonly maxTouchPoints: number
  /** Whether the app runs installed already, in a window of its own. */
  readonly standalone: boolean
}

/** The way a browser installs the app by hand, when it offers no prompt: Safari on iOS and iPadOS, and on macOS. */
export function manualWay(browser: Browser): InstallWay | undefined {
  if (browser.standalone) return undefined
  const agent = browser.userAgent
  const ios = /iPhone|iPad|iPod/.test(agent) || (/Macintosh/.test(agent) && browser.maxTouchPoints > 1)
  // only Safari installs on iOS, and other browsers there say who they are
  if (ios) return /CriOS|FxiOS|EdgiOS/.test(agent) ? undefined : 'ios'
  if (/Macintosh/.test(agent) && /Version\/(1[7-9]|[2-9]\d)\b.*Safari\//.test(agent) && !/Chrome|Chromium|Edg\//.test(agent)) return 'mac-safari'
  return undefined
}

/**
 * Installing the app from within it (app.md APP-12.7): a browser with a prompt, Chromium, offers it as an event, kept here
 * from the start of the page; Safari has none, and is told how. Once installed, or running installed, nothing is offered.
 */
export function watchInstall(target: Pick<Window, 'addEventListener'>, browser: Browser): Install {
  const offered: Ref<InstallPrompt | undefined> = ref()
  const installed = ref(browser.standalone)
  target.addEventListener('beforeinstallprompt', (event) => {
    // kept, to show when the person asks, not the browser's own way
    event.preventDefault()
    offered.value = event as InstallPrompt
  })
  target.addEventListener('appinstalled', () => {
    installed.value = true
    offered.value = undefined
  })
  const manual = manualWay(browser)
  const way = computed<InstallWay | undefined>(() => (installed.value ? undefined : offered.value !== undefined ? 'prompt' : manual))
  async function prompt(): Promise<boolean> {
    const event = offered.value
    if (event === undefined) return false
    // a prompt shows once: the next comes with another event
    offered.value = undefined
    await event.prompt()
    const { outcome } = await event.userChoice
    if (outcome === 'accepted') installed.value = true
    return outcome === 'accepted'
  }
  return { way, prompt }
}

/** This page's, watched from its start. */
export const install = watchInstall(window, {
  userAgent: navigator.userAgent,
  maxTouchPoints: navigator.maxTouchPoints,
  standalone: window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true,
})
