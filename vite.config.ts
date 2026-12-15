import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'
import { bootstrapIconsSubset } from './vite-bootstrap-icons.ts'

const page = (name: string) => fileURLToPath(new URL(name, import.meta.url))

/**
 * An MV3 extension is a folder of static files (`dist/`, loaded unpacked): the side panel (a Vue app: Frizz's settings) and the service
 * worker, kept at a fixed name because the manifest points at it. The content script is built on its own
 * (`vite.content.config.ts`): content scripts cannot be ES modules, so it must be one self-contained file.
 */
export default defineConfig({
  base: './',
  plugins: [
    // <l-*>: ldrs loaders are web components (LoadingDots), not Vue components
    vue({ template: { compilerOptions: { isCustomElement: (tag) => tag.startsWith('l-') } } }),
    tailwindcss(),
    bootstrapIconsSubset(fileURLToPath(new URL('.', import.meta.url))), // build: only the icons the source names
  ],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  // Out of the bundle what Frizz never uses: vue-i18n's Options-API mode, its global components / directives and devtools, Vue's
  // Options API (every component here is `<script setup>`, the libraries' are `setup()` too)
  define: { __VUE_OPTIONS_API__: false, __VUE_I18N_LEGACY_API__: false, __VUE_I18N_FULL_INSTALL__: false, __INTLIFY_PROD_DEVTOOLS__: false },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: { sidepanel: page('./sidepanel.html'), background: page('./src/background.ts') },
      output: {
        entryFileNames: (chunk) => (chunk.name === 'background' ? 'background.js' : 'assets/[name]-[hash].js'),
      },
    },
  },
})
