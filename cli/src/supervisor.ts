import { spawn, type ChildProcess } from 'node:child_process'
import { closeSync, mkdirSync, openSync } from 'node:fs'
import { dirname } from 'node:path'

/** CLI-7.2: how a supervisor restarts a process. */
export interface Backoff {
  /** The first wait after a stop. */
  readonly initialMs: number
  /** The longest wait. */
  readonly maxMs: number
  /** A process that ran this long counts as new: the next wait is the first one again. */
  readonly healthyAfterMs: number
  /** How long a process is given to close when the supervisor stops it. */
  readonly stopGraceMs: number
}

export const BACKOFF: Backoff = { initialMs: 1000, maxMs: 60_000, healthyAfterMs: 5 * 60_000, stopGraceMs: 10_000 }

export interface Supervised {
  readonly command: string
  readonly args: readonly string[]
  readonly env?: Readonly<Record<string, string>>
  readonly cwd?: string
  /** The file its output goes to, one per node (CLI-1.3). */
  readonly log: string
}

/**
 * Runs one process and keeps it running (CLI-7.2): when it stops, it starts it again after 1 second, then twice as
 * long each time up to 60 seconds, and back to 1 second once it has run for 5 minutes. Stopping the supervisor gives
 * the process 10 seconds to close, and then kills it.
 */
export class Supervisor {
  private child: ChildProcess | undefined
  private timer: NodeJS.Timeout | undefined
  private stopping = false
  private lastDelay = 0
  /** How many times it started the process. */
  starts = 0
  /** The waits it made before each restart, for whoever watches it. */
  readonly delays: number[] = []

  constructor(
    private readonly process: Supervised,
    private readonly backoff: Backoff = BACKOFF,
  ) {}

  get running(): boolean {
    return this.child !== undefined && this.child.exitCode === null && this.child.signalCode === null
  }

  get pid(): number | undefined {
    return this.child?.pid
  }

  start(): void {
    if (this.stopping || this.running) return
    mkdirSync(dirname(this.process.log), { recursive: true })
    const log = openSync(this.process.log, 'a')
    const startedAt = Date.now()
    const child = spawn(this.process.command, [...this.process.args], {
      cwd: this.process.cwd,
      env: { ...process.env, ...this.process.env },
      stdio: ['ignore', log, log],
    })
    closeSync(log)
    this.child = child
    this.starts += 1
    child.once('exit', () => {
      if (this.child === child) this.child = undefined
      if (this.stopping) return
      const ran = Date.now() - startedAt
      const delay = ran >= this.backoff.healthyAfterMs || this.lastDelay === 0 ? this.backoff.initialMs : Math.min(this.lastDelay * 2, this.backoff.maxMs)
      this.lastDelay = delay
      this.delays.push(delay)
      this.timer = setTimeout(() => this.start(), delay)
    })
  }

  async stop(): Promise<void> {
    this.stopping = true
    if (this.timer !== undefined) clearTimeout(this.timer)
    const child = this.child
    if (child === undefined || child.exitCode !== null || child.signalCode !== null) return
    const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()))
    child.kill('SIGTERM')
    const killed = setTimeout(() => child.kill('SIGKILL'), this.backoff.stopGraceMs)
    await exited
    clearTimeout(killed)
  }
}
