// The model call (src/lib/ai.ts) against a mocked fetch: what is sent to each provider, where the key goes, what each
// failure is called, and the guard rails (per-minute cap, time limit, cancel, no retry).
const assert = require('node:assert/strict')
const { test, beforeEach, afterEach } = require('node:test')
const { load } = require('./load.cjs')
const { complete, AiError, LIMITS, resetLimits } = load('src/lib/ai.ts')

const req = { system: 'SYSTEM TEXT', user: '<prompt>\nhello there world\n</prompt>' }
const conn = (provider, extra = {}) => ({ provider, key: 'sk-test-SECRET-123', model: 'm-1', ...extra })
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const anthropicOk = (text) => json({ content: [{ type: 'text', text }], stop_reason: 'end_turn' })
const openaiOk = (text) => json({ choices: [{ message: { content: text }, finish_reason: 'stop' }] })
const code = async (promise) => { try { await promise; return 'ok' } catch (err) { assert.ok(err instanceof AiError, String(err)); return err.code } }

const real = globalThis.fetch
let calls
beforeEach(() => { resetLimits(); calls = [] })
afterEach(() => { globalThis.fetch = real })

test('Claude: the Messages API, key in x-api-key only', async () => {
  globalThis.fetch = async (url, init) => { calls.push({ url: String(url), init }); return anthropicOk('{"verdict":"keep"}') }
  assert.equal(await complete(conn('anthropic'), req), '{"verdict":"keep"}')
  const [{ url, init }] = calls
  assert.equal(url, 'https://api.anthropic.com/v1/messages')
  assert.equal(init.method, 'POST')
  assert.equal(init.headers['x-api-key'], 'sk-test-SECRET-123')
  assert.equal(init.headers['anthropic-version'], '2023-06-01')
  const body = JSON.parse(init.body)
  assert.equal(body.model, 'm-1')
  assert.equal(body.system, 'SYSTEM TEXT')
  assert.deepEqual(body.messages, [{ role: 'user', content: req.user }])
  assert.ok(body.max_tokens > 0)
  assert.doesNotMatch(url + init.body, /SECRET/, 'never in the address or the body')
})

test('the OpenAI-style providers: /chat/completions, Bearer header, system + user messages', async () => {
  const expected = {
    openai: 'https://api.openai.com/v1/chat/completions',
    gemini: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    xai: 'https://api.x.ai/v1/chat/completions',
    deepseek: 'https://api.deepseek.com/v1/chat/completions',
  }
  for (const [provider, url] of Object.entries(expected)) {
    calls = []
    globalThis.fetch = async (u, init) => { calls.push({ url: String(u), init }); return openaiOk('{"verdict":"keep"}') }
    assert.equal(await complete(conn(provider), req), '{"verdict":"keep"}', provider)
    assert.equal(calls[0].url, url, provider)
    assert.equal(calls[0].init.headers.Authorization, 'Bearer sk-test-SECRET-123')
    const body = JSON.parse(calls[0].init.body)
    assert.deepEqual(body.messages, [{ role: 'system', content: 'SYSTEM TEXT' }, { role: 'user', content: req.user }])
    assert.equal(body.model, 'm-1')
    assert.doesNotMatch(calls[0].url + calls[0].init.body, /SECRET/)
  }
})

test('a provider is only ever asked once per call: no retry on failure', async () => {
  globalThis.fetch = async (u) => { calls.push(String(u)); return json({}, 500) }
  assert.equal(await code(complete(conn('openai'), req)), 'failed')
  assert.equal(calls.length, 1)
})

test('what each failure is called', async () => {
  for (const [status, expected] of [[401, 'key'], [403, 'key'], [404, 'model'], [429, 'rate'], [500, 'failed'], [529, 'failed']]) {
    resetLimits()
    globalThis.fetch = async () => json({ error: 'x' }, status)
    assert.equal(await code(complete(conn('openai'), req)), expected, String(status))
  }
  resetLimits()
  globalThis.fetch = async () => json({ error: { message: 'API key not valid. Please pass a valid API key.' } }, 400)
  assert.equal(await code(complete(conn('gemini'), req)), 'key', 'Gemini says 400 for a bad key')
  resetLimits()
  globalThis.fetch = async () => json({ error: { message: 'The model `nope` does not exist' } }, 400)
  assert.equal(await code(complete(conn('openai'), req)), 'model')
  resetLimits()
  globalThis.fetch = async () => json({ error: { message: 'something else' } }, 400)
  assert.equal(await code(complete(conn('openai'), req)), 'failed')
})

test('a network failure, a body that is not JSON and an empty answer', async () => {
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch') }
  assert.equal(await code(complete(conn('anthropic'), req)), 'network')
  resetLimits()
  globalThis.fetch = async () => new Response('<html>oops</html>', { status: 200 })
  assert.equal(await code(complete(conn('anthropic'), req)), 'failed')
  resetLimits()
  globalThis.fetch = async () => anthropicOk('   ')
  assert.equal(await code(complete(conn('anthropic'), req)), 'failed')
  resetLimits()
  globalThis.fetch = async () => json({ content: [], stop_reason: 'refusal' })
  assert.equal(await code(complete(conn('anthropic'), req)), 'refused')
  resetLimits()
  globalThis.fetch = async () => json({ choices: [{ message: { content: '' }, finish_reason: 'content_filter' }] })
  assert.equal(await code(complete(conn('openai'), req)), 'refused')
})

test('Claude\'s answer is its text blocks (a thinking block is skipped); OpenAI-style content may be parts', async () => {
  globalThis.fetch = async () => json({ content: [{ type: 'thinking', thinking: 'hmm' }, { type: 'text', text: 'A' }, { type: 'text', text: 'B' }] })
  assert.equal(await complete(conn('anthropic'), req), 'AB')
  resetLimits()
  globalThis.fetch = async () => json({ choices: [{ message: { content: [{ type: 'text', text: 'X' }, { type: 'text', text: 'Y' }] } }] })
  assert.equal(await complete(conn('openai'), req), 'XY')
})

test('a per-minute cap: calls past it are refused before the network', async () => {
  globalThis.fetch = async () => { calls.push(1); return openaiOk('ok') }
  for (let i = 0; i < LIMITS.perMinute; i++) await complete(conn('openai'), req)
  assert.equal(await code(complete(conn('openai'), req)), 'rate')
  assert.equal(calls.length, LIMITS.perMinute)
})

test('a caller\'s cancel stops the request (typing on made it stale) and is not a failure of the provider', async () => {
  globalThis.fetch = (u, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))))
  const controller = new AbortController()
  const pending = complete(conn('openai'), req, controller.signal)
  controller.abort()
  assert.equal(await code(pending), 'aborted')
  resetLimits()
  const already = new AbortController()
  already.abort()
  globalThis.fetch = async () => { calls.push(1); return openaiOk('ok') }
  assert.equal(await code(complete(conn('openai'), req, already.signal)), 'aborted')
  assert.equal(calls.length, 0, 'an already cancelled request never reaches the network')
})

test('a provider that never answers is a timeout', async () => {
  globalThis.fetch = (u, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new DOMException('timed out', 'TimeoutError'))))
  const keepAlive = setTimeout(() => {}, 1000) // Node does not keep the process alive for AbortSignal.timeout
  try {
    assert.equal(await code(complete(conn('openai'), req, undefined, 30)), 'timeout')
  } finally {
    clearTimeout(keepAlive)
  }
})
