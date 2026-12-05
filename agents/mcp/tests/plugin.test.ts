import { execFile } from 'node:child_process'
import { cp, readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { createDataset } from '@minderal/core'
import { checkBundle } from '@minderal/kit'
import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { afterAll, describe, expect, it } from 'vitest'
import { ALL_TOOLS } from '../src/server.js'
import { cleanUp, orchestrator, temporary } from './support.js'

const run = promisify(execFile)
/** agents/, which holds mcp/, kit/ and plugin/ */
const root = fileURLToPath(new URL('../../', import.meta.url))
const plugin = join(root, 'plugin')
const skillsDir = join(plugin, 'skills')

afterAll(cleanUp, 120_000)

async function skills(): Promise<{ name: string; dir: string; text: string }[]> {
  const names = (await readdir(skillsDir)).filter((name) => !name.startsWith('.')).sort()
  return Promise.all(names.map(async (name) => ({ name, dir: join(skillsDir, name), text: await readFile(join(skillsDir, name, 'SKILL.md'), 'utf8') })))
}

describe('the plugin', () => {
  it('ships the bundle the sources build (npm run build:plugin in mcp/)', async () => {
    const { stdout } = await run(process.execPath, [join(root, 'mcp/scripts/build-plugin.mjs'), '--check'], { cwd: join(root, 'mcp') })
    expect(stdout).toMatch(/up to date/)
  }, 120_000)

  it('has four skills, each with a name, a description that says when to use it, and the references it cites', async () => {
    const all = await skills()
    expect(all.map((skill) => skill.name)).toEqual(['minderal-author', 'minderal-connect', 'minderal-data', 'minderal-query'])
    for (const skill of all) {
      const front = /^---\nname: (.+)\ndescription: (.+)\n---\n/.exec(skill.text)
      expect(front, skill.name).not.toBeNull()
      expect(front![1]).toBe(skill.name)
      const description = front![2]!
      expect(description).toMatch(/Use when/)
      expect(description.length).toBeLessThanOrEqual(1024)
      expect(skill.text.split('\n').length).toBeLessThan(500)
      for (const cited of skill.text.matchAll(/`(references\/[a-z0-9-]+\.md)`/g)) await expect(stat(join(skill.dir, cited[1]!))).resolves.toBeTruthy()
    }
  })

  it('names only tools the server has', async () => {
    const tools = new Set(ALL_TOOLS.map((tool) => tool.name))
    const prefixes = new Set([...tools].map((name) => name.split('_')[0]!))
    // snake_case words in backticks that are fields or values, not tools
    const notTools = new Set(['dataset_changed', 'not_undone', 'not_indexed', 'not_permitted', 'not_found', 'not_connected', 'not_valid', 'not_an_option', 'not_allowed', 'not_a_device_link', 'ui_problems', 'used_by_roles', 'max_nodes_per_user'])
    const named = new Map<string, string>()
    for (const skill of await skills()) {
      const texts = [skill.text]
      for (const file of await readdir(join(skill.dir, 'references')).catch(() => [])) texts.push(await readFile(join(skill.dir, 'references', file), 'utf8'))
      for (const text of texts) for (const match of text.matchAll(/`([a-z]+(?:_[a-z]+)+)`/g)) if (prefixes.has(match[1]!.split('_')[0]!) && !notTools.has(match[1]!) || tools.has(match[1]!)) named.set(match[1]!, skill.name)
    }
    expect([...named.keys()].filter((name) => !tools.has(name) && !notTools.has(name))).toEqual([])
    expect(named.size).toBeGreaterThan(30)
  })

  it('every bundle example in the skills checks clean on a new dataset', async () => {
    let examples = 0
    for (const skill of await skills()) {
      for (const block of skill.text.matchAll(/```json bundle\n([\s\S]*?)```/g)) {
        examples += 1
        const core = await createDataset({ home: await temporary() })
        try {
          const report = await checkBundle(core, JSON.parse(block[1]!) as unknown)
          expect({ skill: skill.name, ok: report.ok, failures: report.failures, compile: report.compile_errors, lints: report.lints }).toEqual({ skill: skill.name, ok: true, failures: [], compile: [], lints: [] })
        } finally {
          await core.close()
        }
      }
    }
    expect(examples).toBeGreaterThanOrEqual(2)
  }, 120_000)

  it('runs on its own once copied out of the repository: installed without scripts, over stdio, with a copy on LevelDB', async () => {
    const copy = await temporary('minderal-plugin-')
    await cp(plugin, copy, { recursive: true, filter: (source) => !source.includes(`${join(plugin, 'node_modules')}`) })
    await run('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund', '--prefer-offline'], { cwd: copy, timeout: 300_000 })
    const mcpJson = JSON.parse(await readFile(join(copy, '.mcp.json'), 'utf8')) as { mcpServers: { minderal: { command: string; args: string[] } } }
    const server = mcpJson.mcpServers.minderal
    const orch = await orchestrator()
    const transport = new StdioClientTransport({
      command: server.command === 'node' ? process.execPath : server.command,
      args: server.args.map((arg) => arg.replace('${CLAUDE_PLUGIN_ROOT}', copy)),
      env: { PATH: process.env['PATH'] ?? '', HOME: await temporary(), MINDERAL_MCP_HOME: await temporary(), MINDERAL_ORCHESTRATOR: orch.url, MINDERAL_OPERATOR_TOKEN: orch.operator, MINDERAL_USERNAME: 'ana', MINDERAL_PASSWORD: 'ana-password-1', MINDERAL_MCP_READY_TIMEOUT_MS: '60000' },
      stderr: 'pipe',
    })
    const client = new Client({ name: 'plugin-smoke', version: '0' })
    await client.connect(transport)
    try {
      expect((await client.listTools()).tools.length).toBe(ALL_TOOLS.length)
      const call = async (name: string, args: Record<string, unknown> = {}) => {
        const result = await client.callTool({ name, arguments: args })
        const text = (result.content as { text: string }[])[0]!.text
        if (result.isError === true) throw new Error(`${name}: ${text}`)
        return JSON.parse(text) as Record<string, any>
      }
      expect((await call('kit', { topic: 'overview' }))['text']).toMatch(/bundle_check/)
      const created = await call('dataset_create', { name: 'smoke' })
      expect(created['connection']).toMatchObject({ copy: true })
      const applied = await call('bundle_apply', { bundle: (await call('kit', { topic: 'cookbook', recipe: 'notes-list' }))['ops'] })
      expect(applied).toMatchObject({ applied: true })
      expect((await call('ui_preview'))['author_data']['ui']).toMatch(/Notes/)
    } finally {
      await client.close()
    }
  }, 600_000)
})
