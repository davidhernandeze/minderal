import { describe, expect, inject, it } from 'vitest'
import { createTracked } from '../support/datasets.js'

/**
 * Watching what a UI read (core-ui.md UI-4.4): however many parts watch one dataset, its copy is followed by one live
 * feed, which tells each of them, and which closes a moment after none watches.
 */
async function warningsWhile(work: () => Promise<void>): Promise<string[]> {
  const warnings: string[] = []
  if (inject('runtime') === 'nodejs') {
    const listen = (warning: Error): void => void warnings.push(warning.message)
    process.on('warning', listen)
    try {
      await work()
      await new Promise((resolve) => setTimeout(resolve, 50))
    } finally {
      process.off('warning', listen)
    }
    return warnings
  }
  const original = console.warn
  console.warn = (...args: unknown[]) => void warnings.push(args.map(String).join(' '))
  try {
    await work()
  } finally {
    console.warn = original
  }
  return warnings
}

describe('core-ui.md UI-4.4: watching a dataset', () => {
  it('many parts watching one dataset share one feed of its copy: each is told, and no listener piles up', async () => {
    const core = await createTracked()
    const note = await core.dataset.create('core:widget-note', { text: 'Hi' })
    const told: number[] = []
    let stops: (() => void)[] = []
    const warnings = await warningsWhile(async () => {
      stops = Array.from({ length: 15 }, (_, index) => core.ui.watch({ neurons: [note.id], parents: [] }, () => void told.push(index)))
      const read = (await core.dataset.read(note.id))!
      await core.dataset.update(note.id, read.rev, { text: 'Hello' })
      const started = Date.now()
      while (new Set(told).size < 15 && Date.now() - started < 5000) await new Promise((resolve) => setTimeout(resolve, 20))
    })
    expect(new Set(told).size).toBe(15)
    expect(warnings.filter((one) => one.includes('MaxListeners'))).toEqual([])
    // once none watches the feed closes; a watch after it opens one again, and is told
    for (const stop of stops) stop()
    let again = false
    const stop = core.ui.watch({ neurons: [note.id], parents: [] }, () => (again = true))
    const read = (await core.dataset.read(note.id))!
    await core.dataset.update(note.id, read.rev, { text: 'Again' })
    const started = Date.now()
    while (!again && Date.now() - started < 5000) await new Promise((resolve) => setTimeout(resolve, 20))
    stop()
    expect(again).toBe(true)
  })

})
