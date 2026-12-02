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
interface InvitationRecord {
  readonly _id: string
  readonly _rev?: string
  readonly kind: InvitationKind
  readonly cluster: string | null
  readonly made_at: string
  readonly expires_at: string
  readonly used_at: string | null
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
  async invite(kind: InvitationKind, cluster: string | null, lifetimeMs: number = INVITATION_LIFETIME_MS): Promise<string> {
    const token = newToken()
    const made = this.now()
    const record: InvitationRecord = { _id: `invitation:${hashToken(token)}`, kind, cluster, made_at: new Date(made).toISOString(), expires_at: new Date(made + lifetimeMs).toISOString(), used_at: null }
    await this.database.put(record)
    return token
  }

  /** What a live invitation is for, without using it; undefined for none, used or expired. */
  async invitation(token: string): Promise<{ readonly kind: InvitationKind; readonly cluster: string | null } | undefined> {
    const record = await this.invitationRecord(token)
    return record === undefined ? undefined : { kind: record.kind, cluster: record.cluster }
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
