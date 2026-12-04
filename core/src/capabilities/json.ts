import type { Wire } from './Capability.js'

/**
 * The wire of a capability whose one argument and whose result are JSON objects: an `acl@1` or `spawn@1` request, and
 * its answer. `check` validates what another node sent.
 */
export function jsonWire<Request extends object, Answer extends object>(check: (payload: Record<string, unknown>) => Request): Wire<readonly [request: Request], Answer> {
  return {
    encodeArgs([request]) {
      return request
    },
    decodeArgs(payload) {
      if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) throw new TypeError('A request must be an object')
      return [check(payload as Record<string, unknown>)]
    },
    encodeResult(answer) {
      return { head: answer }
    },
    decodeResult(head) {
      if (typeof head !== 'object' || head === null || Array.isArray(head)) throw new TypeError('An answer must be an object')
      return head as Answer
    },
  }
}

export function text(value: Record<string, unknown>, key: string, optional = false): string | undefined {
  const one = value[key]
  if (one === undefined && optional) return undefined
  if (typeof one !== 'string') throw new TypeError(`${key} must be a string`)
  return one
}

export function texts(value: Record<string, unknown>, key: string, optional = false): string[] | undefined {
  const one = value[key]
  if (one === undefined && optional) return undefined
  if (!Array.isArray(one) || !one.every((item) => typeof item === 'string')) throw new TypeError(`${key} must be a list of strings`)
  return one as string[]
}
