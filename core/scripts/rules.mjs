#!/usr/bin/env node
/**
 * Rule coverage: which rules of docs/dataset.md, docs/core-ui.md and docs/cluster.md the tests cite.
 *
 *   node scripts/rules.mjs              coverage by section
 *   node scripts/rules.mjs --missing    every rule no test cites, but those docs/README.md defers or leaves to review
 *                                       (add --strict to fail when any is left)
 *   node scripts/rules.mjs --index      every rule as JSON: id, prefix, section, the headings it sits under, and its
 *                                       text (the bullet and its indented lines), for tools such as ../kit
 *
 * A test cites a rule by its id (DS-0.2), alone or in a range such as `DS-21.9–21.13`.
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
const testRoots = ['core/tests', 'web/tests', 'cli/tests']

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

/**
 * Every rule with its text: the bullet line and the lines after it that are blank or indented (tables, fenced JSON),
 * up to the next line that is neither. `heading` is the `## §n` heading it sits under, `subheading` the nearest `###`.
 * The bullet of the same id under a Rationale heading is the rule's `rationale`, not a rule of its own.
 */
async function indexedRules() {
  const rules = []
  const byId = new Map()
  const pending = new Map()
  for (const { file, prefix } of specs) {
    const lines = (await readFile(join(root, file), 'utf8')).split('\n')
    const start = new RegExp(`^- \\*\\*(${prefix}-(\\d+)\\.(\\d+))\\*\\*\\s*(.*)$`)
    let heading = null
    let subheading = null
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index]
      if (line.startsWith('## ')) {
        heading = line.slice(3).trim()
        subheading = null
        continue
      }
      if (line.startsWith('### ')) {
        subheading = line.slice(4).trim()
        continue
      }
      const match = start.exec(line)
      if (match === null) continue
      const text = [match[4]]
      let next = index + 1
      while (next < lines.length && (lines[next].trim() === '' || /^ {2,}/.test(lines[next]))) {
        text.push(lines[next].replace(/^ {2}/, ''))
        next += 1
      }
      while (text.length > 1 && text[text.length - 1].trim() === '') text.pop()
      const id = match[1]
      // a rule's id comes back under a Rationale heading, with why it is so: kept with the rule, not as one more
      if (subheading === 'Rationale' || heading === 'Rationale') {
        const ruled = byId.get(id)
        if (ruled !== undefined) ruled.rationale = ruled.rationale === null ? text.join('\n') : `${ruled.rationale}\n${text.join('\n')}`
        else pending.set(id, text.join('\n'))
      } else if (!byId.has(id)) {
        const entry = { id, prefix, section: Number(match[2]), number: Number(match[3]), file, heading, subheading, text: text.join('\n'), rationale: pending.get(id) ?? null }
        pending.delete(id)
        byId.set(id, entry)
        rules.push(entry)
      }
      index = next - 1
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

if (process.argv.includes('--index')) {
  const text = `${JSON.stringify(await indexedRules(), null, 1)}\n`
  // a pipe takes its time: exit once all of it is written
  await new Promise((resolve) => process.stdout.write(text, resolve))
  process.exit(0)
}

const rules = await definedRules()
const cited = await citedRules()

/** The rules docs/README.md names as deferred, or as checked by review instead of a test. */
async function deferredOutside() {
  const readme = await readFile(join(root, 'docs/README.md'), 'utf8')
  const named = new Set()
  for (const title of ['### Deferred', '### Checked by review, not by a test']) {
    const start = readme.indexOf(title)
    if (start === -1) continue
    const list = readme.slice(start + title.length).split(/^##+ /m)[0]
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
