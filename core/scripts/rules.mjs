#!/usr/bin/env node
/**
 * Rule coverage: which rules of docs/dataset.md, docs/core-ui.md and docs/cluster.md the tests cite.
 *
 *   node scripts/rules.mjs              coverage by section
 *   node scripts/rules.mjs --phase 1    the rules in the scope of a phase of docs/implementation.md, and
 *                                       which of them no test cites yet
 *   node scripts/rules.mjs --missing    every rule no test cites, but those the ledger defers outside the phases
 *                                       or leaves to review (add --strict to fail when any is left)
 *
 * A test cites a rule by its id (DS-0.2), alone or in a range such as `DS-21.9–21.13`. A phase's scope is
 * read from the **Spec:** item of its section in the ledger: sections (`§5`, `core-ui.md §3`), rules and
 * ranges. Rules its **Deferred:** item names wait for a later phase, and are left out of the scope.
 */
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))
const specs = [
  { file: 'docs/dataset.md', prefix: 'DS' },
  { file: 'docs/core-ui.md', prefix: 'UI' },
  { file: 'docs/cluster.md', prefix: 'CL' },
  { file: 'docs/capabilities.md', prefix: 'CP' },
  { file: 'docs/cli.md', prefix: 'CLI' },
]
const testRoots = ['core/tests', 'app/tests', 'cli/tests']

/** Every rule id defined in the specifications, in order, with its section. */
async function definedRules() {
  const rules = []
  for (const { file, prefix } of specs) {
    const text = await readFile(join(root, file), 'utf8')
    for (const match of text.matchAll(new RegExp(`^- \\*\\*(${prefix}-(\\d+)\\.(\\d+))\\*\\*`, 'gm'))) {
      rules.push({ id: match[1], prefix, section: Number(match[2]), number: Number(match[3]) })
    }
  }
  return rules
}

/** Expands `DS-21.9–21.13` and `DS-21.9-21.13` into each id, and keeps single ids. */
function citations(text, prefixes = ['DS', 'UI', 'CLI', 'CL', 'CP']) {
  const ids = new Set()
  const pattern = new RegExp(`\\b(${prefixes.join('|')})-(\\d+)\\.(\\d+)(?:\\s*[–-]\\s*(?:(\\d+)\\.)?(\\d+))?`, 'g')
  for (const match of text.matchAll(pattern)) {
    const [, prefix, section, first, endSection, last] = match
    if (last === undefined || (endSection !== undefined && endSection !== section)) {
      ids.add(`${prefix}-${section}.${first}`)
      continue
    }
    for (let number = Number(first); number <= Number(last); number += 1) ids.add(`${prefix}-${section}.${number}`)
  }
  return ids
}

async function sourceFiles(directory) {
  let entries
  try {
    entries = await readdir(directory, { withFileTypes: true })
  } catch {
    return []
  }
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const path = join(directory, entry.name)
      if (entry.isDirectory()) return sourceFiles(path)
      return /\.(ts|js|mjs|vue|json)$/.test(entry.name) ? [path] : []
    }),
  )
  return nested.flat()
}

async function citedRules() {
  const cited = new Set()
  for (const directory of testRoots) {
    for (const path of await sourceFiles(join(root, directory))) for (const id of citations(await readFile(path, 'utf8'))) cited.add(id)
  }
  return cited
}

/** The rule ids in the scope of a phase, from its **Spec:** item in docs/implementation.md. */
async function phaseScope(phase, rules) {
  const ledger = await readFile(join(root, 'docs/implementation.md'), 'utf8')
  const heading = new RegExp(`^### Phase ${phase} ·.*$`, 'm').exec(ledger)
  if (heading === null) throw new Error(`No phase ${phase} in docs/implementation.md`)
  const section = ledger.slice(heading.index + heading[0].length).split(/^### /m)[0]
  const item = (name) => new RegExp(`^- \\*\\*${name}:\\*\\*([\\s\\S]*?)(?=^- \\*\\*|$(?![\\s\\S]))`, 'm').exec(section)?.[1] ?? ''
  // `§23.1–23.33` names rules of dataset.md, as `DS-23.1–23.33` does
  let spec = item('Spec').replace(/§(\d+\.\d+)/g, 'DS-$1')
  const scope = new Set(citations(spec))
  const addSection = (prefix, sectionNumber) => {
    for (const rule of rules) if (rule.prefix === prefix && rule.section === sectionNumber) scope.add(rule.id)
  }
  // `core-ui.md §1, §3 and §4` lists sections of core-ui.md; every other `§N` is a section of dataset.md
  spec = spec.replace(/`?(core-ui|cluster|capabilities|cli)\.md`?\s+§\d+(?:(?:,\s*|\s+and\s+)§\d+|–§\d+)*/g, (list, name) => {
    const prefix = { 'core-ui': 'UI', cluster: 'CL', capabilities: 'CP', cli: 'CLI' }[name]
    const numbers = (list.slice(list.indexOf('§')).match(/\d+/g) ?? []).map(Number)
    // `§1–§4` names the sections from one to the other
    for (const range of list.matchAll(/§(\d+)–§(\d+)/g)) for (let n = Number(range[1]); n <= Number(range[2]); n += 1) numbers.push(n)
    for (const number of numbers) addSection(prefix, number)
    return ''
  })
  for (const match of spec.matchAll(/§(\d+)/g)) addSection('DS', Number(match[1]))
  const deferred = citations(item('Deferred'))
  const known = new Set(rules.map((rule) => rule.id))
  return { scope: [...scope].filter((id) => known.has(id) && !deferred.has(id)), deferred: [...deferred].filter((id) => known.has(id)) }
}

const order = (rules) => (a, b) => rules.findIndex((rule) => rule.id === a) - rules.findIndex((rule) => rule.id === b)

const rules = await definedRules()
const cited = await citedRules()
const phaseIndex = process.argv.indexOf('--phase')

/** The rules named by the ledger's lists of what waits outside the phases, and of what review checks instead of a test. */
async function deferredOutside() {
  const ledger = await readFile(join(root, 'docs/implementation.md'), 'utf8')
  const named = new Set()
  for (const title of ['## Deferred, outside these phases', '## Rules checked by review, not by a test']) {
    const start = ledger.indexOf(title)
    if (start === -1) continue
    const list = ledger.slice(start + title.length).split(/^## /m)[0]
    for (const id of citations(list)) named.add(id)
  }
  return named
}

if (process.argv.includes('--missing')) {
  const deferred = await deferredOutside()
  const missing = [...new Set(rules.filter((rule) => !cited.has(rule.id) && !deferred.has(rule.id)).map((rule) => rule.id))]
  console.log(`not cited, outside the deferred list: ${missing.length}`)
  if (missing.length > 0) console.log(missing.join(', '))
  process.exitCode = missing.length > 0 && process.argv.includes('--strict') ? 1 : 0
} else if (phaseIndex !== -1) {
  const phase = process.argv[phaseIndex + 1]
  const { scope, deferred } = await phaseScope(phase, rules)
  scope.sort(order(rules))
  const missing = scope.filter((id) => !cited.has(id))
  console.log(`phase ${phase}: ${scope.length - missing.length} of ${scope.length} rules cited by tests`)
  if (deferred.length > 0) console.log(`deferred: ${deferred.sort(order(rules)).join(', ')}`)
  if (missing.length > 0) console.log(`not cited: ${missing.join(', ')}`)
  process.exitCode = missing.length > 0 && process.argv.includes('--strict') ? 1 : 0
} else {
  const sections = new Map()
  for (const rule of rules) {
    const key = `${rule.prefix} §${rule.section}`
    const entry = sections.get(key) ?? { total: 0, cited: 0 }
    entry.total += 1
    if (cited.has(rule.id)) entry.cited += 1
    sections.set(key, entry)
  }
  for (const [key, { total, cited: count }] of sections) console.log(`${key.padEnd(8)} ${String(count).padStart(3)} / ${total}`)
  const total = rules.filter((rule) => cited.has(rule.id)).length
  console.log(`all      ${String(total).padStart(3)} / ${rules.length}`)
}
