/**
 * A URL taken from a dataset value is followed only when its scheme is https, http or mailto (core-ui.md
 * UI-3.2). Anything else, `javascript:` and `data:` included, is shown as text.
 */
export function safeHref(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const scheme = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(value.trim())?.[1]?.toLowerCase()
  return scheme === 'https' || scheme === 'http' || scheme === 'mailto' ? value : undefined
}
