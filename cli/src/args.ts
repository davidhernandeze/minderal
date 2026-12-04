/** The words and `--options` of a command line: `--name value`, `--flag`, and `--name=value`. */
export interface Parsed {
  readonly words: readonly string[]
  readonly options: ReadonlyMap<string, string | true>
}

export function parseArgs(argv: readonly string[]): Parsed {
  const words: string[] = []
  const options = new Map<string, string | true>()
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index] as string
    if (!arg.startsWith('--')) {
      words.push(arg)
      continue
    }
    const equals = arg.indexOf('=')
    if (equals !== -1) {
      options.set(arg.slice(2, equals), arg.slice(equals + 1))
      continue
    }
    const next = argv[index + 1]
    if (next !== undefined && !next.startsWith('--')) {
      options.set(arg.slice(2), next)
      index += 1
    } else options.set(arg.slice(2), true)
  }
  return { words, options }
}

export function option(parsed: Parsed, name: string): string | undefined {
  const value = parsed.options.get(name)
  return typeof value === 'string' ? value : undefined
}
