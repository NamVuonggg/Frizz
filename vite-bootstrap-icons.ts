import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import subsetFont from 'subset-font'
import type { Plugin } from 'vite'

const CSS = 'bootstrap-icons/font/bootstrap-icons.css'

/** Every string under `dir` that could be an icon name: quoted literals (static `name="…"`, the ternaries and lookup
 * tables behind `:name`) and `bi-…` classes. */
function candidates(dir: string, found = new Set<string>()): Set<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) candidates(path, found)
    else if (/\.(vue|ts)$/.test(entry.name)) {
      const text = readFileSync(path, 'utf8')
      for (const m of text.matchAll(/['"`]([a-z0-9]+(?:-[a-z0-9]+)*)['"`]|\bbi-([a-z0-9-]+)/g)) found.add(m[1] ?? m[2]!)
    }
  }
  return found
}

/**
 * Production builds ship only the Bootstrap Icons the source names (~220 of 2 000: the font drops from ~130 kB to
 * ~17 kB, the CSS loses ~1 850 rules). A name counts when it is written out in full somewhere under src — so never
 * build one from pieces (`${base}-fill`): it would be blank in a build. `npm run dev` keeps the whole font.
 */
export function bootstrapIconsSubset(root: string): Plugin {
  return {
    name: 'bootstrap-icons-subset',
    apply: 'build',
    async config() {
      const pkg = join(root, 'node_modules/bootstrap-icons/font')
      const codes: Record<string, number> = JSON.parse(readFileSync(join(pkg, 'bootstrap-icons.json'), 'utf8'))
      const used = [...candidates(join(root, 'src'))].filter((name) => name in codes).sort()
      const out = join(root, 'node_modules/.cache/bootstrap-icons-subset')
      mkdirSync(out, { recursive: true })
      const glyphs = used.map((name) => String.fromCodePoint(codes[name]!)).join('')
      writeFileSync(join(out, 'bootstrap-icons.woff2'), await subsetFont(readFileSync(join(pkg, 'fonts/bootstrap-icons.woff2')), glyphs, { targetFormat: 'woff2' }))
      // The package's own base rule (font family, alignment…), then one rule per icon kept
      const base = readFileSync(join(pkg, CSS.split('/').pop()!), 'utf8').match(/\.bi::before,[\s\S]*?\}/)![0]
      writeFileSync(join(out, 'bootstrap-icons.css'), [
        '@font-face {\n  font-display: block;\n  font-family: "bootstrap-icons";\n  src: url("./bootstrap-icons.woff2") format("woff2");\n}',
        base,
        ...used.map((name) => `.bi-${name}::before { content: "\\${codes[name]!.toString(16)}"; }`),
      ].join('\n'))
      return { resolve: { alias: [{ find: CSS, replacement: join(out, 'bootstrap-icons.css') }] } }
    },
  }
}
