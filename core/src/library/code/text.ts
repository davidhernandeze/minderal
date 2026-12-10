import type { Json } from '../../neurons/format.js'
import { CORE_ID, idForm, isLocalId } from '../../neurons/ids.js'
import { isCoreName, isMemberName, parseDefName } from '../../neurons/names.js'
import { refusal, type Refusal } from '../../neurons/refusals.js'
import type { Args, ArgsContext, PrimitiveCode } from '../../parsing/code.js'
import { canonicalJson, duplicateKey } from '../../util/canonicalJson.js'
import { length, replaceLineBreaks, slice, trim, trimEnd } from '../../util/unicode.js'
import { checkJson } from '../../neurons/format.js'
import { parseMemberPath, parseTemplate } from '../../model/paths.js'
import { parseNeuronString } from '../../model/mentions.js'
import { conversion, isString, notAllowed, parser } from './helpers.js'

const KEPT = /[\p{L}\p{M}\p{Nd} \n]/u

/** Types on which `@slice` is not valid, since part of one is another value (DS-21.11, DS-21.12). */
const NO_SLICE = new Set([
  'core:neuron-id',
  'core:def-id',
  'core:def-key',
  'core:def-neuron-id',
  'core:data-neuron-id',
  'core:local-neuron-id',
  'core:position',
  'core:member-path',
  'core:email',
  'core:url',
  'core:color',
  'core:theme-color',
  'core:string-template',
  'core:neuron-string',
  'core:json',
  'core:base64',
  'core:time',
])

function checkStringArgs(args: Args, context: ArgsContext): Refusal[] {
  const refusals: Refusal[] = []
  const min = args['@min']
  const max = args['@max']
  if (typeof min === 'number' && typeof max === 'number' && min > max) refusals.push(notAllowed('DS-21.3', '@min'))
  if (args['@slice'] !== null && args['@slice'] !== undefined && context.chain.some((id) => NO_SLICE.has(id))) {
    refusals.push(notAllowed(context.chain.includes('core:json') || context.chain.includes('core:base64') || context.chain.includes('core:time') ? 'DS-21.12' : 'DS-21.11', '@slice'))
  }
  // each kept special character is one character (DS-21.6)
  const kept = args['@remove_any_other_special_characters']
  if (Array.isArray(kept)) {
    kept.forEach((item, index) => {
      if (typeof item !== 'string' || length(item) !== 1) refusals.push(refusal('not_valid', 'DS-21.6', ['@remove_any_other_special_characters', index], { reason: 'one_character' }))
    })
  }
  return refusals
}

const stringCode: PrimitiveCode = {
  form: isString,
  parsers: [
    parser('@multiline', ['@multiline'], 'DS-21.7', ({ input, args, next }) => next(replaceLineBreaks(input as string, args['@multiline'] === true ? '\n' : ' '))),
    parser('@remove_any_other_special_characters', ['@remove_any_other_special_characters'], 'DS-21.7', ({ input, args, next }) => {
      const kept = args['@remove_any_other_special_characters']
      if (!Array.isArray(kept)) return next()
      const extra = new Set(kept as string[])
      let result = ''
      for (const character of input as string) if (KEPT.test(character) || extra.has(character)) result += character
      next(result)
    }),
    parser('@trim', ['@trim'], 'DS-21.7', ({ input, args, next }) => next(args['@trim'] === true ? trim(input as string) : (input as string))),
    parser('@slice', ['@slice', '@trim'], 'DS-21.7', ({ input, args, next }) => {
      const count = args['@slice']
      if (typeof count !== 'number') return next()
      const cut = slice(input as string, count)
      next(args['@trim'] === true ? trimEnd(cut) : cut)
    }),
    parser('@max', ['@max'], 'DS-21.7', ({ input, args, next, reject }) => {
      // null: no limit but the size of the neuron (DS-21.6, DS-5.6)
      const max = args['@max']
      if (typeof max === 'number' && length(input as string) > max) reject('too_long', { limit: max })
      else next()
    }),
    parser('@min', ['@min'], 'DS-21.7', ({ input, args, next, reject }) => {
      const min = args['@min']
      if (typeof min === 'number' && length(input as string) < min) reject('too_short', { limit: min })
      else next()
    }),
    parser('@options', ['@options'], 'DS-21.7', ({ input, args, next, reject }) => {
      const options = args['@options']
      if (Array.isArray(options) && !options.includes(input as string)) reject('not_an_option', { options })
      else next()
    }),
  ],
  conversions: [
    conversion('core:boolean', [], 'DS-21.8', ({ input, next }) => next(input === true ? 'true' : 'false')),
    // the text of a number is what ECMAScript's Number::toString gives in base 10 (DS-21.17)
    conversion('core:number', [], 'DS-21.17', ({ input, next }) => next(String(input))),
    // a neuron converts to its text (DS-17.19, DS-16.10): a conversion in code reads a neuron as its text
    conversion('core:neuron', [], 'DS-17.19', ({ input, next }) => next(input)),
  ],
  checkArgs: checkStringArgs,
}

/** A valid email address as the HTML standard defines it (DS-21.9). */
const EMAIL = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/

/** An email in the form `core:email` stores: the part after `@` in lowercase. */
export function normalizeEmail(text: string): string | undefined {
  if (!EMAIL.test(text)) return undefined
  const at = text.lastIndexOf('@')
  return text.slice(0, at) + text.slice(at).toLowerCase()
}

const emailCode: PrimitiveCode = {
  parsers: [
    parser('@email', [], 'DS-21.9', ({ input, next, reject }) => {
      const email = normalizeEmail(input as string)
      if (email === undefined) reject('not_valid', { type: 'core:email' })
      else next(email)
    }),
  ],
}

const PCHAR = "(?:[A-Za-z0-9\\-._~!$&'()*+,;=:@]|%[0-9A-Fa-f]{2})"
const REG_NAME = "(?:[A-Za-z0-9\\-._~!$&'()*+,;=]|%[0-9A-Fa-f]{2})+"
const IP_LITERAL = '\\[[0-9A-Fa-f:.]+\\]|\\[v[0-9A-Fa-f]+\\.[A-Za-z0-9\\-._~!$&\'()*+,;=:]+\\]'
/** An `http` or `https` URL as RFC 3986 writes it, with a host and no user information (DS-21.10). */
const HTTP_URL = new RegExp(`^(https?)://(${IP_LITERAL}|${REG_NAME})(:[0-9]*)?((?:/${PCHAR}*)*)(\\?(?:${PCHAR}|[/?])*)?(#(?:${PCHAR}|[/?])*)?$`, 'i')

/** A URL in the form `core:url` stores, or undefined when it is not one (DS-21.10). */
export function normalizeUrl(text: string): string | undefined {
  const http = HTTP_URL.exec(text)
  if (http !== null) {
    const [, scheme = '', host = '', port = '', path = '', query = '', fragment = ''] = http
    return `${scheme.toLowerCase()}://${host.toLowerCase()}${port}${path}${query}${fragment}`
  }
  if (/^mailto:/i.test(text)) {
    const email = normalizeEmail(text.slice('mailto:'.length))
    return email === undefined ? undefined : `mailto:${email}`
  }
  return undefined
}

const urlCode: PrimitiveCode = {
  parsers: [
    parser('@url', [], 'DS-21.10', ({ input, next, reject }) => {
      const url = normalizeUrl(input as string)
      if (url === undefined) reject('not_valid', { type: 'core:url' })
      else next(url)
    }),
  ],
}

const uppercaseCode: PrimitiveCode = {
  parsers: [parser('@uppercase', [], 'DS-21.12', ({ input, next }) => next((input as string).toUpperCase()))],
}

const lowercaseCode: PrimitiveCode = {
  parsers: [parser('@lowercase', [], 'DS-21.12', ({ input, next }) => next((input as string).toLowerCase()))],
}

const jsonCode: PrimitiveCode = {
  parsers: [
    parser('@json', [], 'DS-21.12', ({ input, next, reject }) => {
      let value: Json
      try {
        value = JSON.parse(input as string) as Json
      } catch {
        return reject('not_valid', { type: 'core:json' })
      }
      const duplicate = duplicateKey(input as string)
      if (duplicate !== undefined) return reject('not_valid', { type: 'core:json', duplicate_key: duplicate })
      const broken = checkJson(value)
      if (broken.length > 0) return reject('not_valid', { type: 'core:json', rule: broken[0]?.rule, at: broken[0]?.at })
      next(canonicalJson(value))
    }),
  ],
}

const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/

const base64Code: PrimitiveCode = {
  parsers: [parser('@base64', [], 'DS-21.12', ({ input, next, reject }) => (BASE64.test(input as string) ? next() : reject('not_valid', { type: 'core:base64' })))],
}

const TIME = /^([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]$/

const timeCode: PrimitiveCode = {
  parsers: [parser('@time', [], 'DS-21.12', ({ input, next, reject }) => (TIME.test(input as string) ? next() : reject('not_valid', { type: 'core:time' })))],
}

const COLOR = /^#([0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/

/** A color as `core:color` stores it: `#rrggbb`, or `#rrggbbaa` when not opaque (DS-21.13). */
export function normalizeColor(text: string): string | undefined {
  const match = COLOR.exec(text)
  if (match === null) return undefined
  let digits = (match[1] as string).toLowerCase()
  if (digits.length <= 4) digits = [...digits].map((digit) => digit + digit).join('')
  if (digits.length === 8 && digits.endsWith('ff')) digits = digits.slice(0, 6)
  return `#${digits}`
}

const colorCode: PrimitiveCode = {
  parsers: [
    parser('@color', [], 'DS-21.13', ({ input, next, reject }) => {
      const color = normalizeColor(input as string)
      if (color === undefined) reject('not_valid', { type: 'core:color' })
      else next(color)
    }),
  ],
}

const nameOrCoreName = (type: string, rule: string, name: string): PrimitiveCode => ({
  parsers: [
    parser(name, [], rule, ({ input, next, reject }) => {
      const text = input as string
      if (isMemberName(text) || isCoreName(text)) next()
      else reject('not_valid', { type })
    }),
  ],
})

const defNameCode: PrimitiveCode = {
  parsers: [
    parser('@def_name', [], 'DS-20.6', ({ input, next, reject }) => {
      const parsed = parseDefName(input)
      if (parsed.ok) next(parsed.value)
      else reject(parsed.refusals[0]?.code ?? 'not_valid', { ...(parsed.refusals[0]?.values ?? {}), type: 'core:def-name' })
    }),
  ],
}

const POSITION = /^[0-9a-z]*[1-9a-z]$/

const positionCode: PrimitiveCode = {
  parsers: [parser('@position', [], 'DS-20.16', ({ input, next, reject }) => (POSITION.test(input as string) ? next() : reject('not_valid', { type: 'core:position' })))],
}

const idCode = (type: string, accepts: (id: string) => boolean, name: string): PrimitiveCode => ({
  parsers: [parser(name, [], 'DS-20.9', ({ input, next, reject }) => (accepts(input as string) ? next() : reject('not_valid', { type })))],
})

/** `core:string-template`: every `${` closes on a path, and `$${` writes `${` (DS-16.19). */
const templateCode: PrimitiveCode = {
  parsers: [
    parser('@template', [], 'DS-16.19', ({ input, next, reject }) => {
      const parsed = parseTemplate(input as string)
      if (parsed.ok) next()
      else reject('not_valid', { type: 'core:string-template', reason: parsed.reason, at: parsed.at })
    }),
  ],
}

/** `core:neuron-string`: every `{{` opens a mark that names a data neuron, and `{{{{` writes `{{` (DS-21.27). */
const neuronStringCode: PrimitiveCode = {
  parsers: [
    parser('@neuron_string', [], 'DS-21.27', ({ input, next, reject }) => {
      const parsed = parseNeuronString(input as string)
      if (parsed.ok) next()
      else reject('not_valid', { type: 'core:neuron-string', reason: parsed.reason, at: parsed.at })
    }),
  ],
}

/** `core:member-path` takes a member path (DS-20.11, DS-16.16). */
const memberPathCode: PrimitiveCode = {
  parsers: [
    parser('@member_path', [], 'DS-16.16', ({ input, next, reject }) => {
      const parsed = parseMemberPath(input as string)
      if (parsed.ok) next()
      else reject('not_valid', { type: 'core:member-path', reason: parsed.reason, at: parsed.at })
    }),
  ],
}

export const textCode: ReadonlyMap<string, PrimitiveCode> = new Map([
  ['core:string', stringCode],
  ['core:email', emailCode],
  ['core:url', urlCode],
  ['core:uppercase', uppercaseCode],
  ['core:lowercase', lowercaseCode],
  ['core:json', jsonCode],
  ['core:base64', base64Code],
  ['core:time', timeCode],
  ['core:color', colorCode],
  ['core:theme-color', nameOrCoreName('core:theme-color', 'DS-21.14', '@theme_color')],
  ['core:neuron-log-event', nameOrCoreName('core:neuron-log-event', 'DS-22.18', '@neuron_log_event')],
  ['core:def-name', defNameCode],
  ['core:position', positionCode],
  ['core:string-template', templateCode],
  ['core:neuron-string', neuronStringCode],
  ['core:member-path', memberPathCode],
  ['core:neuron-id', idCode('core:neuron-id', (id) => idForm(id) !== undefined || isLocalId(id), '@neuron_id')],
  ['core:local-neuron-id', idCode('core:local-neuron-id', isLocalId, '@local_neuron_id')],
  ['core:def-id', idCode('core:def-id', (id) => idForm(id) === 'core' || idForm(id) === 'def', '@def_id')],
  ['core:def-key', idCode('core:def-key', (id) => CORE_ID.test(id), '@def_key')],
  ['core:def-neuron-id', idCode('core:def-neuron-id', (id) => idForm(id) === 'def', '@def_neuron_id')],
  ['core:data-neuron-id', idCode('core:data-neuron-id', (id) => idForm(id) === 'data', '@data_neuron_id')],
])
