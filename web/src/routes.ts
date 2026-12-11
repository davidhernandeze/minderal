import type { JsonObject } from '@minderal/core'

/**
 * What the app does when it is opened at one of its routes (app.md APP-12.6): from a shortcut of its icon, a new widget of
 * a preset; from another app's share, a note of what it shared.
 */
export type Route = { readonly kind: 'new'; readonly preset: string } | { readonly kind: 'share'; readonly title: string | null; readonly text: string | null }

const given = (value: string | null): string | null => {
  const trimmed = value?.trim() ?? ''
  return trimmed === '' ? null : trimmed
}

/** The route an address opens, if any: `/new?preset=<def id>`, or `/share?title&text&url`. */
export function routeOf(address: URL): Route | undefined {
  if (address.pathname === '/new') {
    const preset = given(address.searchParams.get('preset'))
    return preset === null ? undefined : { kind: 'new', preset }
  }
  if (address.pathname === '/share') {
    const text = given(address.searchParams.get('text'))
    const url = given(address.searchParams.get('url'))
    // the address shared goes below the text, unless the text holds it already, as many apps send it
    const body = url === null || text?.includes(url) === true ? text : text === null ? url : `${text}\n${url}`
    return { kind: 'share', title: given(address.searchParams.get('title')), text: body }
  }
  return undefined
}

/** The step a route runs on the app neuron. */
export function stepOf(route: Route): JsonObject {
  return route.kind === 'new' ? { '@extends': 'new_of_preset()', preset: route.preset } : { '@extends': 'share()', title: route.title, text: route.text }
}
