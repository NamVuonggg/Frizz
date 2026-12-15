// The activity log's rules (src/lib/diag.ts): known steps only, short details, a cap, and a scrub for keys. And the reason a
// box is NOT taken for a prompt box (sites.ts rejectReason), which is what the log shows for a site whose composer changed.
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { parseHTML } = require('linkedom')
const { load } = require('./load.cjs')
const { cleanEvent, append, scrub, DIAG_MAX, DIAG_STEPS } = load('src/lib/diag.ts')
const { SITES, rejectReason, isPromptEditor } = load('src/lib/sites.ts')

test('a line needs a known step; the detail is one short line', () => {
  assert.deepEqual(cleanEvent({ step: 'sent', detail: 'a\n  b' }, 'claude', 5), { at: 5, host: 'claude', step: 'sent', detail: 'a b' })
  assert.equal(cleanEvent({ step: 'rm -rf' }, 'claude'), null)
  assert.equal(cleanEvent(null, 'claude'), null)
  assert.equal(cleanEvent({ step: 'skip', detail: 'x'.repeat(999) }, 'claude').detail.length, 200)
  assert.equal(cleanEvent({ step: 'skip', detail: 42 }, 'claude').detail, '')
  assert.ok(DIAG_STEPS.includes('attached') && DIAG_STEPS.includes('error'))
})

test('the log keeps the newest lines only, and survives a damaged value', () => {
  let list = []
  for (let i = 0; i < DIAG_MAX + 20; i++) list = append(list, { at: i, host: 'h', step: 'skip', detail: '' })
  assert.equal(list.length, DIAG_MAX)
  assert.equal(list.at(-1).at, DIAG_MAX + 19)
  assert.equal(list[0].at, 20)
  assert.deepEqual(append('junk', { at: 1, host: 'h', step: 'skip', detail: '' }).length, 1)
})

test('a key a provider echoed back is scrubbed from what is logged', () => {
  assert.equal(scrub('invalid key sk-ant-SECRET-123456 for you', 'sk-ant-SECRET-123456'), 'invalid key … for you')
  assert.equal(scrub('short', 'abc'), 'short', 'a short "secret" is not worth replacing everywhere')
})

test('why a box is not a prompt box: the log can name it', () => {
  const { document } = parseHTML('<html><body><textarea id="a" readonly></textarea><div id="b" contenteditable="true"></div><div id="c" contenteditable="true" role="search"></div><div id="d"></div><div id="e" class="ProseMirror" contenteditable="true"></div></body></html>')
  const claude = SITES.find((s) => s.id === 'claude')
  const el = (id) => document.getElementById(id)
  assert.equal(rejectReason(claude, el('a'), { width: 500, height: 50 }), 'not-editable')
  assert.equal(rejectReason(claude, el('d'), { width: 500, height: 50 }), 'not-editable')
  assert.equal(rejectReason(claude, el('b'), { width: 100, height: 20 }), 'too-small 100x20')
  assert.equal(rejectReason(claude, el('b'), { width: 500, height: 40 }), null, 'a big editable box on a listed host is the composer')
  assert.equal(rejectReason(claude, el('e'), { width: 10, height: 10 }), null, 'a known selector wins over size')
  assert.equal(isPromptEditor(claude, el('e'), { width: 10, height: 10 }), true)
  assert.equal(isPromptEditor(claude, el('b'), { width: 100, height: 20 }), false)
})
