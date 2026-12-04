import { createCipheriv, createDecipheriv, createHash, createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync, randomBytes, type KeyObject } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { NotPermittedError, type Core, type SecretsAnswer, type SecretsRequest, type SecretValues } from '@minderal/core'
import { aclCapability, asServerCore } from '@minderal/core/server'
import PouchDB from 'pouchdb-core'
import LevelDB from 'pouchdb-adapter-leveldb'
import { asSystem } from './system.js'

PouchDB.plugin(LevelDB)

interface ValueRecord {
  readonly _id: string
  readonly _rev?: string
  /** Its `core:secret` neuron. */
  readonly secret: string
  readonly iv: string
  readonly data: string
  readonly tag: string
}

interface SharedEntry {
  readonly name: string
  readonly secret: string
  readonly iv: string
  readonly data: string
  readonly tag: string
}

/** AES-256-GCM, the cipher of values at rest and in transit (CP-5.1, CP-5.4). */
function seal(key: Buffer, plain: string): { iv: string; data: string; tag: string } {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', new Uint8Array(key), new Uint8Array(iv))
  const data = Buffer.concat([new Uint8Array(cipher.update(plain, 'utf8')), new Uint8Array(cipher.final())])
  return { iv: iv.toString('base64'), data: data.toString('base64'), tag: cipher.getAuthTag().toString('base64') }
}

function open(key: Buffer, sealed: { iv: string; data: string; tag: string }): string {
  const decipher = createDecipheriv('aes-256-gcm', new Uint8Array(key), new Uint8Array(Buffer.from(sealed.iv, 'base64')))
  decipher.setAuthTag(new Uint8Array(Buffer.from(sealed.tag, 'base64')))
  return Buffer.concat([new Uint8Array(decipher.update(new Uint8Array(Buffer.from(sealed.data, 'base64')))), new Uint8Array(decipher.final())]).toString('utf8')
}

/** A key both ends of a share agree on: X25519, then SHA-256. */
function agreed(privateKey: KeyObject, publicKey: KeyObject): Buffer {
  return createHash('sha256').update(new Uint8Array(diffieHellman({ privateKey, publicKey }))).digest()
}

/** A file only this node's user reads, made once. */
function keyFile(path: string, make: () => string): string {
  if (!existsSync(path)) writeFileSync(path, make(), { mode: 0o600 })
  return readFileSync(path, 'utf8')
}

/**
 * `secrets@1` on a trusted node (capabilities.md §5): each value encrypted at rest under a key of this node, never in a
 * neuron, a log, an error or a report (CP-5.1); a value leaves it only encrypted for a node an admin approved (CP-5.4).
 */
export class Secrets implements SecretValues {
  private readonly key: Buffer
  private readonly transit: KeyObject

  private constructor(
    private readonly database: PouchDB.Database,
    dir: string,
  ) {
    this.key = Buffer.from(keyFile(join(dir, 'secrets.key'), () => randomBytes(32).toString('base64')), 'base64')
    this.transit = createPrivateKey(keyFile(join(dir, 'transit.key'), () => generateKeyPairSync('x25519').privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()))
  }

  static open(dir: string): Secrets {
    return new Secrets(new PouchDB<object>(join(dir, 'secrets'), { adapter: 'leveldb' }) as unknown as PouchDB.Database, dir)
  }

  async close(): Promise<void> {
    await this.database.close()
  }

  /** CP-2.4: the value a capability's arguments need, by its `core:secret` neuron. */
  async value(core: Core, secret: string): Promise<string | undefined> {
    const neuron = await core.dataset.read(secret)
    const name = neuron?.stored['name']
    if (typeof name !== 'string' || neuron?.deleted === true) return undefined
    const record = await this.get<ValueRecord>(`value:${name}`)
    return record === undefined ? undefined : open(this.key, record)
  }

  readonly implementation = async (core: Core, request: SecretsRequest): Promise<SecretsAnswer> => {
    if (!core.isTrusted()) throw new NotPermittedError('secrets@1 runs on trusted nodes alone')
    switch (request.op) {
      case 'key':
        return { public_key: createPublicKey(this.transit).export({ type: 'spki', format: 'der' }).toString('base64') }
      case 'set': {
        await this.admin(core, request.as)
        // the neuron every copy holds, without its value (CP-5.1)
        const secret = await asSystem(core, async () => {
          const [found] = await core.dataset.lookup('core:secret', 'name', request.name)
          const current = found === undefined ? undefined : await core.dataset.read(found)
          const fields = { name: request.name, description: request.description ?? null }
          if (current === undefined || current.deleted) return (await core.dataset.create('core:secret', fields)).id
          if (request.description !== undefined) await core.dataset.update(current.id, current.rev, fields)
          return current.id
        })
        await this.store(request.name, secret, request.value)
        return { secret }
      }
      case 'remove': {
        await this.admin(core, request.as)
        const record = await this.get<ValueRecord>(`value:${request.name}`)
        if (record !== undefined) await this.database.remove(record as unknown as PouchDB.Core.RemoveDocument)
        await asSystem(core, async () => {
          const [found] = await core.dataset.lookup('core:secret', 'name', request.name)
          const current = found === undefined ? undefined : await core.dataset.read(found)
          if (current !== undefined && !current.deleted) await core.dataset.delete(current.id, current.rev)
        })
        return {}
      }
      case 'share': {
        await this.admin(core, request.as)
        // CP-5.4: every value, for the approved node's key alone
        const ephemeral = generateKeyPairSync('x25519')
        const key = agreed(ephemeral.privateKey, createPublicKey({ key: Buffer.from(request.to, 'base64'), format: 'der', type: 'spki' }))
        const found = await this.database.allDocs({ startkey: 'value:', endkey: 'value:￿', include_docs: true })
        const entries: SharedEntry[] = found.rows.map((row) => {
          const record = row.doc as unknown as ValueRecord
          return { name: row.id.slice('value:'.length), secret: record.secret, ...seal(key, open(this.key, record)) }
        })
        const bundle = { from: ephemeral.publicKey.export({ type: 'spki', format: 'der' }).toString('base64'), entries }
        return { bundle: Buffer.from(JSON.stringify(bundle)).toString('base64') }
      }
      case 'receive': {
        await this.admin(core, request.as)
        const bundle = JSON.parse(Buffer.from(request.bundle, 'base64').toString('utf8')) as { from: string; entries: SharedEntry[] }
        const key = agreed(this.transit, createPublicKey({ key: Buffer.from(bundle.from, 'base64'), format: 'der', type: 'spki' }))
        for (const entry of bundle.entries) await this.store(entry.name, entry.secret, open(key, entry))
        return { count: bundle.entries.length }
      }
    }
  }

  private async store(name: string, secret: string, value: string): Promise<void> {
    const current = await this.get<ValueRecord>(`value:${name}`)
    await this.database.put({ _id: `value:${name}`, ...(current?._rev === undefined ? {} : { _rev: current._rev }), secret, ...seal(this.key, value) })
  }

  /** Only an admin sets, removes or moves values (CP-5.3): the cluster's `acl@1` says who a session is. */
  private async admin(core: Core, token: string): Promise<void> {
    const answer = await asServerCore(core).ask(aclCapability, [{ op: 'check', token }])
    if (!(answer.roles ?? []).includes('admin')) throw new NotPermittedError('Only an admin may do this')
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
