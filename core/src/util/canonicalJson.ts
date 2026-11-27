import type { Json } from '../neurons/format.js'

/**
 * JSON as RFC 8785 (JCS) writes it: object keys sorted by UTF-16 code units, numbers as ECMAScript
 * writes them, no white space. Iterative, so no value is too deep to write.
 */
export function canonicalJson(value: Json): string {
  const out: string[] = []
  type Task = { readonly value: Json } | { readonly text: string }
  const stack: Task[] = [{ value }]
  while (stack.length > 0) {
    const task = stack.pop() as Task
    if ('text' in task) {
      out.push(task.text)
      continue
    }
    const current = task.value
    if (current === null || typeof current !== 'object') {
      out.push(typeof current === 'number' ? String(current) : JSON.stringify(current))
      continue
    }
    if (Array.isArray(current)) {
      const items = current as readonly Json[]
      stack.push({ text: ']' })
      for (let index = items.length - 1; index >= 0; index -= 1) {
        stack.push({ value: items[index] as Json })
        if (index > 0) stack.push({ text: ',' })
      }
      stack.push({ text: '[' })
      continue
    }
    const record = current as Readonly<Record<string, Json>>
    const keys = Object.keys(record).sort()
    stack.push({ text: '}' })
    for (let index = keys.length - 1; index >= 0; index -= 1) {
      const key = keys[index] as string
      stack.push({ value: record[key] as Json })
      stack.push({ text: `${JSON.stringify(key)}:` })
      if (index > 0) stack.push({ text: ',' })
    }
    stack.push({ text: '{' })
  }
  return out.join('')
}

/**
 * The first key that appears twice in one object of a JSON text, which `JSON.parse` would silently take
 * the last of. The text must already be valid JSON.
 */
export function duplicateKey(text: string): string | undefined {
  const objects: { keys: Set<string>; expectKey: boolean }[] = []
  let index = 0
  while (index < text.length) {
    const character = text[index] as string
    if (character === '"') {
      let end = index + 1
      while (text[end] !== '"') end += text[end] === '\\' ? 2 : 1
      const top = objects.at(-1)
      if (top?.expectKey === true) {
        const key = JSON.parse(text.slice(index, end + 1)) as string
        if (top.keys.has(key)) return key
        top.keys.add(key)
        top.expectKey = false
      }
      index = end + 1
      continue
    }
    if (character === '{') objects.push({ keys: new Set(), expectKey: true })
    else if (character === '[') objects.push({ keys: new Set(), expectKey: false })
    else if (character === '}' || character === ']') objects.pop()
    else if (character === ',') {
      const top = objects.at(-1)
      // a comma inside an object is followed by a key; inside an array, by a value
      if (top !== undefined && top.keys.size > 0) top.expectKey = true
    }
    index += 1
  }
  return undefined
}
