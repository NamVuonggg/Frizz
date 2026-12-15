// Vietnamese is the source; English, Japanese and Chinese must have the same keys and the same {placeholders}, and every key
// the source names must exist. (The settings page reads them through vue-i18n, the content script through lib/tr.ts.)
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { test } = require('node:test')
const { load } = require('./load.cjs')
const { tr } = load('src/lib/tr.ts')

const LOCALES = { vi: load('src/i18n/vi.ts').default, en: load('src/i18n/en.ts').default, ja: load('src/i18n/ja.ts').default, zh: load('src/i18n/zh.ts').default }

/** { a: { b: 'x' } } → { 'a.b': 'x' } */
function flat(obj, prefix = '') {
  return Object.entries(obj).flatMap(([k, v]) => (typeof v === 'string' ? [[prefix + k, v]] : flat(v, `${prefix}${k}.`)))
}
const FLAT = Object.fromEntries(Object.entries(LOCALES).map(([l, m]) => [l, Object.fromEntries(flat(m))]))
const holes = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()

test('all four languages have exactly the same keys and placeholders', () => {
  const keys = Object.keys(FLAT.vi).sort()
  for (const l of ['en', 'ja', 'zh']) {
    assert.deepEqual(Object.keys(FLAT[l]).sort(), keys, l)
    for (const key of keys) assert.deepEqual(holes(FLAT[l][key]), holes(FLAT.vi[key]), `${l} ${key}`)
  }
})

test('no message is empty; no stray braces, and none of vue-i18n\'s special characters (| and a literal @)', () => {
  for (const [l, messages] of Object.entries(FLAT)) {
    for (const [key, text] of Object.entries(messages)) {
      assert.ok(text.trim(), `${l} ${key} is empty`)
      assert.equal(text.replace(/\{\w+\}/g, '').match(/[{}|]/), null, `${l} ${key}: stray { } or |`)
      assert.doesNotMatch(text, /@/, `${l} ${key}: @ is vue-i18n's link syntax`)
    }
  }
})

test('each language is written in its own script (Vietnamese keeps its diacritics, never ASCII-stripped)', () => {
  assert.match(FLAT.vi['box.accept'], /[ảàạâấầơưđ]/i)
  assert.match(FLAT.vi['settings.intro'], /[ảàạâấầơưđ]/i)
  assert.match(FLAT.ja['box.accept'], /[぀-ヿ一-鿿]/)
  assert.match(FLAT.zh['box.accept'], /[一-鿿]/)
})

test('every key the source writes out exists (t(\'a.b\'), tr(lang, \'a.b\'), `err.${…}` codes)', () => {
  const missing = []
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name)
      if (e.isDirectory()) walk(p)
      else if (/\.(vue|ts)$/.test(e.name) && !p.includes(`${path.sep}i18n${path.sep}`)) {
        const text = fs.readFileSync(p, 'utf8')
        for (const m of text.matchAll(/\b(?:t|tr|this\.tr)\((?:\w+, )?'((?:box|err|settings)\.[\w.]+)'/g)) if (!(m[1] in FLAT.vi)) missing.push(`${p}: ${m[1]}`)
      }
    }
  }
  walk(path.resolve(__dirname, '../src'))
  assert.deepEqual(missing, [])
  for (const code of ['key', 'model', 'network', 'rate', 'timeout', 'refused', 'failed']) assert.ok(`err.${code}` in FLAT.vi, code)
  for (const hint of ['fast', 'accurate', 'strong']) assert.ok(`settings.hints.${hint}` in FLAT.vi, hint)
  for (const l of ['auto', 'vi', 'en', 'ja', 'zh']) assert.ok(`settings.languages.${l}` in FLAT.vi, l)
  for (const e of ['low', 'medium', 'high', 'xhigh', 'max']) assert.ok(`settings.efforts.${e}` in FLAT.vi, e)
  for (const c of ['key', 'billing', 'network', 'model', 'rate', 'timeout', 'refused', 'failed', 'unconfigured']) assert.ok(`settings.errors.${c}` in FLAT.vi, c)
  for (const step of load('src/lib/diag.ts').DIAG_STEPS) assert.ok(`settings.steps.${step}` in FLAT.vi, step)
  for (const o of load('src/lib/providers.ts').PROVIDERS) if (o.id !== 'custom') assert.ok(o.label && o.name, o.id)
})

test('tr() fills placeholders, falls back to English, then to the key, and leaves an unknown placeholder visible', () => {
  assert.equal(tr('en', 'settings.testRewrote', { model: 'm', ms: '5', from: 'a', to: 'b' }), 'It works (m, 5 ms). “a” became “b”')
  assert.match(tr('ja', 'settings.permissionDenied', { host: 'api.x.ai' }), /api\.x\.ai/)
  assert.match(tr('en', 'settings.permissionDenied'), /\{host\}/)
  assert.equal(tr('zh', 'no.such.key'), 'no.such.key')
})
