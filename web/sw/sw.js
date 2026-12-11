/**
 * The app kept on this device (app.md APP-12.3): every file of one build, cached when this worker installs, so the app
 * opens without a network. The build writes the version and the files in (vite.config.ts).
 *
 * - The app's own files come from the cache, an opened page from its `index.html`; nothing else is touched: what a
 *   dataset reaches, a cluster or an orchestrator, always goes to the network.
 * - A new build installs beside the one running and waits: it takes over only when the app asks, after saving what
 *   waits to be saved (APP-12.4), so a page never runs one build's code with another's.
 */
/// <reference lib="webworker" />
/** @type {ServiceWorkerGlobalScope} */
const worker = /** @type {any} */ (self)

const VERSION = '__VERSION__'
/** @type {string[]} */
const FILES = __FILES__
const PREFIX = 'minderal-app-'
const CACHE = `${PREFIX}${VERSION}`
const SCOPE = new URL(worker.registration.scope)

worker.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES.map((file) => new URL(file, SCOPE).href))))
})

worker.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // the builds before this one go
      for (const key of await caches.keys()) if (key.startsWith(PREFIX) && key !== CACHE) await caches.delete(key)
      // a first install takes the page that installed it: it runs this very build
      await worker.clients.claim()
    })(),
  )
})

worker.addEventListener('message', (event) => {
  if (event.data === 'take-over') void worker.skipWaiting()
})

worker.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== SCOPE.origin || !url.pathname.startsWith(SCOPE.pathname)) return
  if (request.mode === 'navigate') {
    event.respondWith(caches.open(CACHE).then(async (cache) => (await cache.match(new URL('index.html', SCOPE).href)) ?? fetch(request)))
    return
  }
  const path = url.pathname.slice(SCOPE.pathname.length)
  if (!FILES.includes(path)) return
  event.respondWith(caches.open(CACHE).then(async (cache) => (await cache.match(url.href)) ?? fetch(request)))
})
