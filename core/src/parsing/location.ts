/**
 * A place on Earth as `core:location` stores it (dataset.md DS-21.28): `{ "lat": …, "lng": … }`, decimal degrees rounded to
 * 6 decimals, from what a person writes or pastes: two numbers, degrees, minutes and seconds, or a Google Maps link.
 * Pure: it never reaches the network, so a short link, which only opening it resolves, is refused, as is a link that
 * names a place with no coordinates.
 */

export interface Location {
  readonly lat: number
  readonly lng: number
}

export type LocationRefusal = 'not_a_location' | 'short_link' | 'no_coordinates' | 'out_of_range'

export type ParsedLocation = { readonly ok: true; readonly value: Location } | { readonly ok: false; readonly reason: LocationRefusal }

const NUMBER = '[-+]?(?:[0-9]+(?:\\.[0-9]*)?|\\.[0-9]+)'
/** Two numbers, by a comma, a semicolon or white space. */
const PAIR = new RegExp(`^\\s*(${NUMBER})\\s*(?:[,;]\\s*|\\s+)(${NUMBER})\\s*$`)
/** One part of degrees, minutes and seconds: `12°02'46.9"S`, minutes and seconds optional, its hemisphere last. */
const DMS = /([0-9]{1,3}(?:\.[0-9]+)?)\s*°\s*(?:([0-9]{1,2}(?:\.[0-9]+)?)\s*['′’]\s*)?(?:([0-9]{1,2}(?:\.[0-9]+)?)\s*(?:["″”]|'')\s*)?([NSEW])/gi
/** A place's own point in a Google Maps link's data. */
const PLACE = new RegExp(`!3d(${NUMBER})!4d(${NUMBER})`)
/** The map's centre in a Google Maps link's path. */
const CENTRE = new RegExp(`/@(${NUMBER}),(${NUMBER})`)

/** Rounded to 6 decimals, about 11 cm, never `-0`. */
const round = (value: number): number => Math.round(value * 1e6) / 1e6 + 0

/** A location from two numbers in degrees, or why it is none. */
export function locationOf(lat: number, lng: number): ParsedLocation {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return { ok: false, reason: 'not_a_location' }
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return { ok: false, reason: 'out_of_range' }
  return { ok: true, value: { lat: round(lat), lng: round(lng) } }
}

function pair(text: string): ParsedLocation | undefined {
  const match = PAIR.exec(text)
  return match === null ? undefined : locationOf(Number(match[1]), Number(match[2]))
}

function degrees(text: string): ParsedLocation | undefined {
  const parts = [...text.matchAll(DMS)]
  // what is left once both parts are read is spacing or a comma
  if (parts.length !== 2 || text.replace(DMS, '').replace(/[\s,;]/g, '') !== '') return undefined
  let lat: number | undefined
  let lng: number | undefined
  for (const [, d = '0', m = '0', s = '0', hemisphere = ''] of parts) {
    const value = Number(d) + Number(m) / 60 + Number(s) / 3600
    const side = hemisphere.toUpperCase()
    if (side === 'N' || side === 'S') lat = side === 'S' ? -value : value
    else lng = side === 'W' ? -value : value
  }
  return lat === undefined || lng === undefined ? { ok: false, reason: 'not_a_location' } : locationOf(lat, lng)
}

/** A Google host: google.com, www.google.com, maps.google.com, google.com.pe… */
const isGoogle = (host: string): boolean => /(^|\.)google\.[a-z]{2,3}(\.[a-z]{2})?$/i.test(host)
/** A short link, which only opening it resolves. */
const isShort = (host: string): boolean => /(^|\.)goo\.gl$/i.test(host)

function link(text: string): ParsedLocation | undefined {
  if (!/^https?:\/\//i.test(text)) return undefined
  let url: URL
  try {
    url = new URL(text)
  } catch {
    return { ok: false, reason: 'not_a_location' }
  }
  if (isShort(url.hostname)) return { ok: false, reason: 'short_link' }
  if (!isGoogle(url.hostname)) return { ok: false, reason: 'not_a_location' }
  let path = url.pathname
  try {
    path = decodeURIComponent(url.pathname)
  } catch {
    // as written
  }
  // the place's own point first, then the map's centre, then what the address asks for
  const place = PLACE.exec(url.href) ?? PLACE.exec(path)
  if (place !== null) return locationOf(Number(place[1]), Number(place[2]))
  const centre = CENTRE.exec(path)
  if (centre !== null) return locationOf(Number(centre[1]), Number(centre[2]))
  for (const name of ['query', 'q', 'll', 'center', 'destination']) {
    const value = url.searchParams.get(name)
    if (value === null) continue
    const found = pair(value)
    if (found !== undefined) return found
  }
  return { ok: false, reason: 'no_coordinates' }
}

/** What a person wrote or pasted, as a location, or why it is none (DS-21.28). */
export function parseLocation(written: string): ParsedLocation {
  const text = written.trim()
  if (text === '') return { ok: false, reason: 'not_a_location' }
  return link(text) ?? pair(text) ?? degrees(text) ?? { ok: false, reason: 'not_a_location' }
}

/** The address that opens a location in Google Maps (DS-21.28). */
export function locationUrl(location: Location): string {
  return `https://www.google.com/maps/search/?api=1&query=${location.lat},${location.lng}`
}

/** A location as text: its two numbers, by a comma (DS-21.28). */
export function locationText(location: Location): string {
  return `${location.lat}, ${location.lng}`
}
