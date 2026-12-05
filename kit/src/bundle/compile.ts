import type { Json, JsonObject } from '@minderal/core'
import { isObject, strings } from '../json.js'
import { validateBundle } from './schema.js'
import { kindOf, type Bundle, type BundleOp, type CompileError, type CreateOp, type OpKind, type UpdateOp } from './types.js'

/** A reference: `$` and a lowercase name. `$$…` is escaped text, never a reference. */
export const REF = /^\$[a-z][a-z0-9_]*$/
/** References every bundle may use without declaring them. */
export const PREDEFINED = ['$app', '$home'] as const

/** One operation as it will run: in order, with what a cycle left for later split off. */
export interface Step {
  /** The index of the operation in the bundle; a deferred update keeps the index of the create it finishes. */
  readonly index: number
  readonly kind: OpKind
  readonly op: BundleOp
  /** The second half of a create in a cycle: the fields that name what did not exist yet. */
  readonly deferred: boolean
  /** The references it needs. */
  readonly uses: readonly string[]
}

export interface Compiled {
  readonly steps: readonly Step[]
  /** The references the bundle declares, in order. */
  readonly refs: readonly string[]
  readonly errors: readonly CompileError[]
}

/**
 * Bundle → steps (agents.md, Stage 3.1): checks its form and its references, orders operations so that every reference
 * is created before it is used (keeping the bundle's order otherwise), and splits cycles — a definition that relates
 * to itself, two that relate to each other — into a create without the cyclic fields and an update after.
 */
export function compileBundle(input: unknown): Compiled {
  const { bundle, errors } = validateBundle(input)
  if (errors.length > 0) return { steps: [], refs: [], errors }
  return compile(bundle)
}

function compile(bundle: Bundle): Compiled {
  const errors: CompileError[] = []
  const declared = new Map<string, number>()
  bundle.forEach((op, index) => {
    if (kindOf(op) !== 'create') return
    const ref = (op as CreateOp).ref
    if (ref === undefined) return
    if ((PREDEFINED as readonly string[]).includes(ref)) errors.push({ at: [index, 'ref'], message: `${ref} is predefined` })
    else if (declared.has(ref)) errors.push({ at: [index, 'ref'], message: `${ref} is declared twice (first at operation ${declared.get(ref)})` })
    else declared.set(ref, index)
  })
  const usesOf = bundle.map((op) => refsOf(op))
  bundle.forEach((_op, index) => {
    for (const ref of usesOf[index]!) if (!declared.has(ref) && !(PREDEFINED as readonly string[]).includes(ref)) errors.push({ at: [index], message: `${ref} is used but no create declares it` })
  })
  if (errors.length > 0) return { steps: [], refs: [...declared.keys()], errors }

  // cycles among creates: what each create needs from the others
  const creates = bundle.map((op, index) => ({ op, index })).filter(({ op }) => kindOf(op) === 'create')
  const needs = new Map<number, number[]>(creates.map(({ index }) => [index, usesOf[index]!.filter((ref) => declared.has(ref)).map((ref) => declared.get(ref)!)]))
  const components = stronglyConnected(creates.map(({ index }) => index), (index) => needs.get(index) ?? [])

  const steps: { step: Step; after: Set<number> }[] = []
  const stepOfCreate = new Map<number, number>()
  const deferredOf = new Map<number, number>()
  for (const component of components) {
    const cyclic = component.length > 1 || (needs.get(component[0]!) ?? []).includes(component[0]!)
    const refs = new Set(component.map((index) => (bundle[index] as CreateOp).ref).filter((ref): ref is string => ref !== undefined))
    for (const index of component) {
      const op = bundle[index] as CreateOp
      if (!cyclic) {
        stepOfCreate.set(index, steps.length)
        steps.push({ step: { index, kind: 'create', op, deferred: false, uses: usesOf[index]! }, after: new Set() })
        continue
      }
      const { kept, deferred } = splitValues(op.values ?? {}, refs)
      const created: CreateOp = { ...op, values: kept }
      const createUses = refsOf(created)
      const stuck = createUses.filter((ref) => refs.has(ref))
      if (stuck.length > 0) {
        errors.push({ at: [index], message: `${op.ref ?? 'This create'} cannot be made before ${stuck.join(', ')}: a definition, list or place it names is in a cycle with it` })
        continue
      }
      stepOfCreate.set(index, steps.length)
      steps.push({ step: { index, kind: 'create', op: created, deferred: false, uses: createUses }, after: new Set() })
      if (Object.keys(deferred).length > 0) {
        const update: UpdateOp = { update: op.ref ?? '', values: deferred }
        deferredOf.set(index, steps.length)
        steps.push({ step: { index, kind: 'update', op: update, deferred: true, uses: refsOf(update) }, after: new Set(component.map((one) => -1 - one)) })
      }
    }
  }
  if (errors.length > 0) return { steps: [], refs: [...declared.keys()], errors }
  let previous: number | undefined
  bundle.forEach((op, index) => {
    if (kindOf(op) === 'create') return
    const after = new Set<number>()
    // operations other than creates keep their order among themselves
    if (previous !== undefined) after.add(previous)
    previous = steps.length
    steps.push({ step: { index, kind: kindOf(op), op, deferred: false, uses: usesOf[index]! }, after })
  })
  // resolve dependencies to step positions: each reference after the create that declares it
  const edges = steps.map(({ step, after }, position) => {
    const before = new Set<number>()
    for (const marker of after) before.add(marker < 0 ? stepOfCreate.get(-1 - marker)! : marker)
    for (const ref of step.uses) {
      const creator = declared.get(ref)
      if (creator === undefined) continue
      const at = stepOfCreate.get(creator)!
      if (at !== position) before.add(at)
      // a step that uses a reference made in a cycle waits for the cycle to finish
      const finished = deferredOf.get(creator)
      if (finished !== undefined && finished !== position && !step.deferred) before.add(finished)
    }
    before.delete(position)
    return before
  })
  const order = topological(steps.map(({ step }) => step), edges)
  if (order === undefined) return { steps: [], refs: [...declared.keys()], errors: [{ at: [], message: 'The operations depend on each other in a circle that no split resolves' }] }
  return { steps: order, refs: [...declared.keys()], errors: [] }
}

/** Every reference an operation uses (not the one it declares). */
export function refsOf(op: BundleOp): string[] {
  const found = new Set<string>()
  const take = (value: unknown) => {
    for (const text of strings(value)) if (REF.test(text)) found.add(text)
  }
  for (const [key, value] of Object.entries(op)) if (key !== 'ref' && key !== 'rev') take(value)
  return [...found]
}

/**
 * Splits the values of a create in a cycle: what names none of `refs` is created; what does is set by an update
 * after. A dictionary (`@fields`, `@to`…) keeps its other entries, and core keys that read a field left out wait too.
 */
export function splitValues(values: JsonObject, refs: ReadonlySet<string>): { kept: JsonObject; deferred: JsonObject } {
  const names = (value: unknown) => [...strings(value)].some((text) => refs.has(text))
  const kept: Record<string, Json> = {}
  const deferred: Record<string, Json> = {}
  const dropped: string[] = []
  for (const [key, value] of Object.entries(values)) {
    if (!names(value) && !refs.has(key)) {
      kept[key] = value as Json
      continue
    }
    deferred[key] = value as Json
    if (isObject(value) && !refs.has(key)) {
      const part: Record<string, Json> = {}
      for (const [entry, inner] of Object.entries(value)) {
        if (names(inner) || refs.has(entry)) dropped.push(entry)
        else part[entry] = inner as Json
      }
      if (Object.keys(part).length > 0) kept[key] = part
    }
  }
  if (dropped.length > 0) {
    for (const [key, value] of Object.entries(kept)) {
      if (!key.startsWith('@') || Object.hasOwn(deferred, key)) continue
      const reads = [...strings(value)].some((text) => dropped.some((name) => text === name || text.startsWith(`${name}.`) || text.includes(`\${${name}`)))
      if (reads) {
        deferred[key] = value
        delete kept[key]
      }
    }
  }
  return { kept, deferred }
}

/** Tarjan's strongly connected components, in an order where what a component needs comes first. */
function stronglyConnected(nodes: readonly number[], next: (node: number) => readonly number[]): number[][] {
  let counter = 0
  const index = new Map<number, number>()
  const low = new Map<number, number>()
  const stack: number[] = []
  const onStack = new Set<number>()
  const components: number[][] = []
  const visit = (node: number) => {
    index.set(node, counter)
    low.set(node, counter)
    counter += 1
    stack.push(node)
    onStack.add(node)
    for (const other of next(node)) {
      if (!index.has(other)) {
        visit(other)
        low.set(node, Math.min(low.get(node)!, low.get(other)!))
      } else if (onStack.has(other)) low.set(node, Math.min(low.get(node)!, index.get(other)!))
    }
    if (low.get(node) === index.get(node)) {
      const component: number[] = []
      let popped: number
      do {
        popped = stack.pop()!
        onStack.delete(popped)
        component.push(popped)
      } while (popped !== node)
      components.push(component.sort((a, b) => a - b))
    }
  }
  for (const node of nodes) if (!index.has(node)) visit(node)
  return components
}

/** Kahn's algorithm, taking the earliest operation of the bundle that is ready; undefined on a cycle. */
function topological(steps: readonly Step[], before: readonly Set<number>[]): Step[] | undefined {
  const waiting = before.map((set) => new Set(set))
  const done = new Set<number>()
  const order: Step[] = []
  while (order.length < steps.length) {
    let best: number | undefined
    for (let position = 0; position < steps.length; position += 1) {
      if (done.has(position) || [...waiting[position]!].some((needed) => !done.has(needed))) continue
      const step = steps[position]!
      if (best === undefined) best = position
      else {
        const current = steps[best]!
        if (step.index < current.index || (step.index === current.index && !step.deferred && current.deferred)) best = position
      }
    }
    if (best === undefined) return undefined
    done.add(best)
    order.push(steps[best]!)
  }
  return order
}
