import { sourcePath } from '../library/code/ui.js'
import type { Json, JsonObject } from '../neurons/format.js'
import { idForm, rowKey } from '../neurons/ids.js'
import { refusal, type PathStep, type Refusal } from '../neurons/refusals.js'
import { Lists } from './lists.js'
import { parseMemberPath } from './paths.js'
import type { NeuronThing, Reading } from './represent.js'
import { chainOf, type Field, type Resolved } from './resolve.js'
import type { Snapshot } from './Snapshot.js'

/**
 * Composed definitions (dataset.md DS-25.19–25.25): rows that put neurons of several definitions that relate together.
 * Each part names the definition it is of, and how it is reached from an earlier part: a relation or a list.
 */

export interface Part {
  readonly name: string
  readonly definition: string
  /** For a part after the first: the earlier part it is reached from, the field, and whether that is a relation or a list. */
  readonly from?: { readonly part: string; readonly field: string; readonly follows: 'relation' | 'list' }
}

/** The most rows one neuron of the first part gives (DS-25.20). */
export const MAX_ROWS = 1000

const isObject = (value: unknown): value is JsonObject => value !== null && typeof value === 'object' && !Array.isArray(value)

/**
 * The parts of a composed definition (DS-25.19), or why they break the rule: the first part's `@from` is a definition
 * that is neither inline nor composed; each other's is a source whose path starts with an earlier part and reads that
 * neuron alone, ending at a relation or a list.
 */
export function partsOf(snapshot: Snapshot, resolve: (id: string) => Resolved | undefined, parts: Json): { parts: Part[] } | { refusals: Refusal[] } {
  if (!Array.isArray(parts) || parts.length < 2 || parts.length > 4) return { refusals: [refusal('not_valid', 'DS-25.19', ['@parts'], { reason: '2 to 4 parts' })] }
  const found: Part[] = []
  for (const [index, part] of parts.entries()) {
    const at: PathStep[] = ['@parts', index]
    if (!isObject(part) || typeof part['@name'] !== 'string' || typeof part['@from'] !== 'string') return { refusals: [refusal('not_valid', 'DS-25.19', at, { reason: '@name and @from' })] }
    const name = part['@name']
    if (found.some((one) => one.name === name)) return { refusals: [refusal('not_valid', 'DS-25.19', [...at, '@name'], { reason: 'a name no other part has' })] }
    if (index === 0) {
      const chain = chainOf(snapshot, part['@from'])
      if (!chain.ok || chain.chain.includes('core:inline') || chain.chain.includes('core:composed') || idForm(part['@from']) === 'data') {
        return { refusals: [refusal('not_valid', 'DS-25.19', [...at, '@from'], { reason: 'a definition that is neither inline nor composed' })] }
      }
      found.push({ name, definition: part['@from'] })
      continue
    }
    const path = sourcePath(part['@from'])
    const segments = path === undefined ? undefined : parseMemberPath(path)
    const earlier = segments?.ok === true && segments.value.length === 2 ? found.find((one) => one.name === segments.value[0]?.name) : undefined
    const last = segments?.ok === true ? segments.value[1] : undefined
    if (earlier === undefined || last === undefined || last.kind !== 'name' || last.call !== undefined || last.indexes.length > 0 || segments?.ok !== true || segments.value[0]?.call !== undefined || (segments.value[0]?.indexes.length ?? 0) > 0) {
      return { refusals: [refusal('not_valid', 'DS-25.19', [...at, '@from'], { reason: 'a source that starts with an earlier part and reads one field of it' })] }
    }
    const field: Field | undefined = resolve(earlier.definition)?.fields.get(last.name)
    if (field === undefined || field.kind !== 'relation') return { refusals: [refusal('not_valid', 'DS-25.19', [...at, '@from'], { reason: 'a relation or a list of the earlier part' })] }
    const listChain = chainOf(snapshot, field.type)
    const list = listChain.ok && listChain.chain.includes('core:list')
    const definition = list ? (typeof field.declaration['@items_extend'] === 'string' ? field.declaration['@items_extend'] : 'core:neuron') : field.type
    found.push({ name, definition, from: { part: earlier.name, field: last.name, follows: list ? 'list' : 'relation' } })
  }
  return { parts: found }
}

/** The fields of a composed definition's rows: its parts, each a relation to its definition (DS-25.21). */
export function partFields(composed: string, parts: readonly Part[]): Map<string, Field> {
  return new Map(parts.map((part) => [part.name, { name: part.name, declaration: { '@extends': part.definition }, type: part.definition, kind: 'relation', declaredBy: composed }]))
}

/**
 * The rows a neuron of the first part gives (DS-25.20): each neuron the next part reaches from it, the target of the
 * relation or each item of the list, and so on. A combination where a part reaches nothing, or a neuron that is
 * deleted, invalid or unresolved, is no row. At most 1,000; `cut` says when there were more. `involved` holds every
 * neuron it reached, and every list it followed: a write to one of them may change these rows (DS-25.23).
 */
export async function rowsOf(reading: Reading, composed: string, parts: readonly Part[], first: NeuronThing): Promise<{ keys: string[]; cut: boolean; involved: Set<string> }> {
  const involved = new Set<string>([first.id])
  if (first.judged.state !== 'valid') return { keys: [], cut: false, involved }
  let combos: NeuronThing[][] = [[first]]
  let cut = false
  for (const part of parts.slice(1)) {
    const next: NeuronThing[][] = []
    const from = part.from as NonNullable<Part['from']>
    const index = parts.findIndex((one) => one.name === from.part)
    for (const combo of combos) {
      const source = combo[index] as NeuronThing
      const value = source.judged.values.get(from.field)?.value
      if (typeof value !== 'string' || idForm(value) !== 'data') continue
      involved.add(value)
      const reached = await reading.neuron(value)
      if (from.follows === 'relation') {
        if (reached !== undefined && reached.judged.state === 'valid' && implementsDefinition(reached, part.definition)) next.push([...combo, reached])
      } else if (reached !== undefined && Lists.isList(reached) && reading.lists !== undefined) {
        let after: string | undefined
        while (true) {
          const page = await reading.lists.items(reached, after === undefined ? { limit: 500 } : { limit: 500, after })
          for (const item of page.items) {
            involved.add(item.id)
            if (item.entry !== null) involved.add(item.entry)
            const thing = await reading.neuron(item.id)
            if (thing !== undefined && thing.judged.state === 'valid' && implementsDefinition(thing, part.definition)) next.push([...combo, thing])
          }
          if (page.next === null || next.length > MAX_ROWS) break
          after = page.next
        }
      }
      if (next.length > MAX_ROWS) break
    }
    if (next.length > MAX_ROWS) {
      next.length = MAX_ROWS
      cut = true
    }
    combos = next
  }
  return { keys: combos.map((combo) => rowKey(composed, combo.map((thing) => thing.id))), cut, involved }
}

function implementsDefinition(thing: NeuronThing, definition: string): boolean {
  return definition === 'core:neuron' || thing.judged.chain.includes(definition)
}
