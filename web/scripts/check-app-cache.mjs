/**
 * The app kept on this device, checked on a real build (app.md APP-12.3, APP-12.4): built, served, opened in Chromium;
 * then opened again offline; then a new build, whose notice reloads into it.
 *
 *   npm run check:app-cache     (port 5191, or PORT)
 */
import { createServer } from 'node:http'
import { readFile, writeFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { build } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url))
const port = Number(process.env.PORT ?? 5191)
const url = `http://localhost:${port}/`

function check(condition, what) {
  if (!condition) throw new Error(`not so: ${what}`)
  console.log(`ok  ${what}`)
}

const dist = join(root, 'dist')
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png' }

await build({ root, logLevel: 'warn' })
// the build served as a static host serves it, each file read when asked for, so a new build shows at once
const server = createServer(async (request, response) => {
  const path = normalize(decodeURIComponent(new URL(request.url ?? '/', url).pathname)).replace(/^\/+/, '')
  const file = join(dist, path === '' ? 'index.html' : path)
  try {
    const body = await readFile(file.startsWith(dist) ? file : join(dist, 'index.html'))
    response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' })
    response.end(body)
  } catch {
    response.writeHead(200, { 'content-type': 'text/html' })
    response.end(await readFile(join(dist, 'index.html')))
  }
})
await new Promise((resolve) => server.listen(port, resolve))
const browser = await chromium.launch()
try {
  const context = await browser.newContext()
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(String(error)))

  // first visit: the worker installs and takes the page
  await page.goto(url)
  await page.waitForSelector('.app-view')
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 15_000 })
  const keys = await page.evaluate(async () => caches.keys())
  check(keys.length === 1 && keys[0].startsWith('minderal-app-'), 'a first visit keeps the build, in one cache')
  check((await page.locator('.update').count()) === 0, 'a first install says nothing')

  // offline: the app opens, its address with it, and the dataset kept here
  await context.setOffline(true)
  await page.reload()
  await page.waitForSelector('.app-view', { timeout: 15_000 })
  check(true, 'offline, a reload opens the app')
  await page.goto(`${url}?inspect=true`)
  await page.waitForSelector('.app-view', { timeout: 15_000 })
  check((await page.locator('.bar').count()) === 1, 'offline, an address of the app opens it too')
  // offline, what another app shares makes a note (APP-12.6): the route opens the app, and goes back to /
  await page.goto(`${url}share?title=Offline%20idea&text=written%20on%20a%20plane`)
  await page.waitForSelector('.app-view', { timeout: 15_000 })
  await page.waitForFunction(() => location.pathname === '/' && document.body.textContent?.includes('Offline idea'), null, { timeout: 15_000 })
  check(true, 'offline, a share opens the app on a note of it')
  await context.setOffline(false)

  // a new build: it waits, is said, and the notice reloads into it
  const worker = fileURLToPath(new URL('../dist/sw.js', import.meta.url))
  const built = await readFile(worker, 'utf8')
  const next = built.replace(/const VERSION = "([0-9a-f]+)"/, 'const VERSION = "$1next"')
  check(next !== built, 'a new build of the worker written')
  await writeFile(worker, next)
  await page.goto(url)
  await page.waitForSelector('.app-view')
  await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.update())
  await page.waitForSelector('.update', { timeout: 15_000 })
  check(true, 'a new build that waits is said')
  await Promise.all([page.waitForEvent('load', { timeout: 15_000 }), page.click('.update button')])
  await page.waitForSelector('.app-view')
  const after = await page.evaluate(async () => caches.keys())
  check(after.length === 1 && after[0].endsWith('next'), 'Reload runs the new build, and the old one is gone')
  check((await page.locator('.update').count()) === 0, 'and nothing waits any more')
  check(errors.length === 0, `no page errors${errors.length > 0 ? `: ${errors.join('; ')}` : ''}`)
} finally {
  await browser.close()
  await new Promise((resolve) => server.close(resolve))
}
