// Settings: what is read from storage is untrusted, so one function turns anything into a valid shape.
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { load } = require('./load.cjs')
const { normalize, connection, isSiteOn, watchStatus, uiLanguage, browserUiLanguage, DEFAULT_SETTINGS } = load('src/lib/settings.ts')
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

test('a connection needs a key for the CHOSEN provider; the model falls back to the provider\'s first known model', () => {
  assert.equal(connection(normalize({ keys: { openai: 'sk-1' } })), null, 'a key for another provider does not count')
  assert.deepEqual(connection(normalize({ keys: { anthropic: 'sk-1' } })), { provider: 'anthropic', key: 'sk-1', model: 'claude-haiku-5-5', base: '' })
  assert.equal(connection(normalize({ provider: 'openai', keys: { openai: 'sk-1' } })).model, '', 'a platform with no known model waits for the list')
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

test('the effort is kept per model, and only a valid level of a known provider survives', () => {
  const s = normalize({ provider: 'anthropic', keys: { anthropic: 'sk-ant-12345678' }, models: { anthropic: 'claude-opus-5-5' }, efforts: { 'anthropic:claude-opus-5-5': 'high', 'anthropic:claude-haiku-5-5': 'low', 'nope:x': 'high', 'openai:o3': 'turbo' } })
  assert.deepEqual(s.efforts, { 'anthropic:claude-opus-5-5': 'high', 'anthropic:claude-haiku-5-5': 'low' })
  assert.equal(connection(s).effort, 'high')
  s.models.anthropic = 'claude-haiku-5-5'
  assert.equal(connection(s).effort, 'low', 'each model has its own')
  s.models.anthropic = 'claude-sonnet-5-5'
  assert.equal(connection(s).effort, undefined, 'a model with none saved uses its own default')
})

test('"other provider": needs an address and a model, the key is optional; a bad address is dropped', () => {
  assert.equal(connection(normalize({ provider: 'custom', models: { custom: 'llama3' } })), null)
  assert.equal(connection(normalize({ provider: 'custom', endpoint: 'http://localhost:11434/v1' })), null, 'no model yet')
  assert.deepEqual(connection(normalize({ provider: 'custom', endpoint: 'https://openrouter.ai/api/v1/chat/completions', models: { custom: 'm/x' } })), { provider: 'custom', key: '', model: 'm/x', base: 'https://openrouter.ai/api/v1' })
  assert.equal(normalize({ endpoint: 'javascript:alert(1)' }).endpoint, '')
  assert.equal(normalize({ endpoint: 'https://user:pw@host.example/v1' }).endpoint, '')
})

test('Frizz is watching only with a usable provider and at least one site on: otherwise it says which of the two is missing', () => {
  assert.equal(watchStatus(normalize(undefined)), 'setup', 'no key yet')
  assert.equal(watchStatus(normalize({ keys: { openai: 'sk-1' } })), 'setup', 'a key for another provider does not count')
  assert.equal(watchStatus(normalize({ keys: { anthropic: 'sk-1' } })), 'watching')
  assert.equal(watchStatus(normalize({ provider: 'custom', models: { custom: 'qwen2.5:14b' } })), 'setup', 'an endpoint without an address is not set up')
  assert.equal(watchStatus(normalize({ provider: 'custom', endpoint: 'http://localhost:11434/v1', models: { custom: 'qwen2.5:14b' } })), 'watching', 'a local server needs no key')
  const all = Object.fromEntries(['chatgpt', 'claude', 'gemini', 'perplexity', 'copilot', 'grok', 'deepseek', 'mistral', 'poe', 'meta', 'qwen', 'kimi'].map((id) => [id, false]))
  assert.equal(watchStatus(normalize({ keys: { anthropic: 'sk-1' }, sites: all })), 'off')
  assert.equal(watchStatus(normalize({ keys: { anthropic: 'sk-1' }, sites: { ...all, poe: true } })), 'watching', 'one site on is enough')
  assert.equal(watchStatus(normalize({ sites: all })), 'setup', 'with no provider the missing setup is what is said')
})
