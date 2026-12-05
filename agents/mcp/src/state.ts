import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/** An orchestrator the server logged in to: never its password or tokens. */
export interface Profile {
  readonly url: string
  readonly username: string | null
}

/**
 * A dataset the server joined as a node of a cluster: enough to open it again without joining again, which would
 * spend one more of the user's nodes (CL-1.8 `max_nodes_per_user`).
 */
export interface Connection {
  /** What tools call it by. */
  readonly name: string
  readonly orchestrator: string
  /** The cluster id, which is the dataset id (cli.md CLI-6.2). */
  readonly cluster: string
  readonly datasetId: string
  readonly nodeId: string | null
  /** Whether this node keeps a copy (local LevelDB) or reads through other nodes (client mode). */
  readonly copy: boolean
  /** The user this node writes as: the owner of the node (DS-27.3). */
  readonly author: string | null
  readonly joined_at: string
}

interface StateFile {
  readonly version: 1
  readonly orchestrators: readonly Profile[]
  readonly connections: readonly Connection[]
  readonly current: string | null
}

/** A renewal token (30 days, CP-4.2) per orchestrator and cluster: the only secret kept on disk, in a file only its owner reads. */
type TokensFile = Record<string, Record<string, { readonly renewal: string; readonly expires_at: string | null }>>

/**
 * The server's files under its home: `state.json` (orchestrators, connections), `tokens.json` (renewal tokens,
 * mode 0600) and `home/`, the core's own home of every dataset it joined.
 */
export class Store {
  private state: StateFile = { version: 1, orchestrators: [], connections: [], current: null }
  private tokens: TokensFile = {}

  private constructor(readonly home: string) {}

  static async open(home: string): Promise<Store> {
    await mkdir(join(home, 'home'), { recursive: true, mode: 0o700 })
    const store = new Store(home)
    store.state = { ...store.state, ...((await readJson<Partial<StateFile>>(join(home, 'state.json'))) ?? {}) } as StateFile
    store.tokens = (await readJson<TokensFile>(join(home, 'tokens.json'))) ?? {}
    return store
  }

  /** The core's home: registry, cluster stores and copies (`home` of createDataset, joinDataset, openDataset). */
  get coreHome(): string {
    return join(this.home, 'home')
  }

  get orchestrators(): readonly Profile[] {
    return this.state.orchestrators
  }

  get connections(): readonly Connection[] {
    return this.state.connections
  }

  get current(): string | null {
    return this.state.current
  }

  async saveProfile(profile: Profile): Promise<void> {
    this.state = { ...this.state, orchestrators: [...this.state.orchestrators.filter((one) => one.url !== profile.url), profile] }
    await this.saveState()
  }

  async saveConnection(connection: Connection): Promise<void> {
    this.state = { ...this.state, connections: [...this.state.connections.filter((one) => one.name !== connection.name), connection], current: connection.name }
    await this.saveState()
  }

  async removeConnection(name: string): Promise<void> {
    this.state = { ...this.state, connections: this.state.connections.filter((one) => one.name !== name), current: this.state.current === name ? null : this.state.current }
    await this.saveState()
  }

  async setCurrent(name: string): Promise<void> {
    if (this.state.current === name) return
    this.state = { ...this.state, current: name }
    await this.saveState()
  }

  renewal(url: string, cluster: string): string | undefined {
    const kept = this.tokens[url]?.[cluster]
    if (kept === undefined) return undefined
    if (kept.expires_at !== null && Date.parse(kept.expires_at) < Date.now()) return undefined
    return kept.renewal
  }

  /** The clusters of an orchestrator it holds a renewal token for. */
  renewable(url: string): string[] {
    return Object.keys(this.tokens[url] ?? {}).filter((cluster) => this.renewal(url, cluster) !== undefined)
  }

  async saveRenewal(url: string, cluster: string, renewal: string | null, expiresAt: string | null): Promise<void> {
    const forUrl = { ...(this.tokens[url] ?? {}) }
    if (renewal === null) delete forUrl[cluster]
    else forUrl[cluster] = { renewal, expires_at: expiresAt }
    this.tokens = { ...this.tokens, [url]: forUrl }
    await writePrivate(join(this.home, 'tokens.json'), `${JSON.stringify(this.tokens, null, 2)}\n`)
  }

  private async saveState(): Promise<void> {
    await writeAtomic(join(this.home, 'state.json'), `${JSON.stringify(this.state, null, 2)}\n`)
  }
}

async function readJson<T>(path: string): Promise<T | undefined> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as T
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw new Error(`${path} is not valid JSON: ${(error as Error).message}`)
  }
}

async function writeAtomic(path: string, text: string, mode = 0o600): Promise<void> {
  const temporary = `${path}.${process.pid}.tmp`
  await writeFile(temporary, text, { mode })
  await rename(temporary, path)
}

/** Writes a file only its owner can read, whatever the umask. */
async function writePrivate(path: string, text: string): Promise<void> {
  await writeAtomic(path, text, 0o600)
  await chmod(path, 0o600)
}
