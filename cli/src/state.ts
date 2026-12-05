import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import PouchDB from 'pouchdb-core'
import LevelDB from 'pouchdb-adapter-leveldb'
import { DEFAULT_RULES, type Rules } from './rules.js'
import { hashToken, matches, newToken, orchestratorId } from './tokens.js'

PouchDB.plugin(LevelDB)

/** The kinds of invitation (CLI-5.2), by the parameter of their URL. */
export type InvitationKind = 'add' | 'invite' | 'link' | 'trust'

/** An invitation as an orchestrator keeps it: never the token itself (CLI-4.1). */
interface InvitationRecord extends InvitationTerms {
  readonly _id: string
  readonly _rev?: string
  readonly kind: InvitationKind
  readonly cluster: string | null
  readonly made_at: string
  readonly expires_at: string
  readonly used_at: string | null
}

/**
 * What an invitation gives beyond its kind: the owner of a linked device, whether a trusted node is the main one, and
 * who made it (a user's id, or `operator`), for the list of live invitations (CLI-3.3).
 */
export interface InvitationTerms {
  readonly owner?: string
  readonly main?: boolean
  readonly maker?: string
}

/** A live invitation as listed (CLI-3.3, CLI-5.1): named by its id, never by its token. */
export interface InvitationSummary {
  /** The first 16 hexadecimal digits of its hash (CLI-5.1). */
  readonly id: string
  readonly kind: InvitationKind
  readonly cluster: string | null
  readonly maker: string | null
  readonly owner: string | null
  readonly made_at: string
  readonly expires_at: string
}

/** A live invitation, as the orchestrator reads it. */
export interface Invitation extends InvitationTerms {
  readonly kind: InvitationKind
  readonly cluster: string | null
}

/** A cluster an orchestrator hosts (CLI-2.3, CLI-8.1): the cluster document is its core's; these are the rest. */
export interface ClusterRecord {
  readonly id: string
  readonly created_at: string
  /** Whether its main node holds a copy (CLI-6.1). */
  readonly main_node_copy: boolean
  /** Its rules (CL-1.8). */
  readonly max_nodes_per_user: number
  /** The nodes it spawned (CLI-7.2), started again after a restart (CLI-8.2). */
  readonly local_nodes: readonly LocalNode[]
  /** The `secrets@1` nodes that hold the values: the main node, and those an admin approved (CP-5.4). */
  readonly secrets_nodes?: readonly string[]
}

export interface LocalNode {
  /** Its own directory under the orchestrator's `--data`. */
  readonly dir: string
  readonly name: string
  readonly capabilities: readonly string[]
  readonly copy: boolean
  readonly main: boolean
}

/** A node revoked for a forbidden write, and why (CL-12.3). */
export interface RevokedNode {
  readonly node: string
  readonly name: string | null
  readonly owner: string | null
  readonly at: string
  readonly neuron: string
  readonly rev: string
  readonly refusal: unknown
}

/** A node token as kept: its hash, its cluster and its node (CLI-4.2). */
interface NodeTokenRecord {
  readonly _id: string
  readonly cluster: string
  readonly node: string
}

interface OrchestratorRecord {
  readonly _id: 'orchestrator'
  readonly _rev?: string
  readonly id: string
  readonly operator: string
  readonly rules: Rules
  readonly created_at: string
  readonly base: string | null
}

/** What a first start makes, to print once (CLI-2.2). */
export interface Founding {
  readonly operatorToken: string
  readonly addToken: string
}

/** One day: how long an invitation lasts unless its maker gives another time (CLI-5.1). */
export const INVITATION_LIFETIME_MS = 24 * 60 * 60 * 1000

/**
 * The state an orchestrator keeps under its `--data` (CLI-8.1), in LevelDB: its id, the operator token's hash, its
 * rules, and its invitations' hashes. Only one process opens it at a time.
 */
export class OrchestratorState {
  private constructor(
    private readonly database: PouchDB.Database,
    private record: OrchestratorRecord,
    readonly founding: Founding | undefined,
    private readonly now: () => number,
  ) {}

  static async open(dataDir: string, now: () => number = Date.now): Promise<OrchestratorState> {
    await mkdir(dataDir, { recursive: true })
    const database = new PouchDB<object>(join(dataDir, 'orchestrator'), { adapter: 'leveldb' }) as unknown as PouchDB.Database
    let record: OrchestratorRecord
    let founding: Founding | undefined
    try {
      record = (await database.get('orchestrator')) as unknown as OrchestratorRecord
    } catch (error) {
      if ((error as { status?: number }).status !== 404) throw error
      // a first start: an id, the operator token and a dataset invitation, each shown once (CLI-2.1, CLI-2.2)
      const operatorToken = newToken()
      const fresh: OrchestratorRecord = { _id: 'orchestrator', id: orchestratorId(), operator: hashToken(operatorToken), rules: DEFAULT_RULES, created_at: new Date(now()).toISOString(), base: null }
      const { rev } = await database.put(fresh)
      record = { ...fresh, _rev: rev }
      const state = new OrchestratorState(database, record, undefined, now)
      const addToken = await state.invite('add', null)
      return new OrchestratorState(database, record, { operatorToken, addToken }, now)
    }
    return new OrchestratorState(database, record, founding, now)
  }

  get id(): string {
    return this.record.id
  }

  get rules(): Rules {
    return this.record.rules
  }

  /** Where it was last reached, for the URLs it prints. */
  get base(): string | null {
    return this.record.base
  }

  isOperator(token: string | undefined): boolean {
    return token !== undefined && matches(token, this.record.operator)
  }

  /** CLI-2.2: a new operator token; the old one stops working. */
  async resetOperatorToken(): Promise<string> {
    const token = newToken()
    await this.save({ ...this.record, operator: hashToken(token) })
    return token
  }

  async setRules(rules: Rules): Promise<void> {
    await this.save({ ...this.record, rules })
  }

  async setBase(base: string): Promise<void> {
    if (this.record.base !== base) await this.save({ ...this.record, base })
  }

  /** CLI-5.1: a single-use invitation, lasting a day unless told otherwise; gives the token, which is not kept. */
  async invite(kind: InvitationKind, cluster: string | null, terms: InvitationTerms = {}, lifetimeMs: number = INVITATION_LIFETIME_MS): Promise<string> {
    const token = newToken()
    const made = this.now()
    const record: InvitationRecord = { _id: `invitation:${hashToken(token)}`, kind, cluster, ...terms, made_at: new Date(made).toISOString(), expires_at: new Date(made + lifetimeMs).toISOString(), used_at: null }
    await this.database.put(record)
    return token
  }

  /** What a live invitation is for, without using it; undefined for none, used or expired. */
  async invitation(token: string): Promise<Invitation | undefined> {
    const record = await this.invitationRecord(token)
    if (record === undefined) return undefined
    return { kind: record.kind, cluster: record.cluster, ...(record.owner === undefined ? {} : { owner: record.owner }), ...(record.main === undefined ? {} : { main: record.main }) }
  }

  /** CLI-3.3: the live invitations of a cluster (`null`: dataset invitations), each by its id, never its token. */
  async invitations(cluster: string | null): Promise<InvitationSummary[]> {
    const found = await this.database.allDocs({ startkey: 'invitation:', endkey: 'invitation:\uffff', include_docs: true })
    return found.rows
      .map((row) => row.doc as unknown as InvitationRecord)
      .filter((record) => record.cluster === cluster && record.used_at === null && Date.parse(record.expires_at) > this.now())
      .map(summaryOf)
  }

  /** CLI-3.3: ends a live invitation before it is used, by its id; gives what it ended, or undefined for none. */
  async endInvitation(cluster: string | null, id: string): Promise<InvitationSummary | undefined> {
    if (!/^[0-9a-f]{16}$/.test(id)) return undefined
    const found = await this.database.allDocs({ startkey: `invitation:${id}`, endkey: `invitation:${id}\uffff`, include_docs: true })
    const record = found.rows.map((row) => row.doc as unknown as InvitationRecord).find((one) => one.cluster === cluster && one.used_at === null && Date.parse(one.expires_at) > this.now())
    if (record === undefined) return undefined
    await this.database.remove(record._id, record._rev!)
    return summaryOf(record)
  }

  /** The clusters it hosts. */
  async clusters(): Promise<ClusterRecord[]> {
    const found = await this.database.allDocs({ startkey: 'cluster:', endkey: 'cluster:\uffff', include_docs: true })
    return found.rows.map((row) => row.doc as unknown as ClusterRecord)
  }

  async cluster(id: string): Promise<ClusterRecord | undefined> {
    try {
      return (await this.database.get(`cluster:${id}`)) as unknown as ClusterRecord
    } catch {
      return undefined
    }
  }

  /** Records a cluster, or changes it. */
  async saveCluster(record: ClusterRecord): Promise<void> {
    const current = (await this.cluster(record.id)) as (ClusterRecord & { _rev?: string }) | undefined
    const { _rev: _ignored, ...plain } = record as ClusterRecord & { _rev?: string }
    await this.database.put({ ...plain, _id: `cluster:${record.id}`, ...(current?._rev === undefined ? {} : { _rev: current._rev }) })
  }

  /** CLI-4.2: a node's token, given when it joins; only its hash is kept. */
  async nodeToken(cluster: string, node: string): Promise<string> {
    const token = newToken()
    const record: NodeTokenRecord = { _id: `node-token:${hashToken(token)}`, cluster, node }
    await this.database.put(record)
    return token
  }

  /** CL-12.1: a node's tokens end when it leaves or is removed. */
  async endNodeTokens(cluster: string, node: string): Promise<void> {
    const found = await this.database.allDocs({ startkey: 'node-token:', endkey: 'node-token:\uffff', include_docs: true })
    const ended = found.rows.filter((row) => {
      const record = row.doc as unknown as NodeTokenRecord
      return record.cluster === cluster && record.node === node
    })
    if (ended.length > 0) await this.database.bulkDocs(ended.map((row) => ({ _id: row.id, _rev: row.value.rev, _deleted: true })))
  }

  /** CL-12.3: why a node was revoked, for admins. */
  async recordRevoked(cluster: string, record: RevokedNode): Promise<void> {
    await this.database.put({ _id: `revoked:${cluster}:${record.node}`, ...record }).catch(() => undefined)
  }

  async revoked(cluster: string): Promise<RevokedNode[]> {
    const found = await this.database.allDocs({ startkey: `revoked:${cluster}:`, endkey: `revoked:${cluster}:\uffff`, include_docs: true })
    return found.rows.map((row) => {
      const { _id, _rev, ...record } = row.doc as unknown as RevokedNode & { _id: string; _rev: string }
      return record
    })
  }

  /** The node a token is of, in a cluster; undefined for none. */
  async nodeOfToken(token: string): Promise<{ readonly cluster: string; readonly node: string } | undefined> {
    try {
      const record = (await this.database.get(`node-token:${hashToken(token)}`)) as unknown as NodeTokenRecord
      return { cluster: record.cluster, node: record.node }
    } catch {
      return undefined
    }
  }

  /** Uses an invitation up (CLI-5.1): true when it was live and of that kind. */
  async useInvitation(token: string, kind: InvitationKind): Promise<boolean> {
    const record = await this.invitationRecord(token)
    if (record === undefined || record.kind !== kind) return false
    try {
      await this.database.put({ ...record, used_at: new Date(this.now()).toISOString() })
      return true
    } catch {
      return false
    }
  }

  async close(): Promise<void> {
    await this.database.close()
  }

  private async invitationRecord(token: string): Promise<InvitationRecord | undefined> {
    try {
      const record = (await this.database.get(`invitation:${hashToken(token)}`)) as unknown as InvitationRecord
      if (record.used_at !== null || Date.parse(record.expires_at) <= this.now()) return undefined
      return record
    } catch {
      return undefined
    }
  }

  private async save(record: OrchestratorRecord): Promise<void> {
    const { rev } = await this.database.put(record)
    this.record = { ...record, _rev: rev }
  }
}

function summaryOf(record: InvitationRecord): InvitationSummary {
  return {
    id: record._id.slice('invitation:'.length, 'invitation:'.length + 16),
    kind: record.kind,
    cluster: record.cluster,
    maker: record.maker ?? null,
    owner: record.owner ?? null,
    made_at: record.made_at,
    expires_at: record.expires_at,
  }
}
