/**
 * The AI sites Frizz works on, and what counts as a prompt box on them. Pure (no `chrome`, no layout reads), so
 * `tests/sites.test.cjs` runs it in Node; `tests/manifest.test.cjs` keeps `hosts` equal to the manifest's content-script
 * matches.
 *
 * Hosts are reliable. The `editors` selectors are best effort, written from how each site's composer looked when this
 * was written and NOT re-checked against the live pages: a site can change them any day. That is why a box that is not
 * listed can still qualify through `looksLikePromptBox` (a big editable box on a known AI host).
 */

export type SiteId =
  | 'chatgpt' | 'claude' | 'gemini' | 'perplexity' | 'copilot' | 'grok'
  | 'deepseek' | 'mistral' | 'poe' | 'meta' | 'qwen' | 'kimi'

export interface Site {
  id: SiteId
  name: string
  /** Exact host names (no wildcards: every one is a line in the manifest) */
  hosts: string[]
  /** Known prompt boxes of the site, as CSS selectors (best effort, see above) */
  editors: string[]
}

export const SITES: Site[] = [
  { id: 'chatgpt', name: 'ChatGPT', hosts: ['chatgpt.com', 'chat.openai.com'], editors: ['#prompt-textarea', 'div.ProseMirror[contenteditable="true"]'] },
  { id: 'claude', name: 'Claude', hosts: ['claude.ai'], editors: ['div.ProseMirror[contenteditable="true"]', '[data-testid="chat-input"]'] },
  { id: 'gemini', name: 'Gemini', hosts: ['gemini.google.com'], editors: ['rich-textarea .ql-editor', 'div.ql-editor[contenteditable="true"]'] },
  { id: 'perplexity', name: 'Perplexity', hosts: ['www.perplexity.ai', 'perplexity.ai'], editors: ['#ask-input', 'div[contenteditable="true"][role="textbox"]'] },
  { id: 'copilot', name: 'Copilot', hosts: ['copilot.microsoft.com'], editors: ['textarea#userInput', 'textarea[data-testid="composer-input"]'] },
  { id: 'grok', name: 'Grok', hosts: ['grok.com'], editors: ['textarea[aria-label]', 'div.ProseMirror[contenteditable="true"]'] },
  { id: 'deepseek', name: 'DeepSeek', hosts: ['chat.deepseek.com'], editors: ['textarea#chat-input', 'textarea[placeholder]'] },
  { id: 'mistral', name: 'Le Chat (Mistral)', hosts: ['chat.mistral.ai'], editors: ['div.ProseMirror[contenteditable="true"]'] },
  { id: 'poe', name: 'Poe', hosts: ['poe.com'], editors: ['textarea[class*="GrowingTextArea"]'] },
  { id: 'meta', name: 'Meta AI', hosts: ['www.meta.ai', 'meta.ai'], editors: ['div[contenteditable="true"][role="textbox"]'] },
  { id: 'qwen', name: 'Qwen', hosts: ['chat.qwen.ai'], editors: ['textarea#chat-input', 'textarea.message-input-textarea'] },
  { id: 'kimi', name: 'Kimi', hosts: ['www.kimi.com', 'kimi.com'], editors: ['div.chat-input-editor[contenteditable="true"]'] },
]

export const siteById = (id: string): Site | undefined => SITES.find((s) => s.id === id)

/** The site a host name belongs to (case ignored, a trailing dot ignored), or undefined: an unknown host is never touched. */
export function siteForHost(hostname: string): Site | undefined {
  const host = hostname.toLowerCase().replace(/\.$/, '')
  return SITES.find((s) => s.hosts.includes(host))
}

/** The same for an address (a sender's `url`); only https counts. */
export function siteForUrl(url: string | undefined): Site | undefined {
  try {
    const u = new URL(url ?? '')
    return u.protocol === 'https:' ? siteForHost(u.hostname) : undefined
  } catch {
    return undefined
  }
}

/** The content-script match patterns for every host above (what the manifest must list). */
export const matchPatterns = (): string[] => SITES.flatMap((s) => s.hosts.map((h) => `https://${h}/*`))

/** Elements the user types in a chat box with: a textarea, or a contenteditable / role=textbox host. Never an `input`. */
export function isEditable(el: Element): boolean {
  const tag = el.tagName
  if (tag === 'TEXTAREA') {
    const t = el as HTMLTextAreaElement
    return !t.readOnly && !t.disabled && !el.hasAttribute('readonly') && !el.hasAttribute('disabled')
  }
  const ce = el.getAttribute('contenteditable')
  if (ce === null) return false
  const value = ce.toLowerCase()
  return value === '' || value === 'true' || value === 'plaintext-only' // a bare `contenteditable` attribute means true
}

/** A search box or anything that says so is not a prompt */
function isSearchLike(el: Element): boolean {
  if (el.closest('[role="search"], [role="searchbox"], form[role="search"]')) return true
  const label = `${el.getAttribute('aria-label') ?? ''} ${el.getAttribute('placeholder') ?? ''} ${el.getAttribute('type') ?? ''}`.toLowerCase()
  return /\bsearch\b|tìm kiếm|搜索|検索/.test(label) && !/\bask\b/.test(label)
}

export interface Box { width: number; height: number }

/** Not listed by the site's own selectors: a big editable box is the composer, a small one (a title field, an inline
 *  rename) is not. Sizes come from layout, so the caller measures. */
export function looksLikePromptBox(box: Box): boolean {
  return box.width >= 240 && box.height >= 24
}

/**
 * Why this element is NOT a prompt box Frizz watches on this site (null = it is one). Known selectors win (still never a
 * search box and never Frizz's own); any other editable qualifies only when it is big enough to be the composer. The
 * reason goes to the activity log, so a site whose composer changed shows up as "too-small" or "not-editable", not silence.
 */
export function rejectReason(site: Site, el: Element, box: Box): string | null {
  if (!isEditable(el)) return 'not-editable'
  if (el.closest('[data-frizz]')) return 'frizz'
  if (el.matches('[type="password"]')) return 'password'
  if (isSearchLike(el)) return 'search'
  if (site.editors.some((selector) => el.matches(selector))) return null
  return looksLikePromptBox(box) ? null : `too-small ${Math.round(box.width)}x${Math.round(box.height)}`
}

export const isPromptEditor = (site: Site, el: Element, box: Box): boolean => rejectReason(site, el, box) === null
