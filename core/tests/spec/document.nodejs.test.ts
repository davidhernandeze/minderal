import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * §0 of dataset.md, on the documents themselves: rule ids, the order of a section's parts, and ids never used twice.
 * Node.js only: it reads the documents.
 */

const repository = fileURLToPath(new URL('../../../', import.meta.url))
const documents = [
  { file: 'docs/dataset.md', prefix: 'DS' },
  { file: 'docs/core-ui.md', prefix: 'UI' },
  { file: 'docs/cluster.md', prefix: 'CL' },
  { file: 'docs/capabilities.md', prefix: 'CP' },
  { file: 'docs/cli.md', prefix: 'CLI' },
]
const PARTS = ['Examples', 'Rationale', 'Deferred', 'Open questions']

interface Section {
  readonly number: number
  readonly lines: readonly string[]
}

/** The numbered sections of a document, `## §N` in dataset.md and `## N.` or `## §N` in core-ui.md. */
function sections(text: string): Section[] {
  const out: { number: number; lines: string[] }[] = []
  for (const line of text.split('\n')) {
    const heading = /^## (?:§(\d+)|(\d+)\.)\s/.exec(line)
    if (heading !== null) out.push({ number: Number(heading[1] ?? heading[2]), lines: [] })
    else if (line.startsWith('## ')) out.push({ number: -1, lines: [] })
    else out.at(-1)?.lines.push(line)
  }
  return out.filter((section) => section.number >= 0)
}

/** The rules a section defines: bullets that open with a bold id, before its Rationale. */
function definedRules(section: Section, prefix: string): string[] {
  const ids: string[] = []
  for (const line of section.lines) {
    if (/^### (Rationale|Deferred|Open questions)\b/.test(line)) break
    const match = new RegExp(`^- \\*\\*(${prefix}-[^*]+)\\*\\*`).exec(line)
    if (match !== null) ids.push(match[1] as string)
  }
  return ids
}

describe('§0 the documents', () => {
  for (const { file, prefix } of documents) {
    it(`DS-0.2, DS-0.7: every rule of ${file} has an id of its section, and no id is defined twice`, async () => {
      const text = await readFile(`${repository}${file}`, 'utf8')
      const seen = new Map<string, number>()
      for (const section of sections(text)) {
        for (const id of definedRules(section, prefix)) {
          expect(id, `${file} §${section.number}`).toMatch(new RegExp(`^${prefix}-${section.number}\\.[1-9][0-9]*$`))
          expect(seen.has(id), `${id} is defined in §${seen.get(id)} and again in §${section.number}`).toBe(false)
          seen.set(id, section.number)
        }
      }
      expect(seen.size).toBeGreaterThan(0)
    })

    it(`DS-0.3: the parts of each section of ${file} come in order: its rules, Examples, Rationale, Deferred, Open questions`, async () => {
      const text = await readFile(`${repository}${file}`, 'utf8')
      for (const section of sections(text)) {
        const parts = section.lines.map((line) => /^### (.+?)\s*$/.exec(line)?.[1]).filter((one): one is string => one !== undefined && PARTS.includes(one))
        const order = parts.map((part) => PARTS.indexOf(part))
        expect(order, `§${section.number}: ${parts.join(', ')}`).toEqual([...order].sort((a, b) => a - b))
        expect(new Set(parts).size, `§${section.number} repeats a part`).toBe(parts.length)
        // no rule after the examples begin
        const examples = section.lines.findIndex((line) => /^### Examples\b/.test(line))
        if (examples === -1) continue
        const after = section.lines.slice(examples).findIndex((line) => /^### Rationale\b/.test(line))
        const between = section.lines.slice(examples, after === -1 ? undefined : examples + after)
        expect(between.filter((line) => new RegExp(`^- \\*\\*${prefix}-\\d+\\.\\d+\\*\\*`).test(line)), `§${section.number}: a rule among its examples`).toEqual([])
      }
    })
  }
})
