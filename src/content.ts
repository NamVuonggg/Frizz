import { SuggestionBox } from './lib/box'
import { copyText } from './lib/clipboard'
import { readText, replaceText, sameText } from './lib/insert'
import type { Message, RewriteReply, StateReply } from './lib/messages'
import { LIMITS, checkable } from './lib/rewrite'
import type { UiLanguage } from './lib/settings'
import { rejectReason, siteForHost } from './lib/sites'
import { tr as translate } from './lib/tr'

/**
 * The content script (built alone as an IIFE, `vite.content.config.ts`: content scripts cannot be ES modules). It sees the
 * prompt box, decides WHEN to look at it, and shows the suggestion; it never holds a key or a setting. Everything that
 * needs them (is this site on, the rewrite call) is a message to the service worker (`lib/messages.ts`).
 *
 * When it looks (see README, "When Frizz calls the API"): after the person STOPS typing for `LIMITS.pauseMs`, never per
 * keystroke; only text that is long enough (`checkable`); each distinct text once (the answer is remembered, so coming back
 * to a text costs nothing); a newer keystroke cancels the request in flight (the worker aborts the call) and drops its answer.
 *
 * Closing a suggestion (X, Escape, Undo) silences THAT text only: the next pause on different text suggests again. What
 * was looked at and closed is forgotten when the box is emptied (sent, cleared), the page's address changes (new chat),
 * or the composer element is replaced by the site.
 */

const site = siteForHost(location.hostname)

const attached = globalThis as { __frizz?: boolean }

if (site && window.top === window && !attached.__frizz) { // not twice: the worker also injects this script into tabs that were open before Frizz
  attached.__frizz = true
  void (async () => {
    try { await chrome.runtime.sendMessage({ type: 'frizz:diag', step: 'attached', detail: 'the content script is running on this page' }) } catch { /* the extension was reloaded */ }
  })()
  let editor: HTMLElement | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let watcher: ReturnType<typeof setInterval> | undefined
  let seq = 0 // grows on every edit: an answer that left before the last edit is stale
  let composing = false // an IME (Vietnamese Telex, Japanese…) is mid-word
  /** Texts already looked at (squashed): what the model suggested for each, or null for "nothing to suggest". An answer is paid for once. */
  const looked = new Map<string, { text: string; note: string } | null>()
  /** Texts whose suggestion the person closed (X, Escape, Undo): not suggested again for exactly that text */
  const dismissed = new Set<string>()
  const keyOf = (text: string): string => text.replace(/\s+/g, ' ').trim()
  let inflight = false // a rewrite request is out: typing on cancels it
  let lastInputAt = 0
  let route = location.href
  let busy = false // our own insertion is writing: its input events are not the person typing
  let quietUntil = 0
  let shown: { kind: 'suggestion' | 'inserted'; text: string } | null = null
  let pending: { original: string; rewrite: string } | null = null
  let applied: { original: string; rewrite: string } | null = null
  let state: StateReply | null = null
  let stateAt = 0
  let lang: UiLanguage = 'en'
  let errors = 0
  let pausedUntil = 0
  let nagged = false
  const errorShownAt = new Map<string, number>()

  const tr = (key: string, params?: Record<string, string>) => translate(lang, key, params)

  /** One line in the activity log (settings page): a step and a short detail, never the prompt. The same line twice within 20 s is said once. */
  const said = new Map<string, number>()
  function log(step: string, detail = ''): void {
    const line = `${step}|${detail}`
    if (Date.now() - (said.get(line) ?? 0) < 20_000) return
    said.set(line, Date.now())
    void send({ type: 'frizz:diag', step, detail })
  }

  async function send<R>(message: Message | { type: 'frizz:options' }): Promise<R | null> {
    try {
      if (!chrome.runtime?.id) return null // the extension was reloaded under this page
      return (await chrome.runtime.sendMessage(message)) as R | null
    } catch {
      return null
    }
  }

  async function getState(fresh = false): Promise<StateReply | null> {
    if (!fresh && state && Date.now() - stateAt < 5000) return state
    const reply = await send<StateReply>({ type: 'frizz:state' })
    if (reply?.ok) {
      state = reply
      stateAt = Date.now()
      lang = reply.lang
      box.lang = lang
    }
    return state
  }

  const box = new SuggestionBox({
    onAccept: () => void accept(),
    onDismiss: () => dismiss(),
    onUndo: () => void undo(),
    onSettings: () => void send({ type: 'frizz:options' }),
  })

  function hideBox(): void {
    box.hide()
    shown = null
    pending = null
    clearInterval(watcher)
  }

  /** While the box is up: gone as soon as the text under it is not the text it was made for (sent, cleared, edited) */
  function watch(): void {
    clearInterval(watcher)
    watcher = setInterval(() => {
      if (!box.visible || !shown) return hideBox()
      if (!editor?.isConnected || !sameText(readText(editor), shown.text)) return hideBox()
      box.place()
    }, 500)
  }

  /** The person closed the suggestion: this exact text is not suggested again, any other text is */
  function dismiss(): void {
    if (shown?.kind === 'suggestion') dismissed.add(keyOf(shown.text))
    hideBox()
  }

  /** A new conversation, a sent message, a replaced composer: nothing remembered about the old text applies */
  function forget(why: string): void {
    clearTimeout(timer)
    seq++
    cancelInflight()
    if (looked.size || dismissed.size || box.visible) log('reset', why)
    looked.clear()
    dismissed.clear()
    hideBox()
  }

  function cancelInflight(): void {
    if (!inflight) return
    inflight = false
    void send({ type: 'frizz:cancel' })
  }

  const remember = (key: string, rewrite: { text: string; note: string } | null): void => {
    looked.set(key, rewrite)
    if (looked.size > 30) looked.delete(looked.keys().next().value as string)
  }

  function present(el: HTMLElement, text: string, rewrite: { text: string; note: string }, fromMemory: boolean): void {
    pending = { original: text, rewrite: rewrite.text }
    shown = { kind: 'suggestion', text }
    box.showSuggestion(el, rewrite)
    log('shown', `${rewrite.text.length} chars, ${lastInputAt ? Date.now() - lastInputAt : 0} ms after the last keystroke${fromMemory ? ', from memory' : ''}`)
    watch()
  }

  /** Every 0.6 s while a composer is known: the page moved on (new chat, message sent, composer replaced) → forget */
  setInterval(() => {
    if (!editor) return
    if (location.href !== route) {
      route = location.href
      return forget('the page address changed (new chat)')
    }
    if (!editor.isConnected) {
      editor = null
      return forget('the composer was replaced by the site')
    }
    if ((looked.size || dismissed.size || box.visible) && !readText(editor).trim()) forget('the box was emptied (sent or cleared)')
  }, 600)

  async function accept(): Promise<void> {
    const el = editor
    const p = pending
    if (!el || !p) return
    busy = true
    let result
    try {
      result = await replaceText(el, p.rewrite)
    } finally {
      busy = false
      quietUntil = Date.now() + 200
    }
    shown = null
    pending = null
    if (result.ok) {
      applied = p
      remember(keyOf(p.rewrite), null) // the text Frizz just wrote is not suggested on again
      shown = { kind: 'inserted', text: p.rewrite }
      box.showInserted(el)
      log('inserted', 'the editor took the new text')
      watch()
      return
    }
    log('insertFailed', 'the editor did not take the text: copied to the clipboard instead')
    hideBox()
    const copied = await copyText(p.rewrite)
    box.showNotice(el, tr(copied ? 'box.copied' : 'box.cannotInsert'), undefined, 10_000)
  }

  async function undo(): Promise<void> {
    const el = editor
    const a = applied
    hideBox()
    if (!el || !a || !sameText(readText(el), a.rewrite)) return // edited since: Undo would throw their edits away
    busy = true
    try {
      const result = await replaceText(el, a.original)
      if (result.ok) {
        dismissed.add(keyOf(a.original)) // Undo says "no thanks" to this text
        applied = null
        box.showNotice(el, tr('box.undone'), undefined, 3500)
        log('undone', 'the original text is back')
      }
    } finally {
      busy = false
      quietUntil = Date.now() + 200
    }
  }

  function resolveEditor(e: Event): HTMLElement | null {
    const target = (e.composedPath()[0] ?? e.target) as unknown
    if (!(target instanceof Element) || box.contains(target)) return null
    const host = target.closest<HTMLElement>('textarea, [contenteditable]')
    if (!host) return null
    const r = host.getBoundingClientRect()
    const why = rejectReason(site!, host, { width: r.width, height: r.height })
    if (why === 'frizz') return null
    if (why) {
      log('ignored', `${host.tagName.toLowerCase()}${host.id ? `#${host.id}` : ''}: ${why}`)
      return null
    }
    return host
  }

  function edited(): void {
    clearTimeout(timer)
    seq++
    lastInputAt = Date.now()
    cancelInflight() // the answer to the old text would be dropped anyway: stop paying for it
    if (box.visible) hideBox() // the text moved on: a suggestion for the old one is stale
    if (composing) return
    timer = setTimeout(() => void look(), LIMITS.pauseMs)
  }

  function showError(el: HTMLElement, code: string): void {
    if (code === 'aborted') return // a newer request replaced this one: not a failure
    errors++
    if (errors >= 3) pausedUntil = Date.now() + 60_000 // a broken key or model is not retried on every pause
    if (Date.now() - (errorShownAt.get(code) ?? 0) < 30_000) return
    errorShownAt.set(code, Date.now())
    const known = ['key', 'model', 'network', 'rate', 'timeout', 'refused', 'billing', 'failed']
    const message = tr(`err.${known.includes(code) ? code : 'failed'}`)
    box.showNotice(el, message, code === 'key' || code === 'model' || code === 'network' || code === 'billing' ? { label: tr('box.openSettings'), run: () => void send({ type: 'frizz:options' }) } : undefined, 9000)
  }

  async function look(): Promise<void> {
    const el = editor
    if (!el?.isConnected) return
    const text = readText(el)
    if (!text.trim()) return forget('the box was emptied (sent or cleared)')
    const check = checkable(text)
    if (!check.ok) return log('skip', `${check.reason}: ${text.trim().length} chars`)
    const key = keyOf(text)
    if (dismissed.has(key)) return log('skip', 'you closed the suggestion for this exact text')
    if (looked.has(key)) {
      const kept = looked.get(key)
      if (kept) return present(el, text, kept, true)
      return log('skip', 'this text was already looked at: nothing to suggest')
    }
    if (Date.now() < pausedUntil) return log('skip', 'paused for a minute after 3 errors in a row')
    void getState() // keeps the language of the box's notes current
    const mine = ++seq
    inflight = true
    const reply = await send<RewriteReply>({ type: 'frizz:rewrite', text })
    if (mine === seq) inflight = false
    if (!reply) return log('error', 'no answer from the extension: reload this tab')
    if (reply.ok) remember(key, reply.rewrite) // paid for: kept even when the person has typed on since
    if (mine !== seq || !el.isConnected || !sameText(readText(el), text)) return log('skip', 'typed on or sent while waiting: the answer was not shown') // stale
    if (!reply.ok) {
      if (reply.code === 'off') state = null
      else if (reply.code === 'unconfigured') {
        state = null
        if (!nagged) {
          nagged = true
          box.showNotice(el, tr('box.unconfigured'), { label: tr('box.openSettings'), run: () => void send({ type: 'frizz:options' }) }, 12_000)
        }
      } else if (reply.code !== 'skip') showError(el, reply.code)
      return
    }
    errors = 0
    if (!reply.rewrite) return // already a good prompt: say nothing
    present(el, text, reply.rewrite, false)
  }

  document.addEventListener('input', (e) => {
    if (busy || Date.now() < quietUntil) return
    const el = resolveEditor(e)
    if (!el) return
    if (el !== editor) {
      const r = el.getBoundingClientRect()
      log('editor', `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''} ${Math.round(r.width)}x${Math.round(r.height)}, ${site!.editors.some((q) => el.matches(q)) ? 'known selector' : 'recognised by its size'}`)
      editor = el
      forget('another composer')
    }
    edited()
  }, true)

  document.addEventListener('compositionstart', () => {
    composing = true
    clearTimeout(timer)
  }, true)
  document.addEventListener('compositionend', (e) => {
    composing = false
    if (resolveEditor(e) && editor) edited()
  }, true)

  document.addEventListener('focusin', (e) => {
    const el = resolveEditor(e)
    if (!el) return
    void getState(true) // the settings may have changed since the page loaded
    if (el === editor && !box.visible) { // back in the box after a click elsewhere hid the suggestion: still the same text → show it again, no new call
      const text = readText(el)
      const kept = looked.get(keyOf(text))
      if (kept && !dismissed.has(keyOf(text)) && checkable(text).ok) present(el, text, kept, true)
    }
  }, true)

  document.addEventListener('focusout', (e) => {
    const next = (e as FocusEvent).relatedTarget
    if (box.visible && resolveEditor(e) === editor && !box.contains(next)) hideBox()
  }, true)

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && shown?.kind === 'suggestion') dismiss()
  }, true)

  let frame = 0
  const reposition = () => {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => box.place())
  }
  addEventListener('scroll', reposition, { capture: true, passive: true })
  addEventListener('resize', reposition)
}
