import { appendFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

/** CLI-1.3: a process logs to a file under its `--data`, one per node; never a token. */
export function logger(dataDir: string, name: string): (line: string) => void {
  const directory = join(dataDir, 'logs')
  mkdirSync(directory, { recursive: true })
  const file = join(directory, `${name}.log`)
  return (line) => appendFileSync(file, `${new Date().toISOString()} ${line}\n`)
}
