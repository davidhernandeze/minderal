import type { Json } from '../neurons/format.js'
import type { DatabaseHandle } from '../storage/DatabasePool.js'

/**
 * Local values (dataset.md §29): what one device keeps for a neuron's local fields, never in the neuron. A core
 * holds them in memory, read at once by every reading, and keeps them in a store of the device under
 * `{dataset}/{neuron id}/{field}` (DS-29.3), or within a workspace `{dataset}/{workspace}/{neuron id}/{field}` (DS-29.14).
 */
export interface LocalValues {
  get(neuron: string, field: string, workspace?: string): Json | undefined
  set(neuron: string, field: string, value: Json | null, workspace?: string): Promise<void>
  /** Forgets every value kept within a workspace (DS-29.14). */
  drop(workspace: string): Promise<void>
  /** Called with the neuron whose local values changed (DS-29.5). */
  watch(listener: (neuron: string) => void): () => void
}

interface Record_ {
  readonly _id: string
  readonly _rev?: string
  readonly values: Readonly<Record<string, Json>>
}

/** The record that holds one dataset's local values on a device: local to that store, never replicated. */
const recordId = (dataset: string): string => `_local/minderal-local-values:${dataset}`

export class LocalStore implements LocalValues {
  private readonly values: Map<string, Json>
  private readonly listeners = new Set<(neuron: string) => void>()
  private saving: Promise<void> = Promise.resolve()

  private constructor(
    private readonly handle: DatabaseHandle,
    private readonly dataset: string,
    values: Readonly<Record<string, Json>>,
  ) {
    this.values = new Map(Object.entries(values))
  }

  /** Opens the local values of a dataset in the device's store. */
  static async open(handle: DatabaseHandle, dataset: string): Promise<LocalStore> {
    let values: Readonly<Record<string, Json>> = {}
    try {
      values = ((await handle.database.get(recordId(dataset))) as unknown as Record_).values
    } catch {
      // none yet
    }
    return new LocalStore(handle, dataset, values)
  }

  private key(neuron: string, field: string, workspace?: string): string {
    return workspace === undefined ? `${this.dataset}/${neuron}/${field}` : `${this.dataset}/${workspace}/${neuron}/${field}`
  }

  get(neuron: string, field: string, workspace?: string): Json | undefined {
    return this.values.get(this.key(neuron, field, workspace))
  }

  async drop(workspace: string): Promise<void> {
    const prefix = `${this.dataset}/${workspace}/`
    const gone = [...this.values.keys()].filter((key) => key.startsWith(prefix) && key.slice(prefix.length).includes('/'))
    if (gone.length === 0) return
    for (const key of gone) this.values.delete(key)
    this.saving = this.saving.then(async () => this.save()).catch(() => undefined)
    await this.saving
  }

  async set(neuron: string, field: string, value: Json | null, workspace?: string): Promise<void> {
    const key = this.key(neuron, field, workspace)
    if (value === null) this.values.delete(key)
    else this.values.set(key, value)
    for (const listener of [...this.listeners]) listener(neuron)
    this.saving = this.saving.then(async () => this.save()).catch(() => undefined)
    await this.saving
  }

  watch(listener: (neuron: string) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  async close(): Promise<void> {
    await this.saving
    await this.handle.release()
  }

  private async save(): Promise<void> {
    const id = recordId(this.dataset)
    let rev: string | undefined
    try {
      rev = ((await this.handle.database.get(id)) as unknown as Record_)._rev
    } catch {
      // none yet
    }
    await this.handle.database.put({ _id: id, ...(rev === undefined ? {} : { _rev: rev }), values: Object.fromEntries(this.values) })
  }
}
