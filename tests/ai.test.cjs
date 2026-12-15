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
  assert.deepEqual(body.system, [{ type: 'text', text: 'SYSTEM TEXT', cache_control: { type: 'ephemeral' } }], 'the system prompt is marked cacheable: it is identical on every call')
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

// ---- Pomorio's way of talking to each platform: effort, token parameter, billing, model lists ------------------------

const { listModels } = load('src/lib/ai.ts')
const bodyOf = (i = 0) => JSON.parse(calls[i].init.body)

test('effort: Claude takes output_config.effort, the OpenAI-style platforms reasoning_effort; none saved = low where the model takes one', async () => {
  globalThis.fetch = async (u, init) => { calls.push({ url: String(u), init }); return u.includes('anthropic') ? anthropicOk('{}') : openaiOk('{}') }
  await complete(conn('anthropic', { effort: 'high' }), req)
  assert.deepEqual(bodyOf(0).output_config, { effort: 'high' })
  assert.equal(bodyOf(0).max_tokens, LIMITS.maxTokens)
  await complete(conn('anthropic', { effort: 'max' }), req)
  assert.equal(bodyOf(1).max_tokens, LIMITS.highEffortTokens, 'xhigh / max think longer: more room before the answer is cut short')
  await complete(conn('openai', { effort: 'low' }), req)
  assert.equal(bodyOf(2).reasoning_effort, 'low')
  await complete(conn('anthropic', { model: 'claude-haiku-5-5' }), req)
  assert.deepEqual(bodyOf(3).output_config, { effort: 'low' }, 'a rewrite is a few sentences: Frizz asks for little thinking unless the person chose more')
  await complete(conn('openai', { model: 'gpt-5-mini' }), req)
  assert.equal(bodyOf(4).reasoning_effort, 'low')
  await complete(conn('deepseek'), req)
  assert.equal('reasoning_effort' in bodyOf(5), false, 'a model with no effort setting gets none')
  await complete(conn('custom', { base: 'http://localhost:11434/v1', model: 'llama3' }), req)
  assert.equal('reasoning_effort' in bodyOf(6), false, 'a typed endpoint gets none unless chosen')
})

test('a model that turns the effort setting down is asked once more without it, and remembered', async () => {
  let n = 0
  globalThis.fetch = async (u, init) => {
    calls.push({ url: String(u), init })
    return JSON.parse(init.body).reasoning_effort && n++ === 0 ? json({ error: { message: 'Unrecognized request argument: reasoning_effort' } }, 400) : openaiOk('{"verdict":"keep"}')
  }
  assert.equal(await complete(conn('deepseek', { effort: 'high' }), req), '{"verdict":"keep"}')
  assert.equal(calls.length, 2)
  assert.equal('reasoning_effort' in bodyOf(1), false)
  await complete(conn('deepseek', { effort: 'high' }), req)
  assert.equal('reasoning_effort' in bodyOf(2), false, 'not asked again with it')
  globalThis.fetch = async () => json({ error: { message: 'bad request' } }, 400)
  assert.equal(await code(complete(conn('openai', { effort: 'high', model: 'other' }), req)), 'failed', 'another 400 is not retried')
})

test('OpenAI takes max_completion_tokens (its newer models refuse max_tokens), Qwen is asked in non-thinking mode', async () => {
  globalThis.fetch = async (u, init) => { calls.push({ url: String(u), init }); return openaiOk('{}') }
  await complete(conn('openai'), req)
  assert.ok(bodyOf(0).max_completion_tokens > 0)
  assert.equal('max_tokens' in bodyOf(0), false)
  await complete(conn('xai'), req)
  assert.ok(bodyOf(1).max_tokens > 0)
  await complete(conn('qwen'), req)
  assert.equal(bodyOf(2).enable_thinking, false)
  assert.equal(calls[2].url, 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions')
  await complete(conn('glm'), req)
  assert.equal(calls[3].url, 'https://api.z.ai/api/paas/v4/chat/completions')
  assert.equal('enable_thinking' in bodyOf(3), false)
})

test('"other provider": the typed endpoint, Bearer only when a key was given', async () => {
  globalThis.fetch = async (u, init) => { calls.push({ url: String(u), init }); return openaiOk('{}') }
  await complete(conn('custom', { base: 'http://localhost:11434/v1/', key: '', model: 'qwen2.5:14b' }), req)
  assert.equal(calls[0].url, 'http://localhost:11434/v1/chat/completions')
  assert.equal('Authorization' in calls[0].init.headers, false)
  await complete(conn('custom', { base: 'https://openrouter.ai/api/v1' }), req)
  assert.equal(calls[1].init.headers.Authorization, 'Bearer sk-test-SECRET-123')
})

test('billing is told apart from a bad key and from the rate limit, and the provider\'s own words come with the error', async () => {
  const cases = [
    [402, { error: { message: 'Insufficient Balance' } }, 'billing'],
    [400, { error: { type: 'invalid_request_error', message: 'Your credit balance is too low to access the Anthropic API.' } }, 'billing'],
    [429, { error: { code: 'insufficient_quota', message: 'You exceeded your current quota' } }, 'billing'],
    [429, { error: { message: 'Rate limit reached' } }, 'rate'],
    [401, { error: { message: 'invalid x-api-key' } }, 'key'],
    [400, [{ error: { code: 400, message: 'API key not valid. Please pass a valid API key.' } }], 'key'],
    [404, { error: { message: 'model: gpt-x' } }, 'model'],
  ]
  for (const [status, payload, expected] of cases) {
    globalThis.fetch = async () => json(payload, status)
    resetLimits()
    try { await complete(conn('openai'), req); assert.fail('should throw') } catch (err) {
      assert.equal(err.code, expected, JSON.stringify(payload))
      assert.match(err.detail, new RegExp(`^HTTP ${status}: `), 'the status and the provider\'s message')
      assert.doesNotMatch(err.detail, /SECRET/)
    }
  }
})

test('the model list: Claude with the efforts its API reports; the others filtered and best first; Gemini\'s "models/" prefix dropped', async () => {
  globalThis.fetch = async (u, init) => {
    calls.push({ url: String(u), init })
    if (String(u).includes('anthropic')) return json({ data: [
      { id: 'claude-opus-5-5', display_name: 'Claude Opus 5.5', capabilities: { effort: { supported: true, low: { supported: true }, medium: { supported: true }, high: { supported: true }, xhigh: { supported: false }, max: { supported: true } } } },
      { id: 'claude-haiku-5-5', display_name: 'Claude Haiku 5.5', capabilities: { effort: { supported: false } } },
      { id: 'not-claude' },
    ] })
    return json({ data: [{ id: 'models/gemini-2.5-flash-lite' }, { id: 'models/gemini-2.5-pro' }, { id: 'models/text-embedding-004' }, { id: 'models/gemini-2.5-flash' }] })
  }
  const claude = await listModels({ provider: 'anthropic', key: 'sk-ant-1', base: '' })
  assert.equal(calls[0].url, 'https://api.anthropic.com/v1/models?limit=100')
  assert.equal(calls[0].init.headers['x-api-key'], 'sk-ant-1')
  assert.deepEqual(claude.map((m) => [m.id, m.label, m.efforts]), [['claude-opus-5-5', 'Claude Opus 5.5', ['low', 'medium', 'high', 'max']], ['claude-haiku-5-5', 'Claude Haiku 5.5', []]])
  const gemini = await listModels({ provider: 'gemini', key: 'AIza1', base: '' })
  assert.equal(calls[1].url, 'https://generativelanguage.googleapis.com/v1beta/openai/models')
  assert.equal(calls[1].init.headers.Authorization, 'Bearer AIza1')
  assert.deepEqual(gemini.map((m) => m.id), ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.5-flash-lite'])
})

test('Qwen\'s catalog is read page by page from Model Studio\'s own address', async () => {
  globalThis.fetch = async (u) => {
    calls.push(String(u))
    const page = Number(new URL(String(u)).searchParams.get('page_no'))
    return json({ output: { total: 3, models: page === 1 ? [{ model: 'qwen-max', name: 'Qwen Max' }, { model: 'text-embedding-v4' }] : [{ model: 'qwen-plus' }] } })
  }
  const models = await listModels({ provider: 'qwen', key: 'sk-q', base: '' })
  assert.ok(calls[0].startsWith('https://dashscope-intl.aliyuncs.com/api/v1/models?'), calls[0])
  assert.equal(calls.length, 2)
  assert.deepEqual(models.map((m) => m.id), ['qwen-plus', 'qwen-max'])
})

test('a wrong key is refused by the list call, not on first use; an endpoint that lists nothing is fine, a refused key on it is not', async () => {
  globalThis.fetch = async () => json({ error: { message: 'Incorrect API key provided' } }, 401)
  assert.equal(await code(listModels({ provider: 'openai', key: 'bad', base: '' })), 'key')
  assert.equal(await code(listModels({ provider: 'anthropic', key: 'bad', base: '' })), 'key')
  globalThis.fetch = async () => json({ error: 'not found' }, 404)
  assert.deepEqual(await listModels({ provider: 'custom', key: '', base: 'http://localhost:11434/v1' }), [])
  globalThis.fetch = async () => json({ error: { message: 'unauthorized' } }, 401)
  assert.equal(await code(listModels({ provider: 'custom', key: 'bad', base: 'https://openrouter.ai/api/v1' })), 'key')
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch') }
  assert.equal(await code(listModels({ provider: 'openai', key: 'k', base: '' })), 'network')
  assert.equal(await code(listModels({ provider: 'custom', key: '', base: 'http://localhost:11434/v1' })), 'network')
})
