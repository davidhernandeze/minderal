import { createDataset, type Core } from '@minderal/core'
import { afterEach, describe, expect, inject, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { createApp, h, ref, shallowRef, type App } from 'vue'
import AppView from '../src/renderer/AppView.vue'

/**
 * Starting a cluster from the sidebar (core-ui.md UI-7.1): the cloud's switch opens this renderer's form, which attaches
 * the dataset to a real orchestrator of the CLI (cli.md §6); the page then draws the member core, the switch on.
 */
const mounted: { app: App; host: HTMLElement }[] = []
const cores: Core[] = []
afterEach(async () => {
  for (const { app, host } of mounted.splice(0)) {
    app.unmount()
    host.remove()
  }
  await Promise.all(cores.splice(0).map(async (core) => (core.isClosed ? undefined : core.close())))
})

async function until(check: () => boolean | Promise<boolean>, timeout = 8000): Promise<void> {
  const started = performance.now()
  while (!(await check())) {
    if (performance.now() - started > timeout) throw new Error('timed out')
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

describe('core-ui.md UI-7.1: starting a cluster', () => {
  it('the switch opens a form; the invitation and the first admin start the cluster, the switch is on, and a click on it opens the cluster', { timeout: 120_000 }, async () => {
    const home = `minderal-app-test-${crypto.randomUUID()}`
    const first = await createDataset({ home })
    cores.push(first)
    await first.ui.app({ width: 80, height: 40 })
    // the page draws whichever core it has: the member, once the cluster started
    const current = shallowRef<Core>(first)
    const generation = ref(0)
    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp({
      setup: () => () =>
        h(AppView, {
          key: generation.value,
          core: current.value,
          home,
          onClustered: (member: Core) => {
            cores.push(member)
            current.value = member
            generation.value += 1
          },
        }),
    })
    app.mount(host)
    mounted.push({ app, host })
    const toggle = (): HTMLButtonElement | null => host.querySelector('.cluster-switch')
    // the sidebar's cloud and its switch, off
    await until(() => host.querySelector('button[aria-label="Menu"]') !== null)
    ;(host.querySelector('button[aria-label="Menu"]') as HTMLButtonElement).click()
    await until(() => toggle() !== null)
    expect(toggle()!.getAttribute('aria-checked')).toBe('false')
    expect(toggle()!.querySelector('svg')?.getAttribute('data-icon')).toBe('cloud')
    toggle()!.click()
    // the form, this renderer's own, over the app: a URL that is no invitation is refused before anything is sent
    await until(() => document.querySelector('.cluster-form') !== null)
    expect(document.activeElement?.getAttribute('name')).toBe('invitation')
    await userEvent.keyboard('https://example.com/nothing')
    await userEvent.type(document.querySelector('.cluster-form input[name=username]')!, 'ana')
    await userEvent.type(document.querySelector('.cluster-form input[name=password]')!, 'ana-password-1')
    ;(document.querySelector('.cluster-form .start') as HTMLButtonElement).click()
    await until(() => document.querySelector('.cluster-form .failure') !== null)
    expect(document.querySelector('.cluster-form .failure')?.textContent).toContain('?add=')
    // the orchestrator's dataset invitation
    const invitation = document.querySelector('.cluster-form input[name=invitation]') as HTMLInputElement
    await userEvent.clear(invitation)
    await userEvent.type(invitation, inject('orchestratorInvitation'))
    ;(document.querySelector('.cluster-form .start') as HTMLButtonElement).click()
    await until(() => document.querySelector('.cluster-form') === null, 90_000)
    // the member, drawn afresh: the same dataset, in the cluster, the switch on, not to be turned off
    expect(current.value).not.toBe(first)
    expect(current.value.datasetId).toBe(first.datasetId)
    expect(current.value.cluster.orchestrator?.id).not.toBe(current.value.cluster.self?.id)
    await until(() => toggle()?.getAttribute('aria-checked') === 'true', 15_000)
    const member = current.value
    await until(async () => (await member.dataset.query({ '@extends': 'core:query-table', '@from': 'core:cluster' })).ids.length === 1, 30_000)
    // a click on the switch, on, opens the cluster its own view with its options (DS-28.13), and it stays on
    if (host.querySelector('.cluster-switch') === null) (host.querySelector('button[aria-label="Menu"]') as HTMLButtonElement).click()
    await until(() => toggle() !== null)
    toggle()!.click()
    await until(() => host.textContent?.includes('+ Device') === true, 15_000)
    expect(toggle()?.getAttribute('aria-checked') ?? 'true').toBe('true')
    // the favorites hold Home only: the cloud is the way to the cluster
    const favorites = (await member.dataset.read(member.ui.appId))?.stored['core:widget-favorites'] as string
    const list = (await member.dataset.read(favorites))?.stored['core:list'] as string
    expect((await member.dataset.children(list, {})).items).toHaveLength(1)
    // nothing drawn refused
    expect(host.textContent).not.toMatch(/unknown_key|not_an_option|not_valid/)
  })
})
