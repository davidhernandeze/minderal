import type { Missing, PathStep, Refusal, RunReport } from '@minderal/core'
import { rule } from './rules.js'

/** One line for a refusal: its code, rule, where, and the values that explain it (DS-19.34). */
export function describeRefusal(refusal: Refusal): string {
  const where = refusal.at.length === 0 ? '' : ` at ${refusal.at.join('.')}`
  if (refusal.values['reason'] === 'changed_by_pipeline') {
    const becomes = refusal.values['becomes']
    const into = becomes === null ? 'null' : JSON.stringify(becomes)
    return `not valid as stored${where}: the ${String(refusal.values['type'])} pipeline turns it into ${into}, and a stored value must come out unchanged (${refusal.rule})`
  }
  const { refusals: _inner, ...values } = refusal.values as Record<string, unknown>
  const explained = Object.keys(values).length === 0 ? '' : ` ${JSON.stringify(values)}`
  return `${refusal.code} (${refusal.rule})${where}${explained}`
}

/** What a reader is told about something an unresolved neuron misses (DS-3.16). */
export function describeMissing(missing: Missing): string {
  if (missing.reason === 'deleted') return `${missing.id} was deleted. Restore it to read this neuron.`
  if (missing.reason === 'absent') return `${missing.id} is missing from the dataset.`
  if (missing.id.startsWith('@')) return `It holds ${missing.id}, which this core library does not define.`
  if (missing.id.startsWith('core:')) return `It needs ${missing.id}, which this core library does not have.`
  return `Its id ${missing.id} has a form this core library does not define.`
}

/** A run's report as one line: its `@report`, or what failed and why (DS-24.21). */
export function describeRun(report: RunReport): string {
  if (report.ok) {
    const skipped = report.skipped.length > 0 ? ` (${report.skipped.length} skipped)` : ''
    return `${report.report ?? 'Done'}${skipped}`
  }
  const first = report.failed?.refusals[0]
  const message = typeof first?.values['message'] === 'string' ? first.values['message'] : first === undefined ? 'failed' : describeRefusal(first)
  return `Not done: ${message}${report.failed?.step ? ` at ${report.failed.step}` : ''}`
}

/** A refusal with what an agent needs to fix it: one line, and the text of the rule it breaks. */
export interface ExplainedRefusal {
  readonly code: string
  readonly rule: string
  readonly at: readonly PathStep[]
  readonly values: Readonly<Record<string, unknown>>
  readonly summary: string
  readonly rule_text: string | null
  /** Why the rule is so, when its section says: often the plainest statement of what it refuses. */
  readonly rationale: string | null
}

export function explainRefusal(refusal: Refusal, at: readonly PathStep[] = refusal.at): ExplainedRefusal {
  return {
    code: refusal.code,
    rule: refusal.rule,
    at,
    values: refusal.values,
    summary: describeRefusal({ ...refusal, at: [...at] }),
    rule_text: rule(refusal.rule)?.text ?? null,
    rationale: rule(refusal.rule)?.rationale ?? null,
  }
}

/** Common fixes by refusal code (agents.md, Stage 4): a hint, never applied on its own. */
export const FIXES: Readonly<Record<string, string>> = {
  unknown_key: 'The key is not in the shape. Core keys start with @ (@max, @nullable, @default); an author key must be a field the definition declares.',
  required: 'A required field has no value and no default. Give it a value, a @default, or make the field @nullable.',
  wrong_form: 'The value has the wrong JSON form for its type. Check the field type in definition_describe.',
  not_valid: 'The value breaks a rule of its type or of the definition. Read rule_text, and values.reason when present.',
  missing_definition: 'An id names a definition that does not exist here. Create it first (or in the same bundle, with a $ref).',
  missing_target: 'A relation points to a neuron that does not exist or is not of the field type.',
  needs_index: 'The query would examine more than 100,000 neurons (DS-25.12): add the paths it names to @indexed_by of its @from.',
  behind: 'The rev is not the latest. Read the neuron again and retry from its current rev.',
  not_permitted: 'The author may not write this (@written_by_roles, DS-27). Ask an admin, or act as another user.',
  not_allowed: 'This key or write is not allowed here, for example a @local field written into a stored neuron (DS-29.2).',
  too_long: 'The value is longer than the field allows (@max). Shorten it, or raise @max on the field.',
  out_of_range: 'The number is outside @min/@max of the field.',
  not_an_option: 'The value is not one of the field @options.',
  integrity: 'The write would break the dataset integrity, such as deleting a definition that others extend (DS-8.19).',
}
