import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'

/** The content script: one classic-script file added to the settings page's build output (`dist/content.js`). */
export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    copyPublicDir: false,
    lib: { entry: fileURLToPath(new URL('./src/content.ts', import.meta.url)), formats: ['iife'], name: 'frizz', fileName: () => 'content.js' },
  },
})
