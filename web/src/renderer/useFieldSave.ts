import { NeuronRefusedError, type Element, type JsonObject, type Refusal, type RunReport } from '@minderal/core'
import { computed, onBeforeUnmount, ref, watch, type Ref } from 'vue'
import { useRenderer } from './context'
import { describeRun } from './runs'

const isObject = (value: unknown): value is JsonObject => value !== null && typeof value === 'object' && !Array.isArray(value)

/**
 * The saves of each neuron, one after another, whichever input makes them: two inputs of one widget that save at once
 * would open the same revision, and the second would be refused.
 */
const queues = new Map<string, Promise<void>>()
/** What a person reads when a place is refused (dataset.md DS-21.28): what to do about it. */
const LOCATION_REASONS: Readonly<Record<string, string>> = {
  short_link: 'A short link: open it, then copy the full address from the map',
  no_coordinates: 'This link names no point on the map: open it, then copy the address once the map shows the place',
  out_of_range: 'Out of range: latitude goes from -90 to 90, longitude from -180 to 180',
  not_a_location: 'Not a place: paste a Google Maps link, or write two numbers, as -12.0464, -77.0428',
}

/** A refusal as a person reads it: what to do, where the rule says, else its code and rule. */
function refusalText(refusal: Refusal): string {
  const reason = refusal.values?.['reason']
  if (refusal.rule === 'DS-21.28') return typeof reason === 'string' && LOCATION_REASONS[reason] !== undefined ? LOCATION_REASONS[reason] : LOCATION_REASONS['not_a_location']!
  return `${refusal.code} (${refusal.rule})`
}

/** What each input on the page waits to save, to save it now. */
const flushers = new Set<() => Promise<void>>()

/** Saves what every input waits to save, and waits for every save under way: what runs next reads it (UI-4.7). */
export async function saveAll(): Promise<void> {
  await Promise.all([...flushers].map(async (flush) => flush()))
  await Promise.all([...queues.values()])
}

/**
 * Saving as a person goes (dataset.md DS-23.61): the field an input edits (DS-23.19) is saved at once for a pick, or a
 * moment after they stop writing and when they leave it, each save after the one before. An emptied text is null.
 * What is stored comes in whenever nothing they wrote waits to be saved, `pending` false, also while the input is in
 * focus, so what another person saves shows; a refused value leaves the field as it was, and says why. An input with no
 * field to edit but a `@save` event, such as a markdown text kept in sections (DS-30.13), saves by running it, given
 * `text` and `base`, the text it was written from: what was stored when writing began, then what it saved last, for
 * what others saved meanwhile to be merged in (DS-30.14).
 */
export function useFieldSave(element: Ref<Element>): {
  readonly editable: Ref<boolean>
  readonly refused: Ref<string | undefined>
  readonly focused: Ref<boolean>
  /** Whether something written here waits to be saved, or is being saved: what is stored does not come in then. */
  readonly pending: Ref<boolean>
  /** Saves a value now, as a pick does. */
  save(value: unknown): Promise<void>
  /** Saves a value a moment later, unless another comes first. */
  later(value: unknown): void
  /** Saves what waits now, as leaving the input does. */
  flush(): Promise<void>
} {
  const { core } = useRenderer()
  /** The event that saves it, when it has no field to edit. */
  const saver = computed(() => {
    const event = element.value.attributes['@save']
    return element.value.edits === undefined && isObject(event) && Object.hasOwn(event, '@run') ? event : undefined
  })
  const editable = computed(() => (element.value.edits !== undefined || saver.value !== undefined) && element.value.attributes['@disabled'] !== true)
  const refused = ref<string>()
  const focused = ref(false)
  let waiting: { value: unknown } | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  const held = ref(false)
  const saves = ref(0)
  const pending = computed(() => held.value || saves.value > 0)
  /** The text what waits to be saved was written from. */
  let base = ''
  /** Writing begins: what is stored is what it is written from. */
  function begin(): void {
    if (pending.value) return
    const stored = element.value.attributes['@value']
    base = typeof stored === 'string' ? stored : ''
  }

  async function save(value: unknown): Promise<void> {
    begin()
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
    waiting = undefined
    held.value = false
    const event = saver.value
    const on = event?.['@on']
    const edits = element.value.edits ?? (event !== undefined && isObject(on) && typeof on['id'] === 'string' ? { neuron: on['id'], field: '', run: event } : undefined)
    if (!editable.value || edits === undefined) return
    saves.value += 1
    const next = value === '' ? null : value
    const from = base
    base = typeof value === 'string' ? value : ''
    const saving = (queues.get(edits.neuron) ?? Promise.resolve()).then(async () => {
      if ('run' in edits) {
        const report = await core.ui.run(edits.run, { text: next as never, base: from }).catch((error: unknown) => error)
        refused.value = report instanceof Error ? report.message : !(report as RunReport).ok ? describeRun(report as RunReport) ?? 'not saved' : undefined
        return
      }
      // a local field is the device's: set with @set_local, within the workspace it is read in (DS-29.6, DS-29.14)
      if (edits.local === true) {
        const run = await core.dataset.runStep(edits.neuron, { '@extends': '@set_local()', '@neuron': edits.neuron, '@values': { [edits.field]: next as never } }, new Map(), edits.workspace === undefined ? {} : { workspace: edits.workspace })
        refused.value = run.skipped.length > 0 ? run.skipped.flatMap((one) => one.refusals).map((refusal) => refusalText(refusal)).join(', ') : undefined
        return
      }
      try {
        const one = await core.dataset.edit(edits.neuron)
        if (one === undefined) throw new Error('nothing_there')
        const set = await one.set(edits.field, next)
        if (!set.ok) {
          refused.value = set.refusals.map((refusal) => refusalText(refusal)).join(', ')
          one.discard()
          return
        }
        if (one.edited) await one.save()
        refused.value = undefined
      } catch (error) {
        refused.value = error instanceof NeuronRefusedError ? error.refusals.map((refusal) => refusalText(refusal)).join(', ') : String(error)
      }
    })
    queues.set(edits.neuron, saving)
    try {
      await saving
    } finally {
      saves.value -= 1
    }
    if (queues.get(edits.neuron) === saving) queues.delete(edits.neuron)
  }

  function later(value: unknown): void {
    // a local value costs nothing to keep: it is set as it is written, so what reads it next sees it (DS-29.6)
    if (element.value.edits?.local === true) {
      void save(value)
      return
    }
    begin()
    waiting = { value }
    held.value = true
    if (timer !== undefined) clearTimeout(timer)
    timer = setTimeout(() => void flush(), 700)
  }

  async function flush(): Promise<void> {
    if (waiting !== undefined) await save(waiting.value)
  }

  flushers.add(flush)
  onBeforeUnmount(() => {
    flushers.delete(flush)
    void flush()
  })
  // a value that changed under it, not by this input, ends what waits to be saved only once it is saved
  watch(
    () => element.value.edits?.neuron,
    () => void flush(),
  )
  return { editable, refused, focused, pending, save, later, flush }
}
