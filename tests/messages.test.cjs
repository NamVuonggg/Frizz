// The service worker's side of the conversation with a content script (src/lib/messages.ts), with fakes for storage and
// the model: who may ask, what is answered, what never leaves the worker, and that a newer request cancels an older one.
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { load } = require('./load.cjs')
const { handle, handleTest } = load('src/lib/messages.ts')
const { AiError } = load('src/lib/ai.ts')
const { normalize } = load('src/lib/settings.ts')

const KEY = 'sk-ant-SECRET-KEY-0001'
const claudeTab = { tabId: 7, frameId: 0, url: 'https://claude.ai/chat/1' }
const text = 'wat is the capitol of frnace and also tell me about its popluation'

function deps(settings, rewrite) {
  const calls = []
  const events = []
  return {
    calls,
    events,
    log: (e) => events.push(e),
    load: async () => normalize(settings),
    browserLanguage: 'en-US',
    rewrite: async (conn, t, lang, signal) => { calls.push({ conn, t, lang, signal }); return rewrite ? rewrite(conn, t, lang, signal) : { kind: 'keep' } },
  }
}
const ready = { provider: 'anthropic', keys: { anthropic: KEY }, models: { anthropic: 'claude-haiku-5-5' } }

test('only a page of a listed AI site is answered: anything else gets no answer and costs nothing', async () => {
  const d = deps(ready)
  for (const sender of [{ tabId: 1, url: 'https://evil.example/' }, { tabId: 1, url: 'https://claude.ai.evil.example/' }, { tabId: 1, url: 'http://claude.ai/' }, { tabId: 1 }, { url: 'https://claude.ai/' }]) {
    assert.equal(await handle({ type: 'frizz:rewrite', text }, sender, d), null, JSON.stringify(sender))
    assert.equal(await handle({ type: 'frizz:state' }, sender, d), null)
  }
  assert.equal(d.calls.length, 0)
})

test('garbage messages are ignored', async () => {
  const d = deps(ready)
  for (const m of [null, undefined, 5, 'x', {}, { type: 'frizz:other' }, { type: 'frizz:rewrite' }, { type: 'frizz:rewrite', text: 42 }]) assert.equal(await handle(m, claudeTab, d), null, JSON.stringify(m))
  assert.equal(d.calls.length, 0)
})

test('state: is Frizz on here, is a key set, which language; never the key or the model', async () => {
  const reply = await handle({ type: 'frizz:state' }, claudeTab, deps(ready))
  assert.deepEqual(reply, { ok: true, on: true, configured: true, lang: 'en' })
  assert.doesNotMatch(JSON.stringify(reply), /SECRET|haiku/)
  assert.deepEqual(await handle({ type: 'frizz:state' }, claudeTab, deps({})), { ok: true, on: true, configured: false, lang: 'en' })
  assert.deepEqual(await handle({ type: 'frizz:state' }, claudeTab, deps({ ...ready, sites: { claude: false }, language: 'vi' })), { ok: true, on: false, configured: true, lang: 'vi' })
})

test('a site switched off is not read and nothing is sent; another site still works', async () => {
  const d = deps({ ...ready, sites: { claude: false } })
  assert.deepEqual(await handle({ type: 'frizz:rewrite', text }, claudeTab, d), { ok: false, code: 'off' })
  assert.equal(d.calls.length, 0)
  const other = await handle({ type: 'frizz:rewrite', text }, { tabId: 2, url: 'https://chatgpt.com/' }, d)
  assert.equal(other.ok, true)
})

test('no key for the chosen provider: nothing is sent', async () => {
  const d = deps({ provider: 'openai', keys: { anthropic: KEY } })
  assert.deepEqual(await handle({ type: 'frizz:rewrite', text }, claudeTab, d), { ok: false, code: 'unconfigured' })
  assert.equal(d.calls.length, 0)
})

test('text that is not worth a call is refused here too, whatever the content script says', async () => {
  const d = deps(ready)
  for (const t of ['', 'hi', 'short text', '/clear', 'x '.repeat(5000)]) assert.deepEqual(await handle({ type: 'frizz:rewrite', text: t }, claudeTab, d), { ok: false, code: 'skip' }, t.slice(0, 10))
  assert.equal(d.calls.length, 0)
})

test('the rewrite is asked of the CHOSEN provider with its key and model, in the UI language', async () => {
  const d = deps({ provider: 'openai', keys: { openai: 'sk-oa', anthropic: KEY }, models: { openai: 'gpt-x' }, language: 'vi' }, () => ({ kind: 'rewrite', text: 'What is the capital of France?', note: 'Fixed spelling.' }))
  const reply = await handle({ type: 'frizz:rewrite', text }, claudeTab, d)
  assert.deepEqual(reply, { ok: true, rewrite: { text: 'What is the capital of France?', note: 'Fixed spelling.' } })
  assert.deepEqual(d.calls[0].conn, { provider: 'openai', key: 'sk-oa', model: 'gpt-x', base: '' })
  assert.equal(d.calls[0].lang, 'vi')
  assert.equal(d.calls[0].t, text)
  assert.doesNotMatch(JSON.stringify(reply), /sk-oa|gpt-x/)
})

test('a good prompt is "keep" (no suggestion), a rejected rewrite says why but suggests nothing', async () => {
  assert.deepEqual(await handle({ type: 'frizz:rewrite', text }, claudeTab, deps(ready, () => ({ kind: 'keep' }))), { ok: true, rewrite: null, why: 'keep' })
  assert.deepEqual(await handle({ type: 'frizz:rewrite', text }, claudeTab, deps(ready, () => ({ kind: 'invalid', reason: 'too-long' }))), { ok: true, rewrite: null, why: 'too-long' })
})

test('a failed call is its error code; anything unexpected is "failed", never a stack trace', async () => {
  for (const c of ['key', 'model', 'network', 'rate', 'timeout', 'refused']) {
    assert.deepEqual(await handle({ type: 'frizz:rewrite', text }, claudeTab, deps(ready, () => { throw new AiError(c) })), { ok: false, code: c })
  }
  const reply = await handle({ type: 'frizz:rewrite', text }, claudeTab, deps(ready, () => { throw new Error('boom ' + KEY) }))
  assert.deepEqual(reply, { ok: false, code: 'failed' })
})

test('a newer request from the same tab cancels the older one; another tab is left alone', async () => {
  const signals = []
  const d = deps(ready, (conn, t, lang, signal) => new Promise((resolve, reject) => {
    signals.push(signal)
    signal.addEventListener('abort', () => reject(new AiError('aborted')))
    if (t.endsWith('LAST') || t.endsWith('OTHER')) resolve({ kind: 'keep' })
  }))
  const first = handle({ type: 'frizz:rewrite', text }, claudeTab, d)
  await new Promise((r) => setTimeout(r, 5))
  const second = handle({ type: 'frizz:rewrite', text: text + ' LAST' }, claudeTab, d)
  assert.deepEqual(await first, { ok: false, code: 'aborted' })
  assert.equal((await second).ok, true)
  const third = handle({ type: 'frizz:rewrite', text }, claudeTab, d) // stays pending
  await new Promise((r) => setTimeout(r, 5))
  const otherTab = handle({ type: 'frizz:rewrite', text: text + ' OTHER' }, { tabId: 99, url: 'https://claude.ai/' }, d)
  assert.equal((await otherTab).ok, true)
  assert.equal(signals[2].aborted, false, 'the other tab did not cancel this tab\'s request')
  handle({ type: 'frizz:rewrite', text: text + ' LAST' }, claudeTab, d)
  assert.deepEqual(await third, { ok: false, code: 'aborted' })
})

test('the activity log: every step of a rewrite is a line, with codes and the provider\'s words, never the prompt or the key', async () => {
  const d = deps(ready, async () => ({ kind: 'rewrite', text: 'What is the capital of France?', note: 'x' }))
  await handle({ type: 'frizz:rewrite', text }, claudeTab, d)
  assert.deepEqual(d.events.map((e) => e.step), ['sent', 'rewrite'])
  assert.match(d.events[0].detail, /anthropic \/ claude-haiku-5-5/)
  const bad = deps(ready, async () => { throw new AiError('key', `HTTP 401: invalid x-api-key ${KEY}`) })
  await handle({ type: 'frizz:rewrite', text }, claudeTab, bad)
  assert.deepEqual(bad.events.map((e) => e.step), ['sent', 'error'])
  assert.match(bad.events[1].detail, /key — HTTP 401: invalid x-api-key/)
  const keep = deps(ready)
  await handle({ type: 'frizz:rewrite', text }, claudeTab, keep)
  assert.equal(keep.events[1].step, 'keep')
  const short = deps(ready)
  await handle({ type: 'frizz:rewrite', text: 'hi there' }, claudeTab, short)
  assert.deepEqual(short.events.map((e) => [e.step, e.detail]), [['skip', 'short']])
  const off = deps({ ...ready, sites: { claude: false } })
  await handle({ type: 'frizz:rewrite', text }, claudeTab, off)
  assert.equal(off.events[0].step, 'off')
  for (const d2 of [d, bad, keep, short, off]) assert.doesNotMatch(JSON.stringify(d2.events), new RegExp(`${KEY}|capitol`), 'no key, no prompt text')
})

test('a content script may add lines to the log: known steps only, short details, the site named by the sender', async () => {
  const d = deps(ready)
  await handle({ type: 'frizz:diag', step: 'editor', detail: 'div#prompt-textarea 700x28, known selector' }, claudeTab, d)
  await handle({ type: 'frizz:diag', step: 'drop-table', detail: 'x' }, claudeTab, d)
  await handle({ type: 'frizz:diag', step: 'skip', detail: 'y'.repeat(5000) }, claudeTab, d)
  await handle({ type: 'frizz:diag', step: 'skip' }, { tabId: 1, url: 'https://evil.example/' }, d)
  assert.deepEqual(d.events.map((e) => [e.host, e.step]), [['claude', 'editor'], ['claude', 'skip']])
  assert.equal(d.events[1].detail.length, 200)
  assert.equal(d.calls.length, 0)
})

test('the settings page\'s Test uses the SAVED setup and says exactly what came back or what the provider said', async () => {
  const ok = deps({ ...ready, efforts: { 'anthropic:claude-haiku-5-5': 'low' } }, async () => ({ kind: 'rewrite', text: 'What is the capital of France?', note: '' }))
  const good = await handleTest('wat is the capitol', ok)
  assert.equal(good.ok, true)
  assert.equal(good.kind, 'rewrite')
  assert.equal(good.model, 'claude-haiku-5-5')
  assert.equal(ok.calls[0].conn.effort, 'low')
  const none = await handleTest('x', deps({}))
  assert.deepEqual([none.ok, none.code], [false, 'unconfigured'])
  const billing = await handleTest('x', deps(ready, async () => { throw new AiError('billing', `HTTP 400: credit balance is too low ${KEY}`) }))
  assert.deepEqual([billing.ok, billing.code], [false, 'billing'])
  assert.match(billing.detail, /credit balance is too low/)
  assert.doesNotMatch(JSON.stringify(billing), /SECRET/, 'the key never comes back')
})
