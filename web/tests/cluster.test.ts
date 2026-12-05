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

async function until(check: () => boolean, timeout = 8000): Promise<void> {
  const started = performance.now()
  while (!check()) {
    if (performance.now() - started > timeout) throw new Error('timed out')
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

describe('core-ui.md UI-7.1: starting a cluster', () => {
  it('the switch opens a form; the invitation and the first admin start the cluster, the switch is on, and the cluster is a favorite', { timeout: 120_000 }, async () => {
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
    // the member, drawn afresh: the same dataset, in the cluster, the switch on and not to be turned off
    expect(current.value).not.toBe(first)
    expect(current.value.datasetId).toBe(first.datasetId)
    expect(current.value.cluster.orchestrator?.id).not.toBe(current.value.cluster.self?.id)
    await until(() => toggle()?.getAttribute('aria-checked') === 'true', 15_000)
    expect(toggle()!.disabled).toBe(true)
    // the cluster's widget, which its main node made, among the favorites after the home (DS-28.13)
    const member = current.value
    const favorites = (await member.dataset.read(member.ui.appId))?.stored['core:widget-favorites'] as string
    const list = (await member.dataset.read(favorites))?.stored['core:list'] as string
    const widget = (await member.dataset.query({ '@extends': 'core:query-table', '@from': 'core:widget-cluster' })).ids[0]
    expect(widget).toBeDefined()
    const items = await Promise.all((await member.dataset.children(list, {})).items.map(async (entry) => (await member.dataset.read(entry.id))?.stored['@item']))
    expect(items[1]).toBe(widget)
    // which the sidebar lists: the home, and the cluster
    await until(() => host.querySelectorAll('[data-cell="favorites"] .icon-button[aria-label="Open in a new pane"]').length === 2, 15_000)
    // its row: the cluster's icon and name, and nothing in the sidebar refused
    const sidebar = host.querySelector('[data-cell="sidebar"], [data-fixed="sidebar"]')!
    expect(sidebar.textContent).not.toMatch(/unknown_key|not_an_option|not_valid/)
    expect(sidebar.querySelector('.left-out, .generic')).toBeNull()
  })
})
