import { readdir, readFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * DS-13.10 T1, static scan: the library and the web renderer use no API that evaluates or loads code
 * (DS-13.3) or parses markup (core-ui.md UI-3.1). Each use outside dataset paths is a listed, reviewed
 * exception. Node.js only: it reads the source tree.
 */

const repository = fileURLToPath(new URL('../../../', import.meta.url))
const roots = ['core/src', 'web/src']

const forbidden: { readonly name: string; readonly pattern: RegExp; readonly rule: string }[] = [
  { name: 'eval', pattern: /(?<![\w.$])eval\s*\(/, rule: 'DS-13.3' },
  { name: 'Function constructor', pattern: /(?<![\w.$])(new\s+)?Function\s*\(/, rule: 'DS-13.3' },
  { name: 'setTimeout or setInterval with a string', pattern: /set(Timeout|Interval)\s*\(\s*['"`]/, rule: 'DS-13.3' },
  { name: 'import() of a computed specifier', pattern: /(?<![\w.$])import\s*\(\s*(?!['"])/, rule: 'DS-13.3' },
  { name: 'the vm module', pattern: /from\s+['"](node:)?vm['"]|require\(\s*['"](node:)?vm['"]\s*\)/, rule: 'DS-13.3' },
  { name: 'a worker', pattern: /new\s+(Shared)?Worker\s*\(/, rule: 'DS-13.3' },
  { name: 'a script element', pattern: /createElement\(\s*['"]script/i, rule: 'DS-13.3' },
  { name: 'innerHTML or outerHTML', pattern: /\.(inner|outer)HTML\b/, rule: 'UI-3.1' },
  { name: 'insertAdjacentHTML', pattern: /insertAdjacentHTML/, rule: 'UI-3.1' },
  { name: 'document.write', pattern: /document\.write(ln)?\s*\(/, rule: 'UI-3.1' },
  { name: 'srcdoc', pattern: /\bsrcdoc\b/, rule: 'UI-3.1' },
  { name: 'v-html', pattern: /\bv-html\b/, rule: 'UI-3.1' },
  { name: 'an event handler attribute', pattern: /<[a-z][^>]*\son[a-z]+\s*=\s*["']/i, rule: 'UI-3.1' },
]

/** Reviewed exceptions: `file` relative to the repository, the name of the pattern, and why it is safe. */
const exceptions: { readonly file: string; readonly name: string; readonly reason: string }[] = []

async function files(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true })
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const path = join(directory, entry.name)
      if (entry.isDirectory()) return files(path)
      return /\.(ts|vue|js|mjs)$/.test(entry.name) ? [path] : []
    }),
  )
  return nested.flat()
}

/** Source lines without comments, which may name these APIs to explain why they are not used. */
function codeLines(source: string): { line: number; text: string }[] {
  const withoutBlocks = source.replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/g, (block) => block.replace(/[^\n]/g, ' '))
  return withoutBlocks.split('\n').map((text, index) => ({ line: index + 1, text: text.replace(/(^|[^:'"`])\/\/.*$/, '$1') }))
}

describe('DS-13.10 T1, static scan', () => {
  it('finds no API that evaluates code or parses markup, besides reviewed exceptions', async () => {
    const found: string[] = []
    for (const root of roots) {
      for (const path of await files(join(repository, root))) {
        const file = relative(repository, path)
        for (const { line, text } of codeLines(await readFile(path, 'utf8'))) {
          for (const { name, pattern, rule } of forbidden) {
            if (!pattern.test(text)) continue
            if (exceptions.some((exception) => exception.file === file && exception.name === name)) continue
            found.push(`${file}:${line} ${name} (${rule}): ${text.trim()}`)
          }
        }
      }
    }
    expect(found).toEqual([])
  })

  it('catches each pattern it looks for', () => {
    const samples = [
      'eval(x)',
      'new Function("x")',
      "setTimeout('x()', 1)",
      'await import(name)',
      "import vm from 'node:vm'",
      'new Worker(url)',
      "document.createElement('script')",
      'node.innerHTML = value',
      'node.insertAdjacentHTML("x", value)',
      'document.write(value)',
      'frame.srcdoc = value',
      '<div v-html="value" />',
      '<img src="x" onerror="x()">',
    ]
    for (const [index, sample] of samples.entries()) expect(forbidden[index]?.pattern.test(sample), sample).toBe(true)
    for (const fine of ["await import('./nodejs.js')", 'setTimeout(() => run(), 1)', 'node.textContent = value', '<button @click="run">']) {
      expect(forbidden.some(({ pattern }) => pattern.test(fine)), fine).toBe(false)
    }
  })
})
