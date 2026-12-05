import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createDataset, type Core } from '@minderal/core'

const opened: { core: Core; home: string }[] = []

/** A new dataset with the recommended template, in a temporary home. */
export async function fresh(): Promise<Core> {
  const home = await mkdtemp(join(tmpdir(), 'kit-test-'))
  const core = await createDataset({ home })
  opened.push({ core, home })
  return core
}

export async function closeAll(): Promise<void> {
  for (const { core, home } of opened.splice(0)) {
    await core.close().catch(() => undefined)
    await rm(home, { recursive: true, force: true })
  }
}

/** A text with each id replaced by the name `names` gives it, so two datasets' texts compare. */
export function named(text: string, names: ReadonlyMap<string, string>): string {
  return text.replace(/(?:def|data|local):[0-9a-f-]{36}/g, (id) => names.get(id) ?? '<id>')
}
