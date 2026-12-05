import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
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

/**
 * The server's files under its home: `state.json` (orchestrators and connections, never a password or a token) and
 * `home/`, the core's own home of every dataset it joined (where the core keeps each node's token).
 */
export class Store {
  private state: StateFile = { version: 1, orchestrators: [], connections: [], current: null }

  private constructor(readonly home: string) {}

  static async open(home: string): Promise<Store> {
    await mkdir(join(home, 'home'), { recursive: true, mode: 0o700 })
    const store = new Store(home)
    store.state = { ...store.state, ...((await readJson<Partial<StateFile>>(join(home, 'state.json'))) ?? {}) } as StateFile
    // renewal tokens were kept here by earlier versions: sessions now live in memory only
    await rm(join(home, 'tokens.json'), { force: true })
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
