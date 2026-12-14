// Site detection: which hosts Frizz runs on (never an impostor), and which elements count as the prompt box.
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { parseHTML } = require('linkedom')
const { load } = require('./load.cjs')
const { SITES, siteForHost, siteForUrl, isPromptEditor, isEditable, matchPatterns } = load('src/lib/sites.ts')

const doc = (html) => parseHTML(`<!doctype html><html><body>${html}</body></html>`).document
const big = { width: 700, height: 60 }
const small = { width: 120, height: 20 }

test('every popular AI site is known, by every host it uses', () => {
  const expected = {
    'chatgpt.com': 'chatgpt', 'chat.openai.com': 'chatgpt', 'claude.ai': 'claude', 'gemini.google.com': 'gemini',
    'www.perplexity.ai': 'perplexity', 'perplexity.ai': 'perplexity', 'copilot.microsoft.com': 'copilot', 'grok.com': 'grok',
    'chat.deepseek.com': 'deepseek', 'chat.mistral.ai': 'mistral', 'poe.com': 'poe', 'www.meta.ai': 'meta', 'chat.qwen.ai': 'qwen', 'www.kimi.com': 'kimi',
  }
  for (const [host, id] of Object.entries(expected)) assert.equal(siteForHost(host)?.id, id, host)
  assert.ok(SITES.length >= 12)
})

test('host matching is exact: look-alikes, other subdomains and ordinary sites are not AI sites', () => {
  for (const host of ['chatgpt.com.evil.example', 'evilchatgpt.com', 'notclaude.ai', 'api.claude.ai', 'example.com', 'google.com', 'x.com', 'localhost', '']) {
    assert.equal(siteForHost(host), undefined, host)
  }
})

test('host matching ignores case and a trailing dot', () => {
  assert.equal(siteForHost('ChatGPT.com')?.id, 'chatgpt')
  assert.equal(siteForHost('claude.ai.')?.id, 'claude')
})

test('an address (a message sender) must be https on a listed host', () => {
  assert.equal(siteForUrl('https://claude.ai/chat/abc?x=1')?.id, 'claude')
  assert.equal(siteForUrl('http://claude.ai/'), undefined)
  assert.equal(siteForUrl('https://claude.ai.evil.example/'), undefined)
  assert.equal(siteForUrl('https://evil.example/?next=https://claude.ai/'), undefined)
  assert.equal(siteForUrl('chrome-extension://abc/options.html'), undefined)
  assert.equal(siteForUrl(undefined), undefined)
  assert.equal(siteForUrl('not a url'), undefined)
})

test('match patterns are one https pattern per host', () => {
  const patterns = matchPatterns()
  assert.ok(patterns.includes('https://chatgpt.com/*'))
  assert.equal(patterns.length, SITES.reduce((n, s) => n + s.hosts.length, 0))
  assert.ok(patterns.every((p) => /^https:\/\/[a-z.]+\/\*$/.test(p)))
})

test('what counts as editable: textarea and contenteditable, never an input or a read-only box', () => {
  const d = doc(`<textarea id="a"></textarea><textarea id="b" readonly></textarea><div id="c" contenteditable="true"></div>
    <div id="d" contenteditable></div><div id="e" contenteditable="plaintext-only"></div><div id="f" contenteditable="false"></div>
    <input id="g" type="text"><div id="h"></div>`)
  const yes = (id) => isEditable(d.getElementById(id))
  assert.deepEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map(yes), [true, false, true, true, true, false, false, false])
})

test('the known composers of each site are recognised even when layout says nothing', () => {
  const cases = [
    ['chatgpt', '<div id="prompt-textarea" class="ProseMirror" contenteditable="true"></div>'],
    ['claude', '<div class="ProseMirror" contenteditable="true"></div>'],
    ['gemini', '<rich-textarea><div class="ql-editor" contenteditable="true"></div></rich-textarea>'],
    ['copilot', '<textarea id="userInput"></textarea>'],
    ['deepseek', '<textarea id="chat-input"></textarea>'],
    ['perplexity', '<div id="ask-input" contenteditable="true" role="textbox"></div>'],
  ]
  for (const [id, html] of cases) {
    const d = doc(html)
    const el = d.querySelector('textarea, [contenteditable]')
    const site = SITES.find((s) => s.id === id)
    assert.equal(isPromptEditor(site, el, small), true, id)
  }
})

test('an unlisted editable counts only when it is big enough to be the composer (the site may have changed)', () => {
  const d = doc('<textarea id="x" placeholder="Message"></textarea>')
  const el = d.getElementById('x')
  const site = siteForHost('poe.com')
  assert.equal(isPromptEditor(site, el, big), true)
  assert.equal(isPromptEditor(site, el, small), false, 'a small title / rename field is not a prompt')
})

test('search boxes, password fields and Frizz\'s own elements are never prompts', () => {
  const d = doc(`<div role="search"><textarea id="a"></textarea></div><textarea id="b" aria-label="Search chats"></textarea>
    <textarea id="c" type="password"></textarea><div data-frizz><textarea id="d"></textarea></div>`)
  const site = siteForHost('chatgpt.com')
  for (const id of ['a', 'b', 'c', 'd']) assert.equal(isPromptEditor(site, d.getElementById(id), big), false, id)
})

test('"Ask" boxes whose placeholder mentions search are still prompts (Perplexity)', () => {
  const d = doc('<textarea id="x" placeholder="Ask anything. Search the web"></textarea>')
  assert.equal(isPromptEditor(siteForHost('www.perplexity.ai'), d.getElementById('x'), big), true)
})
