import { onScopeDispose, ref, type Ref } from 'vue'

/** The parts of a browser's service workers the app uses: the real `navigator.serviceWorker`, or a test's. */
export type Workers = Pick<ServiceWorkerContainer, 'register' | 'controller' | 'addEventListener' | 'removeEventListener'>

export interface Updates {
  /** Whether a new build is installed and waits (app.md APP-12.4). */
  readonly ready: Ref<boolean>
  /** Saves what waits to be saved, lets the new build take over, and reloads into it. */
  apply(): Promise<void>
}

/** How often a running app asks whether there is a new build, besides each time it is shown again. */
const EVERY = 60 * 60 * 1000

/**
 * The app kept on this device and its updates (app.md APP-12.3, APP-12.4): registers the service worker, and tells when a
 * new build waits beside the running one. The new build never takes over by itself: `apply` saves first, so nothing a
 * person wrote is lost, then reloads into it. With no workers, a development server or a browser without them, nothing
 * is kept and no update ever waits.
 */
export function useUpdates(workers: Workers | undefined, options: { readonly save: () => Promise<void>; readonly reload: () => void; readonly url?: string }): Updates {
  const ready = ref(false)
  let registration: ServiceWorkerRegistration | undefined
  if (workers !== undefined) {
    const waits = (): void => {
      // a worker that waits while another runs the page: a first install has none running, and takes the page itself
      if (registration?.waiting != null && workers.controller != null) ready.value = true
    }
    const look = (): void => void registration?.update().catch(() => undefined)
    const shown = (): void => {
      if (document.visibilityState === 'visible') look()
    }
    workers
      .register(options.url ?? '/sw.js', { scope: '/', updateViaCache: 'none' })
      .then((one) => {
        registration = one
        const follow = (installing: ServiceWorker | null): void =>
          installing?.addEventListener('statechange', () => {
            if (installing.state === 'installed') waits()
          })
        waits()
        // one the browser found as the page opened is installing already; one found later is announced
        follow(one.installing)
        one.addEventListener('updatefound', () => follow(one.installing))
      })
      .catch(() => undefined)
    document.addEventListener('visibilitychange', shown)
    const timer = setInterval(look, EVERY)
    onScopeDispose(() => {
      document.removeEventListener('visibilitychange', shown)
      clearInterval(timer)
    })
  }

  async function apply(): Promise<void> {
    await options.save()
    const waiting = registration?.waiting
    if (workers === undefined || waiting == null) {
      options.reload()
      return
    }
    workers.addEventListener('controllerchange', () => options.reload(), { once: true })
    waiting.postMessage('take-over')
  }

  return { ready, apply }
}
