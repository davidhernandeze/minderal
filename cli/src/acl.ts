import { createHmac, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto'
import { join } from 'node:path'
import { NeuronRefusedError, NotPermittedError, type AclAnswer, type AclRequest, type Core } from '@minderal/core'
import PouchDB from 'pouchdb-core'
import LevelDB from 'pouchdb-adapter-leveldb'
import { asSystem } from './system.js'
import { hashToken, newToken } from './tokens.js'

PouchDB.plugin(LevelDB)

/** CP-4.1: scrypt with N 2^15, r 8, p 1, a 16-byte salt, and the cluster's key as a pepper. */
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 } as const
const SESSION_MS = 60 * 60 * 1000
const RENEWAL_MS = 30 * 24 * 60 * 60 * 1000
/** CP-4.2: a failed login answers after this long, whatever was wrong. */
export const LOGIN_FAILURE_MS = 400

interface UserRecord {
  readonly _id: string
  readonly _rev?: string
  readonly user: string
  readonly salt: string
  readonly hash: string
}

interface SessionRecord {
  readonly _id: string
  readonly _rev?: string
  readonly username: string
  readonly kind: 'session' | 'renewal'
  readonly expires_at: string
}

interface GrantRecord {
  readonly _id: string
  readonly _rev?: string
  readonly roles: readonly string[]
  readonly used: boolean
}

interface Caller {
  readonly user: string
  readonly username: string
  readonly roles: readonly string[]
}

function scrypt(password: Buffer, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => scryptCallback(new Uint8Array(password), new Uint8Array(salt), 32, SCRYPT, (error, key) => (error === null ? resolve(key) : reject(error))))
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * `acl@1` on a trusted node (capabilities.md §4): the password hashes, sessions and the cluster's key, kept in a
 * database of this node alone, never in the dataset (CP-4.1, CP-4.5). The `core:user` neurons are written by `system`
 * on this node's copy (CP-4.3).
 */
export class Acl {
  private constructor(
    private readonly database: PouchDB.Database,
    private readonly now: () => number,
  ) {}

  static open(dir: string, now: () => number = Date.now): Acl {
    return new Acl(new PouchDB<object>(join(dir, 'acl'), { adapter: 'leveldb' }) as unknown as PouchDB.Database, now)
  }

  async close(): Promise<void> {
    await this.database.close()
  }

  /** The implementation the node's runtime adds (CP-1.2). */
  readonly implementation = async (core: Core, request: AclRequest): Promise<AclAnswer> => {
    if (!core.isTrusted()) throw new NotPermittedError('acl@1 runs on trusted nodes alone')
    switch (request.op) {
      case 'setup':
        return this.setup(core, request.admin, request.founder, request.orchestrator)
      case 'login':
        return this.login(core, request.username, request.password)
      case 'renew':
        return this.renew(core, request.renewal)
      case 'check':
        return this.check(core, request.token)
      case 'invite': {
        await this.admin(core, request.as)
        const grant: GrantRecord = { _id: `grant:${hashToken(request.invitation)}`, roles: request.roles ?? [], used: false }
        await this.database.put(grant)
        return {}
      }
      case 'create_user': {
        let roles: readonly string[] = request.roles ?? []
        if (request.invitation !== undefined) {
          // an admin allowed this invitation's holder to make one user (cli.md CLI-5.2)
          const grant = await this.get<GrantRecord>(`grant:${hashToken(request.invitation)}`)
          if (grant === undefined || grant.used) throw new NotPermittedError('That invitation makes no user')
          await this.database.put({ ...grant, used: true })
          roles = grant.roles
        } else {
          if (request.as === undefined) throw new NotPermittedError('Only an admin, or an invitation, makes a user')
          await this.admin(core, request.as)
        }
        const user = await this.createUser(core, request.username, request.password, roles)
        return { user, username: request.username, roles }
      }
      case 'set_password': {
        const caller = await this.caller(core, request.as)
        if (caller.username !== request.username && !caller.roles.includes('admin')) throw new NotPermittedError()
        const record = await this.get<UserRecord>(`user:${request.username}`)
        if (record === undefined) throw new NotPermittedError('No such user')
        await this.database.put({ ...record, ...(await this.hashed(request.password)) })
        return {}
      }
      case 'set_roles': {
        await this.admin(core, request.as)
        const record = await this.get<UserRecord>(`user:${request.username}`)
        if (record === undefined) throw new NotPermittedError('No such user')
        await this.asSystem(core, async () => {
          const current = await core.dataset.read(record.user)
          if (current === undefined) throw new NotPermittedError('No such user')
          await core.dataset.update(record.user, current.rev, { roles: [...request.roles] })
        })
        return { user: record.user, username: request.username, roles: request.roles }
      }
      case 'remove_user': {
        await this.admin(core, request.as)
        const record = await this.get<UserRecord>(`user:${request.username}`)
        if (record === undefined) throw new NotPermittedError('No such user')
        await this.database.remove(record as PouchDB.Core.RemoveDocument)
        await this.endSessions(request.username)
        await this.asSystem(core, async () => {
          const current = await core.dataset.read(record.user)
          if (current !== undefined && !current.deleted) await core.dataset.delete(record.user, current.rev)
        })
        return { user: record.user, username: request.username }
      }
    }
  }

  /**
   * The first call (cli.md CLI-6.2): the cluster's key (CP-4.1), the copy of the dataset the cluster was made from
   * (CLI-6.3), the `core:cluster` neuron (CL-1.8) and the first admin.
   */
  private async setup(core: Core, admin: { username: string; password: string }, founder: string | undefined, orchestrator: string | undefined): Promise<AclAnswer> {
    if ((await this.get('key')) !== undefined) throw new NotPermittedError('This cluster is set up already')
    if (founder !== undefined) await core.copyFrom(founder)
    await this.database.put({ _id: 'key', value: randomBytes(32).toString('base64') })
    const cluster = await this.asSystem(core, async () => {
      // one per dataset (DS-27.6, `@unique`): a dataset that has one keeps it
      const made = await core.dataset.create('core:cluster', { orchestrator: orchestrator ?? null }).catch((error: unknown) => {
        if (!(error instanceof NeuronRefusedError)) throw error
        return undefined
      })
      return made?.id ?? (orchestrator === undefined ? undefined : (await core.dataset.lookup('core:cluster', 'orchestrator', orchestrator))[0])
    })
    if (cluster !== undefined) await this.database.put({ _id: 'cluster', id: cluster })
    if (cluster !== undefined) await this.asSystem(core, async () => clusterWidget(core, cluster))
    const user = await this.createUser(core, admin.username, admin.password, ['admin'])
    return { user, username: admin.username, roles: ['admin'] }
  }

  private async login(core: Core, username: string, password: string): Promise<AclAnswer> {
    const started = this.now()
    const record = await this.get<UserRecord>(`user:${username}`)
    // the same work and the same wait for a wrong username as for a wrong password (CP-4.2)
    const valid = await this.verify(password, record)
    const roles = valid && record !== undefined ? await this.rolesOf(core, record.user) : undefined
    if (!valid || record === undefined || roles === undefined) {
      await sleep(Math.max(0, LOGIN_FAILURE_MS - (this.now() - started)))
      throw new NotPermittedError('Wrong username or password')
    }
    return { user: record.user, username, roles, ...(await this.sessions(username)) }
  }

  private async renew(core: Core, renewal: string): Promise<AclAnswer> {
    const session = await this.live(renewal, 'renewal')
    if (session === undefined) throw new NotPermittedError('That renewal token is not valid')
    const record = await this.get<UserRecord>(`user:${session.username}`)
    if (record === undefined) throw new NotPermittedError()
    await this.database.remove(session as unknown as PouchDB.Core.RemoveDocument)
    return { user: record.user, username: session.username, roles: (await this.rolesOf(core, record.user)) ?? [], ...(await this.sessions(session.username)) }
  }

  /** CP-4.4: the user of a live session token. */
  private async check(core: Core, token: string): Promise<AclAnswer> {
    const caller = await this.caller(core, token)
    return { user: caller.user, username: caller.username, roles: caller.roles }
  }

  private async caller(core: Core, token: string): Promise<Caller> {
    const session = await this.live(token, 'session')
    if (session === undefined) throw new NotPermittedError('That session is not valid')
    const record = await this.get<UserRecord>(`user:${session.username}`)
    const roles = record === undefined ? undefined : await this.rolesOf(core, record.user)
    if (record === undefined || roles === undefined) throw new NotPermittedError('That session is not valid')
    return { user: record.user, username: session.username, roles }
  }

  private async admin(core: Core, token: string): Promise<Caller> {
    const caller = await this.caller(core, token)
    if (!caller.roles.includes('admin')) throw new NotPermittedError('Only an admin may do this')
    return caller
  }

  private async createUser(core: Core, username: string, password: string, roles: readonly string[]): Promise<string> {
    if ((await this.get(`user:${username}`)) !== undefined) throw new NotPermittedError('That username is taken')
    const user = await this.asSystem(core, async () => (await core.dataset.create('core:user', { username, roles: [...roles] })).id)
    await this.database.put({ _id: `user:${username}`, user, ...(await this.hashed(password)) })
    return user
  }

  /** The roles of a user, from their `core:user` neuron (DS-27.1); undefined once it is gone. */
  private async rolesOf(core: Core, user: string): Promise<string[] | undefined> {
    const neuron = await core.dataset.read(user)
    if (neuron === undefined || neuron.deleted) return undefined
    const roles = neuron.stored['roles']
    return Array.isArray(roles) ? roles.filter((role): role is string => typeof role === 'string') : []
  }

  private async sessions(username: string): Promise<{ token: string; renewal: string; expires_at: string }> {
    const token = newToken()
    const renewal = newToken()
    const now = this.now()
    const expires = new Date(now + SESSION_MS).toISOString()
    await this.database.bulkDocs([
      { _id: `session:${hashToken(token)}`, username, kind: 'session', expires_at: expires },
      { _id: `session:${hashToken(renewal)}`, username, kind: 'renewal', expires_at: new Date(now + RENEWAL_MS).toISOString() },
    ])
    return { token, renewal, expires_at: expires }
  }

  private async live(token: string, kind: SessionRecord['kind']): Promise<SessionRecord | undefined> {
    const session = await this.get<SessionRecord>(`session:${hashToken(token)}`)
    if (session === undefined || session.kind !== kind || Date.parse(session.expires_at) <= this.now()) return undefined
    return session
  }

  /** CP-4.3: removing a user ends their sessions. */
  private async endSessions(username: string): Promise<void> {
    const found = await this.database.allDocs({ startkey: 'session:', endkey: 'session:￿', include_docs: true })
    const ended = found.rows.filter((row) => (row.doc as unknown as SessionRecord).username === username).map((row) => ({ _id: row.id, _rev: row.value.rev, _deleted: true }))
    if (ended.length > 0) await this.database.bulkDocs(ended)
  }

  private async hashed(password: string): Promise<{ salt: string; hash: string }> {
    const salt = randomBytes(16)
    return { salt: salt.toString('base64'), hash: (await scrypt(await this.peppered(password), salt)).toString('base64') }
  }

  private async verify(password: string, record: UserRecord | undefined): Promise<boolean> {
    const salt = record === undefined ? randomBytes(16) : Buffer.from(record.salt, 'base64')
    const hash = await scrypt(await this.peppered(password), salt)
    if (record === undefined) return false
    const expected = Buffer.from(record.hash, 'base64')
    return expected.length === hash.length && timingSafeEqual(new Uint8Array(expected), new Uint8Array(hash))
  }

  private async peppered(password: string): Promise<Buffer> {
    const key = await this.get<{ _id: string; value: string }>('key')
    if (key === undefined) throw new NotPermittedError('This cluster is not set up yet')
    return createHmac('sha256', new Uint8Array(Buffer.from(key.value, 'base64'))).update(password, 'utf8').digest()
  }

  /** Whether the cluster was set up here (CLI-6.2): from then on this node keeps the meta neurons (CL-1.8). */
  async isSetUp(): Promise<boolean> {
    return (await this.get('key')) !== undefined
  }

  /** Writes as `system`, one work at a time on this core (DS-27.2). */
  async asSystem<T>(core: Core, work: () => Promise<T>): Promise<T> {
    return asSystem(core, work)
  }

  /** The `core:node` neurons the main node made, by node id (CL-1.8): to delete each once its node is gone (CL-12.1). */
  async recorded(): Promise<Map<string, string>> {
    const found = await this.database.allDocs({ startkey: 'node:', endkey: 'node:\uffff', include_docs: true })
    return new Map(found.rows.map((row) => [row.id.slice('node:'.length), (row.doc as unknown as { neuron: string }).neuron]))
  }

  async record(nodeId: string, neuron: string | null): Promise<void> {
    const current = await this.get<{ _id: string; _rev: string; neuron: string }>(`node:${nodeId}`)
    if (neuron === null) {
      if (current !== undefined) await this.database.remove(current as unknown as PouchDB.Core.RemoveDocument)
    } else if (current?.neuron !== neuron) await this.database.put({ _id: `node:${nodeId}`, ...(current === undefined ? {} : { _rev: current._rev }), neuron })
  }

  /** The cluster's `core:cluster` neuron, as setting up made it (CL-1.8). */
  async clusterNeuron(): Promise<string | undefined> {
    return (await this.get<{ id: string }>('cluster'))?.id
  }

  private async get<T>(id: string): Promise<T | undefined> {
    try {
      return (await this.database.get(id)) as unknown as T
    } catch (error) {
      if ((error as { status?: number }).status === 404) return undefined
      throw error
    }
  }
}

/**
 * dataset.md DS-28.13: the cluster's widget, named Cluster, which the main node makes once, as `system`, when it sets the
 * cluster up: its cards, each a read-only value (DS-28.11), and its nodes as a graph around the cluster (DS-28.12); and
 * it among the app's favorites, after the home (DS-28.8). A dataset that has one keeps it.
 */
async function clusterWidget(core: Core, cluster: string): Promise<void> {
  if ((await core.dataset.query({ '@extends': 'core:query-table', '@from': 'core:widget-cluster', '@limit': 1 })).ids.length > 0) return
  const graph = await core.dataset.create('core:widget-graph', { '@name': 'Nodes', nodes_of: 'core:node', presence: true })
  const cards = await core.dataset.create('core:list', { '@items_extend': 'core:widget-readonly' })
  const values: readonly Record<string, unknown>[] = [
    { '@name': 'Orchestrator', of: cluster, field: 'orchestrator' },
    { '@name': 'Main node', of: cluster, field: 'main_node' },
    { '@name': 'Nodes', count_of: 'core:node' },
    { '@name': 'Users', count_of: 'core:user' },
    { '@name': 'Max nodes per user', of: cluster, field: 'max_nodes_per_user' },
  ]
  for (const value of values) {
    const card = await core.dataset.create('core:widget-readonly', value)
    await core.dataset.runStep(cards.id, { '@extends': '@add()', '@item': card.id })
  }
  const widget = await core.dataset.create('core:widget-cluster', { 'core:cluster': cluster, 'core:widget-graph': graph.id, 'core:list': cards.id })
  // the graph's center: the cluster, as its widget, named and with its icon
  const drawn = (await core.dataset.read(graph.id))!
  await core.dataset.update(graph.id, drawn.rev, { center: widget.id })
  const app = await core.dataset.read(core.ui.appId)
  const favorites = app?.stored['core:widget-favorites']
  const kept = typeof favorites === 'string' ? (await core.dataset.read(favorites))?.stored['core:list'] : undefined
  if (typeof kept === 'string') await core.dataset.runStep(kept, { '@extends': '@add()', '@item': widget.id })
}

