import { orchestratorUrl, type Config } from './config.js'
import { Connections } from './connections.js'
import { Control } from './control.js'
import { ToolError } from './errors.js'
import type { Store } from './state.js'

/** What every tool reaches: the configuration, the files, a control client per orchestrator, and the connections. */
export class Context {
  private readonly controls = new Map<string, Control>()
  readonly connections: Connections

  constructor(
    readonly config: Config,
    readonly store: Store,
  ) {
    this.connections = new Connections(config, store, (orchestrator) => this.control(orchestrator))
  }

  /**
   * The control client of an orchestrator: one named (by URL), the configured one, the one of the current connection,
   * or the only one known. Environment credentials apply to the configured orchestrator (or to any when none is).
   */
  control(orchestrator?: string): Control {
    const url = this.orchestratorOf(orchestrator)
    let control = this.controls.get(url)
    if (control === undefined) {
      const configured = this.config.orchestrator === null ? null : orchestratorUrl(this.config.orchestrator)
      const mine = configured === null || configured === url
      const profile = this.store.orchestrators.find((one) => one.url === url)
      control = new Control(url, this.store, {
        username: mine ? (this.config.username ?? profile?.username ?? null) : (profile?.username ?? null),
        password: mine ? this.config.password : null,
        operatorToken: mine ? this.config.operatorToken : null,
      })
      this.controls.set(url, control)
    }
    return control
  }

  /** The control client and the cluster a tool acts on: from "dataset" (a connection), or from "cluster" and "orchestrator". */
  target(args: { readonly dataset?: string | undefined; readonly cluster?: string | undefined; readonly orchestrator?: string | undefined }): { control: Control; cluster: string } {
    if (args.cluster !== undefined && args.cluster !== '') return { control: this.control(args.orchestrator), cluster: args.cluster }
    const connection = this.connections.resolve(args.dataset)
    return { control: this.control(connection.orchestrator), cluster: connection.cluster }
  }

  private orchestratorOf(orchestrator: string | undefined): string {
    if (orchestrator !== undefined && orchestrator.trim() !== '') return orchestratorUrl(orchestrator)
    if (this.config.orchestrator !== null) return orchestratorUrl(this.config.orchestrator)
    const current = this.store.connections.find((one) => one.name === this.store.current)
    if (current !== undefined) return current.orchestrator
    const known = [...new Set([...this.store.orchestrators.map((one) => one.url), ...this.store.connections.map((one) => one.orchestrator)])]
    if (known.length === 1) return known[0]!
    throw new ToolError(
      'which_orchestrator',
      known.length === 0 ? 'No orchestrator is known: pass "orchestrator" (the URL `minderal orchestrator` prints, <base>/<orchestrator id>), or set MINDERAL_ORCHESTRATOR.' : `Name the orchestrator: ${known.join(', ')}.`,
    )
  }
}
