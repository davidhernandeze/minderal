import type { Core } from '@minderal/core'
import { preview, type UiProblem } from '../preview.js'
import { compileBundle, type Compiled } from './compile.js'
import { lintWritten, type Lint } from './lints.js'
import { runSteps, type StepFailure, type Written } from './run.js'
import { scratchOf, snapshotOf, type Snapshot } from './scratch.js'
import { smoke, type SmokeReport } from './smoke.js'
import type { CompileError } from './types.js'

export interface CheckOptions {
  /** A snapshot already read; read now otherwise. */
  readonly snapshot?: Snapshot
  /** Draw the result and run its queries (default true). */
  readonly smoke?: boolean
}

/** What a dry run of a bundle found (agents.md, Stage 3). Nothing of it was written to the dataset. */
export interface CheckReport {
  /** No compile error, no refusal, no new UI error and no refused query: an apply would write all of it. */
  readonly ok: boolean
  readonly summary: string
  readonly compile_errors: readonly CompileError[]
  readonly steps: number
  readonly written: readonly Written[]
  readonly failures: readonly StepFailure[]
  readonly skipped: readonly { readonly index: number; readonly reason: string }[]
  readonly lints: readonly Lint[]
  /** UI problems and queries of the result; UI problems that were there before the bundle are left out. */
  readonly smoke: SmokeReport | null
  /** Each reference and the id it got in the scratch copy: an apply gives other ids. */
  readonly scratch_ids: Readonly<Record<string, string>>
  readonly snapshot: { readonly hash: string; readonly neurons: number }
}

/**
 * Checks a bundle in a scratch copy of the dataset (agents.md, Stage 3.2): compiles it, runs every step through the
 * same rules a real write meets, lints what it wrote and draws it. Keeps going past a refusal, skipping what depends
 * on it, so one check finds every independent problem.
 */
export async function checkBundle(core: Core, input: unknown, options: CheckOptions = {}): Promise<CheckReport> {
  const compiled = compileBundle(input)
  if (compiled.errors.length > 0) return compileFailure(compiled, options.snapshot)
  const snapshot = options.snapshot ?? (await snapshotOf(core))
  const scratch = await scratchOf(snapshot)
  try {
    const before = options.smoke === false ? [] : (await preview(scratch.core, undefined, { follow: 3, items: 5, maxLines: 120 })).problems
    const result = await runSteps(scratch.core, compiled.steps, { revOf: scratch.revOf, continueOnFailure: true })
    const lints = await lintWritten(scratch.core, result.written)
    let report: SmokeReport | null = null
    if (options.smoke !== false) {
      const drawn = await smoke(scratch.core, result.written)
      const known = new Set(before.map(problemKey))
      report = { ...drawn, ui: drawn.ui.filter((problem) => problem.at !== 'app' || !known.has(problemKey(problem))) }
    }
    const uiErrors = report?.ui.filter((problem) => problem.kind === 'error').length ?? 0
    const badQueries = report?.queries.filter((query) => !query.ok).length ?? 0
    const ok = result.failures.length === 0 && result.skipped.length === 0 && uiErrors === 0 && badQueries === 0
    const parts = [
      `${result.written.length}/${compiled.steps.length} steps written in a scratch copy`,
      result.failures.length > 0 ? `${result.failures.length} refused` : '',
      result.skipped.length > 0 ? `${result.skipped.length} skipped` : '',
      lints.length > 0 ? `${lints.length} lint${lints.length === 1 ? '' : 's'}` : '',
      uiErrors > 0 ? `${uiErrors} UI error${uiErrors === 1 ? '' : 's'}` : '',
      (report?.ui.length ?? 0) - uiErrors > 0 ? `${(report?.ui.length ?? 0) - uiErrors} UI element(s) left something out` : '',
      badQueries > 0 ? `${badQueries} query refused` : '',
    ].filter((part) => part !== '')
    return {
      ok,
      summary: `${ok ? 'OK' : 'NOT OK'}: ${parts.join(', ')}`,
      compile_errors: [],
      steps: compiled.steps.length,
      written: result.written,
      failures: result.failures,
      skipped: result.skipped,
      lints,
      smoke: report,
      scratch_ids: result.ids,
      snapshot: { hash: snapshot.hash, neurons: snapshot.revs.size },
    }
  } finally {
    await scratch.dispose()
  }
}

function compileFailure(compiled: Compiled, snapshot: Snapshot | undefined): CheckReport {
  return {
    ok: false,
    summary: `NOT OK: ${compiled.errors.length} compile error${compiled.errors.length === 1 ? '' : 's'}; nothing ran`,
    compile_errors: compiled.errors,
    steps: 0,
    written: [],
    failures: [],
    skipped: [],
    lints: [],
    smoke: null,
    scratch_ids: {},
    snapshot: { hash: snapshot?.hash ?? '', neurons: snapshot?.revs.size ?? 0 },
  }
}

function problemKey(problem: UiProblem): string {
  return `${problem.kind} ${problem.thing ?? ''} ${problem.ui ?? ''} ${problem.refusals.map((refusal) => `${refusal.code}:${refusal.rule}`).join(',')}`
}
