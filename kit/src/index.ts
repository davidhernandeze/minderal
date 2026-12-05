/**
 * @minderal/kit: what an AI agent needs to author a Minderal dataset (docs/agents.md, Phases A and B): the catalog of
 * core definitions, the rule index, a resolved view of any definition, refusal summaries, a text preview of the UI,
 * and bundles: neurons with $references, compiled, checked in a scratch copy, and applied.
 */
export { CATALOG_GROUPS, catalog, catalogOverview, catalogText, declarationText, findCatalog, groupOf, type CatalogEntry, type CatalogGroup, type CatalogQuery } from './catalog.js'
export { COOKBOOK, cookbookIndex, recipe, type Recipe } from './cookbook.js'
export { definitionText, describeDefinition, storedForm, type DefinitionView, type FieldView } from './describe.js'
export { GUIDE_TOPICS, guide, guideCitations, type GuideTopic } from './guide.js'
export { brief, canonical, clone, isNeuronId, isObject, mapStrings, NEURON_ID, strings } from './json.js'
export { preview, type PreviewOptions, type PreviewResult, type UiProblem } from './preview.js'
export { describeMissing, describeRefusal, describeRun, explainRefusal, FIXES, type ExplainedRefusal } from './refusals.js'
export { allRules, citedIds, findRules, rule, ruleText, type RuleEntry, type RuleQuery } from './rules.js'

export { applyBundle, compensate, type ApplyOptions, type ApplyReport } from './bundle/apply.js'
export { checkBundle, type CheckOptions, type CheckReport } from './bundle/check.js'
export { compileBundle, PREDEFINED, REF, refsOf, splitValues, type Compiled, type Step } from './bundle/compile.js'
export { lintWritten, queriesIn, reachableFrom, type Lint } from './bundle/lints.js'
export { APP_ID, homeListOf, runSteps, type RunOptions, type RunResult, type StepFailure, type Undo, type Written } from './bundle/run.js'
export { BUNDLE_SCHEMA, validateBundle } from './bundle/schema.js'
export { scratchOf, snapshotOf, type Scratch, type Snapshot } from './bundle/scratch.js'
export { smoke, type SmokeReport } from './bundle/smoke.js'
export { kindOf, OP_KINDS, type AddOp, type Bundle, type BundleOp, type CompileError, type CreateOp, type DeleteOp, type MoveOp, type OpKind, type Place, type RemoveOp, type RestoreOp, type UpdateOp } from './bundle/types.js'
