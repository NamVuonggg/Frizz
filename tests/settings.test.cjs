// Settings: what is read from storage is untrusted, so one function turns anything into a valid shape.
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { load } = require('./load.cjs')
const { normalize, connection, isSiteOn, uiLanguage, browserUiLanguage, DEFAULT_SETTINGS } = load('src/lib/settings.ts')
const { siteForHost } = load('src/lib/sites.ts')

test('nothing, or garbage, is the defaults: Claude, no keys, every site on', () => {
  for (const raw of [undefined, null, 5, 'x', [], {}, { provider: 'nope', keys: 7, sites: [] }]) {
    const s = normalize(raw)
    assert.equal(s.provider, 'anthropic')
    assert.deepEqual(s.keys, {})
    assert.equal(isSiteOn(s, siteForHost('claude.ai')), true)
    assert.equal(s.language, 'auto')
  }
  assert.deepEqual(normalize(undefined), DEFAULT_SETTINGS)
})

test('keys are trimmed, blank ones and unknown providers dropped', () => {
  const s = normalize({ provider: 'openai', keys: { openai: '  sk-abc  ', anthropic: '   ', evil: 'x', xai: 12 }, models: { openai: ' gpt-x ', evil: 'y' } })
  assert.deepEqual(s.keys, { openai: 'sk-abc' })
  assert.deepEqual(s.models, { openai: 'gpt-x' })
  assert.equal(s.provider, 'openai')
})

test('a site is off only when it was switched off', () => {
  const s = normalize({ sites: { claude: false, chatgpt: true, unknown: false, gemini: 'no' } })
  assert.equal(isSiteOn(s, siteForHost('claude.ai')), false)
  assert.equal(isSiteOn(s, siteForHost('chatgpt.com')), true)
  assert.equal(isSiteOn(s, siteForHost('gemini.google.com')), true, 'a non-boolean is ignored')
  assert.deepEqual(s.sites, { claude: false, chatgpt: true })
})

test('a connection needs a key for the CHOSEN provider; the model falls back to the provider\'s first suggestion', () => {
  assert.equal(connection(normalize({ keys: { openai: 'sk-1' } })), null, 'a key for another provider does not count')
  assert.deepEqual(connection(normalize({ provider: 'openai', keys: { openai: 'sk-1' } })), { provider: 'openai', key: 'sk-1', model: 'gpt-6-luna' })
  assert.equal(connection(normalize({ provider: 'openai', keys: { openai: 'sk-1' }, models: { openai: 'my-model' } })).model, 'my-model')
})

test('the box speaks the chosen language, else the browser\'s (vi, ja, zh) and English otherwise', () => {
  assert.equal(uiLanguage(normalize({ language: 'en' }), 'vi-VN'), 'en')
  assert.equal(uiLanguage(normalize({ language: 'vi' }), 'en-US'), 'vi')
  assert.equal(uiLanguage(normalize({}), 'vi'), 'vi')
  assert.equal(uiLanguage(normalize({}), 'vi-VN'), 'vi')
  assert.equal(uiLanguage(normalize({}), 'fr-FR'), 'en')
  assert.equal(uiLanguage(normalize({ language: 'ja' }), 'en-US'), 'ja')
  assert.equal(uiLanguage(normalize({ language: 'zh' }), 'en-US'), 'zh')
  assert.equal(uiLanguage(normalize({}), 'ja-JP'), 'ja')
  assert.equal(uiLanguage(normalize({}), 'zh-CN'), 'zh')
  assert.equal(uiLanguage(normalize({}), 'zh_TW'), 'zh')
  assert.equal(browserUiLanguage('VI-vn'), 'vi')
  assert.equal(browserUiLanguage(''), 'en')
})
