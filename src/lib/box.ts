import { tr } from './tr'
import type { UiLanguage } from './settings'

/** A mascot picture of the extension (listed in the manifest's web_accessible_resources); '' where there is no extension (tests) */
function mascotUrl(clip: 'curious' | 'happy' | 'still'): string {
  const still = clip === 'still' || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches)
  return typeof chrome !== 'undefined' && chrome.runtime?.getURL ? chrome.runtime.getURL(`mascot/${still ? 'still' : clip}.webp`) : ''
}

/**
 * The suggestion box: one small card near the prompt box, in a shadow root (the site's CSS cannot reach it, ours cannot
 * leak) and built with `textContent` only (a model's words are never parsed as HTML). It never takes focus from the
 * prompt box: a press on it is cancelled before it moves the caret, so the selection the person had survives.
 *
 * States: `suggestion` (rewrite + what changed + Use / Dismiss), `inserted` (Undo), `notice` (a line, maybe a button).
 */

export interface Suggestion { text: string; note: string }
export interface BoxHandlers {
  onAccept: () => void
  onDismiss: () => void
  onUndo: () => void
  onSettings: () => void
}

const CSS = `
:host { all: initial; }
.box { position: fixed; z-index: 2147483647; box-sizing: border-box; width: 380px; max-width: calc(100vw - 16px); padding: 12px 14px;
  border-radius: 12px; border: 1px solid var(--border); background: var(--bg); color: var(--fg); box-shadow: 0 6px 24px rgba(0,0,0,.18);
  font: 13px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; animation: in .12s ease-out; }
@keyframes in { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) { .box { animation: none; } }
.light { --bg: #fff; --fg: #1c1d21; --muted: #62666d; --border: #dcdde2; --soft: #f3f4f7; --accent: #16833f; --on: #fff; }
.dark { --bg: #1d1e22; --fg: #f1f2f4; --muted: #a3a8b1; --border: #3a3c43; --soft: #2a2b31; --accent: #4ade80; --on: #052e16; }
.head { display: flex; align-items: center; gap: 8px; margin-bottom: 6px; }
.mark { width: 28px; height: 28px; flex: none; margin: -4px 0; object-fit: contain; }
.label { font-weight: 600; font-size: 12px; color: var(--muted); flex: 1; }
.x { all: unset; cursor: pointer; width: 22px; height: 22px; border-radius: 6px; display: grid; place-items: center; color: var(--muted); font-size: 16px; line-height: 1; }
.x:hover, .x:focus-visible { background: var(--soft); color: var(--fg); }
.text { white-space: pre-wrap; overflow-wrap: anywhere; max-height: 190px; overflow: auto; padding: 8px 10px; border-radius: 8px; background: var(--soft); }
.note { margin-top: 8px; font-size: 12px; color: var(--muted); overflow-wrap: anywhere; }
.note b { color: var(--fg); font-weight: 600; }
.actions { display: flex; gap: 8px; margin-top: 10px; }
.btn { all: unset; cursor: pointer; box-sizing: border-box; padding: 5px 12px; border-radius: 8px; font-weight: 600; font-size: 12.5px; border: 1px solid var(--border); color: var(--fg); }
.btn:hover, .btn:focus-visible { background: var(--soft); }
.btn.primary { background: var(--accent); border-color: var(--accent); color: var(--on); }
.btn.primary:hover, .btn.primary:focus-visible { filter: brightness(1.08); background: var(--accent); }
.line { display: flex; align-items: center; gap: 10px; }
.line .msg { flex: 1; overflow-wrap: anywhere; }
`

type Props = Record<string, string>
function h(tag: string, props: Props = {}, ...children: (Node | string)[]): HTMLElement {
  const el = document.createElement(tag)
  for (const [name, value] of Object.entries(props)) el.setAttribute(name, value)
  el.append(...children)
  return el
}

/** Frizz's face in the box's corner (decorative) */
function mark(clip: 'curious' | 'happy' | 'still'): HTMLElement {
  return h('img', { class: 'mark', src: mascotUrl(clip), alt: '', draggable: 'false' })
}

/** Is the page behind this element dark? (the nearest opaque background decides, so the box matches the site's own theme) */
export function isDarkBehind(el: Element): boolean {
  for (let node: Element | null = el; node; node = node.parentElement) {
    const m = getComputedStyle(node).backgroundColor.match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([\d.]+))?/)
    if (m && (m[4] === undefined || Number(m[4]) > 0.5)) return (0.2126 * Number(m[1]) + 0.7152 * Number(m[2]) + 0.0722 * Number(m[3])) / 255 < 0.5
  }
  return matchMedia('(prefers-color-scheme: dark)').matches
}

/** The box sits above the composer, not over its padding: a chat box is usually the only thing in a `<form>` that is not the page */
function anchorRect(el: HTMLElement): DOMRect {
  const form = el.closest('form')
  const own = el.getBoundingClientRect()
  if (form) {
    const r = form.getBoundingClientRect()
    if (r.height <= 360 && r.width >= own.width) return r
  }
  return own
}

export class SuggestionBox {
  private host: HTMLElement | null = null
  private root: ShadowRoot | null = null
  private anchor: HTMLElement | null = null
  private card: HTMLElement | null = null
  private timer: ReturnType<typeof setTimeout> | undefined
  lang: UiLanguage = 'en'

  constructor(private handlers: BoxHandlers) {}

  get visible(): boolean {
    return !!this.card
  }

  private tr(key: string, params?: Record<string, string>): string {
    return tr(this.lang, key, params)
  }

  /** Is this node (or the shadow host it was retargeted to) the box? */
  contains(node: EventTarget | null): boolean {
    return !!this.host && (node === this.host || (node instanceof Node && this.host.contains(node)))
  }

  private mount(anchor: HTMLElement): HTMLElement {
    if (!this.host) {
      this.host = h('div', { 'data-frizz': '' })
      this.root = this.host.attachShadow({ mode: 'open' })
      this.root.append(h('style', {}, CSS))
      // A press on the box must not move the caret or the focus out of the prompt box
      this.host.addEventListener('mousedown', (e) => e.preventDefault())
      document.documentElement.append(this.host)
    }
    this.anchor = anchor
    clearTimeout(this.timer)
    this.card?.remove()
    const card = h('div', { class: `box ${isDarkBehind(anchor) ? 'dark' : 'light'}`, role: 'dialog', 'aria-label': 'Frizz' })
    this.root!.append(card)
    this.card = card
    return card
  }

  private head(label: string): HTMLElement {
    const close = h('button', { class: 'x', type: 'button', 'aria-label': this.tr('box.close') }, '×')
    close.addEventListener('click', () => this.handlers.onDismiss())
    return h('div', { class: 'head' }, mark('curious'), h('span', { class: 'label' }, label), close)
  }

  private button(label: string, run: () => void, primary = false): HTMLElement {
    const b = h('button', { class: primary ? 'btn primary' : 'btn', type: 'button' }, label)
    b.addEventListener('click', run)
    return b
  }

  showSuggestion(anchor: HTMLElement, s: Suggestion): void {
    const card = this.mount(anchor)
    card.append(this.head(this.tr('box.label')), h('div', { class: 'text', 'data-frizz-text': '' }, s.text))
    if (s.note) card.append(h('div', { class: 'note' }, h('b', {}, `${this.tr('box.changed')}: `), s.note))
    card.append(h('div', { class: 'actions' }, this.button(this.tr('box.accept'), this.handlers.onAccept, true), this.button(this.tr('box.dismiss'), this.handlers.onDismiss)))
    this.place()
    card.querySelector<HTMLElement>('.btn.primary')?.setAttribute('data-frizz-accept', '')
  }

  /** After Use: the text is in, Undo puts the original back. Goes away by itself. */
  showInserted(anchor: HTMLElement): void {
    const card = this.mount(anchor)
    const undo = this.button(this.tr('box.undo'), this.handlers.onUndo)
    undo.setAttribute('data-frizz-undo', '')
    card.append(h('div', { class: 'line' }, mark('happy'), h('span', { class: 'msg' }, this.tr('box.inserted')), undo))
    this.place()
    this.timer = setTimeout(() => this.hide(), 15_000)
  }

  /** A line of text, and maybe one button. Goes away by itself. */
  showNotice(anchor: HTMLElement, message: string, action?: { label: string; run: () => void }, ms = 8000): void {
    const card = this.mount(anchor)
    const line = h('div', { class: 'line' }, mark('still'), h('span', { class: 'msg', 'data-frizz-notice': '' }, message))
    if (action) line.append(this.button(action.label, action.run, true))
    const close = h('button', { class: 'x', type: 'button', 'aria-label': this.tr('box.close') }, '×')
    close.addEventListener('click', () => this.hide())
    line.append(close)
    card.append(line)
    this.place()
    this.timer = setTimeout(() => this.hide(), ms)
  }

  hide(): void {
    clearTimeout(this.timer)
    this.card?.remove()
    this.card = null
    this.anchor = null
  }

  /** Above the prompt box (they sit at the bottom of the page), below it when there is no room above; kept inside the window */
  place(): void {
    const { card, anchor } = this
    if (!card || !anchor) return
    if (!anchor.isConnected) return this.hide()
    const a = anchorRect(anchor)
    const width = card.offsetWidth
    const height = card.offsetHeight
    const gap = 10
    const left = Math.max(8, Math.min(a.left, innerWidth - width - 8))
    const above = a.top - height - gap
    const top = above >= 8 ? above : Math.min(a.bottom + gap, Math.max(8, innerHeight - height - 8))
    card.style.left = `${left}px`
    card.style.top = `${top}px`
  }
}
