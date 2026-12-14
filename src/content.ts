import { SuggestionBox } from './lib/box'
import { copyText } from './lib/clipboard'
import { readText, replaceText, sameText } from './lib/insert'
import type { Message, RewriteReply, StateReply } from './lib/messages'
import { LIMITS, checkable } from './lib/rewrite'
import type { UiLanguage } from './lib/settings'
import { isPromptEditor, siteForHost } from './lib/sites'
import { tr as translate } from './lib/tr'

/**
 * The content script (built alone as an IIFE, `vite.content.config.ts`: content scripts cannot be ES modules). It sees the
 * prompt box, decides WHEN to look at it, and shows the suggestion; it never holds a key or a setting. Everything that
 * needs them (is this site on, the rewrite call) is a message to the service worker (`lib/messages.ts`).
 *
 * When it looks (see README, "When Frizz calls the API"): after the person STOPS typing for `LIMITS.pauseMs`, never per
 * keystroke; only text that is long enough (`checkable`); each distinct text once; a newer keystroke cancels the request
 * in flight and drops its answer; after Dismiss or Undo, not again until the box has been emptied (sent or cleared).
 */

const site = siteForHost(location.hostname)

if (site && window.top === window) {
  let editor: HTMLElement | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let watcher: ReturnType<typeof setInterval> | undefined
  let seq = 0 // grows on every edit: an answer that left before the last edit is stale
  let composing = false // an IME (Vietnamese Telex, Japanese…) is mid-word
  let lastChecked = ''
  let silenced = false // dismissed / undone: quiet until the box is emptied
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

  function dismiss(): void {
    silenced = true
    hideBox()
  }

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
      lastChecked = p.rewrite
      shown = { kind: 'inserted', text: p.rewrite }
      box.showInserted(el)
      watch()
      return
    }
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
        lastChecked = a.original
        silenced = true
        applied = null
        box.showNotice(el, tr('box.undone'), undefined, 3500)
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
    return isPromptEditor(site!, host, { width: r.width, height: r.height }) ? host : null
  }

  function edited(): void {
    clearTimeout(timer)
    seq++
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
    const known = ['key', 'model', 'network', 'rate', 'timeout', 'refused', 'failed']
    const message = tr(`err.${known.includes(code) ? code : 'failed'}`)
    box.showNotice(el, message, code === 'key' || code === 'model' || code === 'network' ? { label: tr('box.openSettings'), run: () => void send({ type: 'frizz:options' }) } : undefined, 9000)
  }

  async function look(): Promise<void> {
    const el = editor
    if (!el?.isConnected) return
    const text = readText(el)
    if (!text.trim()) {
      silenced = false
      lastChecked = ''
      return
    }
    if (silenced || sameText(text, lastChecked) || Date.now() < pausedUntil || !checkable(text).ok) return
    const st = await getState(true)
    if (!st?.on) return
    if (!st.configured) {
      if (!nagged) {
        nagged = true
        box.showNotice(el, tr('box.unconfigured'), { label: tr('box.openSettings'), run: () => void send({ type: 'frizz:options' }) }, 12_000)
      }
      return
    }
    lastChecked = text
    const mine = ++seq
    const reply = await send<RewriteReply>({ type: 'frizz:rewrite', text })
    if (!reply || mine !== seq || !el.isConnected || !sameText(readText(el), text)) return // typed on, or the box was sent: stale
    if (!reply.ok) {
      if (reply.code === 'off') state = null
      else if (reply.code !== 'skip' && reply.code !== 'unconfigured') showError(el, reply.code)
      return
    }
    errors = 0
    if (!reply.rewrite) return // already a good prompt: say nothing
    pending = { original: text, rewrite: reply.rewrite.text }
    shown = { kind: 'suggestion', text }
    box.showSuggestion(el, reply.rewrite)
    watch()
  }

  document.addEventListener('input', (e) => {
    if (busy || Date.now() < quietUntil) return
    const el = resolveEditor(e)
    if (!el) return
    if (el !== editor) {
      editor = el
      lastChecked = ''
      silenced = false
      hideBox()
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
    if (resolveEditor(e)) void getState(true) // the settings may have changed since the page loaded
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
