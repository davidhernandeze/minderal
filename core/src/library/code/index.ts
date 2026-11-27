import type { PrimitiveCode } from '../../parsing/code.js'
import { collectionCode } from './collections.js'
import { declarationTypeCode } from './declarations.js'
import { textCode } from './text.js'
import { timeCode } from './time.js'
import { valueCode } from './values.js'

/**
 * The code of the core definitions, by id (DS-6.1). `core:member-path` checks its grammar from phase 5
 * on, with member paths (DS-16.16).
 */
export const libraryCode: ReadonlyMap<string, PrimitiveCode> = new Map([
  ...valueCode,
  ...textCode,
  ...timeCode,
  ...collectionCode,
  ...declarationTypeCode,
])
