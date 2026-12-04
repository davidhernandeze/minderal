import type { PrimitiveCode } from '../../parsing/code.js'
import { collectionCode } from './collections.js'
import { declarationTypeCode } from './declarations.js'
import { functionCode } from './functions.js'
import { identityCode } from './identity.js'
import { representationCode } from './representations.js'
import { textCode } from './text.js'
import { timeCode } from './time.js'
import { uiCode } from './ui.js'
import { valueCode } from './values.js'

/**
 * The code of the core definitions, by id (DS-6.1): parsers, conversions and representations.
 */
const behaviour = new Map<string, PrimitiveCode>([...valueCode, ...textCode, ...timeCode, ...collectionCode, ...declarationTypeCode, ...uiCode, ...functionCode, ...identityCode])
for (const [id, representations] of representationCode) behaviour.set(id, { ...behaviour.get(id), representations })

export const libraryCode: ReadonlyMap<string, PrimitiveCode> = behaviour
