import { AiError, type AiErrorCode } from './ai'
import { checkable, type InvalidReason, type Outcome } from './rewrite'
import { connection, isSiteOn, uiLanguage, type Connection, type Settings, type UiLanguage } from './settings'
import { siteForUrl } from './sites'

/**
 * What the service worker answers a content script. Kept apart from `background.ts` (which only wires it to `chrome.*`)
 * so `tests/messages.test.cjs` can drive it with fakes. The content script never gets a key, a model name or the settings:
 * only "is Frizz on here" and a rewrite.
 *
 * Every request is checked again here, because a message is only as trusted as its sender: the sender must be a page of
 * a listed AI site (by address, https only), that site must be on, a key must be set, and the text must be worth a call.
 */

export type Message = { type: 'frizz:state' } | { type: 'frizz:rewrite'; text: string }

export type StateReply = { ok: true; on: boolean; configured: boolean; lang: UiLanguage }
export type RewriteReply =
  | { ok: true; rewrite: { text: string; note: string } | null; why?: 'keep' | InvalidReason }
  | { ok: false; code: 'off' | 'unconfigured' | 'skip' | AiErrorCode }
export type Reply = StateReply | RewriteReply

export interface Sender { tabId?: number; frameId?: number; url?: string }

export interface Deps {
  load: () => Promise<Settings>
  rewrite: (conn: Connection, text: string, lang: UiLanguage, signal: AbortSignal) => Promise<Outcome>
  browserLanguage: string
}

/** The request in flight of each tab: the next one from the same tab cancels it (the person typed on, its answer is stale) */
const inflight = new Map<string, AbortController>()

export async function handle(message: unknown, sender: Sender, deps: Deps): Promise<Reply | null> {
  if (!message || typeof message !== 'object') return null
  const m = message as { type?: unknown; text?: unknown }
  const site = siteForUrl(sender.url)
  if (!site || sender.tabId === undefined) return null // not a listed site: no answer at all
  const settings = await deps.load()
  const lang = uiLanguage(settings, deps.browserLanguage)
  const on = isSiteOn(settings, site)
  const conn = connection(settings)

  if (m.type === 'frizz:state') return { ok: true, on, configured: !!conn, lang }
  if (m.type !== 'frizz:rewrite' || typeof m.text !== 'string') return null

  if (!on) return { ok: false, code: 'off' }
  if (!conn) return { ok: false, code: 'unconfigured' }
  if (!checkable(m.text).ok) return { ok: false, code: 'skip' }

  const slot = `${sender.tabId}:${sender.frameId ?? 0}`
  inflight.get(slot)?.abort()
  const controller = new AbortController()
  inflight.set(slot, controller)
  try {
    const outcome = await deps.rewrite(conn, m.text, lang, controller.signal)
    if (outcome.kind === 'rewrite') return { ok: true, rewrite: { text: outcome.text, note: outcome.note } }
    return { ok: true, rewrite: null, why: outcome.kind === 'keep' ? 'keep' : outcome.reason }
  } catch (err) {
    return { ok: false, code: err instanceof AiError ? err.code : 'failed' }
  } finally {
    if (inflight.get(slot) === controller) inflight.delete(slot)
  }
}
