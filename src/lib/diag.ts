/**
 * The activity log: what Frizz did, step by step, so that "nothing happens" is never a mystery. The content script and the
 * service worker each add a line per step (page seen, box recognised, text too short, call sent, answer kept / invalid /
 * failed with the provider's own words, suggestion shown…); the settings page shows them. Kept in `chrome.storage.session`
 * (gone when the browser closes, never synced), at most `MAX` lines.
 *
 * A line holds NO prompt text and no key: only a step, the site, lengths, codes and the provider's error message.
 */

export const DIAG_STEPS = [
  'attached', 'editor', 'ignored', 'skip', 'off', 'unconfigured', 'sent', 'keep', 'invalid', 'error',
  'rewrite', 'shown', 'inserted', 'insertFailed', 'undone', 'reset', 'test',
] as const
export type DiagStep = typeof DIAG_STEPS[number]

export interface DiagEvent { at: number; host: string; step: DiagStep; detail: string }

export const DIAG_KEY = 'frizz.diag'
export const DIAG_MAX = 80

/** A line from a content script, checked: a known step, a short detail. Anything else is dropped. */
export function cleanEvent(raw: unknown, host: string, at = Date.now()): DiagEvent | null {
  const r = (raw && typeof raw === 'object' ? raw : {}) as { step?: unknown; detail?: unknown }
  if (!DIAG_STEPS.includes(r.step as DiagStep)) return null
  const detail = typeof r.detail === 'string' ? r.detail.replace(/\s+/g, ' ').slice(0, 200) : ''
  return { at, host, step: r.step as DiagStep, detail }
}

/** The list with `event` added at the end, newest last, the oldest dropped past `DIAG_MAX` */
export const append = (list: unknown, event: DiagEvent): DiagEvent[] => {
  const old = Array.isArray(list) ? list as DiagEvent[] : []
  return [...old, event].slice(-DIAG_MAX)
}

/** Remove a key-looking string from a provider's words, in case it echoed one back */
export const scrub = (text: string, ...secrets: string[]): string => secrets.filter((s) => s.length >= 8).reduce((t, s) => t.split(s).join('…'), text)
