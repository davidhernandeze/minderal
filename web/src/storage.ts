import { ref, type Ref } from 'vue'

/** The parts of a browser's storage manager the app uses: the real `navigator.storage`, or a test's. */
export type StorageManagerLike = Pick<StorageManager, 'estimate' | 'persist' | 'persisted'>

export interface DeviceStorage {
  /** Whether this browser says how much it keeps and whether it keeps it for good. */
  readonly supported: boolean
  /** What this app keeps on this device, in bytes, once read. */
  readonly usage: Ref<number | undefined>
  /** Whether the browser keeps it until the person clears it, never to make room (app.md APP-12.5), once read. */
  readonly persisted: Ref<boolean | undefined>
  /** Reads both again. */
  refresh(): Promise<void>
  /** Asks the browser to keep it for good, then reads both again; what it answers is what `persisted` says. */
  keep(): Promise<void>
}

/**
 * What this app keeps on this device and whether the browser may clear it (app.md APP-12.5): every dataset this browser
 * holds lives in its storage alone until it is in a cluster, so storage the browser may clear to make room could take it.
 */
export function deviceStorage(manager: StorageManagerLike | undefined): DeviceStorage {
  const usage = ref<number>()
  const persisted = ref<boolean>()
  async function refresh(): Promise<void> {
    if (manager === undefined) return
    const [estimate, kept] = await Promise.all([manager.estimate().catch(() => undefined), manager.persisted().catch(() => false)])
    if (estimate?.usage !== undefined) usage.value = estimate.usage
    persisted.value = kept
  }
  async function keep(): Promise<void> {
    if (manager === undefined) return
    await manager.persist().catch(() => false)
    await refresh()
  }
  return { supported: manager !== undefined, usage, persisted, refresh, keep }
}

/** This browser's, one for the whole page. */
export const storage = deviceStorage(typeof navigator !== 'undefined' && navigator.storage?.persist !== undefined ? navigator.storage : undefined)

/**
 * Asks once, at the first thing a person does in the app, a click or a key: a browser that asks the person itself, as
 * Firefox does, asks while they are there, and one that decides alone, as Chrome and Safari do, decides then.
 */
export function askToKeepOnFirstUse(target: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>, device: DeviceStorage = storage): () => void {
  const events = ['pointerdown', 'keydown'] as const
  const first = (): void => {
    stop()
    void (async () => {
      await device.refresh()
      if (device.persisted.value === false) await device.keep()
    })()
  }
  const stop = (): void => {
    for (const event of events) target.removeEventListener(event, first, true)
  }
  if (device.supported) for (const event of events) target.addEventListener(event, first, true)
  return stop
}

/** A size, as a person reads it: B, KB, MB or GB, by 1000s. */
export function sizeText(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB']
  let value = bytes
  let unit = 0
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000
    unit++
  }
  return `${unit === 0 || value >= 10 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`
}
