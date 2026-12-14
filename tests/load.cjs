// Loads a module of src/lib in Node: the client's own TypeScript transpiles it (type-only imports vanish), and a
// relative import resolves to its sibling .ts file. No bundler, no test framework beyond node:test.
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')
const ts = require('typescript')

const cache = new Map()
function load(file) {
  const full = path.resolve(__dirname, '..', file)
  if (cache.has(full)) return cache.get(full)
  const { outputText } = ts.transpileModule(fs.readFileSync(full, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  })
  const mod = new Module(full)
  // an imported picture is its URL in a build; here its path stands in (nothing reads the file)
  mod.require = (id) => (/\.(webp|png|svg)$/.test(id) ? { default: id } : id.startsWith('.') ? load(path.relative(path.resolve(__dirname, '..'), path.resolve(path.dirname(full), id + '.ts'))) : require(id))
  mod._compile(outputText, full)
  cache.set(full, mod.exports)
  return mod.exports
}
module.exports = { load }
