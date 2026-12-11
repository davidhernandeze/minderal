# @minderal/web

Minderal in a browser. It keeps one dataset on this device and draws its app with the web renderer.

```sh
npm install
npm run dev     # http://localhost:5180
npm test        # the renderer's tests, in Chromium
npm run build   # typecheck, then a static build in dist/
npm run check:app-cache  # builds, then checks in Chromium that it opens offline and reloads into a new build
node scripts/icons.mjs   # draws the app's icons again, into public/icons/
```

## What it does

- **One dataset, kept here.** The first visit makes a dataset from the recommended template alone
  (`docs/dataset.md` DS-1.13, DS-28.6): the app neuron, and its home, an empty widget list. It lives in
  IndexedDB and comes back on every reload. It holds a copy of its own and joins no cluster.
- **The app, filling the window.** Panes and their tabs, each tab a workspace that shows a neuron, with its
  breadcrumb (DS-23.31, §29). The menu, at the bottom left from `md` and on top below it, opens the sidebar: zoom and light or dark for this device,
  and the favorites, each opened in the workspace in focus, on a new tab or on a new pane. On the home, `+` adds
  a blank widget and opens it, to name and give a kind, a note by Enter, and a widget that is no list has `+ Field` (DS-28.5, DS-28.7, DS-28.8).
- **Installable, and kept here.** A manifest and icons let a browser install it as an app of its own, drawn to
  the edges of the screen, its window in the colors of the theme. Built, a service worker keeps it on the device, so
  it opens offline; a new build waits until **Reload**, which saves first. At the first click or key it asks the
  browser to keep its storage for good, and the sidebar shows the space it takes here, and `may be cleared` while the
  browser may still clear it. Installed, its icon holds **New note**, and what other apps share opens it on a new
  note under the home. The sidebar's install button installs it where the browser can, or says how on Safari
  (`docs/app.md` §12). The dev server keeps nothing.
- **For development.** `?inspect=true` in the address adds a bar on top: **Inspect** shows each neuron as stored,
  beside the app, with **Pick an element** to see what an element is made of; **Start over** makes a new, empty
  dataset.

## Layout

```
web/
  src/main.ts             mounts the app
  src/App.vue             the dataset's app, and the inspector with ?inspect=true
  src/useDataset.ts       the dataset of this browser: made once, reopened after
  src/renderer/           the web renderer: one component for each UI definition the core gives, grids too
  src/inspector/          the inspector: a neuron as stored, its local values, and a picked element
  public/                 the manifest and the icons that install the app (docs/app.md §12)
  sw/sw.js                the service worker, given each build's files by vite.config.ts
  src/updates.ts          registers it, and says when a new build waits
  src/storage.ts          what the app keeps here, and the ask to keep it for good
  src/routes.ts           /new and /share: what the app does when opened at them
  src/install.ts          the browser's prompt to install, kept from the start, and Safari's way by hand
  scripts/icons.mjs       draws the icons from the mark
  scripts/check-app-cache.mjs  the offline and update check, on a real build
  tests/                  the renderer's tests and the grid cases drawn, in Chromium
```

The core comes from its source (`../core/src`), so a change there reloads the page. `npm run typecheck` builds
the core's declarations first and checks the web app against them. Some tests write on another node of the core's
cluster harness and watch the page change.

How to build widgets and features: `../docs/widgets-and-features.md`. What comes next, the cluster features of the
app and its end-to-end tests: `../docs/README.md`.

## Deploying

`npm run build` writes a static site to `dist/`. Serve it over HTTPS (browsers install and keep only a secure
origin, `localhost` aside), and answer any path the site has no file for with `index.html`, so `/new`, `/share` and
`?neuron=…` open on a first visit, before the service worker answers for them. Serve `sw.js` uncached, or briefly
cached, so a new build is found. What remains to check on real devices is in `../docs/README.md` (Next).
