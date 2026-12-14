/**
 * Reading and replacing the text of a chat box so the SITE notices: its framework (React, ProseMirror, Lexical, Quill,
 * Slate…) keeps its own copy of the text and only changes it from events it hears, so setting `.value` or `.textContent`
 * leaves the send button off and the old text coming back. Strategy, from the one that every editor accepts to the last resort:
 *
 *  - `<textarea>` (React-controlled on most sites): select all, then the browser's own `insertText` editing command, which
 *    fires the real `beforeinput` / `input` events (and joins the undo stack). If the value did not change, the native
 *    value setter + an `input` event, which is what React's value tracker watches.
 *  - contenteditable (ProseMirror, Lexical, Quill, Slate): select all, then a `paste` event carrying text/plain, which
 *    every one of these editors handles itself (newlines become paragraphs the way the editor does them); if no handler
 *    took it, `insertText` per line with `insertParagraph` between lines.
 *  - After each try the box is read back: only a text that really is there counts. If nothing worked the box is put back
 *    as it was and the result says so (the caller copies the text to the clipboard instead).
 *
 * Browser-only (selection, execCommand, DataTransfer); `readText` is pure DOM and also runs in linkedom for the tests.
 */

const BLOCK = new Set(['P', 'DIV', 'LI', 'UL', 'OL', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'PRE', 'BLOCKQUOTE', 'TABLE', 'TR', 'SECTION', 'ARTICLE'])
const SKIP = new Set(['STYLE', 'SCRIPT'])

const isElement = (n: Node): n is Element => n.nodeType === 1
const isBlock = (n: Node): boolean => isElement(n) && BLOCK.has(n.tagName)

/** Text of inline nodes; `<br>` is a line break, except the one a browser or editor keeps at the end of a line to hold it open */
function inlineText(nodes: Node[]): string {
  const meaningful = nodes.filter((n) => !(n.nodeType === 3 && (n.nodeValue ?? '') === ''))
  const last = meaningful[meaningful.length - 1]
  let out = ''
  for (const n of nodes) {
    if (n.nodeType === 3) out += n.nodeValue ?? ''
    else if (isElement(n)) {
      if (n.tagName === 'BR') out += n === last ? '' : '\n'
      else if (!SKIP.has(n.tagName)) out += inlineText(Array.from(n.childNodes))
    }
  }
  return out
}

/** The lines of a block: its inline text split at line breaks, or the lines of each child block in turn */
function lines(host: Element): string[] {
  const kids = Array.from(host.childNodes)
  if (!kids.some(isBlock)) return inlineText(kids).split('\n')
  const out: string[] = []
  let run: Node[] = []
  const flush = () => {
    if (run.length && inlineText(run).trim() !== '') out.push(...inlineText(run).split('\n'))
    run = []
  }
  for (const kid of kids) {
    if (isBlock(kid)) {
      flush()
      out.push(...lines(kid as Element))
    } else run.push(kid)
  }
  flush()
  return out
}

const clean = (s: string) => s.replace(/\r\n/g, '\n').replace(/[​-‍﻿]/g, '').replace(/ /g, ' ')

/** What the person sees typed in the box: a textarea's value, or an editor's paragraphs as lines (an empty editor's
 *  placeholder paragraph and trailing `<br>` are not text) */
export function readText(el: Element): string {
  if (el.tagName === 'TEXTAREA') return clean((el as HTMLTextAreaElement).value)
  return clean(lines(el).join('\n'))
}

/** Same text, ignoring what editors change freely: line-end spaces, blank edges, nbsp */
export const sameText = (a: string, b: string): boolean => {
  const norm = (s: string) => clean(s).replace(/[ \t]+\n/g, '\n').trim()
  return norm(a) === norm(b)
}

export interface InsertResult {
  ok: boolean
  method: 'exec' | 'setter' | 'paste' | 'lines' | 'none'
}

const tick = (ms = 30) => new Promise<void>((resolve) => setTimeout(resolve, ms))

function selectAll(el: HTMLElement): void {
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
    el.setSelectionRange(0, el.value.length)
    return
  }
  const selection = el.ownerDocument.defaultView?.getSelection()
  if (!selection) return
  const range = el.ownerDocument.createRange()
  range.selectNodeContents(el)
  selection.removeAllRanges()
  selection.addRange(range)
}

/** Editors with their own selection model (Lexical, Slate) learn of a new DOM selection from the async `selectionchange`:
 *  an edit made before they have heard of it lands at the OLD caret instead of replacing everything. Wait for it, then one
 *  more task so the handlers of the editors (registered before ours, so they run first) have finished. */
function selectionSettled(el: HTMLElement, ms = 80): Promise<void> {
  return new Promise((resolve) => {
    const doc = el.ownerDocument
    const finish = () => {
      doc.removeEventListener('selectionchange', onChange)
      resolve()
    }
    const onChange = () => setTimeout(finish, 0)
    doc.addEventListener('selectionchange', onChange, { once: true })
    setTimeout(finish, ms) // the selection may already have been this one: no event then
  })
}

async function intoTextarea(el: HTMLTextAreaElement, text: string): Promise<InsertResult> {
  selectAll(el)
  if (document.execCommand('insertText', false, text) && sameText(el.value, text)) return { ok: true, method: 'exec' }
  // The native setter bypasses the instance's own `value` property, which React's tracker wraps; the `input` event then
  // looks like a change the user made
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set
  if (setter) setter.call(el, text)
  else el.value = text
  el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertReplacementText', data: text }))
  await tick()
  return { ok: sameText(el.value, text), method: 'setter' }
}

async function intoEditable(el: HTMLElement, text: string): Promise<InsertResult> {
  selectAll(el)
  await selectionSettled(el)
  const data = new DataTransfer()
  data.setData('text/plain', text)
  const paste = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })
  el.dispatchEvent(paste)
  if (paste.defaultPrevented) {
    await tick() // Lexical and Quill commit on a microtask / timer
    if (sameText(readText(el), text)) return { ok: true, method: 'paste' }
  }
  selectAll(el)
  await selectionSettled(el)
  const [first = '', ...rest] = text.split('\n')
  document.execCommand('insertText', false, first)
  for (const line of rest) {
    await tick(0) // an editor commits each edit in a microtask: let it, before the next one reads its selection
    document.execCommand('insertParagraph')
    await tick(0)
    if (line) document.execCommand('insertText', false, line)
  }
  await tick()
  return { ok: sameText(readText(el), text), method: 'lines' }
}

async function attempt(el: HTMLElement, text: string): Promise<InsertResult> {
  el.focus()
  return el instanceof HTMLTextAreaElement ? intoTextarea(el, text) : intoEditable(el, text)
}

/** Replace the whole text of the box, the way the person typing it would have. If the site did not take it the box is put back. */
export async function replaceText(el: HTMLElement, text: string): Promise<InsertResult> {
  const before = readText(el)
  const result = await attempt(el, text)
  if (result.ok) return result
  if (!sameText(readText(el), before)) await attempt(el, before)
  return { ok: false, method: 'none' }
}
