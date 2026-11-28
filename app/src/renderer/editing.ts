import { NeuronRefusedError, type Core, type EditResult, type Editing, type Json, type JsonObject, type SavePlan } from '@minderal/core'
import { inject, ref, type InjectionKey, type Ref } from 'vue'

/**
 * The instances a person edits on this device (dataset.md DS-18.9, DS-23.19): one for each neuron an input
 * edits, created when the first edit is made. Their unsaved content is read by every part as if it were stored
 * (DS-18.7), they are saved together, and each adapts when a newer revision of its neuron arrives (DS-18.11).
 */
export interface Editors {
  /** The documents of every instance with edits, for the parts to read (DS-18.7). */
  readonly overlay: Ref<readonly JsonObject[]>
  /** Changes whenever an edit is made, saved or dropped, so parts are asked for again. */
  readonly version: Ref<number>
  /** The instances with edits: the neuron, its text, and each edit by its path. */
  readonly unsaved: Ref<readonly { readonly id: string; readonly edits: Readonly<Record<string, Json>> }[]>
  /** What happened last: a saving, a refusal, or what an adapting gave way. */
  readonly messages: Ref<readonly string[]>
  set(neuron: string, field: string, value: unknown): Promise<EditResult>
  edited(neuron: string, field: string): boolean
  plans(): Promise<readonly { readonly id: string; readonly plan: SavePlan }[]>
  save(): Promise<void>
  discard(): void
}

export const editorsKey: InjectionKey<Editors> = Symbol('editors')

export function useEditors(): Editors | undefined {
  return inject(editorsKey, undefined)
}

export function createEditors(core: Core): Editors & { stop(): void } {
  const editing = new Map<string, Editing>()
  const opened = new Map<string, Promise<Editing | undefined>>()
  const watching = new Map<string, () => void>()
  const overlay = ref<readonly JsonObject[]>([])
  const version = ref(0)
  const unsaved = ref<readonly { id: string; edits: Readonly<Record<string, Json>> }[]>([])
  const messages = ref<readonly string[]>([])

  async function refresh(): Promise<void> {
    const edited = [...editing.entries()].filter(([, one]) => one.edited)
    overlay.value = edited.flatMap(([, one]) => one.documents())
    unsaved.value = await Promise.all(edited.map(async ([id, one]) => ({ id, edits: (await one.read()).edits })))
    version.value += 1
  }

  /** A core UI SHOULD adapt the instances it shows when a newer revision arrives (DS-18.11), and report what gave way. */
  function follow(id: string, one: Editing): void {
    watching.set(
      id,
      core.ui.watch({ neurons: [id], parents: [] }, () => {
        void (async () => {
          if (!(await one.behind())) return
          const adapted = await one.adapt()
          if (adapted.gaveWay.length > 0) messages.value = adapted.gaveWay.map((gone) => `${id}: ${gone.path} gave way, it was ${JSON.stringify(gone.value)}`)
          await refresh()
        })().catch(() => undefined)
      }),
    )
  }

  return {
    overlay,
    version,
    unsaved,
    messages,
    async set(neuron, field, value) {
      // one instance for each neuron, even when two edits begin at once
      let opening = opened.get(neuron)
      if (opening === undefined) {
        opening = core.dataset.edit(neuron).then((one) => {
          if (one !== undefined) {
            editing.set(neuron, one)
            follow(neuron, one)
          }
          return one
        })
        opened.set(neuron, opening)
      }
      const one = await opening
      if (one === undefined) return { ok: false, refusals: [] }
      const result = await one.set(field, value)
      await refresh()
      return result
    },
    edited(neuron, field) {
      return unsaved.value.some((one) => one.id === neuron && Object.hasOwn(one.edits, field))
    },
    async plans() {
      return Promise.all([...editing.entries()].filter(([, one]) => one.edited).map(async ([id, one]) => ({ id, plan: await one.plan() })))
    },
    async save() {
      const done: string[] = []
      for (const [id, one] of editing) {
        if (!one.edited) continue
        try {
          await one.save()
          done.push(`${id} saved`)
        } catch (error) {
          if (!(error instanceof NeuronRefusedError)) throw error
          done.push(`${id} not saved: ${error.refusals.map((refusal) => `${refusal.code} at ${refusal.at.join('.') || 'the neuron'}`).join(', ')}`)
        }
      }
      messages.value = done
      await refresh()
    },
    discard() {
      for (const one of editing.values()) one.discard()
      messages.value = []
      void refresh()
    },
    stop() {
      for (const stop of watching.values()) stop()
      watching.clear()
    },
  }
}
