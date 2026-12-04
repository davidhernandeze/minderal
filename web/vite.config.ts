import { fileURLToPath, URL } from 'node:url'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

/** Minderal in a browser: the core from its source, the renderer and the app around it. */
export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: { '@minderal/core': fileURLToPath(new URL('../core/src/index.ts', import.meta.url)) },
  },
  server: {
    port: 5180,
    strictPort: true,
    fs: { allow: ['..'] },
  },
})
