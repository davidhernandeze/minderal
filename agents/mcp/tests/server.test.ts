import { stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { configFrom } from '../src/config.js'
import { Context } from '../src/context.js'
import { serveHttp } from '../src/main.js'
import { ALL_TOOLS } from '../src/server.js'
import { Store } from '../src/state.js'
import { cleanUp, connect, temporary } from './support.js'

afterEach(cleanUp)

describe('the server without an orchestrator', () => {
  it('lists every tool, with annotations that say what each does', async () => {
    const server = await connect({ MINDERAL_MCP_HOME: await temporary() })
    const { tools } = await server.client.listTools()
    expect(tools.map((one) => one.name).sort()).toEqual(ALL_TOOLS.map((one) => one.name).sort())
    expect(new Set(tools.map((one) => one.name)).size).toBe(tools.length)
    const byName = new Map(tools.map((one) => [one.name, one]))
    expect(byName.get('query_run')!.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false })
    expect(byName.get('neuron_create')!.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false })
    expect(byName.get('neuron_purge')!.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true })
    expect(byName.get('neuron_purge')!.inputSchema.properties).toHaveProperty('confirm')
  })

  it('--read-only registers only the tools that write nothing', async () => {
    const server = await connect({ MINDERAL_MCP_HOME: await temporary(), MINDERAL_MCP_READ_ONLY: '1' })
    const names = (await server.client.listTools()).tools.map((one) => one.name)
    for (const name of ['neuron_create', 'neuron_update', 'neuron_purge', 'bundle_apply', 'function_run', 'dataset_create', 'list_add', 'superseded_dismiss']) expect(names).not.toContain(name)
    for (const name of ['query_run', 'bundle_check', 'ui_preview', 'dataset_connect', 'orchestrator_login', 'kit']) expect(names).toContain(name)
  })

  it('refuses a destructive tool without confirm, before doing anything', async () => {
    const server = await connect({ MINDERAL_MCP_HOME: await temporary() })
    const refused = await server.call('neuron_purge', { id: 'data:x', rev: '1-x' }, { error: true })
    expect(refused).toMatchObject({ error: 'confirm_required' })
    expect(refused['message']).toMatch(/Ask the user first/)
  })

  it('serves the kit, the rules and core definitions without a connection', async () => {
    const server = await connect({ MINDERAL_MCP_HOME: await temporary() })
    expect((await server.call('kit', { topic: 'overview' }))['text']).toMatch(/bundle_check/)
    expect((await server.call('kit', { topic: 'catalog', group: 'widgets' }))['text']).toMatch(/core:widget-note/)
    expect((await server.call('kit', { topic: 'cookbook', recipe: 'reading-club' }))['ops']).toHaveLength(6)
    expect((await server.call('spec_lookup', { ids: ['DS-19.4'] }))['text']).toMatch(/Why: In own form an unknown key is refused/)
    expect((await server.call('definition_describe', { id: 'core:widget-task' }))['text']).toMatch(/done: core:boolean = false/)
    expect(await server.call('query_run', { query: {} }, { error: true })).toMatchObject({ error: 'not_connected' })
    const resource = await server.client.readResource({ uri: 'minderal://rules/DS-24.16' })
    expect((resource.contents[0] as { text: string }).text).toMatch(/^DS-24\.16/)
  })

  it('serves Streamable HTTP on this machine only, at /mcp', async () => {
    const home = await temporary()
    const ctx = new Context(configFrom([], { MINDERAL_MCP_HOME: home }), await Store.open(home))
    const served = await serveHttp(ctx, 0)
    try {
      expect(served.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/mcp$/)
      const client = new Client({ name: 'http-test', version: '0' })
      await client.connect(new StreamableHTTPClientTransport(new URL(served.url)))
      expect((await client.listTools()).tools.length).toBe(ALL_TOOLS.length)
      const rule = await client.callTool({ name: 'spec_lookup', arguments: { ids: ['DS-27.7'] } })
      expect((rule.content as { text: string }[])[0]!.text).toMatch(/DS-27\.7/)
      await client.close()
      expect((await fetch(served.url, { method: 'POST', headers: { origin: 'https://elsewhere.example' } })).status).toBe(403)
      expect((await fetch(served.url.replace('/mcp', '/'))).status).toBe(404)
    } finally {
      await served.close()
    }
  })

  it('keeps no token on disk: renewal tokens an earlier version kept are removed, and state.json is its owner\'s alone', async () => {
    const home = await temporary()
    await writeFile(join(home, 'tokens.json'), '{"http://127.0.0.1:1/x":{"c1":{"renewal":"old-renewal","expires_at":null}}}', { mode: 0o600 })
    const store = await Store.open(home)
    await expect(stat(join(home, 'tokens.json'))).rejects.toMatchObject({ code: 'ENOENT' })
    await store.saveProfile({ url: 'http://127.0.0.1:1/x', username: 'ana' })
    expect((await stat(join(home, 'state.json'))).mode & 0o777).toBe(0o600)
  })
})
