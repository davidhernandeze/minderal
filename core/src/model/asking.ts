import type { Json } from '../neurons/format.js'
import type { Refusal } from '../neurons/refusals.js'

/**
 * What an asynchronous step asks of the core it runs on (dataset.md DS-24.24, capabilities.md §2): a capability, on a
 * node or on any that offers it, with its arguments as JSON, for an author, within a time.
 */
export interface AskRequest {
  readonly capability: string
  /** The node to ask, by its node id (CP-2.2); null for any that offers it. */
  readonly on: string | null
  readonly args: Json
  readonly timeoutMs: number
  readonly signal: AbortSignal | undefined
}

/** How the core performs an ask: its result read as a value (CP-2.1), or a refusal (CP-1.4). */
export type Asker = (request: AskRequest) => Promise<Json>

export class AskFailed extends Error {
  constructor(readonly refusal: Refusal) {
    super(`ask failed: ${refusal.code}`)
  }
}

/** A run that waits, kept on its device (DS-24.28): what it runs, and the step it waits at. */
export interface WaitingRun {
  readonly id: string
  readonly neuron: string
  readonly step: string
  readonly started_at: string
}

/** Where a core keeps the runs that wait (DS-24.28), so it can say which were interrupted when it starts again. */
export interface RunRecords {
  waiting(run: WaitingRun): Promise<void>
  done(id: string): Promise<void>
}

/** What a run may do beyond its copy: ask capabilities, be cancelled, and be kept while it waits. */
export interface RunOptions {
  /** DS-29.14: the workspace the run was started in, whose local values it reads and writes. */
  readonly workspace?: string | undefined
  readonly ask?: Asker | undefined
  readonly signal?: AbortSignal | undefined
  readonly records?: RunRecords | undefined
}
