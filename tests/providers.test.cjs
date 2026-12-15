// The platforms, their model lists and reasoning efforts: ported from Pomorio's server/tests/test_ai_providers.py (the same
// cases), so Frizz offers exactly what Pomorio's Settings → AI offers.
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { load } = require('./load.cjs')
const P = load('src/lib/providers.ts')

const listed = (ids) => ids.map((id) => ({ id, label: id }))
const order = (provider, items) => P.filterModels(provider, items).map((m) => m.id)

test('the platforms are Pomorio\'s, in its order, each with a key page and a placeholder', () => {
  assert.deepEqual(P.PROVIDERS.map((p) => p.id), ['anthropic', 'openai', 'gemini', 'xai', 'deepseek', 'glm', 'qwen', 'custom'])
  for (const p of P.PROVIDERS.filter((x) => x.id !== 'custom')) {
    assert.match(p.base, /^https:\/\//, p.id)
    assert.match(p.keyUrl, /^https:\/\//, p.id)
    assert.ok(p.keyPlaceholder && p.label && p.name, p.id)
  }
  assert.equal(P.provider('openai').tokenParam, 'max_completion_tokens')
  assert.equal(P.provider('anthropic').api, 'anthropic')
  assert.deepEqual(P.provider('anthropic').known.map((m) => m.id), ['claude-haiku-5-5', 'claude-sonnet-5-5'])
})

test('each platform\'s list is filtered to chat models and ordered best first', () => {
  const items = {
    openai: [{ id: 'gpt-5-mini', created: 300 }, { id: 'gpt-5', created: 300 }, { id: 'gpt-4.1', created: 200 }, { id: 'text-embedding-3-large' }, { id: 'gpt-4o-realtime-preview', created: 250 }, { id: 'dall-e-3' }, { id: 'o3', created: 280 }, { id: 'whisper-1' }],
    gemini: [{ id: 'gemini-2.5-flash-lite' }, { id: 'gemini-2.5-pro' }, { id: 'gemini-2.5-flash' }, { id: 'text-embedding-004' }, { id: 'gemini-2.5-flash-image' }, { id: 'gemma-3-27b-it' }],
    xai: [{ id: 'grok-4', created: 400 }, { id: 'grok-3-mini', created: 300 }, { id: 'grok-2-image', created: 200 }],
    deepseek: [{ id: 'deepseek-reasoner' }, { id: 'deepseek-chat' }],
    glm: [{ id: 'glm-5.3-flash' }, { id: 'glm-5.3' }, { id: 'glm-4.7' }, { id: 'glm-image' }],
    qwen: [{ id: 'qwen-max' }, { id: 'qwen-plus' }, { id: 'qwen3-vl-plus' }, { id: 'qwen-mt-plus' }, { id: 'text-embedding-v4' }],
  }
  const best = { openai: 'gpt-5', gemini: 'gemini-2.5-flash', xai: 'grok-4', deepseek: 'deepseek-chat', glm: 'glm-5.3', qwen: 'qwen-plus' }
  for (const [provider, list] of Object.entries(items)) {
    const ids = order(provider, list.map((m) => ({ label: m.id, ...m })))
    assert.equal(ids[0], best[provider], provider)
    assert.ok(!ids.some((i) => /embedding|dall-e|whisper|realtime|image|gemma|qwen-mt/.test(i)), `${provider}: ${ids}`)
  }
})

test('the order in detail: a demoted name (mini, lite…) goes after its peers, then newer first', () => {
  assert.deepEqual(order('openai', [['gpt-5-mini', 3], ['gpt-5', 3], ['gpt-4.1', 2], ['o3', 2.5]].map(([id, created]) => ({ id, label: id, created }))), ['gpt-5', 'gpt-4.1', 'o3', 'gpt-5-mini'])
  assert.deepEqual(order('gemini', listed(['gemini-2.5-flash-lite', 'gemini-2.5-pro', 'gemini-2.5-flash'])), ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.5-flash-lite'])
})

test('Claude lists only Claude models, newest first: kept as it came; "other provider": whatever the endpoint serves, by name', () => {
  assert.deepEqual(order('anthropic', listed(['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'])), ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'])
  assert.deepEqual(order('custom', listed(['zeta', 'Alpha', 'mid'])), ['Alpha', 'mid', 'zeta'])
})

test('the model to use: the saved one if the key still has it, else the platform\'s best (Claude: Sonnet, then Haiku, then Opus)', () => {
  assert.equal(P.chooseModel('anthropic', ['claude-opus-5-5', 'claude-sonnet-5-5'], 'claude-opus-5-5'), 'claude-opus-5-5')
  assert.equal(P.chooseModel('anthropic', ['claude-opus-5-5', 'claude-haiku-5-5', 'claude-sonnet-5-5'], 'gone'), 'claude-haiku-5-5')
  assert.equal(P.chooseModel('anthropic', ['claude-opus-5-5', 'claude-haiku-5-5']), 'claude-haiku-5-5')
  assert.equal(P.chooseModel('anthropic', ['claude-opus-5-5']), 'claude-opus-5-5')
  assert.equal(P.chooseModel('openai', ['gpt-5', 'o3'], 'gpt-4'), 'gpt-5')
  assert.equal(P.chooseModel('openai', []), undefined)
})

test('reasoning efforts: by the model\'s name, as Pomorio does; Claude: what its own list said wins', () => {
  const e = P.effortLevels
  assert.deepEqual(e('anthropic', 'claude-opus-4-8'), ['low', 'medium', 'high', 'xhigh', 'max'])
  assert.deepEqual(e('anthropic', 'claude-sonnet-5-5'), ['low', 'medium', 'high', 'xhigh', 'max'])
  assert.deepEqual(e('anthropic', 'claude-opus-4-6'), ['low', 'medium', 'high', 'max'])
  assert.deepEqual(e('anthropic', 'claude-opus-4-5'), ['low', 'medium', 'high'])
  assert.deepEqual(e('anthropic', 'claude-haiku-4-5'), [])
  assert.deepEqual(e('anthropic', 'claude-haiku-5-5', ['low', 'high']), ['low', 'high'])
  assert.deepEqual(e('openai', 'gpt-5'), ['low', 'medium', 'high'])
  assert.deepEqual(e('openai', 'o3'), ['low', 'medium', 'high'])
  assert.deepEqual(e('openai', 'gpt-5-chat-latest'), [])
  assert.deepEqual(e('openai', 'gpt-4.1'), [])
  assert.deepEqual(e('gemini', 'gemini-2.5-flash'), ['low', 'medium', 'high'])
  assert.deepEqual(e('gemini', 'gemini-2.0-flash'), [])
  assert.deepEqual(e('xai', 'grok-3-mini'), ['low', 'high'])
  assert.deepEqual(e('xai', 'grok-4'), [])
  assert.deepEqual(e('glm', 'glm-5.3'), ['low', 'high', 'max'])
  assert.deepEqual(e('glm', 'glm-5.2'), ['high', 'max'])
  assert.deepEqual(e('glm', 'glm-4.7'), [])
  assert.deepEqual(e('deepseek', 'deepseek-reasoner'), [])
  assert.deepEqual(e('qwen', 'qwen-plus'), [])
  assert.deepEqual(e('custom', 'anything'), ['low', 'medium', 'high'])
})

test('the listed models carry their efforts; a model list that cannot be fetched falls back to the known ones plus the saved choice', () => {
  const [m] = P.filterModels('openai', listed(['gpt-5']))
  assert.deepEqual(m.efforts, ['low', 'medium', 'high'])
  const [c] = P.filterModels('anthropic', [{ id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', efforts: [] }])
  assert.deepEqual(c.efforts, [], 'what the API said (none) wins over the name')
  assert.deepEqual(P.fallbackModels('anthropic').map((x) => x.id), ['claude-haiku-5-5', 'claude-sonnet-5-5'])
  assert.deepEqual(P.fallbackModels('anthropic', 'claude-opus-5-5').map((x) => x.id), ['claude-opus-5-5', 'claude-haiku-5-5', 'claude-sonnet-5-5'])
  assert.deepEqual(P.fallbackModels('openai', 'gpt-5').map((x) => x.id), ['gpt-5'])
  assert.equal(P.defaultModel('anthropic'), 'claude-haiku-5-5')
  assert.equal(P.defaultModel('openai'), '')
})

test('hints say fast / strong / accurate when the name tells (Pomorio\'s modelHint)', () => {
  assert.equal(P.modelHint('claude-haiku-5-5'), 'fast')
  assert.equal(P.modelHint('gemini-2.5-flash'), 'fast')
  assert.equal(P.modelHint('claude-opus-5-5'), 'strong')
  assert.equal(P.modelHint('deepseek-reasoner'), 'strong')
  assert.equal(P.modelHint('claude-sonnet-5-5'), 'accurate')
  assert.equal(P.modelHint('gpt-5'), 'accurate')
  assert.equal(P.modelHint('qwen-plus'), null)
})

test('a typed endpoint: a pasted completions path or trailing slash is cut, junk is refused, http only for this computer', () => {
  const n = P.normalizeBaseUrl
  assert.equal(n('openrouter.ai/api/v1'), 'https://openrouter.ai/api/v1')
  assert.equal(n(' https://openrouter.ai/api/v1/chat/completions/ '), 'https://openrouter.ai/api/v1')
  assert.equal(n('http://localhost:11434/v1/models'), 'http://localhost:11434/v1')
  for (const bad of ['', '   ', 'ftp://x.example/v1', 'javascript:alert(1)', 'https://u:p@host.example/v1', 'https://host.example/v1?key=1', 'https://host.example/v1#x']) assert.equal(n(bad), null, bad)
  assert.equal(P.customAllowed('https://openrouter.ai/api/v1'), true)
  assert.equal(P.customAllowed('http://localhost:11434/v1'), true)
  assert.equal(P.customAllowed('http://127.0.0.1:1234/v1'), true)
  assert.equal(P.customAllowed('http://192.168.1.5/v1'), false)
  assert.equal(P.customAllowed('http://example.com/v1'), false)
  assert.equal(P.customOrigin('https://openrouter.ai/api/v1'), 'https://openrouter.ai/*')
})

test('only the end of a key is ever shown', () => {
  assert.equal(P.keyHint('sk-ant-abcdefgh1234'), '…1234')
  assert.equal(P.keyHint('short'), '…')
  assert.equal(P.keyHint(''), '')
})

test('the default model is the fast, cheap one of every platform that has one, not its flagship', () => {
  assert.equal(P.chooseModel('openai', ['gpt-5', 'gpt-5-mini', 'gpt-5-nano']), 'gpt-5-mini')
  assert.equal(P.chooseModel('gemini', ['gemini-2.5-pro', 'gemini-2.5-flash-lite', 'gemini-2.5-flash']), 'gemini-2.5-flash')
  assert.equal(P.chooseModel('deepseek', ['deepseek-reasoner', 'deepseek-chat']), 'deepseek-chat')
  assert.equal(P.chooseModel('openai', ['gpt-5'], undefined), 'gpt-5', 'no fast one listed: the list\'s first')
  assert.equal(P.chooseModel('openai', ['gpt-5', 'gpt-5-mini'], 'gpt-5'), 'gpt-5', 'a saved choice always wins')
})
