import { CORE_ID, DATASET_ID } from './ids.js'

/**
 * Type expressions (dataset.md DS-14.8): the id of a definition, `T[]` for a list of T, or `V<K>` for a
 * dictionary of V keyed by K. One stands wherever a field's type is written, and as a key of `@fields`.
 */
export type TypeExpression =
  | { readonly kind: 'type'; readonly id: string }
  | { readonly kind: 'list'; readonly of: string }
  | { readonly kind: 'dictionary'; readonly of: string; readonly key: string }

/** Whether a text is the id of a definition: a `core:` id, or a well-formed `def:` id. */
export const isDefinitionId = (text: string): boolean => CORE_ID.test(text) || (text.startsWith('def:') && DATASET_ID.test(text))
const DICTIONARY = /^([^<>[\]]+)<([^<>[\]]+)>$/

/** Parses a type expression, or gives undefined for any other text. */
export function parseTypeExpression(text: string): TypeExpression | undefined {
  if (isDefinitionId(text)) return { kind: 'type', id: text }
  if (text.endsWith('[]')) {
    const of = text.slice(0, -2)
    return isDefinitionId(of) ? { kind: 'list', of } : undefined
  }
  const match = DICTIONARY.exec(text)
  if (match !== null && isDefinitionId(match[1] as string) && isDefinitionId(match[2] as string)) return { kind: 'dictionary', of: match[1] as string, key: match[2] as string }
  return undefined
}

/** Whether a text is a type expression: an id, `T[]` or `V<K>`. */
export function isTypeExpression(text: string): boolean {
  return parseTypeExpression(text) !== undefined
}

/** Whether a text is a type expression that is more than an id: `T[]` or `V<K>`. */
export function isCollectionExpression(text: string): boolean {
  const parsed = parseTypeExpression(text)
  return parsed !== undefined && parsed.kind !== 'type'
}
