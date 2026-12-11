/**
 * The app's icons (app.md APP-12.1), drawn from one mark: the favicon's nodes. Writes each as SVG to public/icons/ and
 * the sizes installing asks for as PNG, drawn by Chromium.
 *
 *   node scripts/icons.mjs
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const out = fileURLToPath(new URL('../public/icons/', import.meta.url))
const GREEN = '#2f6f5e'
const PAPER = '#ffffff'

/** The mark, on a 32 by 32 grid, its nodes reaching 3 to 29 across and 5 to 31 down. */
const MARK = `<g fill="${GREEN}"><circle cx="16" cy="16" r="5"/><circle cx="6" cy="8" r="3"/><circle cx="26" cy="8" r="3"/><circle cx="16" cy="28" r="3"/></g>`

/** The mark on a square of `size`, `scale` of its side wide, on a background: none, rounded or the whole square. */
function icon(size, scale, background) {
  const side = 26 * (size / 32) * scale
  const ratio = side / 26
  const x = size / 2 - 16 * ratio
  const y = size / 2 - 18 * ratio
  const back =
    background === 'none' ? '' : background === 'rounded' ? `<rect width="${size}" height="${size}" rx="${size * 0.22}" fill="${PAPER}"/>` : `<rect width="${size}" height="${size}" fill="${PAPER}"/>`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${back}<g transform="translate(${x} ${y}) scale(${ratio})">${MARK}</g></svg>`
}

const icons = [
  // any size, as the favicon: the mark alone
  { name: 'icon.svg', svg: icon(32, 1.15, 'none') },
  { name: '192.png', svg: icon(192, 0.68, 'rounded'), size: 192 },
  { name: '512.png', svg: icon(512, 0.68, 'rounded'), size: 512 },
  // a launcher cuts it to its own shape: the mark inside the circle that always shows
  { name: 'maskable-512.png', svg: icon(512, 0.56, 'square'), size: 512 },
  // iOS rounds it itself, and fills what is transparent with black
  { name: 'apple-touch-icon.png', svg: icon(180, 0.66, 'square'), size: 180 },
]

await mkdir(out, { recursive: true })
const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  for (const one of icons) {
    if (one.size === undefined) {
      await writeFile(out + one.name, one.svg)
      continue
    }
    await page.setViewportSize({ width: one.size, height: one.size })
    await page.setContent(`<html><body style="margin:0;background:transparent">${one.svg}</body></html>`)
    await page.locator('svg').screenshot({ path: out + one.name, omitBackground: true })
  }
} finally {
  await browser.close()
}
