import { inspectInvitation, joinDataset, parseInvitation, type Core } from '@minderal/core'
import { afterEach, describe, expect, inject, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { createApp, type App } from 'vue'
import { HarnessCluster } from '../../core/tests/support/harness.js'
import AppView from '../src/renderer/AppView.vue'
import { qrCode } from '../src/renderer/qr'

/**
 * What an admin's node shows of its cluster (core-ui.md UI-7.2, UI-7.3): each node's status as the orchestrator tells it
 * over the channel, never in the dataset; and invitations made through the orchestrator's API with the password of the
 * user who owns this node, asked each time.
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

/** The users whose row says `(You)`, or undefined while none does. */
function youOf(host: HTMLElement): string[] | undefined {
  const rows = [...host.querySelectorAll('[data-key="you"]')].filter((one) => one.textContent === '(You)').map((one) => one.parentElement?.querySelector('[data-key="name"]')?.textContent ?? '')
  return rows.length === 0 ? undefined : rows
}

async function until(check: () => boolean, timeout = 15_000): Promise<void> {
  const started = performance.now()
  while (!check()) {
    if (performance.now() - started > timeout) throw new Error('timed out')
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

describe('core-ui.md UI-7.2, UI-7.3: a node\'s status, and invitations', () => {
  it('shows this node online, from the channel; makes a user invitation with the password, refusing a wrong one', { timeout: 120_000 }, async () => {
    const link = parseInvitation(inject('adminDeviceLink'))!
    const core = await joinDataset(`${link.orchestrator}/clusters/${inject('joinCluster')}`, { home: `minderal-app-test-${crypto.randomUUID()}`, token: link.token })
    cores.push(core)
    // this node's own core:node, once the main node records it (CL-1.8)
    let own: string | undefined
    const deadline = Date.now() + 30_000
    while (own === undefined && Date.now() < deadline) {
      own = (await core.dataset.lookup('core:node', 'node_id', core.nodeId))[0]
      if (own === undefined) await new Promise((resolve) => setTimeout(resolve, 200))
    }
    expect(own).toBeDefined()
    const kind = await core.dataset.create('core:widget', {
      '@name': 'Admin',
      '@to': { 'core:ui': { '@extends': 'core:ui-grid', '@x_slots': 1, '@y_slots': 0, '@children': { status: { '@height': 2, 'core:ui-node-status': { '@node': own } }, invite: { '@order': 1, '@height': 2, 'core:ui-invite': { '@target': 'user' } }, node: { '@order': 2, '@height': 2, 'core:ui-invite': { '@target': 'node' } } } } },
    }, { as: 'definition' })
    const page = await core.dataset.create(kind.id, {})
    await core.ui.app({ width: 80, height: 40 })
    const workspace = (await core.ui.panes()).workspace!
    await core.dataset.runStep(workspace, { '@extends': '@navigate()', '@router': workspace, '@neuron': page.id })
    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp(AppView, { core })
    app.mount(host)
    mounted.push({ app, host })

    // the status: online, as this core knows it, and no write made for it
    await until(() => host.querySelector('.node-status') !== null, 30_000)
    expect(host.querySelector('.node-status')?.getAttribute('data-online')).toBe('true')
    expect(host.querySelector('.node-status .label')?.textContent).toMatch(/^Online/)
    // the invitation: the password asked, a wrong one refused and nothing made
    ;(host.querySelector('[data-key="invite"] .invite .start') as HTMLButtonElement).click()
    await until(() => document.activeElement?.getAttribute('name') === 'password')
    // a modal over the whole panel of the workspace, as a modal is (DS-23.63)
    const modal = host.querySelector('.invite-modal') as HTMLElement
    expect(getComputedStyle(modal).position).toBe('absolute')
    const panel = modal.parentElement!.getBoundingClientRect()
    expect([modal.getBoundingClientRect().width, modal.getBoundingClientRect().height]).toEqual([panel.width, panel.height])
    expect(host.querySelector('.invite-modal label span')?.textContent).toBe('Password of ana')
    await userEvent.keyboard('wrong password{Enter}')
    await until(() => host.querySelector('.invite-modal .failure') !== null, 30_000)
    expect(host.querySelector('.invite-modal .failure')?.textContent).toMatch(/log in/)
    await userEvent.type(host.querySelector('.invite-modal input[name=password]')!, 'ana-password-1{Enter}')
    await until(() => host.querySelector('.invite-modal .link') !== null, 30_000)
    // this app's join link, of a user invitation of the cluster, not used yet
    const made = (host.querySelector('.invite-modal .link') as HTMLInputElement).value
    expect(made).toContain(`${location.origin}${location.pathname}#/join?`)
    const invitation = parseInvitation(made)!
    expect(invitation.kind).toBe('invite')
    expect(await inspectInvitation(invitation)).toEqual({ kind: 'invite', cluster: inject('joinCluster') })
    // and as a QR code of that link, to scan on the new device
    const qr = host.querySelector('.invite-modal svg.qr')!
    expect(qr.getAttribute('aria-label')).toBe('Invitation link as a QR code')
    expect(Number(qr.getAttribute('data-size'))).toBe(qrCode(made).size)
    // Done closes it
    ;([...host.querySelectorAll<HTMLButtonElement>('.invite-modal .actions button')].find((one) => one.textContent?.trim() === 'Done'))!.click()
    await until(() => host.querySelector('.invite-modal') === null)
    // a trusted node: the command that starts the node of the CLI with its invitation (cli.md CLI-7.1)
    ;(host.querySelector('[data-key="node"] .invite .start') as HTMLButtonElement).click()
    await until(() => document.activeElement?.getAttribute('name') === 'password')
    expect(host.querySelector('.invite-modal .title')?.textContent).toBe('Connect a trusted node')
    await userEvent.keyboard('ana-password-1{Enter}')
    await until(() => host.querySelector('.invite-modal .command') !== null, 30_000)
    const command = (host.querySelector('.invite-modal .command') as HTMLTextAreaElement).value
    // one argument: the orchestrator's URL with the cluster and the token
    const url = new URL(/^minderal node '([^']+)'$/.exec(command)![1]!)
    expect(url.searchParams.get('cluster')).toBe(inject('joinCluster'))
    expect(await inspectInvitation({ orchestrator: `${url.origin}${url.pathname}`, kind: 'trust', token: url.searchParams.get('token')! })).toEqual({ kind: 'trust', cluster: inject('joinCluster') })
    expect([...host.querySelectorAll('.invite-modal .actions button')].map((one) => one.textContent?.trim())).toContain('Copy the command')
    // a command is no QR code
    expect(host.querySelector('.invite-modal svg.qr')).toBeNull()
  })

  it('dataset.md DS-28.13: the cluster its main node set up, as its own view: its cards, its nodes as a graph around the cluster with their status, its users, and the invitations', { timeout: 120_000 }, async () => {
    const link = parseInvitation(inject('adminDeviceLinkTwo'))!
    const core = await joinDataset(`${link.orchestrator}/clusters/${inject('joinCluster')}`, { home: `minderal-app-test-${crypto.randomUUID()}`, token: link.token })
    cores.push(core)
    let cluster: string | undefined
    const deadline = Date.now() + 30_000
    while (cluster === undefined && Date.now() < deadline) {
      cluster = (await core.dataset.query({ '@extends': 'core:query-table', '@from': 'core:cluster' })).ids[0]
      if (cluster === undefined) await new Promise((resolve) => setTimeout(resolve, 200))
    }
    expect(cluster).toBeDefined()
    await core.ui.app({ width: 80, height: 40 })
    const workspace = (await core.ui.panes()).workspace!
    await core.dataset.runStep(workspace, { '@extends': '@navigate()', '@router': workspace, '@neuron': cluster! })
    const host = document.createElement('div')
    host.style.width = '1400px'
    document.body.append(host)
    const app = createApp(AppView, { core })
    app.mount(host)
    mounted.push({ app, host })
    // the graph: the cluster in the middle, and its nodes around it, this one among them online, from the channel
    await until(() => host.querySelector('.graph .node.center') !== null && host.querySelector(`.graph .node[data-node="${core.nodeId}"]`) !== null, 30_000)
    expect(host.querySelector(`.graph .node[data-node="${core.nodeId}"]`)?.getAttribute('data-online')).toBe('true')
    expect(host.querySelectorAll('.graph .node:not(.center)').length).toBeGreaterThanOrEqual(2)
    // the cards, each read: the most nodes a user may own is the cluster's default
    await until(() => [...host.querySelectorAll('.readonly')].some((one) => one.textContent === '5'), 30_000)
    expect(host.textContent).toContain('Max nodes per user')
    // its users, ana among them, an admin, and the one this node is for (dataset.md DS-27.11)
    await until(() => host.textContent?.includes('ana') === true, 30_000)
    expect(host.textContent).toContain('admin')
    await until(() => youOf(host) !== undefined, 30_000)
    expect(youOf(host)).toEqual(['ana'])
    // the invitations it offers, to an admin
    await until(() => host.querySelectorAll('.invite .start').length === 5)
    expect([...host.querySelectorAll('.invite .start')].map((one) => one.textContent?.trim()).sort()).toEqual(['+ Admin', '+ Dataset', '+ Device', '+ Node', '+ User'])
    // nothing in it refused
    expect(host.querySelector('.generic')).toBeNull()
  })

  it('core-ui.md UI-7.3: a node whose user is no admin shows the cluster with a device link alone, which opens the dataset on another device as theirs', { timeout: 120_000 }, async () => {
    const link = parseInvitation(inject('memberDeviceLink'))!
    const core = await joinDataset(`${link.orchestrator}/clusters/${inject('joinCluster')}`, { home: `minderal-app-test-${crypto.randomUUID()}`, token: link.token })
    cores.push(core)
    let cluster: string | undefined
    const deadline = Date.now() + 30_000
    while (cluster === undefined && Date.now() < deadline) {
      cluster = (await core.dataset.query({ '@extends': 'core:query-table', '@from': 'core:cluster' })).ids[0]
      if (cluster === undefined) await new Promise((resolve) => setTimeout(resolve, 200))
    }
    expect(cluster).toBeDefined()
    await core.ui.app({ width: 80, height: 40 })
    const workspace = (await core.ui.panes()).workspace!
    await core.dataset.runStep(workspace, { '@extends': '@navigate()', '@router': workspace, '@neuron': cluster! })
    const host = document.createElement('div')
    host.style.width = '1400px'
    document.body.append(host)
    const app = createApp(AppView, { core })
    app.mount(host)
    mounted.push({ app, host })
    // the view, bea among its users, once this node's user is known
    await until(() => host.textContent?.includes('bea') === true && host.textContent?.includes('Max nodes per user') === true, 30_000)
    // bea's row says it is hers, and ana's does not (dataset.md DS-27.11)
    await until(() => youOf(host) !== undefined, 30_000)
    expect(youOf(host)).toEqual(['bea'])
    await until(() => host.querySelector('.invite .start') !== null, 30_000)
    await new Promise((resolve) => setTimeout(resolve, 500))
    expect([...host.querySelectorAll('.invite .start')].map((one) => one.textContent?.trim())).toEqual(['+ Device'])
    // a device link of bea's, made with her password, as a join link and its QR code
    ;(host.querySelector('.invite .start') as HTMLButtonElement).click()
    await until(() => host.querySelector('.invite-modal input[name=password]') !== null)
    expect(host.querySelector('.invite-modal .title')?.textContent).toBe('+ Device')
    await userEvent.type(host.querySelector('.invite-modal input[name=password]')!, 'bea-password-1{Enter}')
    await until(() => host.querySelector('.invite-modal .link') !== null, 30_000)
    const invitation = parseInvitation((host.querySelector('.invite-modal .link') as HTMLInputElement).value)!
    expect(invitation.kind).toBe('link')
    expect(await inspectInvitation(invitation)).toMatchObject({ kind: 'link', cluster: inject('joinCluster') })
    expect(host.querySelector('.invite-modal svg.qr')).not.toBeNull()
  })

  it('core-ui.md UI-7.1: the cluster switch says the cluster is offline while its orchestrator cannot be reached, and stops once it can', { timeout: 120_000 }, async () => {
    const cluster = await HarnessCluster.start()
    const core = await joinDataset(cluster.endpoint, { home: `minderal-app-test-${crypto.randomUUID()}`, storage: { engine: 'local' } })
    cores.push(core)
    await core.ui.app({ width: 80, height: 40 })
    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp(AppView, { core })
    app.mount(host)
    mounted.push({ app, host })
    await until(() => host.querySelector('button[aria-label="Menu"]') !== null)
    ;(host.querySelector('button[aria-label="Menu"]') as HTMLButtonElement).click()
    const toggle = (): HTMLButtonElement | null => host.querySelector('.cluster-switch')
    await until(() => toggle()?.getAttribute('aria-checked') === 'true')
    expect(toggle()!.getAttribute('data-offline')).toBe('false')
    expect(toggle()!.querySelector('.offline-label')).toBeNull()
    // the orchestrator goes away: the switch stays on, and says offline
    await cluster.stop()
    await until(() => toggle()?.getAttribute('data-offline') === 'true', 30_000)
    expect(toggle()!.getAttribute('aria-checked')).toBe('true')
    expect(toggle()!.querySelector('.offline-label')?.textContent).toBe('Offline')
    // back: online again
    await cluster.restart()
    await until(() => toggle()?.getAttribute('data-offline') === 'false', 30_000)
    expect(toggle()!.querySelector('.offline-label')).toBeNull()
  })
})

