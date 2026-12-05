import { RULES } from './generated/rules.js'

/** A rule of the specifications (docs/*.md), as `core/scripts/rules.mjs --index` reads it. */
export interface RuleEntry {
  /** Its id, such as `DS-24.16`. */
  readonly id: string
  /** `DS` (dataset.md), `UI` (core-ui.md), `CL` (cluster.md), `CP` (capabilities.md) or `CLI` (cli.md). */
  readonly prefix: string
  readonly section: number
  /** The `## §n` heading it sits under. */
  readonly heading: string | null
  /** The nearest `###` heading above it. */
  readonly subheading: string | null
  /** The rule as written: its bullet and its indented lines. */
  readonly text: string
  /** Why it is so, from the Rationale of its section, when it has one. */
  readonly rationale: string | null
}

const byId = new Map(RULES.map((rule) => [rule.id, rule]))

/** The rule with this id, or undefined. */
export function rule(id: string): RuleEntry | undefined {
  return byId.get(id.trim())
}

/** Every rule. */
export function allRules(): readonly RuleEntry[] {
  return RULES
}

export interface RuleQuery {
  /** Rule ids; ranges such as `DS-21.9–21.13` are expanded. */
  readonly ids?: readonly string[]
  /** A section, such as `DS §24` or `§24` (dataset.md). */
  readonly section?: string
  /** Words the rule must contain, case and accents ignored. */
  readonly search?: string
  readonly limit?: number
}

/** Rules by id, by section, or by the words they hold. */
export function findRules(query: RuleQuery): RuleEntry[] {
  const limit = query.limit ?? 50
  if (query.ids !== undefined && query.ids.length > 0) return query.ids.flatMap(expand).map((id) => byId.get(id)).filter((one) => one !== undefined).slice(0, limit)
  let found: readonly RuleEntry[] = RULES
  if (query.section !== undefined) {
    const match = /^\s*(?:(DS|UI|CLI|CL|CP)\s*)?§?\s*(\d+)\s*$/i.exec(query.section)
    if (match === null) return []
    const prefix = (match[1] ?? 'DS').toUpperCase()
    const section = Number(match[2])
    found = found.filter((one) => one.prefix === prefix && one.section === section)
  }
  if (query.search !== undefined && query.search.trim() !== '') {
    const words = fold(query.search).split(/\s+/).filter((word) => word !== '')
    found = found.filter((one) => {
      const text = fold(`${one.id} ${one.heading ?? ''} ${one.subheading ?? ''} ${one.text} ${one.rationale ?? ''}`)
      return words.every((word) => text.includes(word))
    })
  }
  return found.slice(0, limit)
}

/** A rule as text: its id and where it is, the rule, and why. */
export function ruleText(entry: RuleEntry): string {
  const where = [entry.heading, entry.subheading].filter((part) => part !== null).join(' › ')
  return `${entry.id} (${where})\n${entry.text}${entry.rationale === null ? '' : `\nWhy: ${entry.rationale}`}`
}

/** Every rule id a text cites, ranges such as `DS-21.9–21.13` included. */
export function citedIds(text: string): string[] {
  const ids = new Set<string>()
  for (const match of text.matchAll(/\b(DS|UI|CLI|CL|CP)-(\d+)\.(\d+)(?:\s*[–-]\s*(?:(\d+)\.)?(\d+))?/g)) {
    for (const id of expand(match[0])) ids.add(id)
  }
  return [...ids]
}

function expand(text: string): string[] {
  const match = /^\s*(DS|UI|CLI|CL|CP)-(\d+)\.(\d+)(?:\s*[–-]\s*(?:(\d+)\.)?(\d+))?\s*$/.exec(text)
  if (match === null) return [text.trim()]
  const [, prefix, section, first, endSection, last] = match
  if (last === undefined || (endSection !== undefined && endSection !== section)) return [`${prefix}-${section}.${first}`]
  const ids: string[] = []
  for (let number = Number(first); number <= Number(last) && ids.length < 200; number += 1) ids.push(`${prefix}-${section}.${number}`)
  return ids
}

function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
}
