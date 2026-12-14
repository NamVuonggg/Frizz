// Reading the text out of a chat box (src/lib/insert.ts readText / sameText) from the DOM shapes the sites' editors
// produce. Writing into a box needs a real browser: tests/editors.browser.test.cjs does that with the real editors.
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { parseHTML } = require('linkedom')
const { load } = require('./load.cjs')
const { readText, sameText } = load('src/lib/insert.ts')

const el = (html) => parseHTML(`<!doctype html><html><body>${html}</body></html>`).document.body.firstElementChild

test('a textarea is its value', () => {
  const t = el('<textarea>line one\r\nline two</textarea>')
  assert.equal(readText(t), 'line one\nline two')
})

test('ProseMirror (ChatGPT, Claude, Le Chat): paragraphs are lines; an empty editor is empty', () => {
  assert.equal(readText(el('<div class="ProseMirror" contenteditable="true"><p>Hello</p><p>World</p></div>')), 'Hello\nWorld')
  assert.equal(readText(el('<div class="ProseMirror" contenteditable="true"><p data-placeholder="Message ChatGPT" class="placeholder"><br class="ProseMirror-trailingBreak"></p></div>')), '')
  assert.equal(readText(el('<div contenteditable="true"><p>a</p><p><br></p><p>b</p></div>')), 'a\n\nb', 'an empty paragraph is an empty line')
  assert.equal(readText(el('<div contenteditable="true"><p>one<br>two</p></div>')), 'one\ntwo', 'a hard break is a line break')
  assert.equal(readText(el('<div contenteditable="true"><p>text<br class="ProseMirror-trailingBreak"></p></div>')), 'text', 'the trailing break only holds the line open')
})

test('Quill (Gemini): the same shape with ql-blank', () => {
  assert.equal(readText(el('<div class="ql-editor ql-blank" contenteditable="true" data-placeholder="Ask Gemini"><p><br></p></div>')), '')
  assert.equal(readText(el('<div class="ql-editor" contenteditable="true"><p>One</p><p><br></p><p>Two</p></div>')), 'One\n\nTwo')
})

test('Lexical (Perplexity): spans inside paragraphs, breaks as <br>', () => {
  assert.equal(readText(el('<div contenteditable="true" role="textbox"><p dir="ltr"><span data-lexical-text="true">Hi there</span></p></div>')), 'Hi there')
  assert.equal(readText(el('<div contenteditable="true"><p><span data-lexical-text="true">a</span><br><span data-lexical-text="true">b</span></p></div>')), 'a\nb')
})

test('Slate-like nesting and the divs a plain contenteditable makes', () => {
  assert.equal(readText(el('<div contenteditable="true"><div><div><span>line1</span></div><div><span>line2</span></div></div></div>')), 'line1\nline2')
  assert.equal(readText(el('<div contenteditable="true">first<div>second</div><div><br></div><div>fourth</div></div>')), 'first\nsecond\n\nfourth')
})

test('zero-width characters and non-breaking spaces are not text', () => {
  assert.equal(readText(el('<div contenteditable="true"><p>a​b c﻿</p></div>')), 'ab c')
  assert.equal(readText(el('<div contenteditable="true"><p>​</p></div>')), '')
})

test('same text, ignoring what editors change freely', () => {
  assert.equal(sameText('a b\nc', 'a b \nc\n'), true)
  assert.equal(sameText('a b', 'a b'), true)
  assert.equal(sameText('a b', 'a  b'), false, 'inner spacing is content')
  assert.equal(sameText('a', 'b'), false)
})
