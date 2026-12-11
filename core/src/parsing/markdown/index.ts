/**
 * Markdown (dataset.md §30): how a `core:markdown` text reads, line by line and inside each line, how it splits into
 * sections, and what an editor of it does as a person types. Pure: no storage and no drawing, so the core and every
 * core UI read a text the same way.
 */
export { codePieces, SCRIPT_LANGUAGES, type CodeState } from './code.js'
export { backspace, canIndent, deleteLines, duplicate, enter, homeEnd, indent, lineAt, lineIndex, move, moveInto, tab, typed, type Edit, type Selection } from './edits.js'
export { fold, foldable, foldedFlags, foldedLines, foldSize, lineNumbers, refold, toggleFold, unfolded, type Folded, type Shift } from './folds.js'
export { inlinePieces, linkHref, type CodeToken, type Piece } from './inline.js'
export { codeRoles, deepestLevel, fenceLanguage, headingLevel, headingMarker, INDENT_STEP, indentLevel, isFence, listItem, MAX_LEVEL, type CodeRole, type ListItem } from './lines.js'
export { mergeText } from './merge.js'
export { foldEnd, joinSections, matchSections, splitSections } from './sections.js'
export { markdownLines, piecesText, proseLine, type LineView } from './view.js'
