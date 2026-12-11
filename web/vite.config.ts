import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { fileURLToPath, URL } from 'node:url'
import vue from '@vitejs/plugin-vue'
import { defineConfig, type Plugin } from 'vite'

/** Every file under a folder, as paths from it with `/`. */
async function filesIn(root: string, folder = root): Promise<string[]> {
  const found: string[] = []
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name)
    if (entry.isDirectory()) found.push(...(await filesIn(root, path)))
    else found.push(relative(root, path).split(sep).join('/'))
  }
  return found.sort()
}

/**
 * The app kept on the device (app.md APP-12.3): once a build is written, its service worker, `sw.js`, from
 * `sw/sw.js`, given every file the build wrote and a version made of what they hold, so a build that changes anything
 * is a new version.
 */
function appCache(): Plugin {
  let outDir = 'dist'
  return {
    name: 'minderal-app-cache',
    apply: 'build',
    configResolved(config) {
      outDir = join(config.root, config.build.outDir)
    },
    async writeBundle() {
      const files = (await filesIn(outDir)).filter((file) => file !== 'sw.js')
      const hash = createHash('sha256')
      for (const file of files) hash.update(file).update(await readFile(join(outDir, file)))
      const template = await readFile(fileURLToPath(new URL('./sw/sw.js', import.meta.url)), 'utf8')
      const worker = template.replace("'__VERSION__'", JSON.stringify(hash.digest('hex').slice(0, 16))).replace('__FILES__', JSON.stringify(files))
      await writeFile(join(outDir, 'sw.js'), worker)
    },
  }
}

/** Minderal in a browser: the core from its source, the renderer and the app around it. */
export default defineConfig({
  plugins: [vue(), appCache()],
  resolve: {
    alias: { '@minderal/core': fileURLToPath(new URL('../core/src/index.ts', import.meta.url)) },
  },
  server: {
    port: 5180,
    strictPort: true,
    fs: { allow: ['..'] },
  },
})
