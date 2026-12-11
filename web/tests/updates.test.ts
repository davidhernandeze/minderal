import { afterEach, describe, expect, it } from 'vitest'
import { createApp, effectScope, h, type App } from 'vue'
import UpdateNotice from '../src/UpdateNotice.vue'
import { useUpdates, type Workers } from '../src/updates'

/** A new build of the app (app.md APP-12.4), with service workers a test plays: one runs the page, another may wait. */
const mounted: { app: App; host: HTMLElement }[] = []
afterEach(() => {
  for (const { app, host } of mounted.splice(0)) {
    app.unmount()
    host.remove()
  }
})

async function until(check: () => boolean, timeout = 5000): Promise<void> {
  const started = performance.now()
  while (!check()) {
    if (performance.now() - started > timeout) throw new Error('timed out')
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

/** Workers whose registration has a worker waiting or none, and that runs the page or not. */
function played(options: { controlled: boolean; waiting: boolean }) {
  const said: string[] = []
  const listeners = new Map<string, () => void>()
  const waiting = options.waiting ? ({ postMessage: (message: string) => said.push(`message ${message}`) } as unknown as ServiceWorker) : null
  const registration = { waiting, installing: null, update: async () => undefined, addEventListener: () => undefined } as unknown as ServiceWorkerRegistration
  const workers: Workers = {
    register: async () => registration,
    controller: options.controlled ? ({} as ServiceWorker) : null,
    addEventListener: ((type: string, listener: () => void) => listeners.set(type, listener)) as Workers['addEventListener'],
    removeEventListener: () => undefined,
  }
  return { workers, said, fire: (type: string) => listeners.get(type)?.() }
}

function shown(workers: Workers | undefined, said: string[]): HTMLElement {
  const scope = effectScope()
  const updates = scope.run(() =>
    useUpdates(workers, {
      save: async () => {
        await new Promise((resolve) => setTimeout(resolve, 20))
        said.push('saved')
      },
      reload: () => said.push('reloaded'),
    }),
  )!
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp({ render: () => h(UpdateNotice, { updates }) })
  app.mount(host)
  mounted.push({ app, host })
  return host
}

describe('app.md APP-12.4: a new build', () => {
  it('waiting beside the one that runs the page, it is said; Reload saves what waits first, then the new build takes over and the page reloads', async () => {
    const { workers, said, fire } = played({ controlled: true, waiting: true })
    const host = shown(workers, said)
    await until(() => host.querySelector('.update') !== null)
    expect(host.querySelector('.update')!.textContent).toContain('A new version is ready')
    host.querySelector<HTMLButtonElement>('.update button')!.click()
    await until(() => said.length === 2)
    expect(said).toEqual(['saved', 'message take-over'])
    expect(host.querySelector('.update button')!.textContent).toBe('Saving…')
    fire('controllerchange')
    expect(said).toEqual(['saved', 'message take-over', 'reloaded'])
  })

  it('a first install, which takes the page itself, says nothing; nor does a browser with no workers', async () => {
    const first = played({ controlled: false, waiting: true })
    const host = shown(first.workers, first.said)
    const none = shown(undefined, [])
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(host.querySelector('.update')).toBeNull()
    expect(none.querySelector('.update')).toBeNull()
  })
})
