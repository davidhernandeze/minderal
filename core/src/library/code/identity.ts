import { idForm } from '../../neurons/ids.js'
import type { PrimitiveCode } from '../../parsing/code.js'
import { parser } from './helpers.js'

/** DS-27.4: an author is a user's `data:` id, or `system`. */
const authorCode: PrimitiveCode = {
  parsers: [parser('@author', [], 'DS-27.4', ({ input, next, reject }) => (input === 'system' || idForm(input as string) === 'data' ? next() : reject('not_valid', { type: 'core:author-id', reason: "a user's id, or system" })))],
}

const CAPABILITY_ID = /^[a-z][a-z0-9-]*@[1-9][0-9]*$/

/** CP-1.1: `<name>@<major>`. */
const capabilityIdCode: PrimitiveCode = {
  parsers: [parser('@capability', [], 'CP-1.1', ({ input, next, reject }) => (CAPABILITY_ID.test(input as string) ? next() : reject('not_valid', { type: 'core:capability-id' })))],
}

export const identityCode: ReadonlyMap<string, PrimitiveCode> = new Map([
  ['core:author-id', authorCode],
  ['core:capability-id', capabilityIdCode],
])
