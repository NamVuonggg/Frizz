import { AiError, type AiErrorCode } from './ai'
import { cleanEvent, scrub, type DiagEvent } from './diag'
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

export type Message = { type: 'frizz:state' } | { type: 'frizz:rewrite'; text: string } | { type: 'frizz:cancel' } | { type: 'frizz:diag'; step: string; detail?: string }

export type StateReply = { ok: true; on: boolean; configured: boolean; lang: UiLanguage }
export type RewriteReply =
  | { ok: true; rewrite: { text: string; note: string } | null; why?: 'keep' | InvalidReason }
  | { ok: false; code: 'off' | 'unconfigured' | 'skip' | AiErrorCode }
export type Reply = StateReply | RewriteReply

export interface Sender { tabId?: number; frameId?: number; url?: string }

export interface Deps {
  load: () => Promise<Settings>
  /** The activity log (`lib/diag.ts`): what happened, never a prompt or a key */
  log: (event: DiagEvent) => void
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
  const log = (step: DiagEvent['step'], detail = '') => deps.log({ at: Date.now(), host: site.id, step, detail })

  if (m.type === 'frizz:diag') { // a line from the content script: only a known step, a short detail, the site named by its address
    const event = cleanEvent(message, site.id)
    if (event) deps.log(event)
    return null
  }

  if (m.type === 'frizz:cancel') { // the person typed on: the call in flight is stale, stop it now (the provider stops generating, so stops billing)
    inflight.get(`${sender.tabId}:${sender.frameId ?? 0}`)?.abort()
    return null
  }

  const settings = await deps.load()
  const lang = uiLanguage(settings, deps.browserLanguage)
  const on = isSiteOn(settings, site)
  const conn = connection(settings)

  if (m.type === 'frizz:state') return { ok: true, on, configured: !!conn, lang }
  if (m.type !== 'frizz:rewrite' || typeof m.text !== 'string') return null

  if (!on) {
    log('off', 'this site is switched off in settings')
    return { ok: false, code: 'off' }
  }
  if (!conn) {
    log('unconfigured', `no key for ${settings.provider}`)
    return { ok: false, code: 'unconfigured' }
  }
  const check = checkable(m.text)
  if (!check.ok) {
    log('skip', check.reason)
    return { ok: false, code: 'skip' }
  }

  const slot = `${sender.tabId}:${sender.frameId ?? 0}`
  inflight.get(slot)?.abort()
  const controller = new AbortController()
  inflight.set(slot, controller)
  const started = Date.now()
  log('sent', `${m.text.length} chars to ${conn.provider} / ${conn.model}${conn.effort ? ` / ${conn.effort}` : ''}`)
  try {
    const outcome = await deps.rewrite(conn, m.text, lang, controller.signal)
    const ms = `${Date.now() - started} ms`
    if (outcome.kind === 'rewrite') {
      log('rewrite', `${outcome.text.length} chars, ${ms}`)
      return { ok: true, rewrite: { text: outcome.text, note: outcome.note } }
    }
    if (outcome.kind === 'keep') log('keep', `the model found the prompt fine as it is, ${ms}`)
    else log('invalid', `the answer was dropped (${outcome.reason}), ${ms}`)
    return { ok: true, rewrite: null, why: outcome.kind === 'keep' ? 'keep' : outcome.reason }
  } catch (err) {
    const code = err instanceof AiError ? err.code : 'failed'
    if (code !== 'aborted') log('error', scrub(`${code}${err instanceof AiError && err.detail ? ` — ${err.detail}` : ''}`, conn.key))
    return { ok: false, code }
  } finally {
    if (inflight.get(slot) === controller) inflight.delete(slot)
  }
}

export type TestReply =
  | { ok: true; kind: 'rewrite' | 'keep' | 'invalid'; text: string; model: string; provider: string; ms: number }
  | { ok: false; code: 'unconfigured' | AiErrorCode; detail: string; model: string; provider: string; ms: number }

/**
 * The settings page's "Test": the real path, in the worker, with the SAVED provider, key, model and effort, on a fixed sloppy
 * prompt. It answers with what a person needs to see: the model's rewrite, or the exact code and the provider's own words.
 * Only the extension's own pages may ask (`background.ts` checks the sender).
 */
export async function handleTest(sample: string, deps: Deps): Promise<TestReply> {
  const settings = await deps.load()
  const conn = connection(settings)
  const lang = uiLanguage(settings, deps.browserLanguage)
  if (!conn) return { ok: false, code: 'unconfigured', detail: '', model: '', provider: settings.provider, ms: 0 }
  const started = Date.now()
  const where = { model: conn.model, provider: conn.provider }
  try {
    const outcome = await deps.rewrite(conn, sample, lang, new AbortController().signal)
    const ms = Date.now() - started
    deps.log({ at: Date.now(), host: 'settings', step: 'test', detail: `${outcome.kind} via ${conn.provider} / ${conn.model}, ${ms} ms` })
    return outcome.kind === 'rewrite' ? { ok: true, kind: 'rewrite', text: outcome.text, ms, ...where } : { ok: true, kind: outcome.kind, text: '', ms, ...where }
  } catch (err) {
    const code = err instanceof AiError ? err.code : 'failed'
    const detail = scrub(err instanceof AiError ? err.detail : '', conn.key)
    const ms = Date.now() - started
    deps.log({ at: Date.now(), host: 'settings', step: 'test', detail: `${code}${detail ? ` — ${detail}` : ''}, ${ms} ms` })
    return { ok: false, code, detail, ms, ...where }
  }
}
