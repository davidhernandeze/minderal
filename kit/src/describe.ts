import { library, type Core, type Json, type JsonObject, type State } from '@minderal/core'
import { declarationText } from './catalog.js'
import { isObject } from './json.js'

/** A field of a definition, own or inherited, as the nearest declaration along the chain gives it (DS-8.9–8.11). */
export interface FieldView {
  readonly name: string
  readonly declaration: Json
  /** The declaration in one line (`core:string? {@max:200}`). */
  readonly text: string
  /** The definition that declares it, or the nearest that overrides its default. */
  readonly from: string
}

/** A definition, resolved along its chain: what its neurons hold, show and can do. */
export interface DefinitionView {
  readonly id: string
  readonly kind: 'core' | 'custom'
  /** `@name` and `@description` are author data for a custom definition (DS-20.7). */
  readonly name: string | null
  readonly description: string | null
  readonly extends: string | null
  readonly chain: readonly string[]
  readonly state: State | null
  readonly rev: string | null
  readonly deleted: boolean
  readonly unique: boolean
  readonly inline: boolean
  /** What its data neurons hold: author fields, and the core fields of definitions past core:neuron and core:def. */
  readonly fields: readonly FieldView[]
  /** Fields kept per device and never stored (DS-29): no author writes them. */
  readonly local_fields: readonly string[]
  /** Its `@to`, own and inherited, nearest first: what it converts to, `core:string` its text and `core:ui` its UI. */
  readonly to: readonly { readonly key: string; readonly entry: Json; readonly from: string }[]
  readonly functions: readonly { readonly name: string; readonly from: string }[]
  /** Paths a query may compare or order by (DS-20.24, DS-25.11), along the chain. */
  readonly indexed_by: readonly string[]
  readonly written_by_roles: readonly string[] | null
  readonly stored: JsonObject
}

/** Core keys every neuron may hold; not listed as fields, since every definition has them. */
const BASE_DEFINITIONS = new Set(['core:neuron', 'core:def', 'core:inline'])

/** The stored form of any definition: from the library for `core:`, from the dataset otherwise. */
export async function storedForm(core: Core | null, id: string): Promise<JsonObject | undefined> {
  if (id.startsWith('core:')) return (library.storedForm(id) as JsonObject | undefined) ?? undefined
  if (core === null) return undefined
  return (await core.dataset.read(id))?.stored as JsonObject | undefined
}

/**
 * A definition resolved along its chain. A data neuron's id describes its definition. Undefined when the id names
 * nothing this core can read.
 */
export async function describeDefinition(core: Core | null, id: string): Promise<DefinitionView | undefined> {
  let target = id
  let instance = id.startsWith('core:') || core === null ? undefined : await core.dataset.read(id)
  if (instance !== undefined && instance.role === 'data') {
    target = instance.extends
    instance = target.startsWith('core:') ? undefined : await core!.dataset.read(target)
  }
  const own = await storedForm(core, target)
  if (own === undefined) return undefined
  // a definition neuron's own chain is that of what it extends: its neurons' chain starts with itself
  const chain = target.startsWith('core:') ? library.chain(target) : instance !== undefined ? (instance.chain[0] === target ? [...instance.chain] : [target, ...instance.chain]) : [target, ...library.chain('core:neuron')]
  const forms = new Map<string, JsonObject>()
  for (const link of chain) {
    const form = link === target ? own : await storedForm(core, link)
    if (form !== undefined) forms.set(link, form)
  }

  // fields: from the farthest definition to the nearest, the nearest declaration winning; an override sets a default
  const fields = new Map<string, FieldView>()
  const local = new Set<string>()
  for (const link of [...chain].reverse()) {
    const declared = forms.get(link)?.['@fields']
    if (!isObject(declared)) continue
    for (const [name, declaration] of Object.entries(declared)) {
      if (isObject(declaration) && declaration['@local'] === true) {
        local.add(name)
        continue
      }
      if (name.startsWith('@') && BASE_DEFINITIONS.has(link)) continue
      const before = fields.get(name)
      const merged = before !== undefined && isObject(declaration) && declaration['@extends'] === undefined && isObject(before.declaration) ? { ...before.declaration, ...declaration } : before !== undefined && isObject(declaration) && declaration['@extends'] === undefined && typeof before.declaration === 'string' ? { '@extends': before.declaration, ...declaration } : (declaration as Json)
      fields.set(name, { name, declaration: merged, text: declarationText(merged, name), from: link })
    }
  }

  const to: { key: string; entry: Json; from: string }[] = []
  const functions: { name: string; from: string }[] = []
  const indexed: string[] = []
  for (const link of chain) {
    const form = forms.get(link)
    if (form === undefined) continue
    if (isObject(form['@to'])) for (const [key, entry] of Object.entries(form['@to'])) if (!to.some((one) => one.key === key)) to.push({ key, entry: entry as Json, from: link })
    if (isObject(form['@functions'])) for (const name of Object.keys(form['@functions'])) if (!functions.some((one) => one.name === name)) functions.push({ name, from: link })
    if (Array.isArray(form['@indexed_by'])) for (const path of form['@indexed_by']) if (typeof path === 'string' && !indexed.includes(path) && link !== 'core:def') indexed.push(path)
  }
  const roles = own['@written_by_roles']
  return {
    id: target,
    kind: target.startsWith('core:') ? 'core' : 'custom',
    name: typeof own['@name'] === 'string' ? own['@name'] : null,
    description: typeof own['@description'] === 'string' ? own['@description'] : null,
    extends: typeof own['@extends'] === 'string' ? own['@extends'] : target === 'core:neuron' ? null : (library.extendsOf(target) ?? 'core:neuron'),
    chain,
    state: instance?.state ?? null,
    rev: instance?.rev ?? null,
    deleted: instance?.deleted ?? false,
    unique: own['@unique'] === true,
    inline: chain.includes('core:inline'),
    fields: [...fields.values()],
    local_fields: [...local],
    to,
    functions,
    indexed_by: indexed,
    written_by_roles: Array.isArray(roles) ? roles.filter((role): role is string => typeof role === 'string') : null,
    stored: own,
  }
}

/** A definition as compact text: its chain, fields, text, functions and indexes. */
export function definitionText(view: DefinitionView): string {
  const lines = [`${view.id}${view.name === null ? '' : ` "${view.name}"`} < ${view.chain.slice(1).join(' < ')}${view.state === null ? '' : ` [${view.state}${view.deleted ? ', deleted' : ''}]`}`]
  if (view.description !== null) lines.push(`  description: ${view.description}`)
  if (view.fields.length > 0) {
    lines.push('  fields:')
    for (const field of view.fields) lines.push(`    ${field.name}: ${field.text}${field.from === view.id ? '' : `  (from ${field.from})`}`)
  }
  if (view.local_fields.length > 0) lines.push(`  local (never written): ${view.local_fields.join(', ')}`)
  const text = view.to.find((one) => one.key === 'core:string')
  if (text !== undefined) lines.push(`  text (core:string): ${JSON.stringify(text.entry)}${text.from === view.id ? '' : `  (from ${text.from})`}`)
  const others = view.to.filter((one) => one.key !== 'core:string').map((one) => one.key)
  if (others.length > 0) lines.push(`  @to keys: ${others.join(', ')}`)
  if (view.functions.length > 0) lines.push(`  functions: ${view.functions.map((one) => one.name).join(', ')}`)
  if (view.indexed_by.length > 0) lines.push(`  indexed_by: ${view.indexed_by.join(', ')}`)
  if (view.written_by_roles !== null) lines.push(`  written_by_roles: ${view.written_by_roles.join(', ') || '(none: system only)'}`)
  return lines.join('\n')
}
